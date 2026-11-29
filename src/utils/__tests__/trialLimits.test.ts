import { describe, expect, it } from 'vitest';
import type { BoutikaSale, SubscriptionRecord } from '../../types/boutika';
import {
  clampTrialExpirationDate,
  countValidSalesForDate,
  evaluateTrialAccess,
  FREE_TRIAL_MAX_DAILY_SALES,
  FREE_TRIAL_MAX_DAYS,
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

describe('trialLimits (essai gratuit 2 jours max & 100 ventes max/jour)', () => {
  it('expose les constantes métier 2 jours et 100 ventes/jour', () => {
    expect(FREE_TRIAL_MAX_DAYS).toBe(2);
    expect(FREE_TRIAL_MAX_DAILY_SALES).toBe(100);
  });

  it('plafonne la date d expiration gratuite à 2 jours maximum après le début', () => {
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

  it('bloque après 2 jours ou à 100 ventes validées sur la formule gratuite', () => {
    const sub: SubscriptionRecord = {
      planId: 'decouverte',
      status: 'Actif',
      startDate: '2026-11-27',
      expirationDate: '2026-11-29',
      autoRenew: false,
    };

    const hundredSales = Array.from({ length: 100 }, (_, i) =>
      makeSale(`S-${i}`, '2026-11-29', 'Validée'),
    );
    const blockedSales = evaluateTrialAccess({
      subscription: sub,
      sales: hundredSales,
      today: '2026-11-29',
    });
    expect(blockedSales.isTrial).toBe(true);
    expect(blockedSales.expired).toBe(false);
    expect(blockedSales.salesLimitReached).toBe(true);
    expect(blockedSales.todaySalesCount).toBe(100);

    const expiredTrial = evaluateTrialAccess({
      subscription: sub,
      sales: [],
      today: '2026-11-30',
    });
    expect(expiredTrial.expired).toBe(true);
  });

  it('ne limite pas le nombre de ventes quotidiennes sur les formules payantes actives', () => {
    const sub: SubscriptionRecord = {
      planId: 'standard',
      status: 'Actif',
      startDate: '2026-11-01',
      expirationDate: '2026-12-01',
      autoRenew: false,
    };
    const manySales = Array.from({ length: 120 }, (_, i) =>
      makeSale(`S-${i}`, '2026-11-29', 'Validée'),
    );
    const status = evaluateTrialAccess({
      subscription: sub,
      sales: manySales,
      today: '2026-11-29',
    });
    expect(status.isTrial).toBe(false);
    expect(status.dailySalesLimit).toBeNull();
    expect(status.salesLimitReached).toBe(false);
    expect(status.expired).toBe(false);
  });
});
