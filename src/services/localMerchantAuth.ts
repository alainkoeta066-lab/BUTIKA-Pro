import { slugifyBoutique } from '../data/boutikaSeed';
import type {
  BoutiqueProfile,
  LocalMerchantAccount,
  LocalSessionRecord,
  PaymentMethodBF,
  PlanId,
  SubscriptionPlan,
} from '../types/boutika';
import { sha256HexSync } from '../utils/ownerSecurity';
import { normalizePhoneWithCountry } from '../utils/phoneCountry';
import { createDefaultShopLockConfig } from '../utils/shopLock';
import { addExactDurationIso, clampTrialExpirationDate, toSubscriptionIsoUtc } from '../utils/trialLimits';
import {
  activateSingleInstallationTrial,
  loadInstallationState,
} from './installationLicense';
import {
  clearActiveLocalSession,
  getActiveLocalSession,
  getLocalShopDbDriver,
  loadIsolatedShop,
  saveIsolatedShop,
  setActiveLocalSession,
  type LocalShopDbDriver,
  type PersistedIsolatedShop,
} from './localShopDatabase';

export const MIN_LOCAL_ACCOUNT_PIN_LENGTH = 4;
export const MAX_LOCAL_ACCOUNT_PIN_LENGTH = 12;
export const MAX_PIN_LOGIN_ATTEMPTS = 5;
export const PIN_LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const PBKDF2_PIN_ITERATIONS = 100_000;
const FALLBACK_HASH_ITERATIONS = 5_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function generateCryptoSaltHex(byteLen: number = 16): string {
  const buf = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < buf.length; i += 1) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(buf);
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function validateLocalAccountPin(pin: string): { valid: boolean; reason: string | null } {
  if (typeof pin !== 'string') {
    return { valid: false, reason: 'Code PIN invalide.' };
  }
  const trimmed = pin.trim();
  if (trimmed.length < MIN_LOCAL_ACCOUNT_PIN_LENGTH) {
    return {
      valid: false,
      reason: `Le code PIN doit contenir au moins ${MIN_LOCAL_ACCOUNT_PIN_LENGTH} chiffres ou caractères.`,
    };
  }
  if (trimmed.length > MAX_LOCAL_ACCOUNT_PIN_LENGTH) {
    return {
      valid: false,
      reason: `Le code PIN ne doit pas dépasser ${MAX_LOCAL_ACCOUNT_PIN_LENGTH} caractères.`,
    };
  }
  if (/^\d+$/.test(trimmed) && new Set(trimmed.split('')).size === 1) {
    return {
      valid: false,
      reason: 'Choisissez un code PIN plus sûr (évitez un code composé uniquement du même chiffre).',
    };
  }
  return { valid: true, reason: null };
}

export async function deriveLocalPinHash(
  pin: string,
  saltHex: string,
  kdfOverride?: 'pbkdf2-sha256-v1' | 'iter-sha256-v1',
  iterationsOverride?: number,
): Promise<{
  hash: string;
  kdf: 'pbkdf2-sha256-v1' | 'iter-sha256-v1';
  iterations: number;
}> {
  const normalizedPin = pin.trim();
  const canUsePbkdf2 =
    kdfOverride !== 'iter-sha256-v1' &&
    typeof crypto !== 'undefined' &&
    Boolean(crypto.subtle) &&
    typeof crypto.subtle.importKey === 'function' &&
    typeof crypto.subtle.deriveBits === 'function';

  if (canUsePbkdf2) {
    const iterations = iterationsOverride ?? PBKDF2_PIN_ITERATIONS;
    try {
      const saltBytes = hexToBytes(saltHex);
      const saltBuffer = saltBytes.buffer.slice(
        saltBytes.byteOffset,
        saltBytes.byteOffset + saltBytes.byteLength,
      ) as ArrayBuffer;
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(`boutika-local-pin:${normalizedPin}`),
        { name: 'PBKDF2' },
        false,
        ['deriveBits'],
      );
      const derived = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: saltBuffer,
          iterations,
          hash: 'SHA-256',
        },
        keyMaterial,
        256,
      );
      return {
        hash: bytesToHex(new Uint8Array(derived)),
        kdf: 'pbkdf2-sha256-v1',
        iterations,
      };
    } catch {
      // Repli vers SHA-256 itéré si crypto.subtle est bloqué
    }
  }

  const iterations = iterationsOverride ?? FALLBACK_HASH_ITERATIONS;
  let state = sha256HexSync(`boutika-local-pin-v1:${saltHex}:${normalizedPin}`);
  for (let i = 0; i < iterations; i += 1) {
    state = sha256HexSync(`${state}:${saltHex}:${i}`);
  }
  return {
    hash: state,
    kdf: 'iter-sha256-v1',
    iterations,
  };
}

export async function verifyStoredPinHash(
  pin: string,
  account: Pick<LocalMerchantAccount, 'pinHash' | 'pinSalt' | 'pinKdf' | 'pinIterations'>,
): Promise<boolean> {
  if (!pin || !account.pinHash || !account.pinSalt) return false;
  const derived = await deriveLocalPinHash(
    pin,
    account.pinSalt,
    account.pinKdf,
    account.pinIterations,
  );
  return constantTimeEqualHex(derived.hash, account.pinHash);
}

export interface CreateLocalPhoneAccountInput {
  phoneRaw: string;
  countryDialCode?: string;
  pin: string;
  pinConfirm: string;
  ownerName: string;
  boutiqueName: string;
  city: string;
  address?: string;
  openingHours?: string;
  category?: string;
  notes?: string;
  photoDataUrl?: string | null;
  logoPreset?: BoutiqueProfile['logoPreset'];
  acceptedPayments?: PaymentMethodBF[];
  currency?: string;
  planId: PlanId;
  plan?: SubscriptionPlan;
}

export type CreateLocalAccountResult =
  | {
      ok: true;
      account: LocalMerchantAccount;
      shop: PersistedIsolatedShop;
      session: LocalSessionRecord;
    }
  | {
      ok: false;
      error: string;
    };

export async function createLocalPhoneAccount(
  input: CreateLocalPhoneAccountInput,
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<CreateLocalAccountResult> {
  const phoneCheck = normalizePhoneWithCountry(input.phoneRaw, input.countryDialCode ?? '+226');
  if (phoneCheck.ok === false) {
    return { ok: false, error: phoneCheck.error };
  }

  const cleanOwner = input.ownerName.trim();
  const cleanBoutiqueName = input.boutiqueName.trim();
  const cleanCity = input.city.trim();

  if (cleanOwner.length < 2) {
    return { ok: false, error: 'Veuillez saisir votre nom complet.' };
  }
  if (cleanBoutiqueName.length < 2) {
    return { ok: false, error: 'Veuillez saisir le nom de votre boutique.' };
  }
  if (cleanCity.length < 2) {
    return { ok: false, error: 'Veuillez saisir la ville de votre boutique.' };
  }

  const pinCheck = validateLocalAccountPin(input.pin);
  if (!pinCheck.valid) {
    return { ok: false, error: pinCheck.reason || 'Code PIN invalide.' };
  }
  if (input.pin.trim() !== input.pinConfirm.trim()) {
    return { ok: false, error: 'Les deux codes PIN ne correspondent pas.' };
  }

  const existingByPhone = await driver.getAccountByPhone(phoneCheck.e164);
  if (existingByPhone) {
    return {
      ok: false,
      error: `Un compte local existe déjà sur cet appareil pour le numéro ${phoneCheck.display}. Utilisez « Se connecter avec mon numéro ».`,
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const randomSuffix = generateCryptoSaltHex(3).toUpperCase();
  const slug = slugifyBoutique(cleanBoutiqueName);
  const boutiqueId = `BTK-LOC-${nowMs.toString(36).toUpperCase().slice(-5)}${randomSuffix.slice(0, 3)}`;
  const accountId = `ACC-LOC-${nowMs.toString(36).toUpperCase().slice(-5)}${randomSuffix.slice(3, 6)}`;

  const pinSalt = generateCryptoSaltHex(16);
  const derivedPin = await deriveLocalPinHash(input.pin, pinSalt);

  const account: LocalMerchantAccount = {
    accountId,
    boutiqueId,
    phoneE164: phoneCheck.e164,
    phoneNational: phoneCheck.nationalDigits,
    countryDialCode: phoneCheck.dialCode,
    phoneDisplay: phoneCheck.display,
    ownerName: cleanOwner,
    boutiqueName: cleanBoutiqueName,
    city: cleanCity,
    accountMode: 'local',
    phoneVerified: false,
    smsVerificationStatus: 'unverified',
    pinHash: derivedPin.hash,
    pinSalt,
    pinKdf: derivedPin.kdf,
    pinIterations: derivedPin.iterations,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };

  const prevInstallState = await loadInstallationState(driver);
  const trialAlreadyUsed = prevInstallState.trialConsumed;
  const installState = await activateSingleInstallationTrial(nowMs, driver);
  const hasDeviceLifetime = Boolean(installState.lifetimeLicense);

  const start =
    hasDeviceLifetime && installState.lifetimeLicense
      ? installState.lifetimeLicense.activatedAt
      : (installState.trialStartedAt ?? toSubscriptionIsoUtc(nowMs));
  const expirationDate = hasDeviceLifetime
    ? '2099-12-31T23:59:59Z'
    : (installState.trialEndsAt ?? clampTrialExpirationDate(start, addExactDurationIso(nowMs, 2)));

  const expMs = Date.parse(expirationDate);
  const trialStillActive =
    hasDeviceLifetime || (Number.isFinite(expMs) ? nowMs < expMs : !trialAlreadyUsed);

  const boutique: BoutiqueProfile = {
    id: boutiqueId,
    ownerAccountId: accountId,
    accountMode: 'local',
    createdAt: nowIso,
    subdomainSlug: slug,
    name: cleanBoutiqueName,
    logoPreset: input.logoPreset ?? 'emerald-crown',
    photoDataUrl: input.photoDataUrl ?? null,
    ownerName: cleanOwner,
    phone: phoneCheck.display,
    city: cleanCity,
    address: input.address?.trim() || cleanCity,
    openingHours: input.openingHours?.trim() || '08h00 - 20h00',
    category: input.category?.trim() || 'Commerce général',
    acceptedPayments:
      input.acceptedPayments && input.acceptedPayments.length > 0
        ? input.acceptedPayments
        : ['Espèces', 'Orange Money', 'Moov Money', 'Crédit client'],
    currency: input.currency || 'F CFA',
  };

  const today = nowIso.slice(0, 10);
  const stamp = `${today} ${nowIso.slice(11, 16)}`;

  const shop: PersistedIsolatedShop = {
    boutiqueId,
    accountId,
    accountMode: 'local',
    boutique,
    subscription: {
      planId: hasDeviceLifetime ? 'lifetime' : 'decouverte',
      status: trialStillActive ? 'Actif' : 'Expiré',
      startDate: start,
      expirationDate,
      autoRenew: false,
    },
    subscriptionPayments: [],
    ownerProfile: {
      fullName: cleanOwner,
      whatsappPhone: phoneCheck.display,
      secondaryPhone: '',
      email: '',
      notes: input.notes?.trim() || 'Boutique locale autonome BOUTIKA-Pro.',
      passwordHash: null,
      passwordSalt: null,
      updatedAt: today,
    },
    products: [],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    memories: [],
    conversations: [
      {
        id: `CONV-LOC-${nowMs.toString().slice(-5)}`,
        boutiqueId,
        title: `Assistant · ${cleanBoutiqueName}`,
        createdAt: stamp,
        updatedAt: stamp,
        messages: [
          {
            id: `ai-loc-welcome-${nowMs}`,
            sender: 'assistant',
            timestamp: stamp.slice(11, 16),
            executionMode: 'structured_function',
            sources: [`Boutique locale ${cleanBoutiqueName}`],
            text: `Bonjour ${cleanOwner}. Votre boutique locale « ${cleanBoutiqueName} » est enregistrée sur cet appareil (0 produit, 0 vente). Vous pouvez vendre, gérer votre stock et consulter vos bilans sans connexion Internet.`,
          },
        ],
      },
    ],
    usageLogs: [],
    digestSettings: {
      enabled: false,
      time: '19:00',
      recipientPhone: phoneCheck.display,
      appendMonthEnd: true,
      appendYearEnd: true,
      includePdf: true,
      lastTriggeredDate: null,
      lastTriggeredSlot: null,
      lastTriggeredBoutiqueId: null,
    },
    digestLogs: [],
    unsupportedQuestions: [],
    shopLock: createDefaultShopLockConfig(),
    lastBackupAt: null,
    updatedAt: nowIso,
  };

  await driver.putAccount(account);
  await saveIsolatedShop(shop, driver);

  const session: LocalSessionRecord = {
    activeAccountId: accountId,
    activeBoutiqueId: boutiqueId,
    signedInAt: nowIso,
  };
  await setActiveLocalSession(session, driver);

  return { ok: true, account, shop, session };
}

export type LocalLoginResult =
  | {
      ok: true;
      account: LocalMerchantAccount;
      shop: PersistedIsolatedShop;
      session: LocalSessionRecord;
    }
  | {
      ok: false;
      error: string;
      lockedUntilMs?: number | null;
      remainingAttempts?: number;
    };

export async function loginLocalPhoneAccount(
  params: {
    phoneRaw: string;
    countryDialCode?: string;
    pin: string;
    nowMs?: number;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<LocalLoginResult> {
  const phoneCheck = normalizePhoneWithCountry(params.phoneRaw, params.countryDialCode ?? '+226');
  if (phoneCheck.ok === false) {
    return { ok: false, error: phoneCheck.error };
  }

  const pin = params.pin.trim();
  if (!pin) {
    return { ok: false, error: 'Veuillez saisir votre code PIN.' };
  }

  const account = await driver.getAccountByPhone(phoneCheck.e164);
  if (!account) {
    return {
      ok: false,
      error:
        'Aucune boutique locale trouvée avec ce numéro sur cet appareil. Créez un compte commerçant ou restaurez une sauvegarde chiffrée (.boutika).',
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  if (account.lockedUntilMs !== null && account.lockedUntilMs > nowMs) {
    const waitMin = Math.max(1, Math.ceil((account.lockedUntilMs - nowMs) / 60_000));
    return {
      ok: false,
      lockedUntilMs: account.lockedUntilMs,
      remainingAttempts: 0,
      error: `Trop de tentatives erronées. Réessayez dans environ ${waitMin} minute(s).`,
    };
  }

  const pinOk = await verifyStoredPinHash(pin, account);
  if (!pinOk) {
    const nextFailures = (account.failedLoginAttempts || 0) + 1;
    const lockoutMs = computeProgressiveLockoutMs(nextFailures);
    const shouldLock = lockoutMs > 0;
    const lockedUntilMs = shouldLock ? nowMs + lockoutMs : null;

    await driver.putAccount({
      ...account,
      failedLoginAttempts: nextFailures,
      lockedUntilMs,
      updatedAt: new Date(nowMs).toISOString(),
    });

    if (shouldLock && lockedUntilMs !== null) {
      const lockMinutes = Math.max(1, Math.round(lockoutMs / 60_000));
      return {
        ok: false,
        lockedUntilMs,
        remainingAttempts: 0,
        error: `Code PIN incorrect (${nextFailures} tentatives). Par sécurité, la connexion est bloquée pendant ${lockMinutes} minute(s).`,
      };
    }

    const remaining = MAX_PIN_LOGIN_ATTEMPTS - nextFailures;
    return {
      ok: false,
      remainingAttempts: remaining,
      error: `Code PIN incorrect. Il vous reste ${remaining} tentative(s) avant blocage temporaire.`,
    };
  }

  const shop = await loadIsolatedShop(account.boutiqueId, driver);
  if (!shop) {
    return {
      ok: false,
      error:
        'Le compte existe mais les données de cette boutique sont absentes sur cet appareil. Utilisez une sauvegarde chiffrée pour les restaurer.',
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const updatedAccount: LocalMerchantAccount = {
    ...account,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    lastLoginAt: nowIso,
    updatedAt: nowIso,
  };
  await driver.putAccount(updatedAccount);

  const session: LocalSessionRecord = {
    activeAccountId: account.accountId,
    activeBoutiqueId: account.boutiqueId,
    signedInAt: nowIso,
  };
  await setActiveLocalSession(session, driver);

  return { ok: true, account: updatedAccount, shop, session };
}

export async function verifyActiveLocalAccountPin(
  accountId: string,
  pin: string,
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<{ ok: true; account: LocalMerchantAccount } | { ok: false; error: string }> {
  const account = await driver.getAccount(accountId);
  if (!account) {
    return { ok: false, error: 'Compte local introuvable sur cet appareil.' };
  }
  const nowMs = Date.now();
  if (account.lockedUntilMs !== null && account.lockedUntilMs > nowMs) {
    const waitMin = Math.max(1, Math.ceil((account.lockedUntilMs - nowMs) / 60_000));
    return {
      ok: false,
      error: `Vérification temporairement bloquée (${waitMin} min restantes).`,
    };
  }
  const ok = await verifyStoredPinHash(pin.trim(), account);
  if (!ok) {
    const nextFailures = (account.failedLoginAttempts || 0) + 1;
    const lockoutMs = computeProgressiveLockoutMs(nextFailures);
    const lockedUntilMs = lockoutMs > 0 ? nowMs + lockoutMs : null;
    await driver.putAccount({
      ...account,
      failedLoginAttempts: nextFailures,
      lockedUntilMs,
      updatedAt: new Date(nowMs).toISOString(),
    });
    const lockMinutes = Math.max(1, Math.round(lockoutMs / 60_000));
    return {
      ok: false,
      error: lockedUntilMs
        ? `Trop de tentatives erronées : blocage progressif de ${lockMinutes} minute(s) activé.`
        : 'Code PIN du compte local incorrect.',
    };
  }
  if (account.failedLoginAttempts > 0 || account.lockedUntilMs !== null) {
    await driver.putAccount({
      ...account,
      failedLoginAttempts: 0,
      lockedUntilMs: null,
      updatedAt: new Date(nowMs).toISOString(),
    });
  }
  return { ok: true, account };
}

export async function changeLocalAccountPin(
  params: {
    accountId: string;
    currentPin: string;
    newPin: string;
    newPinConfirm: string;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<{ ok: true; account: LocalMerchantAccount } | { ok: false; error: string }> {
  const currentCheck = await verifyActiveLocalAccountPin(
    params.accountId,
    params.currentPin,
    driver,
  );
  if (currentCheck.ok === false) {
    return currentCheck;
  }

  const newPinCheck = validateLocalAccountPin(params.newPin);
  if (!newPinCheck.valid) {
    return { ok: false, error: newPinCheck.reason || 'Nouveau code PIN invalide.' };
  }
  if (params.newPin.trim() !== params.newPinConfirm.trim()) {
    return { ok: false, error: 'Les deux saisies du nouveau code PIN ne correspondent pas.' };
  }
  if (params.currentPin.trim() === params.newPin.trim()) {
    return { ok: false, error: 'Choisissez un nouveau code PIN différent de l’ancien.' };
  }

  const pinSalt = generateCryptoSaltHex(16);
  const derived = await deriveLocalPinHash(params.newPin, pinSalt);
  const updated: LocalMerchantAccount = {
    ...currentCheck.account,
    pinHash: derived.hash,
    pinSalt,
    pinKdf: derived.kdf,
    pinIterations: derived.iterations,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    updatedAt: new Date().toISOString(),
  };
  await driver.putAccount(updated);
  return { ok: true, account: updated };
}

export async function signOutLocalAccountSession(
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<void> {
  // Déconnexion locale uniquement : ne supprime JAMAIS les boutiques ni les comptes locaux
  await clearActiveLocalSession(driver);
}

export async function restoreActiveLocalSessionState(
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<{
  session: LocalSessionRecord;
  account: LocalMerchantAccount | null;
  shop: PersistedIsolatedShop;
} | null> {
  const session = await getActiveLocalSession(driver);
  if (!session) return null;
  const shop = await loadIsolatedShop(session.activeBoutiqueId, driver);
  if (!shop) return null;
  const account = session.activeAccountId
    ? await driver.getAccount(session.activeAccountId)
    : null;
  return { session, account, shop };
}

export async function registerOrAttachLocalAccountForRestoredShop(
  params: {
    shop: PersistedIsolatedShop;
    phoneRaw: string;
    countryDialCode?: string;
    pin: string;
    pinConfirm: string;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<CreateLocalAccountResult> {
  const phoneCheck = normalizePhoneWithCountry(params.phoneRaw, params.countryDialCode ?? '+226');
  if (phoneCheck.ok === false) return { ok: false, error: phoneCheck.error };

  const pinCheck = validateLocalAccountPin(params.pin);
  if (!pinCheck.valid) return { ok: false, error: pinCheck.reason || 'Code PIN invalide.' };
  if (params.pin.trim() !== params.pinConfirm.trim()) {
    return { ok: false, error: 'Les deux saisies du code PIN ne correspondent pas.' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const pinSalt = generateCryptoSaltHex(16);
  const derivedPin = await deriveLocalPinHash(params.pin, pinSalt);

  const existing = await driver.getAccountByPhone(phoneCheck.e164);
  if (existing && existing.boutiqueId !== params.shop.boutiqueId) {
    return {
      ok: false,
      error: `Le numéro ${phoneCheck.display} est déjà lié à une autre boutique locale (« ${existing.boutiqueName} »). Choisissez un autre numéro afin d’éviter toute perte ou mélange de données.`,
    };
  }

  const accountId =
    existing?.accountId ??
    params.shop.accountId ??
    `ACC-LOC-${nowMs.toString(36).toUpperCase().slice(-5)}${generateCryptoSaltHex(2).toUpperCase()}`;

  const account: LocalMerchantAccount = {
    accountId,
    boutiqueId: params.shop.boutiqueId,
    phoneE164: phoneCheck.e164,
    phoneNational: phoneCheck.nationalDigits,
    countryDialCode: phoneCheck.dialCode,
    phoneDisplay: phoneCheck.display,
    ownerName: params.shop.boutique.ownerName,
    boutiqueName: params.shop.boutique.name,
    city: params.shop.boutique.city,
    accountMode: 'local',
    phoneVerified: false,
    smsVerificationStatus: 'unverified',
    pinHash: derivedPin.hash,
    pinSalt,
    pinKdf: derivedPin.kdf,
    pinIterations: derivedPin.iterations,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    createdAt: existing?.createdAt ?? params.shop.boutique.createdAt ?? nowIso,
    updatedAt: nowIso,
    lastLoginAt: nowIso,
  };

  const updatedShop: PersistedIsolatedShop = {
    ...params.shop,
    accountId,
    accountMode: 'local',
    boutique: {
      ...params.shop.boutique,
      ownerAccountId: accountId,
      accountMode: 'local',
      phone: phoneCheck.display,
    },
    updatedAt: nowIso,
  };

  await driver.putAccount(account);
  await saveIsolatedShop(updatedShop, driver);

  const session: LocalSessionRecord = {
    activeAccountId: accountId,
    activeBoutiqueId: updatedShop.boutiqueId,
    signedInAt: nowIso,
  };
  await setActiveLocalSession(session, driver);

  return { ok: true, account, shop: updatedShop, session };
}

export function computeProgressiveLockoutMs(failedAttempts: number): number {
  if (failedAttempts < MAX_PIN_LOGIN_ATTEMPTS) return 0;
  if (failedAttempts === 5) return 60 * 1000; // 1 min
  if (failedAttempts === 6) return 5 * 60 * 1000; // 5 min
  if (failedAttempts === 7) return 15 * 60 * 1000; // 15 min
  return 30 * 60 * 1000; // 30 min max
}

export interface LegacyShopSummary {
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  city: string;
  phone: string;
  accountMode: 'local' | 'google';
  hasProductsCount: number;
  hasSalesCount: number;
  updatedAt: string;
}

export async function listLegacyUnattachedShops(
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<LegacyShopSummary[]> {
  const accounts = await driver.listAccounts();
  const attachedBoutiqueIds = new Set(accounts.map((a) => a.boutiqueId));
  const allShops = await driver.listShops();
  return allShops
    .filter((shop) => !attachedBoutiqueIds.has(shop.boutiqueId))
    .map((shop) => ({
      boutiqueId: shop.boutiqueId,
      boutiqueName: shop.boutique.name,
      ownerName: shop.boutique.ownerName,
      city: shop.boutique.city,
      phone: shop.boutique.phone,
      accountMode: shop.accountMode,
      hasProductsCount: Array.isArray(shop.products) ? shop.products.length : 0,
      hasSalesCount: Array.isArray(shop.sales) ? shop.sales.length : 0,
      updatedAt: shop.updatedAt,
    }));
}

export async function migrateLegacyBoutiqueToLocalPhone(
  params: {
    boutiqueId: string;
    phoneRaw: string;
    countryDialCode?: string;
    pin: string;
    pinConfirm: string;
    expectedOwnerName: string;
    expectedCity: string;
    explicitConfirmation: boolean;
  },
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<CreateLocalAccountResult> {
  if (!params.explicitConfirmation) {
    return {
      ok: false,
      error:
        'Veuillez confirmer explicitement que vous êtes le propriétaire légitime de cette ancienne boutique avant de lui rattacher un code PIN local.',
    };
  }

  const shop = await loadIsolatedShop(params.boutiqueId, driver);
  if (!shop) {
    return {
      ok: false,
      error:
        'Ancienne boutique introuvable sur cet appareil. Si elle était uniquement dans le Cloud, restaurez d’abord son fichier de sauvegarde chiffrée (.boutika).',
    };
  }

  // Vérification de propriété minimale avant tout rattachement (évite l'attachement automatique par simple numéro)
  const norm = (v: string) =>
    v
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ');
  const ownerOk =
    Boolean(norm(params.expectedOwnerName)) &&
    norm(params.expectedOwnerName) === norm(shop.boutique.ownerName || '');
  const cityOk =
    Boolean(norm(params.expectedCity)) &&
    norm(params.expectedCity) === norm(shop.boutique.city || '');
  if (!ownerOk || !cityOk) {
    return {
      ok: false,
      error:
        'Le nom du propriétaire ou la ville ne correspond pas aux données enregistrées de cette ancienne boutique. Migration refusée par sécurité.',
    };
  }

  const accounts = await driver.listAccounts();
  const alreadyAttachedToOtherAccount = accounts.find((a) => a.boutiqueId === shop.boutiqueId);
  if (alreadyAttachedToOtherAccount) {
    return {
      ok: false,
      error: `Cette boutique est déjà protégée par un compte téléphone local (${alreadyAttachedToOtherAccount.phoneDisplay}). Connectez-vous avec ce numéro et son code PIN.`,
    };
  }

  return registerOrAttachLocalAccountForRestoredShop(
    {
      shop,
      phoneRaw: params.phoneRaw,
      countryDialCode: params.countryDialCode,
      pin: params.pin,
      pinConfirm: params.pinConfirm,
    },
    driver,
  );
}

export async function listLocalAccountsSummary(
  driver: LocalShopDbDriver = getLocalShopDbDriver(),
): Promise<
  Array<{
    accountId: string;
    boutiqueId: string;
    boutiqueName: string;
    ownerName: string;
    phoneDisplay: string;
    city: string;
  }>
> {
  const accounts = await driver.listAccounts();
  return accounts.map((a) => ({
    accountId: a.accountId,
    boutiqueId: a.boutiqueId,
    boutiqueName: a.boutiqueName,
    ownerName: a.ownerName,
    phoneDisplay: a.phoneDisplay,
    city: a.city,
  }));
}
