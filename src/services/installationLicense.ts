import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type {
  InstallationLicenseSnapshot,
  LifetimeLicenseRecord,
  LifetimePaymentMethod,
  OrangeMoneyPaymentDeclaration,
  RemoteSignedLicenseResponse,
} from '../types/boutika';
import { verifyLifetimeActivationCode } from '../utils/lifetimeLicenseCrypto';
import {
  LIFETIME_OFFER_NAME,
  LIFETIME_OFFER_PRODUCT_CODE,
  LIFETIME_PRICE_FCFA,
  OFFICIAL_MAXIT_QR_MERCHANT_ID,
  OFFICIAL_ORANGE_MONEY_CODE,
  TRIAL_DURATION_HOURS,
} from '../utils/lifetimeLicensePublicKey';
import { getNewYearPromoSnapshot } from '../utils/newYearPromo';
import {
  buildEncryptedProofWrapperPdfBytes,
  formatProofFileName,
  generateActivationRequestId,
  generateCryptographicRequestCode,
  generateEncryptedActivationProofPdf,
  normalizePersonalRequestCode,
  type GeneratedEncryptedProofPdf,
} from '../utils/paymentProofPdf';
import { sha256HexSync } from '../utils/ownerSecurity';
import { safeLoad, safeSave } from '../utils/safeStorage';
import {
  getLocalShopDbDriver,
  type LocalShopDbDriver,
  type PersistedIsolatedShop,
} from './localShopDatabase';

export const TRIAL_DURATION_MS = TRIAL_DURATION_HOURS * 3600 * 1000;
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60 * 1000;

const IDENTITY_STORAGE_KEY = 'boutika-installation-identity-v1';
const LICENSE_STATE_STORAGE_KEY = 'boutika-installation-license-v1';
const IDENTITY_NATIVE_FILE = 'boutika-installation-identity-v1.json';
const LICENSE_STATE_NATIVE_FILE = 'boutika-installation-license-v1.json';

export interface InstallationIdentity {
  version: 1;
  installationId: string;
  installationSecret: string;
  createdAt: string;
}

export interface InstallationPersistedState {
  version: 1;
  installationId: string;
  trialConsumed: boolean;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  maxSeenClockMs: number;
  clockRollbackDetected: boolean;
  lifetimeLicense: LifetimeLicenseRecord | null;
  pendingPaymentDeclaration: OrangeMoneyPaymentDeclaration | null;
  consumedCodeHashes?: string[];
  consumedNonces?: string[];
  updatedAt: string;
}

function isPlainObject(u: unknown): u is Record<string, unknown> {
  return typeof u === 'object' && u !== null && !Array.isArray(u);
}

function isValidInstallationIdentity(u: unknown): u is InstallationIdentity {
  if (!isPlainObject(u)) return false;
  return (
    u.version === 1 &&
    typeof u.installationId === 'string' &&
    u.installationId.startsWith('BTK-INST-') &&
    typeof u.installationSecret === 'string' &&
    u.installationSecret.length >= 32 &&
    typeof u.createdAt === 'string'
  );
}

function isValidInstallationState(u: unknown): u is InstallationPersistedState {
  if (!isPlainObject(u)) return false;
  return (
    u.version === 1 &&
    typeof u.installationId === 'string' &&
    typeof u.trialConsumed === 'boolean' &&
    typeof u.maxSeenClockMs === 'number'
  );
}

function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatInstallationIdFromHex(hex: string): string {
  const upper = hex.toUpperCase().slice(0, 12);
  return `BTK-INST-${upper.slice(0, 4)}-${upper.slice(4, 8)}-${upper.slice(8, 12)}`;
}

async function readNativeJsonFile<T>(
  filename: string,
  validator: (u: unknown) => u is T,
): Promise<T | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const res = await Filesystem.readFile({
      path: filename,
      directory: Directory.Data,
      encoding: 'utf8' as never,
    });
    const raw = typeof res.data === 'string' ? res.data : '';
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return validator(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function writeNativeJsonFile(filename: string, payload: unknown): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.writeFile({
      path: filename,
      data: JSON.stringify(payload),
      directory: Directory.Data,
      encoding: 'utf8' as never,
      recursive: true,
    });
  } catch {
    // Non-blocking fallback when native storage unavailable
  }
}

export async function ensureInstallationIdentity(
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<InstallationIdentity> {
  const fromMeta = await driver.getMeta<InstallationIdentity>(IDENTITY_STORAGE_KEY);
  const fromStorage = safeLoad<InstallationIdentity>(
    IDENTITY_STORAGE_KEY,
    isValidInstallationIdentity,
  );
  const fromNative = await readNativeJsonFile<InstallationIdentity>(
    IDENTITY_NATIVE_FILE,
    isValidInstallationIdentity,
  );

  const existing =
    (fromNative && isValidInstallationIdentity(fromNative) ? fromNative : null) ??
    (fromMeta && isValidInstallationIdentity(fromMeta) ? fromMeta : null) ??
    (fromStorage && isValidInstallationIdentity(fromStorage) ? fromStorage : null);

  if (existing) {
    if (!fromMeta) await driver.putMeta(IDENTITY_STORAGE_KEY, existing);
    if (!fromStorage) safeSave(IDENTITY_STORAGE_KEY, existing);
    if (!fromNative) await writeNativeJsonFile(IDENTITY_NATIVE_FILE, existing);
    return existing;
  }

  const created: InstallationIdentity = {
    version: 1,
    installationId: formatInstallationIdFromHex(generateRandomHex(6)),
    installationSecret: generateRandomHex(32),
    createdAt: new Date().toISOString(),
  };

  await driver.putMeta(IDENTITY_STORAGE_KEY, created);
  safeSave(IDENTITY_STORAGE_KEY, created);
  await writeNativeJsonFile(IDENTITY_NATIVE_FILE, created);
  return created;
}

function chooseRicherInstallationState(
  candidates: Array<InstallationPersistedState | null>,
  installationId: string,
): InstallationPersistedState | null {
  const valid = candidates.filter(
    (c): c is InstallationPersistedState =>
      c !== null && isValidInstallationState(c) && c.installationId === installationId,
  );
  if (valid.length === 0) return null;

  return valid.sort((a, b) => {
    const score = (s: InstallationPersistedState) =>
      (s.lifetimeLicense ? 100 : 0) +
      (s.trialConsumed ? 20 : 0) +
      (s.clockRollbackDetected ? 10 : 0) +
      (s.pendingPaymentDeclaration ? 5 : 0);
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return b.maxSeenClockMs - a.maxSeenClockMs;
  })[0];
}

export async function loadInstallationState(
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<InstallationPersistedState> {
  const identity = await ensureInstallationIdentity(driver);
  const fromMeta = await driver.getMeta<InstallationPersistedState>(LICENSE_STATE_STORAGE_KEY);
  const fromStorage = safeLoad<InstallationPersistedState>(
    LICENSE_STATE_STORAGE_KEY,
    isValidInstallationState,
  );
  const fromNative = await readNativeJsonFile<InstallationPersistedState>(
    LICENSE_STATE_NATIVE_FILE,
    isValidInstallationState,
  );

  const chosen = chooseRicherInstallationState(
    [fromNative, fromMeta, fromStorage],
    identity.installationId,
  );

  if (chosen) {
    if (!fromMeta || fromMeta.updatedAt !== chosen.updatedAt) {
      await driver.putMeta(LICENSE_STATE_STORAGE_KEY, chosen);
    }
    if (!fromStorage || fromStorage.updatedAt !== chosen.updatedAt) {
      safeSave(LICENSE_STATE_STORAGE_KEY, chosen);
    }
    if (!fromNative || fromNative.updatedAt !== chosen.updatedAt) {
      await writeNativeJsonFile(LICENSE_STATE_NATIVE_FILE, chosen);
    }
    return chosen;
  }

  const nowMs = Date.now();
  const initial: InstallationPersistedState = {
    version: 1,
    installationId: identity.installationId,
    trialConsumed: false,
    trialStartedAt: null,
    trialEndsAt: null,
    maxSeenClockMs: nowMs,
    clockRollbackDetected: false,
    lifetimeLicense: null,
    pendingPaymentDeclaration: null,
    consumedCodeHashes: [],
    consumedNonces: [],
    updatedAt: new Date(nowMs).toISOString(),
  };

  await saveInstallationState(initial, driver);
  return initial;
}

export async function saveInstallationState(
  state: InstallationPersistedState,
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<void> {
  await driver.putMeta(LICENSE_STATE_STORAGE_KEY, state);
  safeSave(LICENSE_STATE_STORAGE_KEY, state);
  await writeNativeJsonFile(LICENSE_STATE_NATIVE_FILE, state);
}

export function computeLicenseIntegritySeal(params: {
  installationSecret: string;
  installationId: string;
  boutiqueId: string;
  codeHash: string;
}): string {
  return sha256HexSync(
    `${params.installationSecret}|${params.installationId}|${params.boutiqueId}|${params.codeHash}|BTK-PRO-3000`,
  );
}

export function formatRemainingDurationLabel(remainingMs: number): string {
  if (remainingMs <= 0) return '00h 00m';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
}

/**
 * Active l'essai gratuit unique de 48 heures pour cette installation.
 * Si un essai a déjà été utilisé sur cette installation, renvoie simplement la fenêtre existante
 * (impossible de réinitialiser l'essai en créant une nouvelle boutique sur le même appareil).
 */
export async function activateSingleInstallationTrial(
  nowMs: number = Date.now(),
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<InstallationPersistedState> {
  const state = await loadInstallationState(driver);
  const rollback = nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < state.maxSeenClockMs;
  const nextMaxSeen = Math.max(state.maxSeenClockMs, nowMs);

  if (state.trialConsumed && state.trialStartedAt && state.trialEndsAt) {
    if (nextMaxSeen !== state.maxSeenClockMs || (rollback && !state.clockRollbackDetected)) {
      const updated: InstallationPersistedState = {
        ...state,
        maxSeenClockMs: nextMaxSeen,
        clockRollbackDetected: state.clockRollbackDetected || rollback,
        updatedAt: new Date(nextMaxSeen).toISOString(),
      };
      await saveInstallationState(updated, driver);
      return updated;
    }
    return state;
  }

  const startIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const endIso = new Date(nowMs + TRIAL_DURATION_MS).toISOString().replace(/\.\d{3}Z$/, 'Z');

  const updated: InstallationPersistedState = {
    ...state,
    trialConsumed: true,
    trialStartedAt: startIso,
    trialEndsAt: endIso,
    maxSeenClockMs: nextMaxSeen,
    clockRollbackDetected: state.clockRollbackDetected || rollback,
    updatedAt: startIso,
  };
  await saveInstallationState(updated, driver);
  return updated;
}

/**
 * Enregistre uniquement une déclaration manuelle de paiement (ORANGE_MONEY ou MAX_IT) côté local.
 * IMPORTANT : ne débloque JAMAIS l'accès à vie automatiquement.
 */
export async function recordLifetimePaymentDeclaration(
  params: {
    boutiqueId: string;
    reference: string;
    paymentMethod?: LifetimePaymentMethod;
    proofFileName?: string | null;
    requestId?: string;
    requestCodeHash?: string;
    encryptedProofFileName?: string | null;
    encryptedEnvelope?: string | null;
    nowMs?: number;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<
  | { ok: true; declaration: OrangeMoneyPaymentDeclaration; state: InstallationPersistedState }
  | { ok: false; error: string }
> {
  const method: LifetimePaymentMethod =
    params.paymentMethod === 'MAX_IT' ? 'MAX_IT' : 'ORANGE_MONEY';
  const methodLabel = method === 'MAX_IT' ? 'Max it Burkina' : 'Orange Money';
  const trimmedRef = String(params.reference || '').trim();
  if (trimmedRef.length < 4) {
    return {
      ok: false,
      error: `Veuillez saisir la référence de votre transaction ${methodLabel} (au moins 4 caractères) avant de déclarer votre paiement.`,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const state = await loadInstallationState(driver);
  const prefix = method === 'MAX_IT' ? 'MX-PRO' : 'OM-PRO';
  const requestId = params.requestId?.trim() || generateActivationRequestId(nowMs);
  const requestCodeHash =
    params.requestCodeHash?.trim().toLowerCase() ||
    sha256HexSync(generateCryptographicRequestCode());

  const promo = getNewYearPromoSnapshot(nowMs);
  const effectiveAmountFCFA = promo.effectivePriceFCFA;

  const declaration: OrangeMoneyPaymentDeclaration = {
    declarationId: `${prefix}-${nowMs.toString(36).toUpperCase().slice(-6)}`,
    requestId,
    requestCodeHash,
    encryptedProofFileName: params.encryptedProofFileName ?? null,
    encryptedEnvelope: params.encryptedEnvelope ?? null,
    boutiqueId: params.boutiqueId,
    installationId: state.installationId,
    amountFCFA: effectiveAmountFCFA,
    paymentMethod: method,
    orangeMoneyCode:
      method === 'MAX_IT'
        ? `MAXIT-${OFFICIAL_MAXIT_QR_MERCHANT_ID}`
        : promo.orangeMoneyUssdCode,
    transactionReference: trimmedRef,
    proofFileName: params.proofFileName?.trim() || null,
    declaredAt: new Date(nowMs).toISOString(),
    status: 'EN_ATTENTE_VALIDATION_PROPRIETAIRE',
  };

  const nextState: InstallationPersistedState = {
    ...state,
    pendingPaymentDeclaration: declaration,
    maxSeenClockMs: Math.max(state.maxSeenClockMs, nowMs),
    updatedAt: new Date(nowMs).toISOString(),
  };
  await saveInstallationState(nextState, driver);

  return { ok: true, declaration, state: nextState };
}

/**
 * Crée une demande sécurisée d'activation avec un code unique aléatoire (128 bits)
 * qui n'est JAMAIS stocké en clair ni affiché à l'écran du commerçant.
 * Seules l'empreinte SHA-256 (requestCodeHash) et l'enveloppe PDF chiffrée (BTKENC1)
 * réservée au propriétaire sont conservées localement.
 */
export async function createEncryptedPaymentProofRequest(
  params: {
    boutiqueId: string;
    boutiqueName: string;
    boutiqueCity: string;
    boutiqueLocation?: string;
    merchantName: string;
    merchantPhone: string;
    photoDataUrl?: string | null;
    paymentMethod: LifetimePaymentMethod;
    reference: string;
    proofFileName?: string | null;
    nowMs?: number;
    ownerPublicKeyJwk?: JsonWebKey;
    ownerWhatsAppNumber?: string;
    forceNewRequest?: boolean;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<
  | {
      ok: true;
      proof: GeneratedEncryptedProofPdf;
      declaration: OrangeMoneyPaymentDeclaration;
      state: InstallationPersistedState;
    }
  | { ok: false; error: string }
> {
  const method: LifetimePaymentMethod =
    params.paymentMethod === 'MAX_IT' ? 'MAX_IT' : 'ORANGE_MONEY';
  const methodLabel = method === 'MAX_IT' ? 'Max it Burkina' : 'Orange Money';
  const trimmedRef = String(params.reference || '').trim();
  if (trimmedRef.length < 4) {
    return {
      ok: false,
      error: `Veuillez saisir la référence de votre transaction ${methodLabel} (au moins 4 caractères).`,
    };
  }

  const state = await loadInstallationState(driver);
  const existing = state.pendingPaymentDeclaration;
  const canReuseExisting =
    !params.forceNewRequest &&
    existing &&
    existing.boutiqueId === params.boutiqueId &&
    existing.installationId === state.installationId &&
    (existing.paymentMethod ?? 'ORANGE_MONEY') === method &&
    existing.transactionReference === trimmedRef &&
    Boolean(existing.requestId) &&
    Boolean(existing.requestCodeHash) &&
    Boolean(existing.encryptedEnvelope);

  if (canReuseExisting && existing && existing.requestId && existing.requestCodeHash && existing.encryptedEnvelope) {
    const fileName = existing.encryptedProofFileName || formatProofFileName(existing.requestId);
    const existingAmountFCFA = existing.amountFCFA || LIFETIME_PRICE_FCFA;
    const existingPromo = getNewYearPromoSnapshot(Date.parse(existing.declaredAt));
    const existingPromoSuffix =
      existingAmountFCFA < LIFETIME_PRICE_FCFA && existingPromo.active
        ? ` (Offre Nouvel An 2027 -${existingPromo.discountPercent} %, ${existingPromo.maxSlots} premiers inscrits)`
        : '';
    const wrapperPdfBytes = buildEncryptedProofWrapperPdfBytes({
      requestId: existing.requestId,
      declaredAt: existing.declaredAt,
      envelope: existing.encryptedEnvelope,
      amountFCFA: existingAmountFCFA,
    });
    const whatsAppMessage = [
      `Bonjour, j’ai terminé mon paiement de ${existingAmountFCFA.toLocaleString('fr-FR')} F CFA${existingPromoSuffix} pour la licence à vie BOUTIKA-Pro et j’attends votre validation.`,
      `• Boutique : ${params.boutiqueName.trim() || 'Ma Boutique'}`,
      `• N° de suivi : ${existing.requestId}`,
      `• Moyen de paiement : ${methodLabel}`,
      `• Référence de paiement : ${existing.transactionReference}`,
      `Merci de vérifier mon paiement et de m’envoyer mon code d’activation.`,
    ].join('\n');
    const ownerNumber = (params.ownerWhatsAppNumber || '').replace(/[^\d]/g, '') || '22645023040';
    const whatsAppUrl = `https://wa.me/${ownerNumber}?text=${encodeURIComponent(whatsAppMessage)}`;

    return {
      ok: true,
      proof: {
        fileName,
        wrapperPdfBytes,
        envelope: existing.encryptedEnvelope,
        requestId: existing.requestId,
        requestCodeHash: existing.requestCodeHash,
        whatsAppMessage,
        whatsAppUrl,
        ownerWhatsAppNumber: ownerNumber,
      },
      declaration: existing,
      state,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const promo = getNewYearPromoSnapshot(nowMs);
  const declaredAt = new Date(nowMs).toISOString();
  const requestId = generateActivationRequestId(nowMs);
  // Code secret éphémère en mémoire uniquement : jamais affiché ni sauvegardé en clair !
  const ephemeralSecretRequestCode = generateCryptographicRequestCode();
  const promoLabel = promo.active
    ? `Offre Nouvel An 2027 -${promo.discountPercent} %, ${promo.maxSlots} premiers inscrits`
    : undefined;

  let proof: GeneratedEncryptedProofPdf;
  try {
    proof = await generateEncryptedActivationProofPdf({
      requestId,
      requestCode: ephemeralSecretRequestCode,
      declaredAt,
      paymentMethod: method,
      transactionReference: trimmedRef,
      merchantName: params.merchantName,
      merchantPhone: params.merchantPhone,
      boutiqueName: params.boutiqueName,
      boutiqueCity: params.boutiqueCity,
      boutiqueLocation: params.boutiqueLocation,
      boutiqueId: params.boutiqueId,
      installationId: state.installationId,
      photoDataUrl: params.photoDataUrl,
      amountFCFA: promo.effectivePriceFCFA,
      promoLabel,
      ownerPublicKeyJwk: params.ownerPublicKeyJwk,
      ownerWhatsAppNumber: params.ownerWhatsAppNumber,
    });
  } catch {
    return {
      ok: false,
      error: 'Impossible de préparer votre confirmation de paiement pour le moment. Réessayez.',
    };
  }

  const recorded = await recordLifetimePaymentDeclaration(
    {
      boutiqueId: params.boutiqueId,
      reference: trimmedRef,
      paymentMethod: method,
      proofFileName: params.proofFileName,
      requestId: proof.requestId,
      requestCodeHash: proof.requestCodeHash,
      encryptedProofFileName: proof.fileName,
      encryptedEnvelope: proof.envelope,
      nowMs,
    },
    driver,
  );

  if (!recorded.ok) {
    return recorded;
  }

  return {
    ok: true,
    proof,
    declaration: recorded.declaration,
    state: recorded.state,
  };
}

/**
 * Alias rétrocompatible vers recordLifetimePaymentDeclaration.
 */
export async function recordOrangeMoneyPaymentDeclaration(
  params: {
    boutiqueId: string;
    reference: string;
    paymentMethod?: LifetimePaymentMethod;
    proofFileName?: string | null;
    nowMs?: number;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
) {
  return recordLifetimePaymentDeclaration(params, driver);
}

export async function activateLifetimeLicenseWithCode(
  params: {
    code: string;
    boutiqueId: string;
    nowMs?: number;
    publicKeyJwkOverride?: JsonWebKey;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<
  | {
      ok: true;
      record: LifetimeLicenseRecord;
      state: InstallationPersistedState;
    }
  | {
      ok: false;
      error: string;
    }
> {
  const identity = await ensureInstallationIdentity(driver);
  const state = await loadInstallationState(driver);
  const nowMs = params.nowMs ?? Date.now();

  const normalizedCandidate = String(params.code || '').replace(/\s+/g, '').trim();
  const candidateHash = normalizedCandidate ? sha256HexSync(normalizedCandidate) : '';
  const consumedHashes = Array.isArray(state.consumedCodeHashes) ? state.consumedCodeHashes : [];
  const consumedNonces = Array.isArray(state.consumedNonces) ? state.consumedNonces : [];

  if (
    candidateHash &&
    (consumedHashes.includes(candidateHash) || state.lifetimeLicense?.codeHash === candidateHash)
  ) {
    return {
      ok: false,
      error:
        'Ce code d’activation a déjà été utilisé sur cette installation et ne peut pas être réutilisé.',
    };
  }

  const personalCode = normalizePersonalRequestCode(params.code);
  if (personalCode) {
    const personalCodeHash = sha256HexSync(personalCode);
    if (
      consumedHashes.includes(personalCodeHash) ||
      state.lifetimeLicense?.codeHash === personalCodeHash
    ) {
      return {
        ok: false,
        error:
          'Ce code d’activation personnel a déjà été utilisé sur cette installation et ne peut pas être réutilisé.',
      };
    }

    const pending = state.pendingPaymentDeclaration;
    if (!pending || !pending.requestCodeHash) {
      return {
        ok: false,
        error:
          'Aucune demande de paiement avec code personnel n’est enregistrée sur cet appareil. Veuillez d’abord déclarer votre paiement et envoyer votre document sur WhatsApp Business.',
      };
    }

    if (pending.installationId && pending.installationId !== identity.installationId) {
      return {
        ok: false,
        error:
          'Cette demande de paiement appartient à une autre installation et ne peut pas être validée sur cet appareil.',
      };
    }

    if (pending.boutiqueId && pending.boutiqueId !== params.boutiqueId) {
      return {
        ok: false,
        error:
          'Ce code d’activation personnel est lié à une autre boutique et ne peut pas être utilisé ici.',
      };
    }

    if (personalCodeHash !== pending.requestCodeHash.trim().toLowerCase()) {
      return {
        ok: false,
        error:
          'Code d’activation personnel incorrect. Vérifiez le code exact reçu du propriétaire sur WhatsApp Business après validation de votre paiement.',
      };
    }

    const integritySeal = computeLicenseIntegritySeal({
      installationSecret: identity.installationSecret,
      installationId: identity.installationId,
      boutiqueId: params.boutiqueId,
      codeHash: personalCodeHash,
    });

    const nonce = pending.requestId ? `REQ-${pending.requestId}` : `PERSONAL-${personalCodeHash.slice(0, 12).toUpperCase()}`;
    const record: LifetimeLicenseRecord = {
      version: 1,
      productCode: LIFETIME_OFFER_PRODUCT_CODE,
      offerName: LIFETIME_OFFER_NAME,
      priceFCFA: LIFETIME_PRICE_FCFA,
      installationId: identity.installationId,
      boutiqueId: params.boutiqueId,
      activationMethod: 'PERSONAL_PDF_CODE',
      activationCode: personalCode,
      codeHash: personalCodeHash,
      nonce,
      issuedAt: pending.declaredAt || new Date(nowMs).toISOString(),
      activatedAt: new Date(nowMs).toISOString(),
      integritySeal,
      ...(pending.requestId ? { requestId: pending.requestId } : {}),
      requestCodeHash: personalCodeHash,
    };

    const nextState: InstallationPersistedState = {
      ...state,
      lifetimeLicense: record,
      pendingPaymentDeclaration: null,
      consumedCodeHashes: Array.from(new Set([...consumedHashes, personalCodeHash])),
      consumedNonces: Array.from(new Set([...consumedNonces, nonce])),
      maxSeenClockMs: Math.max(state.maxSeenClockMs, nowMs),
      updatedAt: new Date(nowMs).toISOString(),
    };
    await saveInstallationState(nextState, driver);

    return { ok: true, record, state: nextState };
  }

  const verification = await verifyLifetimeActivationCode({
    code: params.code,
    expectedInstallationId: identity.installationId,
    expectedBoutiqueId: params.boutiqueId,
    expectedRequestId: state.pendingPaymentDeclaration?.requestId ?? null,
    expectedRequestCodeHash: state.pendingPaymentDeclaration?.requestCodeHash ?? null,
    publicKeyJwkOverride: params.publicKeyJwkOverride,
  });

  if (verification.ok === false) {
    return { ok: false, error: verification.error };
  }

  const codeHash = sha256HexSync(verification.normalizedCode);

  if (
    consumedHashes.includes(codeHash) ||
    consumedNonces.includes(verification.payload.nonce) ||
    state.lifetimeLicense?.codeHash === codeHash
  ) {
    return {
      ok: false,
      error:
        'Ce code d’activation a déjà été utilisé sur cette installation et ne peut pas être réutilisé.',
    };
  }

  const integritySeal = computeLicenseIntegritySeal({
    installationSecret: identity.installationSecret,
    installationId: identity.installationId,
    boutiqueId: params.boutiqueId,
    codeHash,
  });

  const record: LifetimeLicenseRecord = {
    version: 1,
    productCode: LIFETIME_OFFER_PRODUCT_CODE,
    offerName: LIFETIME_OFFER_NAME,
    priceFCFA: LIFETIME_PRICE_FCFA,
    installationId: identity.installationId,
    boutiqueId: params.boutiqueId,
    activationMethod: 'SIGNED_BTK1',
    activationCode: verification.normalizedCode,
    codeHash,
    nonce: verification.payload.nonce,
    issuedAt: verification.payload.issuedAt,
    activatedAt: new Date(nowMs).toISOString(),
    integritySeal,
    ...(verification.payload.requestId ? { requestId: verification.payload.requestId } : {}),
    ...(verification.payload.requestCodeHash
      ? { requestCodeHash: verification.payload.requestCodeHash }
      : {}),
  };

  const nextState: InstallationPersistedState = {
    ...state,
    lifetimeLicense: record,
    pendingPaymentDeclaration: null,
    consumedCodeHashes: Array.from(new Set([...consumedHashes, codeHash])),
    consumedNonces: Array.from(new Set([...consumedNonces, verification.payload.nonce])),
    maxSeenClockMs: Math.max(state.maxSeenClockMs, nowMs),
    updatedAt: new Date(nowMs).toISOString(),
  };
  await saveInstallationState(nextState, driver);

  return { ok: true, record, state: nextState };
}

/**
 * Valide et applique une réponse distante contenant une licence individuelle signée (ECDSA P-256).
 * Aucun code maître partagé : la réponse doit correspondre exactement à l'installation locale.
 */
export async function applyRemoteSignedLicenseResponse(
  params: {
    response: RemoteSignedLicenseResponse;
    boutiqueId: string;
    nowMs?: number;
    publicKeyJwkOverride?: JsonWebKey;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<
  | { ok: true; record: LifetimeLicenseRecord; state: InstallationPersistedState }
  | { ok: false; status: 'pending' | 'not_found' | 'revoked' | 'invalid'; error: string }
> {
  const { response } = params;
  const identity = await ensureInstallationIdentity(driver);

  if (!response || typeof response !== 'object') {
    return {
      ok: false,
      status: 'invalid',
      error: 'Réponse de licence distante invalide.',
    };
  }
  if (response.status === 'pending') {
    return {
      ok: false,
      status: 'pending',
      error:
        response.message ||
        'Votre paiement est encore en cours de vérification par le propriétaire.',
    };
  }
  if (response.status === 'revoked') {
    return {
      ok: false,
      status: 'revoked',
      error:
        response.message ||
        'Cette licence a été révoquée ou transférée vers un autre appareil.',
    };
  }
  if (response.status === 'not_found' || (!response.ok && !response.activationCode)) {
    return {
      ok: false,
      status: 'not_found',
      error:
        response.message ||
        `Aucune licence signée trouvée pour cette installation (${identity.installationId}).`,
    };
  }
  if (
    response.installationId &&
    response.installationId.trim() !== identity.installationId
  ) {
    return {
      ok: false,
      status: 'invalid',
      error: `Licence distante refusée : elle est émise pour ${response.installationId}, pas pour cet appareil (${identity.installationId}).`,
    };
  }
  if (!response.activationCode) {
    return {
      ok: false,
      status: 'invalid',
      error: 'Aucun code individuel signé n’est présent dans la réponse distante.',
    };
  }

  const activated = await activateLifetimeLicenseWithCode(
    {
      code: response.activationCode,
      boutiqueId: params.boutiqueId,
      nowMs: params.nowMs,
      publicKeyJwkOverride: params.publicKeyJwkOverride,
    },
    driver,
  );
  if (!activated.ok) {
    return { ok: false, status: 'invalid', error: activated.error };
  }
  return activated;
}

/**
 * Interrogation optionnelle du serveur pour récupérer une licence individuelle déjà signée
 * pour cet installationId. Ne bloque jamais le démarrage et n'exige aucune synchro Cloud.
 */
export async function checkRemoteLicenseActivation(
  params: {
    boutiqueId: string;
    endpointUrl?: string;
    fetchImpl?: typeof fetch;
    nowMs?: number;
    publicKeyJwkOverride?: JsonWebKey;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<
  | { ok: true; record: LifetimeLicenseRecord; state: InstallationPersistedState }
  | {
      ok: false;
      status: 'pending' | 'not_found' | 'revoked' | 'invalid' | 'offline';
      error: string;
    }
> {
  const identity = await ensureInstallationIdentity(driver);
  const fetcher = params.fetchImpl ?? globalThis.fetch;
  if (typeof fetcher !== 'function') {
    return {
      ok: false,
      status: 'offline',
      error: 'Connexion réseau indisponible. Vous pouvez toujours coller votre code BTK1 hors ligne.',
    };
  }

  const endpoint = params.endpointUrl || '/api/license/remote-status';
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        installationId: identity.installationId,
        boutiqueId: params.boutiqueId,
      }),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 'offline',
        error: `Serveur d'activation indisponible (HTTP ${res.status}). Vous pouvez activer votre code BTK1 hors ligne.`,
      };
    }
    const payload = (await res.json()) as RemoteSignedLicenseResponse;
    return applyRemoteSignedLicenseResponse(
      {
        response: payload,
        boutiqueId: params.boutiqueId,
        nowMs: params.nowMs,
        publicKeyJwkOverride: params.publicKeyJwkOverride,
      },
      driver,
    );
  } catch {
    return {
      ok: false,
      status: 'offline',
      error:
        'Impossible de joindre le serveur d’activation (hors ligne). Vous pouvez saisir votre code individuel BTK1 sans Internet.',
    };
  }
}

async function isLifetimeLicenseRecordAuthentic(params: {
  record: LifetimeLicenseRecord | null | undefined;
  identity: InstallationIdentity;
  expectedBoutiqueId?: string | null;
  publicKeyJwkOverride?: JsonWebKey;
}): Promise<{ valid: boolean; reason: string | null }> {
  const { record, identity, expectedBoutiqueId, publicKeyJwkOverride } = params;
  if (!record) return { valid: false, reason: null };

  if (record.installationId !== identity.installationId) {
    return {
      valid: false,
      reason: `Cette licence à vie appartient à une autre installation (${record.installationId}) et a été bloquée sur cet appareil (${identity.installationId}).`,
    };
  }

  if (expectedBoutiqueId && record.boutiqueId && record.boutiqueId !== expectedBoutiqueId) {
    return {
      valid: false,
      reason: 'Cette licence est liée à une autre boutique et ne peut pas être réutilisée par simple copie.',
    };
  }

  if (record.activationMethod === 'PERSONAL_PDF_CODE') {
    const normalizedPersonal = normalizePersonalRequestCode(record.activationCode);
    if (!normalizedPersonal) {
      return {
        valid: false,
        reason: 'Format du code d’activation personnel invalide.',
      };
    }
    const expectedCodeHash = sha256HexSync(normalizedPersonal);
    if (
      expectedCodeHash !== record.codeHash ||
      (record.requestCodeHash && expectedCodeHash !== record.requestCodeHash.trim().toLowerCase())
    ) {
      return {
        valid: false,
        reason: 'Altération détectée sur le code de licence personnelle locale.',
      };
    }
    const expectedSeal = computeLicenseIntegritySeal({
      installationSecret: identity.installationSecret,
      installationId: identity.installationId,
      boutiqueId: record.boutiqueId,
      codeHash: expectedCodeHash,
    });
    if (expectedSeal !== record.integritySeal) {
      return {
        valid: false,
        reason:
          'Sceau d’intégrité local invalide : copie ou restauration provenant d’un autre appareil détectée.',
      };
    }
    return { valid: true, reason: null };
  }

  const cryptoCheck = await verifyLifetimeActivationCode({
    code: record.activationCode,
    expectedInstallationId: identity.installationId,
    expectedBoutiqueId: expectedBoutiqueId ?? record.boutiqueId,
    expectedRequestId: record.requestId ?? null,
    expectedRequestCodeHash: record.requestCodeHash ?? null,
    publicKeyJwkOverride,
  });
  if (!cryptoCheck.ok) {
    return { valid: false, reason: cryptoCheck.error };
  }

  const expectedCodeHash = sha256HexSync(cryptoCheck.normalizedCode);
  if (expectedCodeHash !== record.codeHash) {
    return {
      valid: false,
      reason: 'Altération détectée sur le code de licence locale.',
    };
  }

  const expectedSeal = computeLicenseIntegritySeal({
    installationSecret: identity.installationSecret,
    installationId: identity.installationId,
    boutiqueId: record.boutiqueId,
    codeHash: expectedCodeHash,
  });
  if (expectedSeal !== record.integritySeal) {
    return {
      valid: false,
      reason:
        'Sceau d’intégrité local invalide : copie ou restauration provenant d’un autre appareil détectée.',
    };
  }

  return { valid: true, reason: null };
}

export async function evaluateInstallationLicense(
  params: {
    shop?: PersistedIsolatedShop | null;
    nowMs?: number;
    publicKeyJwkOverride?: JsonWebKey;
  } = {},
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<InstallationLicenseSnapshot> {
  const identity = await ensureInstallationIdentity(driver);
  const state = await loadInstallationState(driver);
  const nowMs = params.nowMs ?? Date.now();
  const rollback = nowMs + CLOCK_ROLLBACK_TOLERANCE_MS < state.maxSeenClockMs;
  const monotonicNowMs = Math.max(nowMs, state.maxSeenClockMs);

  if (monotonicNowMs > state.maxSeenClockMs || (rollback && !state.clockRollbackDetected)) {
    await saveInstallationState(
      {
        ...state,
        maxSeenClockMs: monotonicNowMs,
        clockRollbackDetected: state.clockRollbackDetected || rollback,
        updatedAt: new Date(monotonicNowMs).toISOString(),
      },
      driver,
    );
  }

  const shop = params.shop ?? null;

  // 1. Détection de copie / restauration depuis une autre installation
  if (shop?.importedForeignLicense) {
    return {
      status: 'clone_locked',
      isUnlocked: false,
      installationId: identity.installationId,
      trialStartedAt: state.trialStartedAt,
      trialEndsAt: state.trialEndsAt,
      remainingMs: 0,
      remainingLabel: '00h 00m',
      lifetimeActivatedAt: null,
      pendingPaymentDeclaration: state.pendingPaymentDeclaration,
      lockReason:
        shop.importedForeignLicense.reason ||
        'Copie détectée depuis un autre appareil. Vos données commerciales sont préservées mais l’accès nécessite votre propre activation.',
      clockRollbackDetected: state.clockRollbackDetected || rollback,
    };
  }

  // 2. Vérifier une éventuelle licence stockée dans la boutique ou sur l'installation
  if (shop?.lifetimeLicense) {
    const shopCheck = await isLifetimeLicenseRecordAuthentic({
      record: shop.lifetimeLicense,
      identity,
      expectedBoutiqueId: shop.boutiqueId,
      publicKeyJwkOverride: params.publicKeyJwkOverride,
    });
    if (!shopCheck.valid) {
      return {
        status: 'clone_locked',
        isUnlocked: false,
        installationId: identity.installationId,
        trialStartedAt: state.trialStartedAt,
        trialEndsAt: state.trialEndsAt,
        remainingMs: 0,
        remainingLabel: '00h 00m',
        lifetimeActivatedAt: null,
        pendingPaymentDeclaration: state.pendingPaymentDeclaration,
        lockReason:
          shopCheck.reason ||
          'Licence locale non conforme à cette installation. Vos données commerciales restent intactes.',
        clockRollbackDetected: state.clockRollbackDetected || rollback,
      };
    }

    return {
      status: 'lifetime_active',
      isUnlocked: true,
      installationId: identity.installationId,
      trialStartedAt: state.trialStartedAt,
      trialEndsAt: state.trialEndsAt,
      remainingMs: Number.POSITIVE_INFINITY,
      remainingLabel: 'Illimité · À vie',
      lifetimeActivatedAt: shop.lifetimeLicense.activatedAt,
      pendingPaymentDeclaration: null,
      lockReason: null,
      clockRollbackDetected: false,
    };
  }

  if (state.lifetimeLicense) {
    const deviceCheck = await isLifetimeLicenseRecordAuthentic({
      record: state.lifetimeLicense,
      identity,
      expectedBoutiqueId: shop ? shop.boutiqueId : null,
      publicKeyJwkOverride: params.publicKeyJwkOverride,
    });
    if (deviceCheck.valid) {
      return {
        status: 'lifetime_active',
        isUnlocked: true,
        installationId: identity.installationId,
        trialStartedAt: state.trialStartedAt,
        trialEndsAt: state.trialEndsAt,
        remainingMs: Number.POSITIVE_INFINITY,
        remainingLabel: 'Illimité · À vie',
        lifetimeActivatedAt: state.lifetimeLicense.activatedAt,
        pendingPaymentDeclaration: null,
        lockReason: null,
        clockRollbackDetected: false,
      };
    }
  }

  // 3. Essai gratuit unique de 48h
  const startIso = state.trialStartedAt ?? shop?.subscription.startDate ?? null;
  const endIso =
    state.trialEndsAt ??
    (shop?.subscription.planId === 'decouverte' ? shop.subscription.expirationDate : null);

  if (!startIso || !endIso) {
    return {
      status: 'trial_expired',
      isUnlocked: false,
      installationId: identity.installationId,
      trialStartedAt: state.trialStartedAt,
      trialEndsAt: state.trialEndsAt,
      remainingMs: 0,
      remainingLabel: '00h 00m',
      lifetimeActivatedAt: null,
      pendingPaymentDeclaration: state.pendingPaymentDeclaration,
      lockReason:
        'Période d’essai gratuit non active sur cette installation. Activez votre accès à vie (3 000 F CFA).',
      clockRollbackDetected: state.clockRollbackDetected || rollback,
    };
  }

  const endMs = Date.parse(endIso);
  const startMs = Date.parse(startIso);
  const cappedEndMs = Number.isFinite(startMs)
    ? Math.min(Number.isFinite(endMs) ? endMs : startMs + TRIAL_DURATION_MS, startMs + TRIAL_DURATION_MS)
    : endMs;

  const remainingMs = Number.isFinite(cappedEndMs) ? Math.max(0, cappedEndMs - monotonicNowMs) : 0;
  const effectiveEndIso = Number.isFinite(cappedEndMs)
    ? new Date(cappedEndMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
    : endIso;

  if (remainingMs > 0) {
    return {
      status: 'trial_active',
      isUnlocked: true,
      installationId: identity.installationId,
      trialStartedAt: startIso,
      trialEndsAt: effectiveEndIso,
      remainingMs,
      remainingLabel: formatRemainingDurationLabel(remainingMs),
      lifetimeActivatedAt: null,
      pendingPaymentDeclaration: state.pendingPaymentDeclaration,
      lockReason: null,
      clockRollbackDetected: state.clockRollbackDetected || rollback,
    };
  }

  return {
    status: 'trial_expired',
    isUnlocked: false,
    installationId: identity.installationId,
    trialStartedAt: startIso,
    trialEndsAt: effectiveEndIso,
    remainingMs: 0,
    remainingLabel: '00h 00m',
    lifetimeActivatedAt: null,
    pendingPaymentDeclaration: state.pendingPaymentDeclaration,
    lockReason:
      'Votre essai gratuit de 48 heures est terminé. Toutes vos données commerciales sont conservées en sécurité.',
    clockRollbackDetected: state.clockRollbackDetected || rollback,
  };
}
