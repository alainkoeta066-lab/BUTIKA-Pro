import type { PlanId, SubscriptionRecord, SubscriptionStatus } from '../types/boutika';
import { isDateKey, type DateKey } from './bilan';
import { subscriptionDaysRemaining } from './ownerSecurity';
import {
  FREE_TRIAL_MAX_MS,
  MS_PER_DAY,
  addExactDurationIso,
  clampTrialExpirationDate,
  hasTimeComponent,
  parseSubscriptionInstantMs,
  toSubscriptionIsoUtc,
  type TrialAccessStatus,
} from './trialLimits';

export const SUBSCRIPTION_REMINDER_WINDOW_DAYS = 5;
export const SUBSCRIPTION_REMINDER_INTERVAL_MS = 5 * 60 * 60 * 1000;
export const SUBSCRIPTION_REMINDER_PREFS_KEY = 'boutika-sub-reminder-prefs-v1';

export interface SubscriptionReminderPrefs {
  optedOut: boolean;
  optedOutAt?: string;
  lastSentAt?: number;
}

export interface CountdownParts {
  expired: boolean;
  totalSeconds: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export interface SubscriptionReminderEvaluation {
  inRenewalWindow: boolean;
  daysRemaining: number | null;
  isReminderActive: boolean;
  isReminderDue: boolean;
  nextReminderInMs: number;
}

export function isSubscriptionReminderPrefs(value: unknown): value is SubscriptionReminderPrefs {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.optedOut === 'boolean';
}

export function addCalendarDays(dateKey: string, days: number): string {
  if (!isDateKey(dateKey)) return dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + Math.max(0, Math.floor(days))));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function computeCumulativeExpirationDate(params: {
  currentExpirationDate?: string;
  currentStatus?: SubscriptionStatus;
  currentPlanId?: PlanId;
  newPlanId: PlanId;
  durationDays: number;
  today: DateKey;
  nowMs?: number;
}): string {
  const {
    currentExpirationDate,
    currentStatus,
    currentPlanId,
    newPlanId,
    durationDays,
    today,
    nowMs,
  } = params;

  const safeDuration = Math.max(1, Math.floor(durationDays || 30));
  const useExactMode =
    typeof nowMs === 'number' && Number.isFinite(nowMs) ||
    hasTimeComponent(currentExpirationDate);

  if (useExactMode) {
    const refNowMs =
      typeof nowMs === 'number' && Number.isFinite(nowMs)
        ? nowMs
        : Date.now();

    if (newPlanId === 'decouverte') {
      const requestedMs = safeDuration * MS_PER_DAY;
      return toSubscriptionIsoUtc(refNowMs + Math.min(requestedMs, FREE_TRIAL_MAX_MS));
    }

    const currentExpMs = parseSubscriptionInstantMs(currentExpirationDate);
    const hasCarryOver =
      currentStatus === 'Actif' &&
      currentPlanId !== 'decouverte' &&
      currentExpMs !== null &&
      currentExpMs > refNowMs;

    const baseMs = hasCarryOver ? currentExpMs : refNowMs;
    return addExactDurationIso(baseMs, safeDuration);
  }

  if (newPlanId === 'decouverte') {
    const raw = addCalendarDays(today, safeDuration);
    return clampTrialExpirationDate(today, raw);
  }

  const hasCarryOverDays =
    currentStatus === 'Actif' &&
    currentPlanId !== 'decouverte' &&
    typeof currentExpirationDate === 'string' &&
    isDateKey(currentExpirationDate) &&
    currentExpirationDate > today;

  const baseDate = hasCarryOverDays ? currentExpirationDate : today;
  return addCalendarDays(baseDate, safeDuration);
}

/**
 * Computes exact countdown remaining until `expirationDate`.
 * - For ISO timestamps (`YYYY-MM-DDTHH:mm:ssZ`): counts down strictly to that exact second.
 * - For legacy date-only strings (`YYYY-MM-DD`): counts down to `00:00:00Z` on that day (no bonus extra day).
 */
export function computeSubscriptionCountdown(
  expirationDate: string,
  now: Date = new Date(),
): CountdownParts {
  const targetMs = parseSubscriptionInstantMs(expirationDate);
  if (targetMs === null) {
    return { expired: false, totalSeconds: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const diffMs = targetMs - now.getTime();
  if (diffMs <= 0) {
    return { expired: true, totalSeconds: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { expired: false, totalSeconds, days, hours, minutes, seconds };
}

export function computeCountdownToEndOfDay(
  expirationDate: string,
  now: Date = new Date(),
): CountdownParts {
  return computeSubscriptionCountdown(expirationDate, now);
}

export function formatCountdownClock(parts: CountdownParts): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if (parts.days > 0) {
    return `${parts.days}j ${pad(parts.hours)}h ${pad(parts.minutes)}m ${pad(parts.seconds)}s`;
  }
  return `${pad(parts.hours)}h ${pad(parts.minutes)}m ${pad(parts.seconds)}s`;
}

export function evaluateSubscriptionReminderState(params: {
  subscription: SubscriptionRecord;
  trialStatus: TrialAccessStatus;
  today: DateKey;
  prefs: SubscriptionReminderPrefs;
  nowMs?: number;
}): SubscriptionReminderEvaluation {
  const { subscription, trialStatus, today, prefs, nowMs = Date.now() } = params;
  const daysRemaining = subscriptionDaysRemaining(subscription.expirationDate, today, nowMs);

  const inRenewalWindow =
    !trialStatus.isTrial &&
    !trialStatus.expired &&
    subscription.status === 'Actif' &&
    daysRemaining !== null &&
    daysRemaining >= 0 &&
    daysRemaining <= SUBSCRIPTION_REMINDER_WINDOW_DAYS;

  const isReminderActive = inRenewalWindow && !prefs.optedOut;
  if (!isReminderActive) {
    return {
      inRenewalWindow,
      daysRemaining,
      isReminderActive: false,
      isReminderDue: false,
      nextReminderInMs: 0,
    };
  }

  const lastSent = typeof prefs.lastSentAt === 'number' && Number.isFinite(prefs.lastSentAt)
    ? prefs.lastSentAt
    : 0;
  const elapsed = lastSent > 0 ? Math.max(0, nowMs - lastSent) : SUBSCRIPTION_REMINDER_INTERVAL_MS;
  const isReminderDue = lastSent === 0 || elapsed >= SUBSCRIPTION_REMINDER_INTERVAL_MS;
  const nextReminderInMs = isReminderDue ? 0 : Math.max(0, SUBSCRIPTION_REMINDER_INTERVAL_MS - elapsed);

  return {
    inRenewalWindow,
    daysRemaining,
    isReminderActive: true,
    isReminderDue,
    nextReminderInMs,
  };
}

export function formatReminderNotificationBody(params: {
  boutiqueName?: string;
  planName?: string;
  daysRemaining: number;
}): string {
  const days = Math.max(0, Math.floor(params.daysRemaining));
  const shop = params.boutiqueName?.trim() ? `${params.boutiqueName.trim()} : ` : '';
  if (days === 0) {
    return `${shop}votre abonnement ${params.planName || ''} expire aujourd'hui. Renouvelez maintenant pour cumuler vos jours et éviter toute coupure.`;
  }
  return `${shop}il reste ${days} jour${days > 1 ? 's' : ''} avant la fin de votre abonnement. Renouvelez maintenant : vos jours restants seront ajoutés.`;
}

export async function syncReminderWithServiceWorker(payload: {
  active: boolean;
  optedOut: boolean;
  expirationDate: string;
  daysRemaining: number | null;
  boutiqueName: string;
  planName: string;
  lastSentAt?: number;
}): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({
      type: 'BOUTIKA_SYNC_REMINDER',
      payload: {
        ...payload,
        intervalMs: SUBSCRIPTION_REMINDER_INTERVAL_MS,
      },
    });

    const periodicSync = (
      reg as ServiceWorkerRegistration & {
        periodicSync?: {
          register: (tag: string, opts: { minInterval: number }) => Promise<void>;
          unregister: (tag: string) => Promise<void>;
        };
      }
    ).periodicSync;

    if (periodicSync) {
      if (payload.active && !payload.optedOut) {
        await periodicSync
          .register('boutika-sub-reminder', {
            minInterval: SUBSCRIPTION_REMINDER_INTERVAL_MS,
          })
          .catch(() => {});
      } else {
        await periodicSync.unregister('boutika-sub-reminder').catch(() => {});
      }
    }
  } catch {
    // Ignore when Service Worker is unavailable (e.g. non-secure dev or WebView)
  }
}

export async function requestSystemNotificationPermission(): Promise<
  'granted' | 'denied' | 'default' | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function dispatchSubscriptionNotification(params: {
  boutiqueName: string;
  planName: string;
  daysRemaining: number;
  expirationDate: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  const title = 'BOUTIKA-GESTION — Renouvellement abonnement';
  const body = formatReminderNotificationBody({
    boutiqueName: params.boutiqueName,
    planName: params.planName,
    daysRemaining: params.daysRemaining,
  });

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'boutika-subscription-reminder',
          data: {
            url: '/?section=subscription',
            expirationDate: params.expirationDate,
          },
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: 'boutika-subscription-reminder',
    });
    return true;
  } catch {
    return false;
  }
}
