import { describe, expect, it } from 'vitest';
import type { AdminMerchantRecord, PlatformPaymentRecord } from '../../types/boutika';
import { analyzeBoutiqueCompliance, buildPlatformComplianceSummary } from '../adminCompliance';

function makeMerchant(overrides?: Partial<AdminMerchantRecord>): AdminMerchantRecord {
  return {
    id: 'btk-1',
    boutiqueId: 'btk-1',
    boutiqueName: 'Boutique Faso',
    ownerName: 'Issa Ouedraogo',
    phone: '+226 70 11 22 33',
    city: 'Ouagadougou',
    planId: 'standard',
    status: 'Actif',
    subscriptionStartDate: '2026-11-15',
    expirationDate: '2026-12-15',
    monthlyRevenueFCFA: 250000,
    ...overrides,
  };
}

describe('adminCompliance', () => {
  it('détecte un essai Découverte expiré encore Actif et une durée > 2 jours', () => {
    const merchant = makeMerchant({
      planId: 'decouverte',
      status: 'Actif',
      subscriptionStartDate: '2026-11-20',
      expirationDate: '2026-11-28',
    });

    const violations = analyzeBoutiqueCompliance({
      merchant,
      allPayments: [],
      todayStr: '2026-12-01',
    });

    const codes = violations.map((v) => v.code);
    expect(codes).toContain('TRIAL_DURATION_ABUSE');
    expect(codes).toContain('EXPIRED_TRIAL_STILL_ACTIVE');
  });

  it('détecte annulations excessives, prix 0 F, vente à perte, remise abusive et doublon référence', () => {
    const merchant = makeMerchant({ status: 'Expiré', expirationDate: '2026-11-25' });
    const payments: PlatformPaymentRecord[] = [
      {
        id: 'TX-1',
        boutiqueId: 'btk-1',
        boutiqueName: 'Boutique Faso',
        ownerName: 'Issa',
        planName: 'Standard',
        amountFCFA: 2000,
        provider: 'Orange Money',
        reference: 'OM-DUP999',
        date: '2026-11-20',
        status: 'En attente',
      },
      {
        id: 'TX-2',
        boutiqueId: 'btk-2',
        boutiqueName: 'Autre Shop',
        ownerName: 'Salif',
        planName: 'Standard',
        amountFCFA: 2000,
        provider: 'Orange Money',
        reference: 'OM-DUP999',
        date: '2026-11-21',
        status: 'Confirmé',
      },
    ];

    const summary = buildPlatformComplianceSummary({
      merchants: [merchant],
      detailsByBoutiqueId: {
        'btk-1': {
          boutiqueId: 'btk-1',
          products: [
            {
              id: 'P1',
              boutiqueId: 'btk-1',
              name: 'Sac gratuit',
              description: '',
              imageUrl: '',
              category: 'Divers',
              costPrice: 1000,
              sellingPrice: 0,
              quantity: 5,
              alertThreshold: 2,
              createdAt: '2026-11-01',
            },
            {
              id: 'P2',
              boutiqueId: 'btk-1',
              name: 'Article à perte',
              description: '',
              imageUrl: '',
              category: 'Divers',
              costPrice: 5000,
              sellingPrice: 3500,
              quantity: 4,
              alertThreshold: 2,
              createdAt: '2026-11-01',
            },
          ],
          sales: [
            {
              id: 'S1',
              boutiqueId: 'btk-1',
              items: [],
              subtotal: 10000,
              discount: 8500,
              total: 1500,
              paymentMethod: 'Espèces',
              clientName: 'Client 1',
              status: 'Validée',
              createdAt: '2026-11-28 10:00',
            },
            {
              id: 'S2',
              boutiqueId: 'btk-1',
              items: [],
              subtotal: 5000,
              discount: 0,
              total: 5000,
              paymentMethod: 'Espèces',
              clientName: 'Client 2',
              status: 'Annulée',
              createdAt: '2026-11-24 10:00',
            },
            {
              id: 'S3',
              boutiqueId: 'btk-1',
              items: [],
              subtotal: 5000,
              discount: 0,
              total: 5000,
              paymentMethod: 'Espèces',
              clientName: 'Client 3',
              status: 'Annulée',
              createdAt: '2026-11-24 11:00',
            },
            {
              id: 'S4',
              boutiqueId: 'btk-1',
              items: [],
              subtotal: 5000,
              discount: 0,
              total: 5000,
              paymentMethod: 'Espèces',
              clientName: 'Client 4',
              status: 'Annulée',
              createdAt: '2026-11-24 12:00',
            },
          ],
          movements: [],
          orders: [],
          clients: [],
          expenses: [],
          subscriptionPayments: [],
          memories: [],
        },
      },
      payments,
      unsupportedQuestions: [],
      todayStr: '2026-12-01',
    });

    const codes = summary.violations.map((v) => v.code);
    expect(codes).toContain('ACTIVITY_AFTER_EXPIRATION');
    expect(codes).toContain('HIGH_CANCELLATION_RATE');
    expect(codes).toContain('ZERO_PRICE_PRODUCTS');
    expect(codes).toContain('BELOW_COST_PRICING');
    expect(codes).toContain('EXCESSIVE_DISCOUNTS');
    expect(codes).toContain('DUPLICATE_REF_OM-DUP999');
    expect(summary.counts.flaggedBoutiques).toBe(1);
    expect(summary.scoreByBoutiqueId['btk-1']).toBeLessThan(40);
  });
});
