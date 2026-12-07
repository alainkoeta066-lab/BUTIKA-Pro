import { describe, expect, it } from 'vitest';
import type { BoutikaSale, SubscriptionRecord } from '../../types/boutika';
import {
  FREE_TRIAL_MAX_DAILY_SALES,
  FREE_TRIAL_MAX_DAYS,
  FREE_TRIAL_MAX_HOURS,
  addExactDurationIso,
  clampTrialExpirationDate,
  countValidSalesForDate,
  evaluateTrialAccess,
  isSubscriptionPeriodExpired,
  resolveEffectiveSubscriptionStatus,
} from '../trialLimits';

function makeSale(id: string, date: string, status: 'Validée' | 'Annulée' = 'Validée'): BoutikaSale {
  return {
    id,
    boutiqueId: 'BTQ-1',
    items: [],
    subtotal: 1000,
    discount: 0,
    total: 1000,
    paymentMethod: 'Espèces',
    clientName: 'Client',
    status,
    createdAt: `${date} 10:00`,
  };
}

describe('trialLimits (essai gratuit 48h strictes & 100 ventes max/jour, durées exactes pour toutes formules)', () => {
  it('expose les constantes métier 2 jours (48h) et 100 ventes/jour', () => {
    expect(FREE_TRIAL_MAX_DAYS).toBe(2);
    expect(FREE_TRIAL_MAX_HOURS).toBe(48);
    expect(FREE_TRIAL_MAX_DAILY_SALES).toBe(100);
  });

  it('calcule des durées exactes à la seconde à partir de l heure d activation', () => {
    expect(addExactDurationIso('2026-12-01T14:30:00Z', 2)).toBe('2026-12-03T14:30:00Z');
    expect(addExactDurationIso('2026-12-01T14:30:00Z', 30)).toBe('2026-12-31T14:30:00Z');
  });

  it('plafonne la date d expiration gratuite à exactement 48h (ou 2 jours en format hérité)', () => {
    expect(clampTrialExpirationDate('2026-11-28T09:15:00Z', '2026-12-28T09:15:00Z')).toBe(
      '2026-11-30T09:15:00Z',
    );
    expect(clampTrialExpirationDate('2026-11-28T09:15:00Z', '2026-11-29T09:15:00Z')).toBe(
      '2026-11-29T09:15:00Z',
    );
    expect(clampTrialExpirationDate('2026-11-28', '2026-12-28')).toBe('2026-11-30');
    expect(clampTrialExpirationDate('2026-11-28', '2026-11-29')).toBe('2026-11-29');
  });

  it('compte uniquement les ventes validées de la journée demandée', () => {
    const sales: BoutikaSale[] = [
      makeSale('S-1', '2026-11-29', 'Validée'),
      makeSale('S-2', '2026-11-29', 'Annulée'),
      makeSale('S-3', '2026-11-28', 'Validée'),
    ];
    expect(countValidSalesForDate(sales, '2026-11-29')).toBe(1);
  });

  it('bloque exactement à 48h00m00s (pas une seconde de plus) et à 100 ventes/jour', () => {
    const sub: SubscriptionRecord = {
      planId: 'decouverte',
      status: 'Actif',
      startDate: '2026-11-27T10:00:00Z',
      expirationDate: '2026-11-29T10:00:00Z',
      autoRenew: false,
    };

    // 47h59m59s après activation : encore actif, mais 100 ventes bloquent la caisse
    const hundredSales = Array.from({ length: 100 }, (_, i) =>
      makeSale(`S-${i}`, '2026-11-29', 'Validée'),
    );
    const oneSecBefore = evaluateTrialAccess({
      subscription: sub,
      sales: hundredSales,
      today: '2026-11-29',
      nowMs: Date.parse('2026-11-29T09:59:59Z'),
    });
    expect(oneSecBefore.isTrial).toBe(true);
    expect(oneSecBefore.expired).toBe(false);
    expect(oneSecBefore.salesLimitReached).toBe(true);
    expect(oneSecBefore.todaySalesCount).toBe(100);

    // Exactement 48h00m00s après activation : EXPIRÉ immédiatement
    const exact48h = evaluateTrialAccess({
      subscription: sub,
      sales: [],
      today: '2026-11-29',
      nowMs: Date.parse('2026-11-29T10:00:00Z'),
    });
    expect(exact48h.expired).toBe(true);

    // 1 seconde après 48h : EXPIRÉ
    const after48h = evaluateTrialAccess({
      subscription: sub,
      sales: [],
      today: '2026-11-29',
      nowMs: Date.parse('2026-11-29T10:00:01Z'),
    });
    expect(after48h.expired).toBe(true);
  });

  it('applique strictement 48h depuis createdAt pour un ancien essai sans heure stockée', () => {
    const createdAtMs = Date.parse('2026-12-01T15:00:00Z');
    expect(
      isSubscriptionPeriodExpired({
        planId: 'decouverte',
        startDate: '2026-12-01',
        expirationDate: '2026-12-03',
        createdAtMs,
        nowMs: Date.parse('2026-12-03T14:59:59Z'),
      }),
    ).toBe(false);

    expect(
      isSubscriptionPeriodExpired({
        planId: 'decouverte',
        startDate: '2026-12-01',
        expirationDate: '2026-12-03',
        createdAtMs,
        nowMs: Date.parse('2026-12-03T15:00:00Z'),
      }),
    ).toBe(true);

    expect(
      resolveEffectiveSubscriptionStatus({
        status: 'Actif',
        planId: 'decouverte',
        startDate: '2026-12-01',
        expirationDate: '2026-12-03',
        createdAtMs,
        nowMs: Date.parse('2026-12-04T15:00:00Z'),
      }),
    ).toBe('Expiré');
  });

  it('expire aussi les formules payantes à l heure exacte sans limiter les ventes quotidiennes tant qu elles sont actives', () => {
    const sub: SubscriptionRecord = {
      planId: 'standard',
      status: 'Actif',
      startDate: '2026-11-01T08:30:00Z',
      expirationDate: '2026-12-01T08:30:00Z',
      autoRenew: false,
    };
    const manySales = Array.from({ length: 120 }, (_, i) =>
      makeSale(`S-${i}`, '2026-11-29', 'Validée'),
    );
    const activeStatus = evaluateTrialAccess({
      subscription: sub,
      sales: manySales,
      today: '2026-11-29',
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
    });
    expect(activeStatus.isTrial).toBe(false);
    expect(activeStatus.dailySalesLimit).toBeNull();
    expect(activeStatus.salesLimitReached).toBe(false);
    expect(activeStatus.expired).toBe(false);

    const expiredPaid = evaluateTrialAccess({
      subscription: sub,
      sales: [],
      today: '2026-12-01',
      nowMs: Date.parse('2026-12-01T08:30:00Z'),
    });
    expect(expiredPaid.expired).toBe(true);
  });
});
