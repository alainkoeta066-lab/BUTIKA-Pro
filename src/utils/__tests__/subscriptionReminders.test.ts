import { describe, expect, it } from 'vitest';
import type { SubscriptionRecord } from '../../types/boutika';
import {
  SUBSCRIPTION_REMINDER_INTERVAL_MS,
  addCalendarDays,
  computeCountdownToEndOfDay,
  computeCumulativeExpirationDate,
  evaluateSubscriptionReminderState,
  formatCountdownClock,
  formatReminderNotificationBody,
} from '../subscriptionReminders';
import type { TrialAccessStatus } from '../trialLimits';

const BASE_TRIAL_OFF: TrialAccessStatus = {
  isTrial: false,
  expired: false,
  daysRemaining: 4,
  hoursRemaining: 96,
  effectiveExpiration: '2026-12-04T12:00:00Z',
  todaySalesCount: 0,
  dailySalesLimit: null,
  salesLimitReached: false,
};

const BASE_TRIAL_ON: TrialAccessStatus = {
  ...BASE_TRIAL_OFF,
  isTrial: true,
  daysRemaining: 2,
  dailySalesLimit: 100,
};

describe('subscriptionReminders', () => {
  it('ajoute des jours calendaires proprement en UTC sans dérive de fuseau', () => {
    expect(addCalendarDays('2026-11-30', 5)).toBe('2026-12-05');
    expect(addCalendarDays('2026-11-30', 30)).toBe('2026-12-30');
  });

  it('cumule les jours restants lors d’un réabonnement anticipé sur un plan payant actif', () => {
    const exp = computeCumulativeExpirationDate({
      currentExpirationDate: '2026-12-04',
      currentStatus: 'Actif',
      currentPlanId: 'standard',
      newPlanId: 'premium',
      durationDays: 30,
      today: '2026-11-30',
    });
    expect(exp).toBe('2027-01-03');
  });

  it('repart d’aujourd’hui si l’abonnement est expiré, suspendu ou en essai gratuit', () => {
    expect(
      computeCumulativeExpirationDate({
        currentExpirationDate: '2026-11-25',
        currentStatus: 'Expiré',
        currentPlanId: 'standard',
        newPlanId: 'standard',
        durationDays: 30,
        today: '2026-11-30',
      }),
    ).toBe('2026-12-30');

    expect(
      computeCumulativeExpirationDate({
        currentExpirationDate: '2026-12-02',
        currentStatus: 'Actif',
        currentPlanId: 'decouverte',
        newPlanId: 'standard',
        durationDays: 30,
        today: '2026-11-30',
      }),
    ).toBe('2026-12-30');

    // Essai gratuit strictement borné à 2 jours max
    expect(
      computeCumulativeExpirationDate({
        currentExpirationDate: '2026-12-01',
        currentStatus: 'Actif',
        currentPlanId: 'decouverte',
        newPlanId: 'decouverte',
        durationDays: 10,
        today: '2026-11-30',
      }),
    ).toBe('2026-12-02');
  });

  it('déclenche les rappels uniquement entre J-5 et J0 toutes les 5h et respecte le refus utilisateur', () => {
    const sub5Days: SubscriptionRecord = {
      planId: 'standard',
      status: 'Actif',
      startDate: '2026-11-05',
      expirationDate: '2026-12-05',
      autoRenew: false,
    };

    const sub6Days: SubscriptionRecord = {
      ...sub5Days,
      expirationDate: '2026-12-06',
    };

    // J-6 : fenêtre pas encore ouverte
    expect(
      evaluateSubscriptionReminderState({
        subscription: sub6Days,
        trialStatus: BASE_TRIAL_OFF,
        today: '2026-11-30',
        prefs: { optedOut: false },
        nowMs: 1_000_000,
      }),
    ).toMatchObject({
      inRenewalWindow: false,
      daysRemaining: 6,
      isReminderActive: false,
      isReminderDue: false,
    });

    // J-5 sans envoi précédent : rappel dû immédiatement
    const nowMs = 1_700_000_000_000;
    expect(
      evaluateSubscriptionReminderState({
        subscription: sub5Days,
        trialStatus: BASE_TRIAL_OFF,
        today: '2026-11-30',
        prefs: { optedOut: false },
        nowMs,
      }),
    ).toMatchObject({
      inRenewalWindow: true,
      daysRemaining: 5,
      isReminderActive: true,
      isReminderDue: true,
      nextReminderInMs: 0,
    });

    // +2 heures : pas encore dû, il reste 3h
    const twoHours = 2 * 60 * 60 * 1000;
    expect(
      evaluateSubscriptionReminderState({
        subscription: sub5Days,
        trialStatus: BASE_TRIAL_OFF,
        today: '2026-11-30',
        prefs: { optedOut: false, lastSentAt: nowMs },
        nowMs: nowMs + twoHours,
      }),
    ).toMatchObject({
      inRenewalWindow: true,
      isReminderActive: true,
      isReminderDue: false,
      nextReminderInMs: SUBSCRIPTION_REMINDER_INTERVAL_MS - twoHours,
    });

    // +5 heures : rappel dû de nouveau
    expect(
      evaluateSubscriptionReminderState({
        subscription: sub5Days,
        trialStatus: BASE_TRIAL_OFF,
        today: '2026-11-30',
        prefs: { optedOut: false, lastSentAt: nowMs },
        nowMs: nowMs + SUBSCRIPTION_REMINDER_INTERVAL_MS,
      }),
    ).toMatchObject({
      inRenewalWindow: true,
      isReminderActive: true,
      isReminderDue: true,
      nextReminderInMs: 0,
    });

    // Opt-out utilisateur : désactive les rappels tout en gardant la fenêtre active (pour le compte à rebours Dashboard)
    expect(
      evaluateSubscriptionReminderState({
        subscription: sub5Days,
        trialStatus: BASE_TRIAL_OFF,
        today: '2026-11-30',
        prefs: { optedOut: true },
        nowMs,
      }),
    ).toMatchObject({
      inRenewalWindow: true,
      isReminderActive: false,
      isReminderDue: false,
    });

    // Essai gratuit ou statut non Actif : pas de rappel 5h
    expect(
      evaluateSubscriptionReminderState({
        subscription: sub5Days,
        trialStatus: BASE_TRIAL_ON,
        today: '2026-11-30',
        prefs: { optedOut: false },
        nowMs,
      }),
    ).toMatchObject({
      inRenewalWindow: false,
      isReminderActive: false,
      isReminderDue: false,
    });

    expect(
      evaluateSubscriptionReminderState({
        subscription: { ...sub5Days, status: 'Expiré' },
        trialStatus: BASE_TRIAL_OFF,
        today: '2026-11-30',
        prefs: { optedOut: false },
        nowMs,
      }),
    ).toMatchObject({
      inRenewalWindow: false,
      isReminderActive: false,
      isReminderDue: false,
    });
  });

  it('calcule et formate le compte à rebours exactement jusqu’à l’heure d’expiration', () => {
    const now = new Date('2026-11-30T10:00:00Z');
    const parts = computeCountdownToEndOfDay('2026-12-02T10:00:00Z', now);
    expect(parts.expired).toBe(false);
    expect(parts.days).toBe(2);
    expect(parts.hours).toBe(0);
    expect(parts.minutes).toBe(0);
    expect(parts.seconds).toBe(0);
    expect(formatCountdownClock(parts)).toBe('2j 00h 00m 00s');

    const exactOneSecBefore = computeCountdownToEndOfDay(
      '2026-12-02T10:00:00Z',
      new Date('2026-12-02T07:30:16Z'),
    );
    expect(exactOneSecBefore.days).toBe(0);
    expect(exactOneSecBefore.hours).toBe(2);
    expect(exactOneSecBefore.minutes).toBe(29);
    expect(exactOneSecBefore.seconds).toBe(44);
    expect(formatCountdownClock(exactOneSecBefore)).toBe('02h 29m 44s');

    const atExactExpiry = computeCountdownToEndOfDay(
      '2026-12-02T10:00:00Z',
      new Date('2026-12-02T10:00:00Z'),
    );
    expect(atExactExpiry.expired).toBe(true);

    // Format date seule hérité : expire dès 00:00:00Z le jour d'échéance (aucun jour bonus)
    const legacyExpiredSameDay = computeCountdownToEndOfDay(
      '2026-11-30',
      new Date('2026-11-30T00:00:01Z'),
    );
    expect(legacyExpiredSameDay.expired).toBe(true);
  });

  it('génère des messages de rappel clairs pour J-0 et J-n', () => {
    expect(
      formatReminderNotificationBody({
        boutiqueName: 'Boutika Faso',
        planName: 'Standard',
        daysRemaining: 0,
      }),
    ).toContain("expire aujourd'hui");
    expect(
      formatReminderNotificationBody({
        boutiqueName: 'Boutika Faso',
        planName: 'Standard',
        daysRemaining: 3,
      }),
    ).toContain('il reste 3 jours');
  });
});
