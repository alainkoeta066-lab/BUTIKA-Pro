import { describe, expect, it } from 'vitest';
import type {
  AdminMerchantRecord,
  BillingSubscriptionRecord,
  MerchantBillingProfile,
  MerchantTrialRecord,
  PaymentRequestRecord,
} from '../../types/boutika';
import {
  deriveEffectiveAccessStatus,
  formatTrialRemainingFr,
  normalizeComparablePhone,
  recognizeMerchantDossier,
} from '../merchantRecognition';

const baseMerchant: MerchantBillingProfile = {
  merchantId: 'MCH-BTK-2026-000001',
  ownerUid: 'uid-1',
  phoneE164: '+22670112233',
  phoneDisplay: '+226 70 11 22 33',
  ownerName: 'Salif Ouédraogo',
  city: 'Ouagadougou',
  primaryBoutiqueId: 'btk-1',
  primaryBoutiqueName: 'Boutique Wend-Panga',
  accessStatus: 'ESSAI_EN_ATTENTE',
  hasUsedFreeTrial: false,
  duplicateFlagged: false,
  firstRegisteredAt: '2026-12-20T08:00:00Z',
  phoneChangedCount: 0,
  createdAt: '2026-12-20T08:00:00Z',
  updatedAt: '2026-12-20T08:00:00Z',
};

const baseBoutique: AdminMerchantRecord = {
  id: 'btk-1',
  boutiqueId: 'btk-1',
  merchantId: 'MCH-BTK-2026-000001',
  boutiqueName: 'Boutique Wend-Panga',
  ownerName: 'Salif Ouédraogo',
  phone: '+226 70 11 22 33',
  city: 'Ouagadougou',
  planId: 'standard',
  status: 'En attente de paiement',
  expirationDate: '2026-12-22T08:00:00Z',
  monthlyRevenueFCFA: 2000,
  productsCount: 5,
  salesCount: 2,
};

describe('merchantRecognition (Phase D)', () => {
  it('normalizes Burkina Faso phone numbers consistently', () => {
    expect(normalizeComparablePhone('70 11 22 33')).toBe('+22670112233');
    expect(normalizeComparablePhone('+226 70-11-22-33')).toBe('+22670112233');
    expect(normalizeComparablePhone('')).toBe('');
  });

  it('returns NOUVEAU COMMERÇANT when no prior dossier matches', () => {
    const res = recognizeMerchantDossier({
      candidate: {
        merchantId: 'MCH-BTK-2026-999999',
        boutiqueId: 'btk-new',
        boutiqueName: 'Épicerie Soleil',
        ownerName: 'Awa Kaboré',
        phone: '+226 65 00 11 22',
      },
      allMerchants: [baseMerchant],
      allBoutiques: [baseBoutique],
      allTrials: [],
      allSubscriptions: [],
      allPaymentRequests: [],
    });
    expect(res.label).toBe('NOUVEAU COMMERÇANT');
    expect(res.shouldAutoBlock).toBe(false);
  });

  it('returns COMMERÇANT DÉJÀ CONNU when merchant has existing payment request history', () => {
    const priorReq: PaymentRequestRecord = {
      requestId: 'PAY-BTK-2026-000009',
      merchantId: baseMerchant.merchantId,
      boutiqueId: baseBoutique.boutiqueId,
      boutiqueName: baseBoutique.boutiqueName,
      ownerUid: 'uid-1',
      merchantPhoneE164: '+22670112233',
      merchantPhoneDisplay: '+226 70 11 22 33',
      planId: 'standard',
      planName: 'Standard',
      provider: 'Orange Money',
      expectedAmountFCFA: 2000,
      declaredAmountFCFA: 2000,
      transactionReference: 'OM-009900',
      normalizedReference: 'OM-009900',
      declaredPaymentDate: '2026-12-19',
      source: 'merchant_declaration',
      status: 'EN_ATTENTE',
      idempotencyKey: 'k-prior',
      createdAt: '2026-12-19T10:00:00Z',
      updatedAt: '2026-12-19T10:00:00Z',
    };
    const res = recognizeMerchantDossier({
      candidate: {
        merchantId: baseMerchant.merchantId,
        boutiqueId: baseBoutique.boutiqueId,
        boutiqueName: baseBoutique.boutiqueName,
        ownerName: baseMerchant.ownerName,
        phone: baseMerchant.phoneE164,
      },
      allMerchants: [baseMerchant],
      allBoutiques: [baseBoutique],
      allTrials: [],
      allSubscriptions: [],
      allPaymentRequests: [priorReq],
    });
    expect(res.label).toBe('COMMERÇANT DÉJÀ CONNU');
    expect(res.shouldAutoBlock).toBe(false);
  });

  it('returns CLIENT AVEC ESSAI DÉJÀ UTILISÉ when trial already consumed', () => {
    const usedTrial: MerchantTrialRecord = {
      trialId: 'TRL-MCH-BTK-2026-000001',
      merchantId: baseMerchant.merchantId,
      boutiqueId: baseBoutique.boutiqueId,
      ownerUid: 'uid-1',
      status: 'EXPIRE',
      requestedAt: '2026-12-01T08:00:00Z',
      trialStartedAt: '2026-12-01T09:00:00Z',
      trialExpiresAt: '2026-12-03T09:00:00Z',
      updatedAt: '2026-12-03T09:00:00Z',
    };
    const res = recognizeMerchantDossier({
      candidate: {
        merchantId: 'MCH-BTK-2026-000002',
        boutiqueId: 'btk-2',
        boutiqueName: 'Autre Nom',
        ownerName: 'Salif O.',
        phone: '70112233',
      },
      allMerchants: [{ ...baseMerchant, hasUsedFreeTrial: true }],
      allBoutiques: [baseBoutique],
      allTrials: [usedTrial],
      allSubscriptions: [],
      allPaymentRequests: [],
    });
    expect(res.label).toBe('CLIENT AVEC ESSAI DÉJÀ UTILISÉ');
    expect(res.hasPreviousTrial).toBe(true);
    expect(res.shouldAutoBlock).toBe(false);
  });

  it('returns ANCIEN CLIENT AVEC ABONNEMENT EXPIRÉ for past paid customer', () => {
    const expiredPaid: BillingSubscriptionRecord = {
      subscriptionId: 'SUB-BTK-2026-000001',
      merchantId: baseMerchant.merchantId,
      boutiqueId: baseBoutique.boutiqueId,
      ownerUid: 'uid-1',
      planId: 'standard',
      planName: 'Standard',
      sourceRequestId: 'PAY-BTK-2026-000001',
      status: 'EXPIRE',
      startDate: '2026-10-01T08:00:00Z',
      expirationDate: '2026-10-31T08:00:00Z',
      activatedByUid: 'admin-1',
      createdAt: '2026-10-01T08:00:00Z',
    };
    const paidReq: PaymentRequestRecord = {
      requestId: 'PAY-BTK-2026-000001',
      merchantId: baseMerchant.merchantId,
      boutiqueId: baseBoutique.boutiqueId,
      boutiqueName: baseBoutique.boutiqueName,
      ownerUid: 'uid-1',
      merchantPhoneE164: '+22670112233',
      merchantPhoneDisplay: '+226 70 11 22 33',
      planId: 'standard',
      planName: 'Standard',
      provider: 'Orange Money',
      expectedAmountFCFA: 2000,
      declaredAmountFCFA: 2000,
      validatedAmountFCFA: 2000,
      transactionReference: 'OM-123456',
      normalizedReference: 'OM-123456',
      declaredPaymentDate: '2026-10-01',
      source: 'merchant_declaration',
      status: 'CONFIRME',
      idempotencyKey: 'k1',
      createdAt: '2026-10-01T07:55:00Z',
      updatedAt: '2026-10-01T08:00:00Z',
    };
    const res = recognizeMerchantDossier({
      candidate: {
        merchantId: baseMerchant.merchantId,
        boutiqueId: baseBoutique.boutiqueId,
        boutiqueName: baseBoutique.boutiqueName,
        ownerName: baseMerchant.ownerName,
        phone: baseMerchant.phoneE164,
      },
      allMerchants: [baseMerchant],
      allBoutiques: [baseBoutique],
      allTrials: [],
      allSubscriptions: [expiredPaid],
      allPaymentRequests: [paidReq],
    });
    expect(res.label).toBe('ANCIEN CLIENT AVEC ABONNEMENT EXPIRÉ');
    expect(res.hasExpiredPaidSubscription).toBe(true);
    expect(res.confirmedPaymentsCount).toBe(1);
    expect(res.shouldAutoBlock).toBe(false);
  });

  it('returns DOSSIER À VÉRIFIER without auto-blocking on duplicate flag or similar name', () => {
    const res = recognizeMerchantDossier({
      candidate: {
        merchantId: 'MCH-BTK-2026-000088',
        boutiqueId: 'btk-88',
        boutiqueName: 'Boutique Wend-Panga',
        ownerName: 'Autre Personne',
        phone: '+226 60 99 88 77',
      },
      allMerchants: [{ ...baseMerchant, duplicateFlagged: false }],
      allBoutiques: [baseBoutique],
      allTrials: [],
      allSubscriptions: [],
      allPaymentRequests: [],
    });
    expect(res.label).toBe('DOSSIER À VÉRIFIER');
    expect(res.shouldAutoBlock).toBe(false);
  });

  it('formats 48h remaining time and derives expiration from authoritative server clock', () => {
    const startMs = Date.UTC(2026, 11, 20, 10, 0, 0);
    const expIso = new Date(startMs + 48 * 3_600_000).toISOString();

    expect(formatTrialRemainingFr(expIso, startMs + 3_600_000).expired).toBe(false);
    expect(formatTrialRemainingFr(expIso, startMs + 3_600_000).label).toContain('47 h');
    expect(formatTrialRemainingFr(expIso, startMs + 48 * 3_600_000).expired).toBe(true);

    expect(
      deriveEffectiveAccessStatus({
        storedStatus: 'ESSAI_ACTIF',
        trialExpiresAt: expIso,
        serverNowMs: startMs + 3_600_000,
      }).effectiveStatus,
    ).toBe('ESSAI_ACTIF');

    expect(
      deriveEffectiveAccessStatus({
        storedStatus: 'ESSAI_ACTIF',
        trialExpiresAt: expIso,
        serverNowMs: startMs + 48 * 3_600_000 + 1000,
      }),
    ).toEqual({ effectiveStatus: 'ESSAI_EXPIRE', isExpiredByServerClock: true });

    expect(
      deriveEffectiveAccessStatus({
        storedStatus: 'ABONNEMENT_ACTIF',
        subscriptionExpirationDate: '2026-10-31T23:59:59Z',
        serverNowMs: Date.UTC(2026, 11, 1, 0, 0, 0),
      }),
    ).toEqual({ effectiveStatus: 'ABONNEMENT_EXPIRE', isExpiredByServerClock: true });
  });
});
