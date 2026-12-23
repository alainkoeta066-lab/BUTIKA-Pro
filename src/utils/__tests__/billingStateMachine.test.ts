import { describe, expect, it } from 'vitest';
import {
  ALL_MERCHANT_ACCESS_STATUSES,
  BILLING_TRIAL_DURATION_MS,
  MERCHANT_ID_REGEX,
  PAYMENT_REQUEST_ID_REGEX,
  SUBSCRIPTION_HISTORY_ID_REGEX,
  TRANSACTION_ID_REGEX,
  areBothOperatorsConfigured,
  assertValidAccessTransition,
  buildPaymentIdempotencyKey,
  buildPaymentReferenceKey,
  canMerchantRequestFreeTrial,
  canMerchantSubmitPaymentRequest,
  canTransitionAccessStatus,
  canTransitionPaymentRequest,
  computeServerTrialWindow,
  createEmptyPaymentSettings,
  extractPublicPaymentConfig,
  generateMerchantId,
  generatePaymentRequestId,
  generatePaymentTransactionId,
  generateSubscriptionHistoryId,
  generateTrialId,
  isAccessStatusOperational,
  isTerminalPaymentRequestStatus,
  isTrialWindowExpired,
  isValidTransactionReference,
  mapAccessStatusToLegacy,
  mapLegacyToAccessStatus,
  normalizeTransactionReference,
  validateBfMobileMoneyNumber,
} from '../billingStateMachine';

describe('billingStateMachine', () => {
  it('defines exactly the 10 official merchant access statuses', () => {
    expect(ALL_MERCHANT_ACCESS_STATUSES).toHaveLength(10);
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('INSCRIPTION_EN_ATTENTE');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('ESSAI_EN_ATTENTE');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('ESSAI_ACTIF');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('ESSAI_EXPIRE');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('ABONNEMENT_EN_ATTENTE');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('PAIEMENT_EN_VERIFICATION');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('ABONNEMENT_ACTIF');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('ABONNEMENT_EXPIRE');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('COMPTE_SUSPENDU');
    expect(ALL_MERCHANT_ACCESS_STATUSES).toContain('COMPTE_REFUSE');
  });

  it('enforces valid access status transitions and blocks direct reactivation bypasses', () => {
    expect(canTransitionAccessStatus('INSCRIPTION_EN_ATTENTE', 'ESSAI_EN_ATTENTE')).toBe(true);
    expect(canTransitionAccessStatus('ESSAI_EN_ATTENTE', 'ESSAI_ACTIF')).toBe(true);
    expect(canTransitionAccessStatus('ESSAI_EXPIRE', 'ESSAI_ACTIF')).toBe(false);
    expect(canTransitionAccessStatus('ABONNEMENT_EXPIRE', 'ESSAI_ACTIF')).toBe(false);
    expect(canTransitionAccessStatus('COMPTE_REFUSE', 'ABONNEMENT_ACTIF')).toBe(false);
    expect(canTransitionAccessStatus('ESSAI_ACTIF', 'ESSAI_ACTIF')).toBe(false);
    expect(() => assertValidAccessTransition('ESSAI_EXPIRE', 'ESSAI_ACTIF')).toThrow();
  });

  it('locks terminal payment request statuses against double validation', () => {
    expect(canTransitionPaymentRequest('EN_ATTENTE', 'EN_VERIFICATION')).toBe(true);
    expect(canTransitionPaymentRequest('EN_ATTENTE', 'CONFIRME')).toBe(true);
    expect(canTransitionPaymentRequest('EN_ATTENTE', 'REFUSE')).toBe(true);
    expect(canTransitionPaymentRequest('EN_VERIFICATION', 'CONFIRME')).toBe(true);
    expect(canTransitionPaymentRequest('CONFIRME', 'CONFIRME')).toBe(false);
    expect(canTransitionPaymentRequest('CONFIRME', 'REFUSE')).toBe(false);
    expect(canTransitionPaymentRequest('REFUSE', 'CONFIRME')).toBe(false);
    expect(isTerminalPaymentRequestStatus('CONFIRME')).toBe(true);
    expect(isTerminalPaymentRequestStatus('REFUSE')).toBe(true);
    expect(isTerminalPaymentRequestStatus('EN_ATTENTE')).toBe(false);
  });

  it('distinguishes operational vs blocked access statuses and prevents duplicate trials', () => {
    expect(isAccessStatusOperational('ESSAI_ACTIF')).toBe(true);
    expect(isAccessStatusOperational('ABONNEMENT_ACTIF')).toBe(true);
    expect(isAccessStatusOperational('INSCRIPTION_EN_ATTENTE')).toBe(false);
    expect(isAccessStatusOperational('ESSAI_EXPIRE')).toBe(false);
    expect(canMerchantSubmitPaymentRequest('ESSAI_EXPIRE')).toBe(true);
    expect(canMerchantSubmitPaymentRequest('COMPTE_REFUSE')).toBe(false);

    expect(
      canMerchantRequestFreeTrial({
        hasUsedFreeTrial: false,
        accessStatus: 'INSCRIPTION_EN_ATTENTE',
      }),
    ).toBe(true);
    expect(
      canMerchantRequestFreeTrial({
        hasUsedFreeTrial: true,
        accessStatus: 'ESSAI_EN_ATTENTE',
      }),
    ).toBe(false);
    expect(
      canMerchantRequestFreeTrial({
        hasUsedFreeTrial: false,
        accessStatus: 'ESSAI_EXPIRE',
      }),
    ).toBe(false);
  });

  it('generates schema-compliant unique IDs and deterministic 1:1 trial IDs', () => {
    const merchantId = generateMerchantId(2026, 42);
    expect(merchantId).toBe('MCH-BTK-2026-000042');
    expect(MERCHANT_ID_REGEX.test(merchantId)).toBe(true);
    expect(MERCHANT_ID_REGEX.test(generateMerchantId(2026))).toBe(true);

    const payId = generatePaymentRequestId(2026, 125);
    expect(payId).toBe('PAY-BTK-2026-000125');
    expect(PAYMENT_REQUEST_ID_REGEX.test(payId)).toBe(true);
    expect(PAYMENT_REQUEST_ID_REGEX.test(generatePaymentRequestId(2026))).toBe(true);

    expect(TRANSACTION_ID_REGEX.test(generatePaymentTransactionId(2026))).toBe(true);
    expect(SUBSCRIPTION_HISTORY_ID_REGEX.test(generateSubscriptionHistoryId(2026))).toBe(true);
    expect(generateTrialId(merchantId)).toBe('TRL-MCH-BTK-2026-000042');
  });

  it('validates Burkina Faso Mobile Money numbers without fake defaults', () => {
    const empty = createEmptyPaymentSettings();
    expect(empty.orangeMoney.number).toBe('');
    expect(empty.moovMoney.number).toBe('');
    expect(empty.paymentSystemEnabled).toBe(false);

    expect(validateBfMobileMoneyNumber('').ok).toBe(false);
    expect(validateBfMobileMoneyNumber('00000000').ok).toBe(false);
    expect(validateBfMobileMoneyNumber('701234').ok).toBe(false);
    expect(validateBfMobileMoneyNumber('70AB1234').ok).toBe(false);

    const valid = validateBfMobileMoneyNumber('70 12 34 56');
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.e164).toBe('+22670123456');
      expect(valid.nationalDigits).toBe('70123456');
    }
  });

  it('blocks payment system activation until both operators are configured', () => {
    const onlyOrange = createEmptyPaymentSettings();
    onlyOrange.orangeMoney = { number: '70123456', beneficiaryName: 'Test OM', active: true };
    onlyOrange.paymentSystemEnabled = true;

    const checkOne = areBothOperatorsConfigured(onlyOrange);
    expect(checkOne.ready).toBe(false);
    expect(checkOne.missingOperators).toEqual(['Moov Money']);
    expect(extractPublicPaymentConfig(onlyOrange).paymentSystemActive).toBe(false);
    expect(extractPublicPaymentConfig(onlyOrange).orangeMoney.active).toBe(false);

    const both = {
      ...onlyOrange,
      moovMoney: { number: '60123456', beneficiaryName: 'Test Moov', active: true },
    };
    const checkBoth = areBothOperatorsConfigured(both);
    expect(checkBoth.ready).toBe(true);
    expect(checkBoth.missingOperators).toEqual([]);
    const pub = extractPublicPaymentConfig(both);
    expect(pub.paymentSystemActive).toBe(true);
    expect(pub.orangeMoney.number).toBe('+226 70 12 34 56');
    expect(pub.moovMoney.number).toBe('+226 60 12 34 56');
  });

  it('normalizes transaction references and builds idempotency keys', () => {
    const norm = normalizeTransactionReference('  om 261222-9981  ');
    expect(norm).toBe('OM261222-9981');
    expect(isValidTransactionReference(norm)).toBe(true);
    expect(isValidTransactionReference('AB')).toBe(false);

    expect(buildPaymentReferenceKey('Orange Money', norm)).toBe('orange_money__OM261222-9981');
    const idem = buildPaymentIdempotencyKey({
      merchantId: 'MCH-BTK-2026-000001',
      boutiqueId: 'BTQ-1',
      provider: 'Moov Money',
      normalizedRef: 'MM-445566',
    });
    expect(idem).toContain('MCH-BTK-2026-000001__BTQ-1__moov_money__MM-445566');
  });

  it('calculates exact 48-hour trial window from server epoch ms', () => {
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const window = computeServerTrialWindow(now);
    expect(window.trialStartedAt).toBe('2026-12-22T10:00:00Z');
    expect(window.trialExpiresAt).toBe('2026-12-24T10:00:00Z');
    expect(Date.parse(window.trialExpiresAt) - Date.parse(window.trialStartedAt)).toBe(
      BILLING_TRIAL_DURATION_MS,
    );
    expect(isTrialWindowExpired(window.trialExpiresAt, now + BILLING_TRIAL_DURATION_MS - 1)).toBe(
      false,
    );
    expect(isTrialWindowExpired(window.trialExpiresAt, now + BILLING_TRIAL_DURATION_MS)).toBe(
      true,
    );
  });

  it('maps cleanly between legacy SubscriptionStatus and the 10 new statuses', () => {
    expect(mapLegacyToAccessStatus('Actif', 'decouverte')).toBe('ESSAI_ACTIF');
    expect(mapLegacyToAccessStatus('Actif', 'standard')).toBe('ABONNEMENT_ACTIF');
    expect(mapLegacyToAccessStatus('Expiré', 'decouverte')).toBe('ESSAI_EXPIRE');
    expect(mapAccessStatusToLegacy('ESSAI_ACTIF')).toBe('Actif');
    expect(mapAccessStatusToLegacy('PAIEMENT_EN_VERIFICATION')).toBe('En attente de paiement');
    expect(mapAccessStatusToLegacy('COMPTE_REFUSE')).toBe('Annulé');
  });

  it('keeps firestore.rules hardened against merchant self-activation and double validation', async () => {
    const fs = await import('node:fs');
    const rules = fs.readFileSync('firestore.rules', 'utf8');
    // Boutique creation must never allow non-admin self-activation
    expect(rules).toContain("'INSCRIPTION_EN_ATTENTE'");
    expect(rules).toContain("'ESSAI_EN_ATTENTE'");
    // Payment transactions & reference locks are immutable
    expect(rules).toContain('match /paymentTransactions/{txId}');
    expect(rules).toContain('match /paymentReferenceLocks/{refKey}');
    expect(rules).toContain('allow update, delete: if false;');
    // 48h trial ceiling enforced in rules
    expect(rules).toContain('duration.value(48');
  });
});
