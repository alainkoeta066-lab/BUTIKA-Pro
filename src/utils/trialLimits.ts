import type { BoutikaSale, PlanId, SubscriptionRecord, SubscriptionStatus } from '../types/boutika';
import { isDateKey, type DateKey } from './bilan';
import { subscriptionDaysRemaining } from './ownerSecurity';

export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;
export const FREE_TRIAL_MAX_DAYS = 2;
export const FREE_TRIAL_MAX_HOURS = FREE_TRIAL_MAX_DAYS * 24;
export const FREE_TRIAL_MAX_MS = FREE_TRIAL_MAX_HOURS * MS_PER_HOUR;
export const FREE_TRIAL_MAX_DAILY_SALES = 100;

export interface TrialAccessStatus {
  isTrial: boolean;
  expired: boolean;
  daysRemaining: number | null;
  hoursRemaining: number | null;
  effectiveExpiration: string;
  todaySalesCount: number;
  dailySalesLimit: number | null;
  salesLimitReached: boolean;
}

export function hasTimeComponent(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed);
}

/**
 * Formats a Date or epoch ms into canonical UTC ISO-8601 without milliseconds (20 chars):
 * `YYYY-MM-DDTHH:mm:ssZ`.
 */
export function toSubscriptionIsoUtc(input: Date | number = Date.now()): string {
  const ms = input instanceof Date ? input.getTime() : input;
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safeMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Parses a subscription start/expiration value into epoch milliseconds (UTC).
 * Supports:
 * - Full ISO-8601 with timezone (`2026-12-06T14:30:00Z`, `2026-12-06T14:30:00+00:00`)
 * - Date-time without timezone (`2026-12-06T14:30` or `2026-12-06 14:30`) treated as UTC
 * - Legacy date-only (`YYYY-MM-DD`) treated as exact `00:00:00Z` (no extra bonus day)
 */
export function parseSubscriptionInstantMs(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  }

  if (hasTimeComponent(trimmed)) {
    const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(/\s+/, 'T');
    const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)
      ? `${normalized}:00`
      : normalized;
    const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(withSeconds)
      ? withSeconds
      : `${withSeconds}Z`;
    const parsed = Date.parse(withZone);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Adds an exact duration of `durationDays * 24` hours from `start`.
 * For example, `durationDays = 2` adds strictly 48 hours (`48 * 3600 * 1000` ms).
 */
export function addExactDurationIso(
  start: string | Date | number,
  durationDays: number,
): string {
  const baseMs =
    typeof start === 'string'
      ? (parseSubscriptionInstantMs(start) ?? Date.now())
      : start instanceof Date
        ? start.getTime()
        : start;
  const safeDays = Math.max(1, Math.floor(Number.isFinite(durationDays) ? durationDays : 1));
  return toSubscriptionIsoUtc(baseMs + safeDays * MS_PER_DAY);
}

/**
 * Formats a subscription timestamp or date-only string for human French display.
 * - With time: `DD/MM/YYYY à HH:mm` (local time of the user's device)
 * - Legacy date-only: `DD/MM/YYYY`
 */
export function formatSubscriptionDateTime(value: string | undefined | null): string {
  if (!value || typeof value !== 'string') return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';
  if (isDateKey(trimmed)) {
    const [y, m, d] = trimmed.split('-');
    return `${d}/${m}/${y}`;
  }
  const ms = parseSubscriptionInstantMs(trimmed);
  if (ms === null) return trimmed;
  const dt = new Date(ms);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} à ${hh}:${min}`;
}

function addUtcDays(dateKey: string, days: number): string {
  if (!isDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + Math.max(0, days)));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function isTrialPlan(planId: PlanId): boolean {
  return planId === 'decouverte';
}

export function isLifetimePlan(planId: PlanId | string): boolean {
  return planId === 'lifetime';
}

/**
 * Strictly caps the free trial expiration to 48 hours (2 * 24h) after `startDate`.
 * - If `startDate` includes a time component, caps at exact `startMs + 48h` (ISO UTC).
 * - If `startDate` is a legacy date-only string (`YYYY-MM-DD`), caps at `startDate + 2 days`.
 */
export function clampTrialExpirationDate(startDate: string, expirationDate: string): string {
  if (hasTimeComponent(startDate)) {
    const startMs = parseSubscriptionInstantMs(startDate);
    if (startMs === null) return expirationDate;
    const maxMs = startMs + FREE_TRIAL_MAX_MS;
    const expMs = parseSubscriptionInstantMs(expirationDate);
    if (expMs === null || expMs > maxMs) {
      return toSubscriptionIsoUtc(maxMs);
    }
    return toSubscriptionIsoUtc(expMs);
  }

  if (!isDateKey(startDate)) return expirationDate;
  const maxExpiration = addUtcDays(startDate, FREE_TRIAL_MAX_DAYS);
  if (hasTimeComponent(expirationDate)) {
    const startMs = parseSubscriptionInstantMs(startDate);
    const expMs = parseSubscriptionInstantMs(expirationDate);
    if (startMs !== null && expMs !== null) {
      const maxMs = startMs + FREE_TRIAL_MAX_MS;
      return toSubscriptionIsoUtc(Math.min(expMs, maxMs));
    }
  }
  if (!isDateKey(expirationDate)) return maxExpiration;
  return expirationDate > maxExpiration ? maxExpiration : expirationDate;
}

/**
 * Resolves the effective expiration timestamp (ms) for any subscription,
 * enforcing the strict 48h cap on free trials (`decouverte`).
 * When a legacy date-only free trial has a Firestore `createdAtMs`,
 * uses `createdAtMs + 48h` so expiration is measured from the exact activation hour.
 */
export function resolveEffectiveExpirationMs(params: {
  planId: PlanId | string;
  startDate?: string;
  expirationDate?: string;
  createdAtMs?: number | null;
}): number | null {
  const { planId, startDate = '', expirationDate = '', createdAtMs } = params;
  if (isLifetimePlan(planId)) {
    return null;
  }
  const isTrial = planId === 'decouverte';

  if (isTrial) {
    if (hasTimeComponent(startDate)) {
      const startMs = parseSubscriptionInstantMs(startDate);
      const expMs = parseSubscriptionInstantMs(expirationDate);
      if (startMs !== null) {
        const maxMs = startMs + FREE_TRIAL_MAX_MS;
        return expMs !== null ? Math.min(expMs, maxMs) : maxMs;
      }
    }

    if (typeof createdAtMs === 'number' && Number.isFinite(createdAtMs) && isDateKey(startDate)) {
      const createdMaxMs = createdAtMs + FREE_TRIAL_MAX_MS;
      return createdMaxMs;
    }

    const clamped = clampTrialExpirationDate(startDate, expirationDate);
    return parseSubscriptionInstantMs(clamped);
  }

  return parseSubscriptionInstantMs(expirationDate);
}

/**
 * Returns true if the subscription's active window has reached or passed its exact expiration instant.
 */
export function isSubscriptionPeriodExpired(params: {
  planId: PlanId | string;
  startDate?: string;
  expirationDate?: string;
  createdAtMs?: number | null;
  nowMs?: number;
}): boolean {
  if (isLifetimePlan(params.planId)) return false;
  const nowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs)
    ? params.nowMs
    : Date.now();
  const expMs = resolveEffectiveExpirationMs(params);
  if (expMs === null) return false;
  return nowMs >= expMs;
}

/**
 * Computes the effective SubscriptionStatus: any `'Actif'` subscription whose exact
 * expiration instant has passed is immediately treated as `'Expiré'`.
 */
export function resolveEffectiveSubscriptionStatus(params: {
  status: SubscriptionStatus;
  planId: PlanId | string;
  startDate?: string;
  expirationDate?: string;
  createdAtMs?: number | null;
  nowMs?: number;
}): SubscriptionStatus {
  if (params.status !== 'Actif') return params.status;
  if (isLifetimePlan(params.planId)) return 'Actif';
  return isSubscriptionPeriodExpired(params) ? 'Expiré' : 'Actif';
}

export function countValidSalesForDate(sales: BoutikaSale[], dateKey: string): number {
  let count = 0;
  for (const s of sales) {
    if (s.status === 'Validée' && s.createdAt.startsWith(dateKey)) {
      count += 1;
    }
  }
  return count;
}

export function evaluateTrialAccess(params: {
  subscription: SubscriptionRecord;
  sales: BoutikaSale[];
  today: DateKey;
  nowMs?: number;
  maxFreeDailySales?: number;
}): TrialAccessStatus {
  const {
    subscription,
    sales,
    today,
    nowMs,
    maxFreeDailySales = FREE_TRIAL_MAX_DAILY_SALES,
  } = params;
  const isTrial = isTrialPlan(subscription.planId);
  const todaySalesCount = countValidSalesForDate(sales, today);

  const effectiveExpiration = isTrial
    ? clampTrialExpirationDate(subscription.startDate, subscription.expirationDate)
    : subscription.expirationDate;

  const hasExactTime = hasTimeComponent(effectiveExpiration) || hasTimeComponent(subscription.startDate);

  let dateExpired = false;
  let daysRemaining: number | null = null;
  let hoursRemaining: number | null = null;

  if (hasExactTime || typeof nowMs === 'number') {
    const refNowMs =
      typeof nowMs === 'number' && Number.isFinite(nowMs)
        ? nowMs
        : Date.now();
    const expMs = resolveEffectiveExpirationMs({
      planId: subscription.planId,
      startDate: subscription.startDate,
      expirationDate: subscription.expirationDate,
    });
    if (expMs !== null) {
      const diffMs = expMs - refNowMs;
      dateExpired = diffMs <= 0;
      hoursRemaining = diffMs <= 0 ? 0 : Math.ceil(diffMs / MS_PER_HOUR);
      daysRemaining = diffMs <= 0
        ? Math.min(-1, Math.floor(diffMs / MS_PER_DAY))
        : Math.floor(diffMs / MS_PER_DAY);
    }
  } else {
    daysRemaining = subscriptionDaysRemaining(effectiveExpiration, today);
    // Strict date-only fallback when no time or nowMs is supplied:
    // expires ON expirationDate (daysRemaining <= 0 -> no bonus 3rd day).
    dateExpired = daysRemaining !== null && daysRemaining <= 0;
    hoursRemaining = daysRemaining !== null ? Math.max(0, daysRemaining * 24) : null;
  }

  const statusBlocked = subscription.status !== 'Actif';
  const expired = statusBlocked || dateExpired;

  if (!isTrial) {
    return {
      isTrial: false,
      expired,
      daysRemaining,
      hoursRemaining,
      effectiveExpiration,
      todaySalesCount,
      dailySalesLimit: null,
      salesLimitReached: false,
    };
  }

  const limit = Math.max(1, Math.floor(maxFreeDailySales));
  return {
    isTrial: true,
    expired,
    daysRemaining,
    hoursRemaining,
    effectiveExpiration,
    todaySalesCount,
    dailySalesLimit: limit,
    salesLimitReached: todaySalesCount >= limit,
  };
}
