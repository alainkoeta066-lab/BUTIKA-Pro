import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type {
  BillingSubscriptionRecord,
  BoutiqueProfile,
  MerchantAccessStatus,
  MerchantBillingProfile,
  MerchantTrialRecord,
  MerchantTrialStatus,
  MobileMoneyOperatorLabel,
  PaymentRequestRecord,
  PaymentRequestSource,
  PaymentRequestStatus,
  PaymentTransactionRecord,
  PlanId,
  PublicPaymentConfig,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../types/boutika';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import {
  BILLING_TRIAL_DURATION_MS,
  buildPaymentIdempotencyKey,
  buildPaymentReferenceKey,
  canTransitionPaymentRequest,
  generateMerchantId,
  generatePaymentRequestId,
  generatePaymentTransactionId,
  generateSubscriptionHistoryId,
  generateTrialId,
  isTerminalPaymentRequestStatus,
  isValidTransactionReference,
  normalizeTransactionReference,
  validateBfMobileMoneyNumber,
} from '../utils/billingStateMachine';
import { computeCumulativeExpirationDate } from '../utils/subscriptionReminders';

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function tsToIso(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: () => Date }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function maskAdminEmail(email?: string | null): string {
  const clean = (email ?? '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return 'admin';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const prefix = local.slice(0, 2);
  return `${prefix}***@${domain}`.slice(0, 120);
}

function safeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export interface ServerClockSnapshot {
  serverNowMs: number;
  offsetMs: number;
  synced: boolean;
}

/**
 * Retrieves authoritative server epoch time so trial countdowns and expiration
 * cannot be bypassed by changing the phone's local clock.
 */
export async function fetchServerBillingClock(): Promise<ServerClockSnapshot> {
  const clientBefore = Date.now();
  try {
    const baseUrl = resolveApiBaseUrl();
    const res = await fetch(`${baseUrl}/api/billing/server-time`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { serverNowMs: Date.now(), offsetMs: 0, synced: false };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return { serverNowMs: Date.now(), offsetMs: 0, synced: false };
    }
    const data = (await res.json()) as { serverNowMs?: unknown };
    const serverNowMs = asNumber(data?.serverNowMs, 0);
    if (!Number.isFinite(serverNowMs) || serverNowMs <= 0) {
      return { serverNowMs: Date.now(), offsetMs: 0, synced: false };
    }
    const clientAfter = Date.now();
    const midpoint = Math.round((clientBefore + clientAfter) / 2);
    return {
      serverNowMs,
      offsetMs: serverNowMs - midpoint,
      synced: true,
    };
  } catch {
    return { serverNowMs: Date.now(), offsetMs: 0, synced: false };
  }
}

function mapDocToMerchantProfile(data: Record<string, unknown>, id: string): MerchantBillingProfile {
  return {
    merchantId: asString(data.merchantId, id),
    ownerUid: asString(data.ownerUid) || undefined,
    localAccountId: asString(data.localAccountId) || undefined,
    phoneE164: asString(data.phoneE164),
    phoneDisplay: asString(data.phoneDisplay),
    ownerName: asString(data.ownerName),
    city: asString(data.city),
    primaryBoutiqueId: asString(data.primaryBoutiqueId),
    primaryBoutiqueName: asString(data.primaryBoutiqueName),
    accessStatus: asString(data.accessStatus, 'INSCRIPTION_EN_ATTENTE') as MerchantAccessStatus,
    hasUsedFreeTrial: Boolean(data.hasUsedFreeTrial),
    trialId: asString(data.trialId) || undefined,
    duplicateFlagged: Boolean(data.duplicateFlagged),
    duplicateMatchedMerchantId: asString(data.duplicateMatchedMerchantId) || undefined,
    firstRegisteredAt: asString(data.firstRegisteredAt),
    phoneChangedCount: Math.max(0, Math.round(asNumber(data.phoneChangedCount, 0))),
    lastDecisionNote: asString(data.lastDecisionNote) || undefined,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToMerchantTrial(data: Record<string, unknown>, id: string): MerchantTrialRecord {
  return {
    trialId: asString(data.trialId, id),
    merchantId: asString(data.merchantId),
    boutiqueId: asString(data.boutiqueId),
    ownerUid: asString(data.ownerUid) || undefined,
    status: asString(data.status, 'EN_ATTENTE') as MerchantTrialStatus,
    requestedAt: tsToIso(data.requestedAt),
    approvedByUid: asString(data.approvedByUid) || undefined,
    approvedByEmailMasked: asString(data.approvedByEmailMasked) || undefined,
    trialStartedAt: tsToIso(data.trialStartedAt) || undefined,
    trialExpiresAt: tsToIso(data.trialExpiresAt) || undefined,
    decisionNote: asString(data.decisionNote) || undefined,
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToPaymentRequest(data: Record<string, unknown>, id: string): PaymentRequestRecord {
  const rawProvider = asString(data.provider, 'Orange Money');
  const provider: MobileMoneyOperatorLabel =
    rawProvider === 'Moov Money' ? 'Moov Money' : 'Orange Money';
  return {
    requestId: asString(data.requestId, id),
    merchantId: asString(data.merchantId),
    boutiqueId: asString(data.boutiqueId),
    boutiqueName: asString(data.boutiqueName),
    ownerUid: asString(data.ownerUid) || undefined,
    merchantPhoneE164: asString(data.merchantPhoneE164),
    merchantPhoneDisplay: asString(data.merchantPhoneDisplay),
    planId: asString(data.planId, 'standard') as PlanId,
    planName: asString(data.planName),
    expectedAmountFCFA: Math.max(0, Math.round(asNumber(data.expectedAmountFCFA, 0))),
    declaredAmountFCFA: Math.max(0, Math.round(asNumber(data.declaredAmountFCFA, 0))),
    provider,
    transactionReference: asString(data.transactionReference),
    normalizedReference: asString(data.normalizedReference),
    declaredPaymentDate: asString(data.declaredPaymentDate),
    status: asString(data.status, 'EN_ATTENTE') as PaymentRequestStatus,
    idempotencyKey: asString(data.idempotencyKey),
    source: asString(data.source, 'merchant_declaration') as PaymentRequestSource,
    reviewedByUid: asString(data.reviewedByUid) || undefined,
    reviewedByEmailMasked: asString(data.reviewedByEmailMasked) || undefined,
    reviewedAt: tsToIso(data.reviewedAt) || undefined,
    validatedAmountFCFA:
      data.validatedAmountFCFA !== undefined ? Math.round(asNumber(data.validatedAmountFCFA, 0)) : undefined,
    decisionNote: asString(data.decisionNote) || undefined,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function mapDocToPaymentTransaction(
  data: Record<string, unknown>,
  id: string,
): PaymentTransactionRecord {
  const rawProvider = asString(data.provider, 'Orange Money');
  const provider: MobileMoneyOperatorLabel =
    rawProvider === 'Moov Money' ? 'Moov Money' : 'Orange Money';
  return {
    transactionId: asString(data.transactionId, id),
    requestId: asString(data.requestId),
    merchantId: asString(data.merchantId),
    boutiqueId: asString(data.boutiqueId),
    boutiqueName: asString(data.boutiqueName),
    ownerUid: asString(data.ownerUid) || undefined,
    planId: asString(data.planId, 'standard') as PlanId,
    planName: asString(data.planName),
    provider,
    normalizedReference: asString(data.normalizedReference),
    validatedAmountFCFA: Math.max(0, Math.round(asNumber(data.validatedAmountFCFA, 0))),
    validatedByUid: asString(data.validatedByUid),
    validatedByEmailMasked: asString(data.validatedByEmailMasked),
    validatedAt: tsToIso(data.validatedAt),
    previousExpirationDate: asString(data.previousExpirationDate) || undefined,
    newExpirationDate: asString(data.newExpirationDate),
    createdAt: tsToIso(data.createdAt),
  };
}

function mapDocToBillingSubscription(
  data: Record<string, unknown>,
  id: string,
): BillingSubscriptionRecord {
  const statusRaw = asString(data.status, 'ACTIF');
  const status: BillingSubscriptionRecord['status'] =
    statusRaw === 'EXPIRE' || statusRaw === 'SUSPENDU' ? statusRaw : 'ACTIF';
  return {
    subscriptionId: asString(data.subscriptionId, id),
    merchantId: asString(data.merchantId),
    boutiqueId: asString(data.boutiqueId),
    ownerUid: asString(data.ownerUid) || undefined,
    planId: asString(data.planId, 'standard') as PlanId,
    planName: asString(data.planName),
    sourceRequestId: asString(data.sourceRequestId) || undefined,
    sourceTrialId: asString(data.sourceTrialId) || undefined,
    status,
    startDate: asString(data.startDate),
    expirationDate: asString(data.expirationDate),
    activatedByUid: asString(data.activatedByUid),
    createdAt: tsToIso(data.createdAt),
  };
}

export interface AdminBillingState {
  loading: boolean;
  error: string | null;
  merchants: MerchantBillingProfile[];
  trials: MerchantTrialRecord[];
  paymentRequests: PaymentRequestRecord[];
  paymentTransactions: PaymentTransactionRecord[];
  subscriptions: BillingSubscriptionRecord[];
}

export function createEmptyAdminBillingState(): AdminBillingState {
  return {
    loading: false,
    error: null,
    merchants: [],
    trials: [],
    paymentRequests: [],
    paymentTransactions: [],
    subscriptions: [],
  };
}

export function subscribeAdminBillingData(onUpdate: (state: AdminBillingState) => void): Unsubscribe {
  const state: AdminBillingState = {
    ...createEmptyAdminBillingState(),
    loading: true,
  };
  const errors: Record<string, string> = {};

  const emit = () => {
    const msgs = Object.values(errors);
    state.error = msgs.length > 0 ? msgs.join(' · ') : null;
    onUpdate({ ...state });
  };

  const setErr = (key: string, label: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    errors[key] = `${label} : ${msg}`;
    state.loading = false;
    emit();
  };

  const clearErr = (key: string) => {
    if (key in errors) delete errors[key];
  };

  const unsubMerchants = onSnapshot(
    query(collection(db, 'merchants'), orderBy('updatedAt', 'desc'), limit(200)),
    (snap) => {
      clearErr('merchants');
      state.merchants = snap.docs.map((d) => mapDocToMerchantProfile(d.data(), d.id));
      state.loading = false;
      emit();
    },
    (err) => setErr('merchants', 'Commerçants', err),
  );

  const unsubTrials = onSnapshot(
    query(collection(db, 'merchantTrials'), orderBy('updatedAt', 'desc'), limit(200)),
    (snap) => {
      clearErr('trials');
      state.trials = snap.docs.map((d) => mapDocToMerchantTrial(d.data(), d.id));
      emit();
    },
    (err) => setErr('trials', 'Essais gratuits', err),
  );

  const unsubRequests = onSnapshot(
    query(collection(db, 'paymentRequests'), orderBy('createdAt', 'desc'), limit(200)),
    (snap) => {
      clearErr('paymentRequests');
      state.paymentRequests = snap.docs.map((d) => mapDocToPaymentRequest(d.data(), d.id));
      emit();
    },
    (err) => setErr('paymentRequests', 'Demandes de paiement', err),
  );

  const unsubTransactions = onSnapshot(
    query(collection(db, 'paymentTransactions'), orderBy('createdAt', 'desc'), limit(200)),
    (snap) => {
      clearErr('paymentTransactions');
      state.paymentTransactions = snap.docs.map((d) => mapDocToPaymentTransaction(d.data(), d.id));
      emit();
    },
    (err) => setErr('paymentTransactions', 'Transactions validées', err),
  );

  const unsubSubs = onSnapshot(
    query(collection(db, 'subscriptions'), orderBy('createdAt', 'desc'), limit(200)),
    (snap) => {
      clearErr('subscriptions');
      state.subscriptions = snap.docs.map((d) => mapDocToBillingSubscription(d.data(), d.id));
      emit();
    },
    (err) => setErr('subscriptions', 'Historique abonnements', err),
  );

  return () => {
    unsubMerchants();
    unsubTrials();
    unsubRequests();
    unsubTransactions();
    unsubSubs();
  };
}

export interface MerchantBillingState {
  loading: boolean;
  error: string | null;
  profile: MerchantBillingProfile | null;
  trial: MerchantTrialRecord | null;
  paymentRequests: PaymentRequestRecord[];
  subscriptions: BillingSubscriptionRecord[];
}

export function createEmptyMerchantBillingState(): MerchantBillingState {
  return {
    loading: false,
    error: null,
    profile: null,
    trial: null,
    paymentRequests: [],
    subscriptions: [],
  };
}

export function subscribeMerchantBillingData(
  ownerUid: string,
  onUpdate: (state: MerchantBillingState) => void,
): Unsubscribe {
  const cleanUid = ownerUid.trim();
  if (!cleanUid) {
    onUpdate(createEmptyMerchantBillingState());
    return () => {};
  }
  const state: MerchantBillingState = {
    ...createEmptyMerchantBillingState(),
    loading: true,
  };
  const errors: Record<string, string> = {};
  const emit = () => {
    const msgs = Object.values(errors);
    state.error = msgs.length > 0 ? msgs.join(' · ') : null;
    onUpdate({ ...state });
  };

  const unsubProfile = onSnapshot(
    query(collection(db, 'merchants'), where('ownerUid', '==', cleanUid), limit(5)),
    (snap) => {
      delete errors.profile;
      const items = snap.docs.map((d) => mapDocToMerchantProfile(d.data(), d.id));
      state.profile = items[0] ?? null;
      state.loading = false;
      emit();
    },
    (err) => {
      errors.profile = err instanceof Error ? err.message : String(err);
      state.loading = false;
      emit();
    },
  );

  const unsubTrial = onSnapshot(
    query(collection(db, 'merchantTrials'), where('ownerUid', '==', cleanUid), limit(5)),
    (snap) => {
      delete errors.trial;
      const items = snap.docs.map((d) => mapDocToMerchantTrial(d.data(), d.id));
      state.trial = items[0] ?? null;
      emit();
    },
    (err) => {
      errors.trial = err instanceof Error ? err.message : String(err);
      emit();
    },
  );

  const unsubRequests = onSnapshot(
    query(collection(db, 'paymentRequests'), where('ownerUid', '==', cleanUid), limit(30)),
    (snap) => {
      delete errors.requests;
      state.paymentRequests = snap.docs
        .map((d) => mapDocToPaymentRequest(d.data(), d.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      emit();
    },
    (err) => {
      console.warn('[billing] listener paymentRequests commerçant:', err);
      errors.requests = err instanceof Error ? err.message : String(err);
      emit();
    },
  );

  const unsubSubs = onSnapshot(
    query(collection(db, 'subscriptions'), where('ownerUid', '==', cleanUid), limit(25)),
    (snap) => {
      delete errors.subs;
      state.subscriptions = snap.docs
        .map((d) => mapDocToBillingSubscription(d.data(), d.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      emit();
    },
    (err) => {
      errors.subs = err instanceof Error ? err.message : String(err);
      emit();
    },
  );

  return () => {
    unsubProfile();
    unsubTrial();
    unsubRequests();
    unsubSubs();
  };
}

/**
 * Creates a permanent merchant profile + 1:1 pending 48h trial dossier atomically.
 * Never starts the 48h timer on client side — status stays ESSAI_EN_ATTENTE until Admin approves.
 */
export async function ensureMerchantProfileAndTrialRequest(params: {
  ownerUid: string;
  boutique: BoutiqueProfile;
  existingProfile?: MerchantBillingProfile | null;
}): Promise<{ merchantId: string; trialId: string }> {
  const { ownerUid, boutique, existingProfile } = params;
  if (existingProfile?.merchantId) {
    return {
      merchantId: existingProfile.merchantId,
      trialId: existingProfile.trialId || generateTrialId(existingProfile.merchantId),
    };
  }
  const phoneCheck = validateBfMobileMoneyNumber(boutique.phone || '');
  const phoneE164 = phoneCheck.ok
    ? phoneCheck.e164
    : `+${(boutique.phone || '').replace(/\D/g, '').slice(0, 15) || '22600000000'}`;
  const phoneDisplay = phoneCheck.ok
    ? phoneCheck.display
    : (boutique.phone || '+226 00 00 00 00').trim().slice(0, 32);

  const merchantId = generateMerchantId();
  const trialId = generateTrialId(merchantId);
  const nowIso = new Date().toISOString().slice(0, 32);

  const batch = writeBatch(db);
  batch.set(doc(db, 'merchants', merchantId), {
    merchantId,
    ownerUid,
    phoneE164: phoneE164.slice(0, 20),
    phoneDisplay: phoneDisplay.slice(0, 32),
    ownerName: (boutique.ownerName || 'Propriétaire').trim().slice(0, 120),
    city: (boutique.city || 'Ouagadougou').trim().slice(0, 80),
    primaryBoutiqueId: safeId(boutique.id, 'btk-shop'),
    primaryBoutiqueName: (boutique.name || 'Ma Boutique').trim().slice(0, 120),
    accessStatus: 'ESSAI_EN_ATTENTE',
    hasUsedFreeTrial: false,
    trialId,
    duplicateFlagged: false,
    firstRegisteredAt: nowIso,
    phoneChangedCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'merchantTrials', trialId), {
    trialId,
    merchantId,
    boutiqueId: safeId(boutique.id, 'btk-shop'),
    ownerUid,
    status: 'EN_ATTENTE',
    requestedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  return { merchantId, trialId };
}

/**
 * Merchant submits a remote Mobile Money payment declaration.
 * STRICT: never activates any subscription automatically. Requires both BF operators configured.
 */
export async function submitMerchantPaymentRequest(params: {
  ownerUid: string;
  merchant: MerchantBillingProfile;
  boutique: BoutiqueProfile;
  plan: SubscriptionPlan;
  provider: MobileMoneyOperatorLabel;
  declaredAmountFCFA: number;
  transactionReference: string;
  declaredPaymentDate: string;
  publicPaymentConfig: PublicPaymentConfig | null;
}): Promise<PaymentRequestRecord> {
  const {
    ownerUid,
    merchant,
    boutique,
    plan,
    provider,
    declaredAmountFCFA,
    transactionReference,
    declaredPaymentDate,
    publicPaymentConfig,
  } = params;

  if (!publicPaymentConfig?.paymentSystemActive) {
    throw new Error(
      'Le système de paiement est momentanément inactif. Les deux numéros Orange Money BF et Moov Money BF doivent d’abord être configurés par l’administrateur.',
    );
  }
  const opCfg =
    provider === 'Orange Money' ? publicPaymentConfig.orangeMoney : publicPaymentConfig.moovMoney;
  if (!opCfg?.active || !opCfg.number) {
    throw new Error(
      `Le canal ${provider} est actuellement inactif. Choisissez l’autre opérateur actif ou réessayez plus tard.`,
    );
  }
  if (plan.id === 'decouverte' || plan.priceFCFA <= 0) {
    throw new Error('Sélectionnez une formule payante pour soumettre une demande de paiement.');
  }
  const amount = Math.round(Number(declaredAmountFCFA));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    throw new Error('Montant déclaré invalide.');
  }
  const normalizedRef = normalizeTransactionReference(transactionReference);
  if (!isValidTransactionReference(normalizedRef)) {
    throw new Error(
      'Référence de transaction invalide (4 à 64 caractères alphanumériques, sans espaces).',
    );
  }
  const cleanDate = declaredPaymentDate.trim();
  if (cleanDate.length < 8 || cleanDate.length > 32) {
    throw new Error('Date de paiement déclarée invalide.');
  }

  const requestId = generatePaymentRequestId();
  const idempotencyKey = buildPaymentIdempotencyKey({
    merchantId: merchant.merchantId,
    boutiqueId: boutique.id,
    provider,
    normalizedRef,
  });

  const payload = {
    requestId,
    merchantId: merchant.merchantId,
    boutiqueId: boutique.id,
    boutiqueName: (boutique.name || 'Ma Boutique').trim().slice(0, 120),
    ownerUid,
    merchantPhoneE164: merchant.phoneE164.slice(0, 20),
    merchantPhoneDisplay: merchant.phoneDisplay.slice(0, 32),
    planId: plan.id,
    planName: plan.name.trim().slice(0, 80),
    expectedAmountFCFA: Math.max(1, Math.round(plan.priceFCFA)),
    declaredAmountFCFA: amount,
    provider,
    transactionReference: transactionReference.trim().slice(0, 64),
    normalizedReference: normalizedRef.slice(0, 64),
    declaredPaymentDate: cleanDate,
    status: 'EN_ATTENTE' as const,
    idempotencyKey,
    source: 'merchant_declaration' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'paymentRequests', requestId), payload);
  await batch.commit();

  const nowIso = new Date().toISOString();
  return {
    ...payload,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Admin manually imports a payment reference received via SMS (no automatic SMS scraping).
 */
export async function createAdminManualPaymentRequest(params: {
  adminUid: string;
  merchant: MerchantBillingProfile;
  boutiqueId: string;
  boutiqueName: string;
  plan: SubscriptionPlan;
  provider: MobileMoneyOperatorLabel;
  declaredAmountFCFA: number;
  transactionReference: string;
  declaredPaymentDate: string;
  decisionNote?: string;
}): Promise<PaymentRequestRecord> {
  const normalizedRef = normalizeTransactionReference(params.transactionReference);
  if (!isValidTransactionReference(normalizedRef)) {
    throw new Error('Référence de transaction SMS invalide (4 à 64 caractères).');
  }
  const amount = Math.round(Number(params.declaredAmountFCFA));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    throw new Error('Montant invalide.');
  }
  const requestId = generatePaymentRequestId();
  const idempotencyKey = buildPaymentIdempotencyKey({
    merchantId: params.merchant.merchantId,
    boutiqueId: params.boutiqueId,
    provider: params.provider,
    normalizedRef,
  });
  const payload = {
    requestId,
    merchantId: params.merchant.merchantId,
    boutiqueId: params.boutiqueId,
    boutiqueName: params.boutiqueName.trim().slice(0, 120),
    ...(params.merchant.ownerUid ? { ownerUid: params.merchant.ownerUid } : {}),
    merchantPhoneE164: params.merchant.phoneE164.slice(0, 20),
    merchantPhoneDisplay: params.merchant.phoneDisplay.slice(0, 32),
    planId: params.plan.id,
    planName: params.plan.name.trim().slice(0, 80),
    expectedAmountFCFA: Math.max(1, Math.round(params.plan.priceFCFA)),
    declaredAmountFCFA: amount,
    provider: params.provider,
    transactionReference: params.transactionReference.trim().slice(0, 64),
    normalizedReference: normalizedRef.slice(0, 64),
    declaredPaymentDate: params.declaredPaymentDate.trim().slice(0, 32),
    status: 'EN_ATTENTE' as const,
    idempotencyKey,
    source: 'admin_sms_import' as const,
    ...(params.decisionNote?.trim()
      ? { decisionNote: params.decisionNote.trim().slice(0, 400) }
      : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await writeBatch(db).set(doc(db, 'paymentRequests', requestId), payload).commit();
  const nowIso = new Date().toISOString();
  return { ...payload, createdAt: nowIso, updatedAt: nowIso };
}

/**
 * Admin approves a 48h free trial using authoritative server time.
 * Atomically locks trial start/end (max 48h enforced by firestore.rules) and writes subscription history.
 */
export async function approveMerchantTrial48h(params: {
  adminUid: string;
  adminEmail?: string | null;
  trial: MerchantTrialRecord;
  decisionNote?: string;
}): Promise<{ trialStartedAt: string; trialExpiresAt: string; subscriptionId: string }> {
  const { adminUid, adminEmail, trial, decisionNote } = params;
  const clock = await fetchServerBillingClock();
  const startMs = clock.serverNowMs;
  const expiresMs = startMs + BILLING_TRIAL_DURATION_MS;
  const startIso = new Date(startMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const expIso = new Date(expiresMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const subscriptionId = generateSubscriptionHistoryId();
  const adminMasked = maskAdminEmail(adminEmail);

  await runTransaction(db, async (tx) => {
    const trialRef = doc(db, 'merchantTrials', trial.trialId);
    const merchantRef = doc(db, 'merchants', trial.merchantId);
    const boutiqueRef = doc(db, 'boutiques', trial.boutiqueId);

    const [trialSnap, merchantSnap, boutiqueSnap] = await Promise.all([
      tx.get(trialRef),
      tx.get(merchantRef),
      tx.get(boutiqueRef),
    ]);
    if (!trialSnap.exists()) {
      throw new Error('Dossier d’essai introuvable.');
    }
    const existingStatus = asString(trialSnap.data().status) as MerchantTrialStatus;
    if (existingStatus === 'EXPIRE' || existingStatus === 'REFUSE') {
      throw new Error('Cet essai gratuit a déjà été clôturé et ne peut plus être réactivé.');
    }
    if (existingStatus === 'ACTIF') {
      throw new Error('Cet essai gratuit de 48 h est déjà actif.');
    }
    if (merchantSnap.exists() && Boolean(merchantSnap.data().hasUsedFreeTrial)) {
      throw new Error('Ce commerçant a déjà utilisé son unique essai gratuit de 48 h.');
    }

    const cleanNote = (decisionNote ?? '').trim().slice(0, 400);
    tx.update(trialRef, {
      status: 'ACTIF',
      approvedByUid: adminUid,
      approvedByEmailMasked: adminMasked,
      trialStartedAt: Timestamp.fromMillis(startMs),
      trialExpiresAt: Timestamp.fromMillis(expiresMs),
      ...(cleanNote ? { decisionNote: cleanNote } : {}),
      updatedAt: serverTimestamp(),
    });
    if (merchantSnap.exists()) {
      tx.update(merchantRef, {
        accessStatus: 'ESSAI_ACTIF',
        hasUsedFreeTrial: true,
        ...(cleanNote ? { lastDecisionNote: cleanNote } : {}),
        updatedAt: serverTimestamp(),
      });
    }
    if (boutiqueSnap.exists()) {
      tx.update(boutiqueRef, {
        planId: 'decouverte',
        accessStatus: 'ESSAI_ACTIF',
        subscriptionStatus: 'Actif',
        subscriptionStartDate: startIso.slice(0, 32),
        subscriptionExpirationDate: expIso.slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    }
    tx.set(doc(db, 'subscriptions', subscriptionId), {
      subscriptionId,
      merchantId: trial.merchantId,
      boutiqueId: trial.boutiqueId,
      ...(trial.ownerUid ? { ownerUid: trial.ownerUid } : {}),
      planId: 'decouverte',
      planName: 'Essai Gratuit (48h)',
      sourceTrialId: trial.trialId,
      status: 'ACTIF',
      startDate: startIso.slice(0, 32),
      expirationDate: expIso.slice(0, 32),
      activatedByUid: adminUid,
      createdAt: serverTimestamp(),
    });
  });

  return { trialStartedAt: startIso, trialExpiresAt: expIso, subscriptionId };
}

/**
 * Admin refuses a free trial request or requests additional information.
 */
export async function decideMerchantTrial(params: {
  adminUid: string;
  adminEmail?: string | null;
  trial: MerchantTrialRecord;
  decision: 'REFUSE' | 'INFO_DEMANDEE';
  decisionNote: string;
}): Promise<void> {
  const { adminUid, adminEmail, trial, decision, decisionNote } = params;
  const cleanNote = decisionNote.trim().slice(0, 400);
  if (cleanNote.length < 5) {
    throw new Error('Veuillez saisir un motif d’au moins 5 caractères.');
  }
  const adminMasked = maskAdminEmail(adminEmail);

  await runTransaction(db, async (tx) => {
    const trialRef = doc(db, 'merchantTrials', trial.trialId);
    const merchantRef = doc(db, 'merchants', trial.merchantId);
    const boutiqueRef = doc(db, 'boutiques', trial.boutiqueId);

    const [trialSnap, merchantSnap, boutiqueSnap] = await Promise.all([
      tx.get(trialRef),
      tx.get(merchantRef),
      tx.get(boutiqueRef),
    ]);
    if (!trialSnap.exists()) {
      throw new Error('Dossier d’essai introuvable.');
    }
    const currentStatus = asString(trialSnap.data().status) as MerchantTrialStatus;
    if (currentStatus === 'EXPIRE' || currentStatus === 'REFUSE') {
      throw new Error('Ce dossier d’essai est déjà clôturé.');
    }
    tx.update(trialRef, {
      status: decision,
      approvedByUid: adminUid,
      approvedByEmailMasked: adminMasked,
      decisionNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
    if (merchantSnap.exists()) {
      tx.update(merchantRef, {
        accessStatus: decision === 'REFUSE' ? 'COMPTE_REFUSE' : 'ESSAI_EN_ATTENTE',
        lastDecisionNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
    }
    if (decision === 'REFUSE' && boutiqueSnap.exists()) {
      tx.update(boutiqueRef, {
        accessStatus: 'COMPTE_REFUSE',
        subscriptionStatus: 'Annulé',
        updatedAt: serverTimestamp(),
      });
    }
  });
}

/**
 * Marks a payment request as under verification (EN_ATTENTE -> EN_VERIFICATION).
 */
export async function markPaymentRequestUnderReview(params: {
  adminUid: string;
  adminEmail?: string | null;
  request: PaymentRequestRecord;
  decisionNote?: string;
}): Promise<void> {
  const { adminUid, adminEmail, request, decisionNote } = params;
  const cleanNote = (decisionNote ?? '').trim().slice(0, 400);
  const adminMasked = maskAdminEmail(adminEmail);

  await runTransaction(db, async (tx) => {
    const reqRef = doc(db, 'paymentRequests', request.requestId);
    const merchantRef = doc(db, 'merchants', request.merchantId);
    const boutiqueRef = doc(db, 'boutiques', request.boutiqueId);

    const [reqSnap, merchantSnap, boutiqueSnap] = await Promise.all([
      tx.get(reqRef),
      tx.get(merchantRef),
      tx.get(boutiqueRef),
    ]);
    if (!reqSnap.exists()) throw new Error('Demande de paiement introuvable.');
    const curStatus = asString(reqSnap.data().status) as PaymentRequestStatus;
    if (!canTransitionPaymentRequest(curStatus, 'EN_VERIFICATION')) {
      throw new Error(`Impossible de passer cette demande en vérification (statut actuel : ${curStatus}).`);
    }
    tx.update(reqRef, {
      status: 'EN_VERIFICATION',
      reviewedByUid: adminUid,
      reviewedByEmailMasked: adminMasked,
      reviewedAt: serverTimestamp(),
      ...(cleanNote ? { decisionNote: cleanNote } : {}),
      updatedAt: serverTimestamp(),
    });
    if (merchantSnap.exists()) {
      tx.update(merchantRef, {
        accessStatus: 'PAIEMENT_EN_VERIFICATION',
        ...(cleanNote ? { lastDecisionNote: cleanNote } : {}),
        updatedAt: serverTimestamp(),
      });
    }
    if (boutiqueSnap.exists()) {
      tx.update(boutiqueRef, {
        accessStatus: 'PAIEMENT_EN_VERIFICATION',
        updatedAt: serverTimestamp(),
      });
    }
  });
}

/**
 * Rejects a payment request without activating any subscription or deleting merchant data.
 */
export async function rejectPaymentRequest(params: {
  adminUid: string;
  adminEmail?: string | null;
  request: PaymentRequestRecord;
  decisionNote: string;
}): Promise<void> {
  const { adminUid, adminEmail, request, decisionNote } = params;
  const cleanNote = decisionNote.trim().slice(0, 400);
  if (cleanNote.length < 5) {
    throw new Error('Veuillez saisir le motif du refus (au moins 5 caractères).');
  }
  const adminMasked = maskAdminEmail(adminEmail);

  await runTransaction(db, async (tx) => {
    const reqRef = doc(db, 'paymentRequests', request.requestId);
    const merchantRef = doc(db, 'merchants', request.merchantId);
    const boutiqueRef = doc(db, 'boutiques', request.boutiqueId);

    const [reqSnap, merchantSnap, boutiqueSnap] = await Promise.all([
      tx.get(reqRef),
      tx.get(merchantRef),
      tx.get(boutiqueRef),
    ]);
    if (!reqSnap.exists()) throw new Error('Demande de paiement introuvable.');
    const curStatus = asString(reqSnap.data().status) as PaymentRequestStatus;
    if (isTerminalPaymentRequestStatus(curStatus)) {
      throw new Error(`Cette demande a déjà été traitée (${curStatus}).`);
    }
    tx.update(reqRef, {
      status: 'REFUSE',
      reviewedByUid: adminUid,
      reviewedByEmailMasked: adminMasked,
      reviewedAt: serverTimestamp(),
      decisionNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
    if (merchantSnap.exists()) {
      const mStatus = asString(merchantSnap.data().accessStatus) as MerchantAccessStatus;
      const nextStatus: MerchantAccessStatus =
        mStatus === 'PAIEMENT_EN_VERIFICATION' ? 'ABONNEMENT_EN_ATTENTE' : mStatus;
      tx.update(merchantRef, {
        accessStatus: nextStatus,
        lastDecisionNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
    }
    if (boutiqueSnap.exists()) {
      const bStatus = asString(boutiqueSnap.data().accessStatus) as MerchantAccessStatus;
      if (bStatus === 'PAIEMENT_EN_VERIFICATION') {
        tx.update(boutiqueRef, {
          accessStatus: 'ABONNEMENT_EN_ATTENTE',
          updatedAt: serverTimestamp(),
        });
      }
    }
  });
}

/**
 * Atomically confirms a payment request, locks operator+reference against reuse,
 * creates an immutable paymentTransaction + subscription record, and activates/extends access.
 */
export async function confirmPaymentRequestAtomically(params: {
  adminUid: string;
  adminEmail?: string | null;
  request: PaymentRequestRecord;
  plans: SubscriptionPlan[];
  validatedAmountFCFA: number;
  decisionNote?: string;
}): Promise<{
  transactionId: string;
  subscriptionId: string;
  newExpirationDate: string;
}> {
  const { adminUid, adminEmail, request, plans, validatedAmountFCFA, decisionNote } = params;
  const amount = Math.round(Number(validatedAmountFCFA));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    throw new Error('Montant validé invalide.');
  }
  const refKey = buildPaymentReferenceKey(request.provider, request.normalizedReference);
  const transactionId = generatePaymentTransactionId();
  const subscriptionId = generateSubscriptionHistoryId();
  const adminMasked = maskAdminEmail(adminEmail);
  const clock = await fetchServerBillingClock();
  const nowMs = clock.serverNowMs;
  const startIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const todayStr = startIso.slice(0, 10);

  const plan =
    plans.find((p) => p.id === request.planId) ||
    plans.find((p) => p.name.trim().toLowerCase() === request.planName.trim().toLowerCase()) ||
    plans.find((p) => p.id === 'standard');
  const durationDays = Math.max(1, plan?.durationDays || 30);

  let finalExpIso = '';

  await runTransaction(db, async (tx) => {
    const reqRef = doc(db, 'paymentRequests', request.requestId);
    const lockRef = doc(db, 'paymentReferenceLocks', refKey);
    const boutiqueRef = doc(db, 'boutiques', request.boutiqueId);
    const merchantRef = doc(db, 'merchants', request.merchantId);

    const [reqSnap, lockSnap, boutiqueSnap, merchantSnap] = await Promise.all([
      tx.get(reqRef),
      tx.get(lockRef),
      tx.get(boutiqueRef),
      tx.get(merchantRef),
    ]);

    if (!reqSnap.exists()) {
      throw new Error('Demande de paiement introuvable.');
    }
    const reqData = reqSnap.data();
    const curStatus = asString(reqData.status) as PaymentRequestStatus;
    if (isTerminalPaymentRequestStatus(curStatus)) {
      throw new Error(`Double validation bloquée : cette demande est déjà « ${curStatus} ».`);
    }
    if (lockSnap.exists()) {
      throw new Error(
        `Référence déjà utilisée : la transaction ${request.provider} (${request.normalizedReference}) a déjà été validée pour une autre activation.`,
      );
    }

    const bData = boutiqueSnap.exists() ? (boutiqueSnap.data() as Record<string, unknown>) : null;
    const prevExp = bData ? asString(bData.subscriptionExpirationDate) : '';
    const prevStatus = bData ? (asString(bData.subscriptionStatus) as SubscriptionStatus) : undefined;
    const prevPlanId = bData ? (asString(bData.planId) as PlanId) : undefined;

    finalExpIso = computeCumulativeExpirationDate({
      currentExpirationDate: prevExp,
      currentStatus: prevStatus,
      currentPlanId: prevPlanId,
      newPlanId: request.planId,
      durationDays,
      today: todayStr,
      nowMs,
    }).slice(0, 32);

    const cleanNote = (decisionNote ?? '').trim().slice(0, 400);

    tx.update(reqRef, {
      status: 'CONFIRME',
      reviewedByUid: adminUid,
      reviewedByEmailMasked: adminMasked,
      reviewedAt: serverTimestamp(),
      validatedAmountFCFA: amount,
      ...(cleanNote ? { decisionNote: cleanNote } : {}),
      updatedAt: serverTimestamp(),
    });

    tx.set(doc(db, 'paymentTransactions', transactionId), {
      transactionId,
      requestId: request.requestId,
      merchantId: request.merchantId,
      boutiqueId: request.boutiqueId,
      boutiqueName: request.boutiqueName.slice(0, 120),
      ...(request.ownerUid ? { ownerUid: request.ownerUid } : {}),
      planId: request.planId,
      planName: request.planName.slice(0, 80),
      provider: request.provider,
      normalizedReference: request.normalizedReference,
      validatedAmountFCFA: amount,
      validatedByUid: adminUid,
      validatedByEmailMasked: adminMasked,
      validatedAt: serverTimestamp(),
      ...(prevExp ? { previousExpirationDate: prevExp.slice(0, 32) } : {}),
      newExpirationDate: finalExpIso,
      createdAt: serverTimestamp(),
    });

    tx.set(lockRef, {
      refKey,
      requestId: request.requestId,
      transactionId,
      provider: request.provider,
      lockedByUid: adminUid,
      createdAt: serverTimestamp(),
    });

    tx.set(doc(db, 'subscriptions', subscriptionId), {
      subscriptionId,
      merchantId: request.merchantId,
      boutiqueId: request.boutiqueId,
      ...(request.ownerUid ? { ownerUid: request.ownerUid } : {}),
      planId: request.planId,
      planName: request.planName.slice(0, 80),
      sourceRequestId: request.requestId,
      status: 'ACTIF',
      startDate: startIso.slice(0, 32),
      expirationDate: finalExpIso,
      activatedByUid: adminUid,
      createdAt: serverTimestamp(),
    });

    if (boutiqueSnap.exists()) {
      tx.update(boutiqueRef, {
        planId: request.planId,
        accessStatus: 'ABONNEMENT_ACTIF',
        subscriptionStatus: 'Actif',
        subscriptionStartDate: startIso.slice(0, 32),
        subscriptionExpirationDate: finalExpIso,
        updatedAt: serverTimestamp(),
      });
    }

    if (merchantSnap.exists()) {
      tx.update(merchantRef, {
        accessStatus: 'ABONNEMENT_ACTIF',
        ...(cleanNote ? { lastDecisionNote: cleanNote } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  });

  return { transactionId, subscriptionId, newExpirationDate: finalExpIso };
}

/**
 * Administrative phone number change procedure (with counter and audit trail).
 */
export async function updateMerchantPhoneByAdmin(params: {
  merchantId: string;
  newPhoneRaw: string;
  reason: string;
}): Promise<{ phoneE164: string; phoneDisplay: string }> {
  const check = validateBfMobileMoneyNumber(params.newPhoneRaw);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const cleanReason = params.reason.trim().slice(0, 300);
  if (cleanReason.length < 5) {
    throw new Error('Veuillez indiquer le motif du changement de numéro (min. 5 caractères).');
  }
  await runTransaction(db, async (tx) => {
    const mRef = doc(db, 'merchants', params.merchantId);
    const snap = await tx.get(mRef);
    if (!snap.exists()) throw new Error('Dossier commerçant introuvable.');
    const curCount = Math.max(0, Math.round(asNumber(snap.data().phoneChangedCount, 0)));
    tx.update(mRef, {
      phoneE164: check.e164,
      phoneDisplay: check.display,
      phoneChangedCount: Math.min(100, curCount + 1),
      lastDecisionNote: `Changement de numéro : ${cleanReason}`.slice(0, 400),
      updatedAt: serverTimestamp(),
    });
  });
  return { phoneE164: check.e164, phoneDisplay: check.display };
}

export async function toggleMerchantDuplicateFlagByAdmin(params: {
  merchantId: string;
  flagged: boolean;
  reason: string;
}): Promise<void> {
  const cleanReason = params.reason.trim().slice(0, 300);
  await runTransaction(db, async (tx) => {
    const mRef = doc(db, 'merchants', params.merchantId);
    const snap = await tx.get(mRef);
    if (!snap.exists()) throw new Error('Dossier commerçant introuvable.');
    tx.update(mRef, {
      duplicateFlagged: params.flagged,
      lastDecisionNote: cleanReason
        ? `${params.flagged ? 'Signalé doublon' : 'Signalement levé'} : ${cleanReason}`.slice(0, 400)
        : params.flagged
          ? 'Dossier signalé à vérifier.'
          : 'Signalement doublon levé.',
      updatedAt: serverTimestamp(),
    });
  });
}
