import type {
  MerchantAccessStatus,
  MobileMoneyOperatorConfig,
  MobileMoneyOperatorLabel,
  PaymentRequestStatus,
  PaymentSettingsRecord,
  PlanId,
  PublicPaymentConfig,
  SubscriptionStatus,
} from '../types/boutika.ts';
import { normalizePhoneWithCountry } from './phoneCountry.ts';

export const BILLING_TRIAL_DURATION_HOURS = 48;
export const BILLING_TRIAL_DURATION_MS = BILLING_TRIAL_DURATION_HOURS * 60 * 60 * 1000;

export const MERCHANT_ID_REGEX = /^MCH-BTK-\d{4}-[A-Z0-9]{6}$/;
export const PAYMENT_REQUEST_ID_REGEX = /^PAY-BTK-\d{4}-[A-Z0-9]{6}$/;
export const TRANSACTION_ID_REGEX = /^TXN-BTK-\d{4}-[A-Z0-9]{6}$/;
export const SUBSCRIPTION_HISTORY_ID_REGEX = /^SUB-BTK-\d{4}-[A-Z0-9]{6}$/;
export const BF_E164_REGEX = /^\+226\d{8}$/;
export const SAFE_TRANSACTION_REF_REGEX = /^[A-Z0-9][A-Z0-9._\-\/]{3,63}$/;

export const ALL_MERCHANT_ACCESS_STATUSES: readonly MerchantAccessStatus[] = [
  'INSCRIPTION_EN_ATTENTE',
  'ESSAI_EN_ATTENTE',
  'ESSAI_ACTIF',
  'ESSAI_EXPIRE',
  'ABONNEMENT_EN_ATTENTE',
  'PAIEMENT_EN_VERIFICATION',
  'ABONNEMENT_ACTIF',
  'ABONNEMENT_EXPIRE',
  'COMPTE_SUSPENDU',
  'COMPTE_REFUSE',
] as const;

export const ALLOWED_ACCESS_TRANSITIONS: Record<
  MerchantAccessStatus,
  readonly MerchantAccessStatus[]
> = {
  INSCRIPTION_EN_ATTENTE: [
    'ESSAI_EN_ATTENTE',
    'ESSAI_ACTIF',
    'ABONNEMENT_EN_ATTENTE',
    'COMPTE_REFUSE',
    'COMPTE_SUSPENDU',
  ],
  ESSAI_EN_ATTENTE: [
    'ESSAI_ACTIF',
    'ABONNEMENT_EN_ATTENTE',
    'COMPTE_REFUSE',
    'COMPTE_SUSPENDU',
  ],
  ESSAI_ACTIF: [
    'ESSAI_EXPIRE',
    'ABONNEMENT_EN_ATTENTE',
    'PAIEMENT_EN_VERIFICATION',
    'ABONNEMENT_ACTIF',
    'COMPTE_SUSPENDU',
  ],
  ESSAI_EXPIRE: [
    'ABONNEMENT_EN_ATTENTE',
    'PAIEMENT_EN_VERIFICATION',
    'ABONNEMENT_ACTIF',
    'COMPTE_SUSPENDU',
    'COMPTE_REFUSE',
  ],
  ABONNEMENT_EN_ATTENTE: [
    'PAIEMENT_EN_VERIFICATION',
    'ABONNEMENT_ACTIF',
    'ESSAI_EXPIRE',
    'ABONNEMENT_EXPIRE',
    'COMPTE_SUSPENDU',
    'COMPTE_REFUSE',
  ],
  PAIEMENT_EN_VERIFICATION: [
    'ABONNEMENT_ACTIF',
    'ABONNEMENT_EN_ATTENTE',
    'ESSAI_EXPIRE',
    'ABONNEMENT_EXPIRE',
    'COMPTE_SUSPENDU',
  ],
  ABONNEMENT_ACTIF: [
    'ABONNEMENT_EXPIRE',
    'ABONNEMENT_EN_ATTENTE',
    'PAIEMENT_EN_VERIFICATION',
    'COMPTE_SUSPENDU',
  ],
  ABONNEMENT_EXPIRE: [
    'ABONNEMENT_EN_ATTENTE',
    'PAIEMENT_EN_VERIFICATION',
    'ABONNEMENT_ACTIF',
    'COMPTE_SUSPENDU',
    'COMPTE_REFUSE',
  ],
  COMPTE_SUSPENDU: [
    'ESSAI_EN_ATTENTE',
    'ABONNEMENT_EN_ATTENTE',
    'ABONNEMENT_ACTIF',
    'ABONNEMENT_EXPIRE',
    'ESSAI_EXPIRE',
    'COMPTE_REFUSE',
  ],
  COMPTE_REFUSE: [
    'INSCRIPTION_EN_ATTENTE',
    'ESSAI_EN_ATTENTE',
    'ABONNEMENT_EN_ATTENTE',
  ],
};

export const PAYMENT_REQUEST_TRANSITIONS: Record<
  PaymentRequestStatus,
  readonly PaymentRequestStatus[]
> = {
  EN_ATTENTE: ['EN_VERIFICATION', 'CONFIRME', 'REFUSE'],
  EN_VERIFICATION: ['CONFIRME', 'REFUSE'],
  CONFIRME: [],
  REFUSE: [],
};

export function canTransitionAccessStatus(
  from: MerchantAccessStatus,
  to: MerchantAccessStatus,
): boolean {
  if (from === to) return false;
  return ALLOWED_ACCESS_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidAccessTransition(
  from: MerchantAccessStatus,
  to: MerchantAccessStatus,
): void {
  if (!canTransitionAccessStatus(from, to)) {
    throw new Error(`Transition de statut non autorisée : ${from} → ${to}.`);
  }
}

export function canTransitionPaymentRequest(
  from: PaymentRequestStatus,
  to: PaymentRequestStatus,
): boolean {
  if (from === to) return false;
  return PAYMENT_REQUEST_TRANSITIONS[from]?.includes(to) ?? false;
}

export function isTerminalPaymentRequestStatus(status: PaymentRequestStatus): boolean {
  return status === 'CONFIRME' || status === 'REFUSE';
}

export function isAccessStatusOperational(status: MerchantAccessStatus): boolean {
  return status === 'ESSAI_ACTIF' || status === 'ABONNEMENT_ACTIF';
}

export function canMerchantSubmitPaymentRequest(status: MerchantAccessStatus): boolean {
  return status !== 'COMPTE_REFUSE';
}

export function canMerchantRequestFreeTrial(params: {
  hasUsedFreeTrial: boolean;
  accessStatus: MerchantAccessStatus;
}): boolean {
  if (params.hasUsedFreeTrial) return false;
  return (
    params.accessStatus === 'INSCRIPTION_EN_ATTENTE' ||
    params.accessStatus === 'ESSAI_EN_ATTENTE'
  );
}

const ACCESS_STATUS_LABELS: Record<MerchantAccessStatus, string> = {
  INSCRIPTION_EN_ATTENTE: 'En attente d’autorisation administrateur',
  ESSAI_EN_ATTENTE: 'Essai gratuit en attente d’autorisation',
  ESSAI_ACTIF: 'Essai gratuit actif (48h)',
  ESSAI_EXPIRE: 'Essai expiré',
  ABONNEMENT_EN_ATTENTE: 'Abonnement en attente de paiement',
  PAIEMENT_EN_VERIFICATION: 'Paiement en cours de vérification',
  ABONNEMENT_ACTIF: 'Abonnement actif',
  ABONNEMENT_EXPIRE: 'Abonnement expiré',
  COMPTE_SUSPENDU: 'Compte suspendu',
  COMPTE_REFUSE: 'Compte refusé',
};

export function formatAccessStatusLabel(status: MerchantAccessStatus): string {
  return ACCESS_STATUS_LABELS[status] ?? status;
}

export function mapLegacyToAccessStatus(
  status: SubscriptionStatus,
  planId: PlanId,
): MerchantAccessStatus {
  const isTrial = planId === 'decouverte';
  if (status === 'Actif') return isTrial ? 'ESSAI_ACTIF' : 'ABONNEMENT_ACTIF';
  if (status === 'Expiré') return isTrial ? 'ESSAI_EXPIRE' : 'ABONNEMENT_EXPIRE';
  if (status === 'Suspendu') return 'COMPTE_SUSPENDU';
  if (status === 'Annulé') return 'COMPTE_REFUSE';
  return isTrial ? 'ESSAI_EN_ATTENTE' : 'ABONNEMENT_EN_ATTENTE';
}

export function mapAccessStatusToLegacy(status: MerchantAccessStatus): SubscriptionStatus {
  switch (status) {
    case 'ESSAI_ACTIF':
    case 'ABONNEMENT_ACTIF':
      return 'Actif';
    case 'ESSAI_EXPIRE':
    case 'ABONNEMENT_EXPIRE':
      return 'Expiré';
    case 'COMPTE_SUSPENDU':
      return 'Suspendu';
    case 'COMPTE_REFUSE':
      return 'Annulé';
    default:
      return 'En attente de paiement';
  }
}

const ID_ALPHABET = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function randomToken(length: number): string {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return out;
}

function formatNumericSeq(seq: number): string {
  const safe = Math.max(0, Math.floor(seq)) % 1_000_000;
  return String(safe).padStart(6, '0');
}

function resolveYear(year?: number): number {
  return typeof year === 'number' && Number.isInteger(year) && year >= 2024 && year <= 2100
    ? year
    : new Date().getUTCFullYear();
}

export function generateMerchantId(year?: number, sequence?: number): string {
  const suffix = typeof sequence === 'number' ? formatNumericSeq(sequence) : randomToken(6);
  return `MCH-BTK-${resolveYear(year)}-${suffix}`;
}

export function generatePaymentRequestId(year?: number, sequence?: number): string {
  const suffix = typeof sequence === 'number' ? formatNumericSeq(sequence) : randomToken(6);
  return `PAY-BTK-${resolveYear(year)}-${suffix}`;
}

export function generatePaymentTransactionId(year?: number, sequence?: number): string {
  const suffix = typeof sequence === 'number' ? formatNumericSeq(sequence) : randomToken(6);
  return `TXN-BTK-${resolveYear(year)}-${suffix}`;
}

export function generateSubscriptionHistoryId(year?: number, sequence?: number): string {
  const suffix = typeof sequence === 'number' ? formatNumericSeq(sequence) : randomToken(6);
  return `SUB-BTK-${resolveYear(year)}-${suffix}`;
}

/**
 * Deterministic 1:1 trial document ID per permanent merchant ID.
 * Structurally prevents a merchant from creating multiple free trials.
 */
export function generateTrialId(merchantId: string): string {
  const safe = merchantId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!safe) {
    throw new Error('Identifiant commerçant requis pour générer le dossier d’essai.');
  }
  return `TRL-${safe}`;
}

export type ValidateBfNumberResult =
  | {
      ok: true;
      e164: string;
      nationalDigits: string;
      display: string;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Validates a Burkina Faso Mobile Money number (+226 + 8 digits).
 * Never stores any PIN or password, and never uses hardcoded fallback numbers.
 */
export function validateBfMobileMoneyNumber(rawNumber: string): ValidateBfNumberResult {
  if (typeof rawNumber !== 'string' || !rawNumber.trim()) {
    return {
      ok: false,
      error: 'Veuillez saisir un numéro Mobile Money Burkina Faso (+226 et 8 chiffres).',
    };
  }
  const normalized = normalizePhoneWithCountry(rawNumber.trim(), '+226');
  if (!normalized.ok) {
    return { ok: false, error: normalized.error };
  }
  if (!BF_E164_REGEX.test(normalized.e164)) {
    return {
      ok: false,
      error: 'Le numéro de réception doit être un numéro Burkina Faso valide (+226 et 8 chiffres).',
    };
  }
  return {
    ok: true,
    e164: normalized.e164,
    nationalDigits: normalized.nationalDigits,
    display: normalized.display,
  };
}

export function normalizeTransactionReference(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

export function isValidTransactionReference(normalizedRef: string): boolean {
  return SAFE_TRANSACTION_REF_REGEX.test(normalizedRef);
}

export function buildPaymentReferenceKey(
  provider: MobileMoneyOperatorLabel,
  normalizedRef: string,
): string {
  const cleanRef = normalizeTransactionReference(normalizedRef);
  if (!isValidTransactionReference(cleanRef)) {
    throw new Error('Référence de transaction invalide.');
  }
  const provSlug = provider === 'Orange Money' ? 'orange_money' : 'moov_money';
  return `${provSlug}__${cleanRef.replace(/[^A-Z0-9_-]/g, '_')}`;
}

export function buildPaymentIdempotencyKey(params: {
  merchantId: string;
  boutiqueId: string;
  provider: MobileMoneyOperatorLabel;
  normalizedRef: string;
}): string {
  const refKey = buildPaymentReferenceKey(params.provider, params.normalizedRef);
  const merchantSlug = params.merchantId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const boutiqueSlug = params.boutiqueId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  return `${merchantSlug}__${boutiqueSlug}__${refKey}`.slice(0, 128);
}

export interface PaymentReadinessCheck {
  ready: boolean;
  orangeConfigured: boolean;
  moovConfigured: boolean;
  orangeActive: boolean;
  moovActive: boolean;
  missingOperators: MobileMoneyOperatorLabel[];
}

export function areBothOperatorsConfigured(params: {
  orangeMoney: MobileMoneyOperatorConfig;
  moovMoney: MobileMoneyOperatorConfig;
}): PaymentReadinessCheck {
  const orangeCheck = validateBfMobileMoneyNumber(params.orangeMoney.number);
  const moovCheck = validateBfMobileMoneyNumber(params.moovMoney.number);
  const orangeConfigured = orangeCheck.ok;
  const moovConfigured = moovCheck.ok;
  const missingOperators: MobileMoneyOperatorLabel[] = [];
  if (!orangeConfigured) missingOperators.push('Orange Money');
  if (!moovConfigured) missingOperators.push('Moov Money');
  return {
    ready: orangeConfigured && moovConfigured,
    orangeConfigured,
    moovConfigured,
    orangeActive: orangeConfigured && params.orangeMoney.active,
    moovActive: moovConfigured && params.moovMoney.active,
    missingOperators,
  };
}

export function createEmptyPaymentSettings(): PaymentSettingsRecord {
  return {
    id: 'current',
    orangeMoney: { number: '', beneficiaryName: '', active: false },
    moovMoney: { number: '', beneficiaryName: '', active: false },
    instructions: '',
    paymentSystemEnabled: false,
    updatedByUid: '',
    updatedAt: '',
  };
}

export function extractPublicPaymentConfig(
  settings: Pick<PaymentSettingsRecord, 'orangeMoney' | 'moovMoney' | 'instructions' | 'paymentSystemEnabled'>,
): PublicPaymentConfig {
  const check = areBothOperatorsConfigured(settings);
  const orangeValid = validateBfMobileMoneyNumber(settings.orangeMoney.number);
  const moovValid = validateBfMobileMoneyNumber(settings.moovMoney.number);
  const orangeActive = check.ready && settings.orangeMoney.active && orangeValid.ok;
  const moovActive = check.ready && settings.moovMoney.active && moovValid.ok;

  return {
    orangeMoney: {
      number: orangeActive && orangeValid.ok ? orangeValid.display : '',
      beneficiaryName: orangeActive ? settings.orangeMoney.beneficiaryName.trim().slice(0, 120) : '',
      active: orangeActive,
    },
    moovMoney: {
      number: moovActive && moovValid.ok ? moovValid.display : '',
      beneficiaryName: moovActive ? settings.moovMoney.beneficiaryName.trim().slice(0, 120) : '',
      active: moovActive,
    },
    paymentSystemActive: check.ready && settings.paymentSystemEnabled && (orangeActive || moovActive),
    instructions: settings.instructions.trim().slice(0, 500),
  };
}

/**
 * Computes the exact 48-hour trial window strictly from a server-supplied epoch timestamp.
 */
export function computeServerTrialWindow(serverNowMs: number): {
  trialStartedAt: string;
  trialExpiresAt: string;
} {
  if (!Number.isFinite(serverNowMs) || serverNowMs <= 0) {
    throw new Error('Horloge serveur invalide.');
  }
  const toIso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  return {
    trialStartedAt: toIso(serverNowMs),
    trialExpiresAt: toIso(serverNowMs + BILLING_TRIAL_DURATION_MS),
  };
}

export function isTrialWindowExpired(
  trialExpiresAtIso: string | undefined | null,
  serverNowMs: number,
): boolean {
  if (!trialExpiresAtIso || !Number.isFinite(serverNowMs)) return true;
  const expMs = Date.parse(trialExpiresAtIso);
  if (!Number.isFinite(expMs)) return true;
  return serverNowMs >= expMs;
}
