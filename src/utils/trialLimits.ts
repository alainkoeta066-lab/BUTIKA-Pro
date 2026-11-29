import type { BoutikaSale, PlanId, SubscriptionRecord } from '../types/boutika';
import { isDateKey, type DateKey } from './bilan';
import { subscriptionDaysRemaining } from './ownerSecurity';

export const FREE_TRIAL_MAX_DAYS = 2;
export const FREE_TRIAL_MAX_DAILY_SALES = 100;

export interface TrialAccessStatus {
  isTrial: boolean;
  expired: boolean;
  daysRemaining: number | null;
  todaySalesCount: number;
  dailySalesLimit: number | null;
  salesLimitReached: boolean;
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

export function clampTrialExpirationDate(startDate: string, expirationDate: string): string {
  if (!isDateKey(startDate)) return expirationDate;
  const maxExpiration = addUtcDays(startDate, FREE_TRIAL_MAX_DAYS);
  if (!isDateKey(expirationDate)) return maxExpiration;
  return expirationDate > maxExpiration ? maxExpiration : expirationDate;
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
  maxFreeDailySales?: number;
}): TrialAccessStatus {
  const { subscription, sales, today, maxFreeDailySales = FREE_TRIAL_MAX_DAILY_SALES } = params;
  const isTrial = isTrialPlan(subscription.planId);
  const todaySalesCount = countValidSalesForDate(sales, today);

  const effectiveExpiration = isTrial
    ? clampTrialExpirationDate(subscription.startDate, subscription.expirationDate)
    : subscription.expirationDate;

  const daysRemaining = subscriptionDaysRemaining(effectiveExpiration, today);
  const dateExpired = daysRemaining !== null && daysRemaining < 0;
  const statusBlocked = subscription.status !== 'Actif';
  const expired = statusBlocked || dateExpired;

  if (!isTrial) {
    return {
      isTrial: false,
      expired,
      daysRemaining,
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
    todaySalesCount,
    dailySalesLimit: limit,
    salesLimitReached: todaySalesCount >= limit,
  };
}
