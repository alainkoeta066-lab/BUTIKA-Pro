import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { INITIAL_PLANS } from '../../data/boutikaSeed';
import type { AdminMerchantRecord, PlatformPaymentRecord } from '../../types/boutika';
import {
  computeAdminOverviewMetrics,
  filterAdminMerchants,
  filterPlatformPayments,
  isRealConfirmedPayment,
  summarizePlatformPayments,
} from '../adminConsoleMetrics';

const SAMPLE_MERCHANTS: AdminMerchantRecord[] = [
  {
    id: 'm1',
    boutiqueId: 'BTQ-BF-0001',
    boutiqueName: 'Atelier Faso',
    ownerName: 'Issa Kaboré',
    ownerEmail: 'issa@example.com',
    ownerUid: 'uid-issa-1',
    phone: '+226 70 11 22 33',
    city: 'Ouagadougou',
    planId: 'premium',
    status: 'Actif',
    subscriptionStartDate: '2026-11-01',
    expirationDate: '2026-12-01',
    monthlyRevenueFCFA: 450000,
    productsCount: 42,
    salesCount: 89,
  },
  {
    id: 'm2',
    boutiqueId: 'BTQ-BF-0002',
    boutiqueName: 'Bobo Textiles',
    ownerName: 'Mariam Traoré',
    ownerEmail: 'mariam@example.com',
    ownerUid: 'uid-mariam-2',
    phone: '+226 76 44 55 66',
    city: 'Bobo-Dioulasso',
    planId: 'standard',
    status: 'Suspendu',
    subscriptionStartDate: '2026-10-01',
    expirationDate: '2026-11-01',
    monthlyRevenueFCFA: 210000,
    productsCount: 18,
    salesCount: 30,
  },
  {
    id: 'm3',
    boutiqueId: 'BTQ-BF-0003',
    boutiqueName: 'Koudougou Tech',
    ownerName: 'Salif Sawadogo',
    ownerEmail: 'salif@example.com',
    ownerUid: 'uid-salif-3',
    phone: '+226 71 99 88 77',
    city: 'Koudougou',
    planId: 'standard',
    status: 'Actif',
    subscriptionStartDate: '2026-11-10',
    expirationDate: '2026-12-10',
    monthlyRevenueFCFA: 120000,
    productsCount: 15,
    salesCount: 25,
  },
  {
    id: 'm4',
    boutiqueId: 'BTQ-BF-0004',
    boutiqueName: 'Essai Banfora',
    ownerName: 'Awa Diallo',
    phone: '+226 72 00 11 22',
    city: 'Banfora',
    planId: 'decouverte',
    status: 'Expiré',
    expirationDate: '2026-11-05',
    monthlyRevenueFCFA: 35000,
    productsCount: 5,
    salesCount: 4,
  },
];

const SAMPLE_PAYMENTS: PlatformPaymentRecord[] = [
  {
    id: 'tx1',
    boutiqueId: 'BTQ-BF-0001',
    boutiqueName: 'Atelier Faso',
    ownerName: 'Issa Kaboré',
    planId: 'premium',
    planName: 'Formule Premium',
    amountFCFA: 5000,
    provider: 'Orange Money',
    reference: 'OM-2026-1001',
    date: '2026-11-01',
    status: 'Confirmé',
  },
  {
    id: 'tx2',
    boutiqueId: 'BTQ-BF-0003',
    boutiqueName: 'Koudougou Tech',
    ownerName: 'Salif Sawadogo',
    planId: 'standard',
    planName: 'Formule Standard',
    amountFCFA: 2000,
    provider: 'Moov Money',
    reference: 'MM-2026-1002',
    date: '2026-11-10',
    status: 'Confirmé',
  },
  {
    id: 'tx3',
    boutiqueId: 'BTQ-BF-0002',
    boutiqueName: 'Bobo Textiles',
    ownerName: 'Mariam Traoré',
    planId: 'business',
    planName: 'Formule Business',
    amountFCFA: 10000,
    provider: 'Agrégateur UEMOA',
    reference: 'UE-2026-1003',
    date: '2026-11-12',
    status: 'En attente',
  },
  {
    id: 'tx4',
    boutiqueId: 'BTQ-BF-0002',
    boutiqueName: 'Bobo Textiles',
    ownerName: 'Mariam Traoré',
    planId: 'standard',
    planName: 'Formule Standard',
    amountFCFA: 2000,
    provider: 'Orange Money',
    reference: 'OM-2026-BAD',
    date: '2026-11-05',
    status: 'Refusé',
  },
  {
    id: 'tx5',
    boutiqueId: 'BTQ-BF-9999',
    boutiqueName: 'Boutique Archive',
    ownerName: 'Archive',
    planId: 'premium',
    planName: 'Formule Premium',
    amountFCFA: 5000,
    provider: 'Orange Money',
    reference: 'ARC-999',
    date: '2026-11-02',
    status: 'Confirmé (Démo)',
  },
];

describe('AdminConsoleMetrics — calculs déterministes & exclusions strictes', () => {
  it('calcule les indicateurs généraux et exclut les paiements en attente, refusés et démo du revenu réel', () => {
    const testPlans = [
      ...INITIAL_PLANS,
      { ...INITIAL_PLANS[1], id: 'standard', name: 'Standard', priceFCFA: 2500, durationDays: 30 },
      { ...INITIAL_PLANS[1], id: 'premium', name: 'Premium', priceFCFA: 5000, durationDays: 60 },
      { ...INITIAL_PLANS[1], id: 'business', name: 'Business', priceFCFA: 10000, durationDays: 150 },
    ];
    const metrics = computeAdminOverviewMetrics({
      merchants: SAMPLE_MERCHANTS,
      payments: SAMPLE_PAYMENTS,
      plans: testPlans,
    });

    expect(metrics.totalBoutiques).toBe(4);
    expect(metrics.activeBoutiques).toBe(2);
    expect(metrics.suspendedBoutiques).toBe(1);
    expect(metrics.expiredBoutiques).toBe(1);
    expect(metrics.activeSubscriptionsCount).toBe(2);

    // Seuls tx1 (5000) + tx2 (2000) ont le statut 'Confirmé'
    expect(metrics.confirmedPlatformRevenueFCFA).toBe(7000);
    expect(metrics.confirmedPaymentsCount).toBe(2);
    expect(metrics.pendingPaymentsCount).toBe(1);
    expect(metrics.pendingPaymentsRevenueFCFA).toBe(10000);
    expect(metrics.refusedOrSuspendedPaymentsCount).toBe(1);
    expect(metrics.archivedExcludedPaymentsCount).toBe(1);
    expect(metrics.declaredMonthlyMerchantSalesFCFA).toBe(570000);

    const standardDist = metrics.planDistribution.find((d) => d.planId === 'standard');
    expect(standardDist?.totalShops).toBe(2);
    expect(standardDist?.activeShops).toBe(1);
    expect(standardDist?.sharePct).toBe(50);
    expect(standardDist?.confirmedRevenueFCFA).toBe(2000);

    const premiumDist = metrics.planDistribution.find((d) => d.planId === 'premium');
    expect(premiumDist?.totalShops).toBe(1);
    expect(premiumDist?.confirmedRevenueFCFA).toBe(5000);
  });

  it('retourne des totaux nuls propres sur un état vide sans données fictives', () => {
    const metrics = computeAdminOverviewMetrics({
      merchants: [],
      payments: [],
      plans: INITIAL_PLANS,
    });

    expect(metrics.totalBoutiques).toBe(0);
    expect(metrics.activeBoutiques).toBe(0);
    expect(metrics.confirmedPlatformRevenueFCFA).toBe(0);
    expect(metrics.pendingPaymentsRevenueFCFA).toBe(0);
    expect(metrics.planDistribution.every((d) => d.totalShops === 0 && d.sharePct === 0)).toBe(true);
  });

  it('isRealConfirmedPayment accepte uniquement status === "Confirmé"', () => {
    expect(isRealConfirmedPayment(SAMPLE_PAYMENTS[0])).toBe(true);
    expect(isRealConfirmedPayment(SAMPLE_PAYMENTS[2])).toBe(false);
    expect(isRealConfirmedPayment(SAMPLE_PAYMENTS[3])).toBe(false);
    expect(isRealConfirmedPayment(SAMPLE_PAYMENTS[4])).toBe(false);
  });

  it('filtre correctement les boutiques par recherche, statut et formule', () => {
    const byPlan = filterAdminMerchants({
      merchants: SAMPLE_MERCHANTS,
      searchTerm: '',
      statusFilter: 'ALL',
      planFilter: 'standard',
    });
    expect(byPlan.map((m) => m.boutiqueId)).toEqual(['BTQ-BF-0002', 'BTQ-BF-0003']);

    const byPlanAndStatus = filterAdminMerchants({
      merchants: SAMPLE_MERCHANTS,
      searchTerm: 'bobo',
      statusFilter: 'Suspendu',
      planFilter: 'standard',
    });
    expect(byPlanAndStatus.map((m) => m.boutiqueId)).toEqual(['BTQ-BF-0002']);
  });

  it('filtre et résume l historique des paiements par référence, statut et opérateur', () => {
    const omOnly = filterPlatformPayments({
      payments: SAMPLE_PAYMENTS,
      searchTerm: '',
      statusFilter: 'ALL',
      providerFilter: 'Orange Money',
    });
    expect(omOnly.map((t) => t.id)).toEqual(['tx1', 'tx4', 'tx5']);

    const summary = summarizePlatformPayments(omOnly);
    expect(summary.confirmedCount).toBe(1);
    expect(summary.confirmedRevenueFCFA).toBe(5000);
    expect(summary.refusedCount).toBe(1);
    expect(summary.archivedExcludedCount).toBe(1);

    const searchByRef = filterPlatformPayments({
      payments: SAMPLE_PAYMENTS,
      searchTerm: 'UE-2026-1003',
      statusFilter: 'En attente',
      providerFilter: 'Agrégateur UEMOA',
    });
    expect(searchByRef).toHaveLength(1);
    expect(searchByRef[0].id).toBe('tx3');
  });
});

describe('AdminConsole UI invariants — bouclier unique et fonctionnalités restaurées', () => {
  const rootDir = path.resolve(__dirname, '../../..');

  it('conserve le bouclier en haut à gauche dans PublicLanding sans aucun doublon dans les paramètres', () => {
    const landing = fs.readFileSync(
      path.join(rootDir, 'src/components/boutika/PublicLanding.tsx'),
      'utf8',
    );
    expect(landing).toContain('onSecurityBadgeClick');
    expect(landing).toContain('<ShieldCheck className="w-4 h-4 pointer-events-none" />');
    expect(landing).toContain('text-[#218653]');

    const settingsSubView = fs.readFileSync(
      path.join(rootDir, 'src/components/boutika/ReportsSettingsSubViews.tsx'),
      'utf8',
    );
    expect(settingsSubView).not.toContain('settings-owner-admin-entry');
    expect(settingsSubView).not.toContain('Ouvrir la Console Admin');
  });

  it('contient toutes les sections restaurées dans AdminConsoleView sans aucune fuite PII', () => {
    const adminView = fs.readFileSync(
      path.join(rootDir, 'src/components/boutika/AdminConsoleView.tsx'),
      'utf8',
    );
    expect(adminView).toContain('Revenus plateforme confirmés');
    expect(adminView).toContain('Répartition des formules');
    expect(adminView).toContain('retentionMonths');
    expect(adminView).toContain('maxSimultaneousSessions');
    expect(adminView).toContain('updatePlanFeatureAt');
    expect(adminView).toContain('addPlanFeature');
    expect(adminView).toContain('paymentConfirmTarget');
    expect(adminView).toContain('configConfirmKind');
    expect(adminView).toContain('planFilter');

    expect(adminView).not.toContain('orders_clients');
    expect(adminView).not.toContain('detail.clients');
    expect(adminView).not.toContain('detail.orders');
  });
});
