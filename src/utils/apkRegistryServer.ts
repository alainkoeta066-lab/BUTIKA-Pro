import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { HttpRequestLike, HttpResponseLike, VerifiedFirebaseUser } from './assistantSecurity.ts';
import { maskEmailForAudit, type AdminSessionPayload } from './adminSecurityServer.ts';
import type {
  BoutiqueRemoteOverride,
  GlobalRemoteConfig,
  PublicPaymentConfig,
  SubscriptionPlan,
} from '../types/boutika.ts';
import { INITIAL_PLANS } from '../data/initialPlans.ts';
import { isValidPlansList, upgradeLegacyStandardPlans } from './publicTariffs.ts';

export type ApkShopAccountStatus = 'en_attente' | 'actif' | 'suspendu' | 'bloque';

export type ApkCommandType =
  | 'refresh_config'
  | 'suspend_shop'
  | 'reactivate_shop'
  | 'block_shop'
  | 'subscription_updated'
  | 'announcement';

export interface ApkDeviceRecord {
  deviceId: string;
  platform: 'android' | 'ios' | 'web' | 'unknown';
  appVersion: string;
  userAgentSummary: string;
  firstSeenAt: string;
  lastSeenAt: string;
  revoked: boolean;
  revokedReason: string;
  tokenHash: string;
}

export interface ApkPendingPaymentRequest {
  requestId: string;
  planId: string;
  provider: string;
  reference: string;
  amountXof: number;
  note: string;
  requestedAt: string;
}

export interface ApkPendingCommand {
  commandId: string;
  type: ApkCommandType;
  message: string;
  createdAt: string;
  createdByMasked: string;
  ackedByDeviceIds: string[];
}

export interface ApkShopRecord {
  boutiqueId: string;
  revision?: number;
  shopName: string;
  ownerName: string;
  ownerPhoneMasked: string;
  ownerPhoneHash: string;
  ownerEmailMasked?: string;
  authProvider?: 'google' | 'email' | 'phone_pin';
  ownerUid?: string;
  ownerPhotoDataUrl?: string;
  city: string;
  category: string;
  accountMode: 'local' | 'firebase';
  createdAt: string;
  firstSeenAt: string;
  lastSeenAt: string;
  status: ApkShopAccountStatus;
  statusReason: string;
  statusUpdatedAt: string;
  statusUpdatedBy: string;
  subscriptionPlanId: string;
  subscriptionStatus: 'Actif' | 'Expiré' | 'En attente de paiement' | 'Suspendu';
  subscriptionStartDate: string;
  subscriptionExpirationDate: string;
  subscriptionAuthoritative: boolean;
  freeTrialGrantedAt?: string;
  pendingPaymentRequest: ApkPendingPaymentRequest | null;
  devices: ApkDeviceRecord[];
  commands: ApkPendingCommand[];
}

export interface ApkAuditLogEntry {
  id: string;
  action:
    | 'shop_registered'
    | 'shop_status_changed'
    | 'subscription_approved'
    | 'trial_approved'
    | 'subscription_rejected'
    | 'payment_request_submitted'
    | 'device_revoked'
    | 'device_restored'
    | 'command_queued';
  boutiqueId: string;
  actorUid: string;
  actorLabel: string;
  reason: string;
  details: string;
  createdAt: string;
}

export interface PublicApkDeviceView {
  deviceId: string;
  platform: 'android' | 'ios' | 'web' | 'unknown';
  appVersion: string;
  userAgentSummary: string;
  firstSeenAt: string;
  lastSeenAt: string;
  revoked: boolean;
  revokedReason: string;
}

export interface PublicApkShopView {
  boutiqueId: string;
  ownerUid?: string;
  shopName: string;
  ownerName: string;
  ownerPhoneMasked: string;
  ownerEmailMasked?: string;
  authProvider?: 'google' | 'email' | 'phone_pin';
  ownerPhotoDataUrl?: string;
  city: string;
  category: string;
  accountMode: 'local' | 'firebase';
  createdAt: string;
  firstSeenAt: string;
  lastSeenAt: string;
  syncStatus: 'synced' | 'stale';
  status: ApkShopAccountStatus;
  statusReason: string;
  statusUpdatedAt: string;
  statusUpdatedBy: string;
  subscriptionPlanId: string;
  subscriptionStatus: 'Actif' | 'Expiré' | 'En attente de paiement' | 'Suspendu';
  subscriptionStartDate: string;
  subscriptionExpirationDate: string;
  subscriptionAuthoritative: boolean;
  pendingPaymentRequest: ApkPendingPaymentRequest | null;
  devices: PublicApkDeviceView[];
  commands: ApkPendingCommand[];
}

export interface ApkRegistryStats {
  total: number;
  active: number;
  suspended: number;
  blocked: number;
  pending: number;
  syncedRecently: number;
  stale: number;
  devicesCount: number;
  pendingPaymentsCount: number;
}

interface PersistedRegistryState {
  version: 1;
  tokenSecret?: string;
  shops: Record<string, ApkShopRecord>;
  auditLogs: ApkAuditLogEntry[];
}

export interface ApkPublicPlatformConfig {
  plans: SubscriptionPlan[];
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  releaseNotes?: string;
  paymentOperators?: PublicPaymentConfig | null;
  updatedAt?: string;
}

export interface ApkRegistryStorage {
  loadShop(boutiqueId: string): Promise<ApkShopRecord | null>;
  listShops(): Promise<ApkShopRecord[]>;
  saveShop(shop: ApkShopRecord, newAuditLogs?: ApkAuditLogEntry[]): Promise<void>;
  listAuditLogs(limit: number): Promise<ApkAuditLogEntry[]>;
  loadGlobalRemoteConfig?(): Promise<GlobalRemoteConfig | null>;
  loadBoutiqueRemoteOverride?(boutiqueId: string): Promise<BoutiqueRemoteOverride | null>;
  loadPublicPlatformConfig?(): Promise<ApkPublicPlatformConfig | null>;
}

export interface ApkRegistryManagerOptions {
  storage?: ApkRegistryStorage;
  loadGlobalRemoteConfig?: () => Promise<GlobalRemoteConfig | null>;
  loadBoutiqueRemoteOverride?: (boutiqueId: string) => Promise<BoutiqueRemoteOverride | null>;
  loadPublicPlatformConfig?: () => Promise<ApkPublicPlatformConfig | null>;
  stateFilePath?: string;
  tokenSecret?: string;
  staleAfterMs?: number;
  maxAuditLogs?: number;
  maxCommandsPerShop?: number;
  nowMs?: () => number;
  authenticateOwnerSession: (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ) => Promise<{ user: VerifiedFirebaseUser; session: AdminSessionPayload } | null>;
  authenticateMerchant: (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ) => Promise<VerifiedFirebaseUser | null>;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_\-]{3,128}$/;
const SAFE_PLAN_RE = /^[a-z0-9][a-z0-9_\-]{1,40}$/;
const ALLOWED_STATUSES: ReadonlySet<ApkShopAccountStatus> = new Set([
  'en_attente',
  'actif',
  'suspendu',
  'bloque',
]);
const ALLOWED_SUB_STATUSES = new Set([
  'Actif',
  'Expiré',
  'En attente de paiement',
  'Suspendu',
]);
const ALLOWED_PLATFORMS = new Set(['android', 'ios', 'web', 'unknown']);
const DEFAULT_STALE_AFTER_MS = 15 * 60 * 1000;
const MAX_AUDIT_DEFAULT = 500;
const MAX_COMMANDS_DEFAULT = 30;
const MAX_DEVICES_PER_SHOP = 15;

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanIso(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return fallback;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback;
}

function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return digits ? '***' : '';
  return `${raw.trim().startsWith('+') ? '+' : ''}${digits.slice(0, 3)}•••${digits.slice(-2)}`;
}

function readBearerToken(headers: Record<string, string | string[] | undefined>): string | null {
  const raw = headers.authorization ?? headers.Authorization;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(value.trim());
  return match ? match[1] : null;
}

function extractClientKey(headers: Record<string, string | string[] | undefined>, fallback: string): string {
  const fwd = headers['x-forwarded-for'] ?? headers['X-Forwarded-For'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd;
  const first = typeof raw === 'string' ? raw.split(',')[0]?.trim() : '';
  return first || fallback || 'unknown';
}

function createWindowRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string, nowMs: number): boolean => {
    const entry = hits.get(key);
    if (!entry || nowMs >= entry.resetAt) {
      hits.set(key, { count: 1, resetAt: nowMs + windowMs });
      if (hits.size > 5000) {
        for (const [k, v] of hits.entries()) {
          if (nowMs >= v.resetAt) hits.delete(k);
        }
      }
      return true;
    }
    if (entry.count >= maxRequests) return false;
    entry.count += 1;
    return true;
  };
}

export function createApkRegistryManager(options: ApkRegistryManagerOptions) {
  const nowMs = options.nowMs ?? (() => Date.now());
  const staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
  const maxAuditLogs = options.maxAuditLogs ?? MAX_AUDIT_DEFAULT;
  const maxCommandsPerShop = options.maxCommandsPerShop ?? MAX_COMMANDS_DEFAULT;
  const configuredSecret =
    (options.tokenSecret || '').trim() ||
    (process.env.APK_REGISTRY_TOKEN_SECRET || '').trim() ||
    (process.env.ADMIN_SESSION_SECRET || '').trim();
  const stateFilePath = options.stateFilePath?.trim() || '';

  const allowRegister = createWindowRateLimiter(30, 60 * 1000);
  const allowHeartbeat = createWindowRateLimiter(60, 60 * 1000);
  const allowPaymentReq = createWindowRateLimiter(12, 60 * 1000);

  let state: PersistedRegistryState = {
    version: 1,
    shops: {},
    auditLogs: [],
  };

  const loadState = (): void => {
    if (!stateFilePath) return;
    try {
      if (!fs.existsSync(stateFilePath)) return;
      const raw = fs.readFileSync(stateFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedRegistryState>;
      if (parsed && typeof parsed === 'object' && parsed.shops && typeof parsed.shops === 'object') {
        state = {
          version: 1,
          tokenSecret:
            typeof parsed.tokenSecret === 'string' && parsed.tokenSecret.length >= 32
              ? parsed.tokenSecret
              : undefined,
          shops: parsed.shops as Record<string, ApkShopRecord>,
          auditLogs: Array.isArray(parsed.auditLogs)
            ? (parsed.auditLogs as ApkAuditLogEntry[]).slice(-maxAuditLogs)
            : [],
        };
      }
    } catch (err) {
      console.warn('[apk-registry] Impossible de lire le registre persistant:', err);
    }
  };

  const persistState = (): void => {
    if (!stateFilePath) return;
    try {
      const resolved = path.resolve(stateFilePath);
      const dir = path.dirname(resolved);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmp = `${resolved}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, resolved);
    } catch (err) {
      console.warn('[apk-registry] Impossible de sauvegarder le registre persistant:', err);
    }
  };

  const persistedAuditIds = new Set<string>();
  const loadShopFromStorage = async (boutiqueId: string): Promise<boolean> => {
    if (!options.storage) return true;
    try {
      const shop = await options.storage.loadShop(boutiqueId);
      if (shop) state.shops[boutiqueId] = shop;
      else delete state.shops[boutiqueId];
      return true;
    } catch (err) {
      console.error('[apk-registry] Lecture Firestore impossible:', err);
      return false;
    }
  };
  const loadAllShopsFromStorage = async (): Promise<boolean> => {
    if (!options.storage) return true;
    try {
      const shops = await options.storage.listShops();
      state.shops = Object.fromEntries(shops.map((shop) => [shop.boutiqueId, shop]));
      return true;
    } catch (err) {
      console.error('[apk-registry] Chargement Firestore des boutiques impossible:', err);
      return false;
    }
  };
  const loadAuditLogsFromStorage = async (): Promise<boolean> => {
    if (!options.storage) return true;
    try {
      const logs = await options.storage.listAuditLogs(maxAuditLogs);
      state.auditLogs = logs.slice().reverse();
      for (const log of logs) persistedAuditIds.add(log.id);
      return true;
    } catch (err) {
      console.error('[apk-registry] Chargement Firestore des journaux impossible:', err);
      return false;
    }
  };
  const persistShop = async (boutiqueId: string): Promise<boolean> => {
    if (!options.storage) {
      persistState();
      return true;
    }
    const shop = state.shops[boutiqueId];
    if (!shop) return false;
    const pendingLogs = state.auditLogs.filter((entry) => !persistedAuditIds.has(entry.id));
    try {
      await options.storage.saveShop(shop, pendingLogs);
      for (const entry of pendingLogs) persistedAuditIds.add(entry.id);
      return true;
    } catch (err) {
      console.error('[apk-registry] Écriture Firestore refusée (conflit ou indisponibilité):', err);
      return false;
    }
  };

  if (!options.storage) loadState();

  if (options.storage && !configuredSecret) {
    throw new Error('APK_REGISTRY_TOKEN_SECRET ou ADMIN_SESSION_SECRET est obligatoire avec le registre Firestore.');
  }

  const secret =
    configuredSecret ||
    state.tokenSecret ||
    (() => {
      const generated = crypto.randomBytes(32).toString('hex');
      if (stateFilePath) {
        state.tokenSecret = generated;
        persistState();
      }
      return generated;
    })();

  const hashValue = (value: string): string =>
    crypto.createHmac('sha256', secret).update(value, 'utf8').digest('hex');

  const safeHashEqual = (expectedHex: string, rawCandidate: string): boolean => {
    if (!expectedHex || !rawCandidate) return false;
    const candidateHex = hashValue(rawCandidate);
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(candidateHex, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  };

  const appendAudit = (entry: Omit<ApkAuditLogEntry, 'id' | 'createdAt'>): ApkAuditLogEntry => {
    const full: ApkAuditLogEntry = {
      id: `AUD-APK-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      createdAt: new Date(nowMs()).toISOString(),
      ...entry,
    };
    state.auditLogs.push(full);
    if (state.auditLogs.length > maxAuditLogs) {
      state.auditLogs = state.auditLogs.slice(-maxAuditLogs);
    }
    return full;
  };

  const enqueueCommand = (
    shop: ApkShopRecord,
    type: ApkCommandType,
    message: string,
    createdByMasked: string,
  ): ApkPendingCommand => {
    const cmd: ApkPendingCommand = {
      commandId: `CMD-APK-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      type,
      message: cleanText(message, 400),
      createdAt: new Date(nowMs()).toISOString(),
      createdByMasked,
      ackedByDeviceIds: [],
    };
    shop.commands.push(cmd);
    if (shop.commands.length > maxCommandsPerShop) {
      shop.commands = shop.commands.slice(-maxCommandsPerShop);
    }
    return cmd;
  };

  const isSubscriptionExpired = (shop: ApkShopRecord, currentMs: number): boolean => {
    if (!shop.subscriptionAuthoritative || shop.subscriptionStatus !== 'Actif') return false;
    const expirationMs = Date.parse(shop.subscriptionExpirationDate);
    return Number.isFinite(expirationMs) && expirationMs <= currentMs;
  };

  const toPublicShopView = (shop: ApkShopRecord, currentMs: number): PublicApkShopView => {
    const lastMs = Date.parse(shop.lastSeenAt);
    const syncStatus: 'synced' | 'stale' =
      Number.isFinite(lastMs) && currentMs - lastMs <= staleAfterMs ? 'synced' : 'stale';
    const subscriptionExpired = isSubscriptionExpired(shop, currentMs);
    return {
      boutiqueId: shop.boutiqueId,
      ...(shop.ownerUid ? { ownerUid: shop.ownerUid } : {}),
      shopName: shop.shopName,
      ownerName: shop.ownerName,
      ownerPhoneMasked: shop.ownerPhoneMasked,
      ...(shop.ownerEmailMasked ? { ownerEmailMasked: shop.ownerEmailMasked } : {}),
      ...(shop.authProvider ? { authProvider: shop.authProvider } : {}),
      ...(shop.ownerPhotoDataUrl ? { ownerPhotoDataUrl: shop.ownerPhotoDataUrl } : {}),
      city: shop.city,
      category: shop.category,
      accountMode: shop.ownerUid ? 'firebase' : 'local',
      createdAt: shop.createdAt,
      firstSeenAt: shop.firstSeenAt,
      lastSeenAt: shop.lastSeenAt,
      syncStatus,
      status: subscriptionExpired ? 'suspendu' : shop.status,
      statusReason: subscriptionExpired ? 'Abonnement expiré. Renouvelez-le auprès de l’administration.' : shop.statusReason,
      statusUpdatedAt: subscriptionExpired ? shop.subscriptionExpirationDate : shop.statusUpdatedAt,
      statusUpdatedBy: subscriptionExpired ? 'system' : shop.statusUpdatedBy,
      subscriptionPlanId: shop.subscriptionPlanId,
      subscriptionStatus: subscriptionExpired ? 'Expiré' : shop.subscriptionStatus,
      subscriptionStartDate: shop.subscriptionStartDate,
      subscriptionExpirationDate: shop.subscriptionExpirationDate,
      subscriptionAuthoritative: shop.subscriptionAuthoritative,
      pendingPaymentRequest: shop.pendingPaymentRequest,
      devices: shop.devices.map((d) => ({
        deviceId: d.deviceId,
        platform: d.platform,
        appVersion: d.appVersion,
        userAgentSummary: d.userAgentSummary,
        firstSeenAt: d.firstSeenAt,
        lastSeenAt: d.lastSeenAt,
        revoked: d.revoked,
        revokedReason: d.revokedReason,
      })),
      commands: shop.commands,
    };
  };

  const computeStats = (shops: PublicApkShopView[]): ApkRegistryStats => {
    let active = 0;
    let suspended = 0;
    let blocked = 0;
    let pending = 0;
    let syncedRecently = 0;
    let stale = 0;
    let devicesCount = 0;
    let pendingPaymentsCount = 0;
    for (const s of shops) {
      if (s.status === 'actif') active += 1;
      else if (s.status === 'suspendu') suspended += 1;
      else if (s.status === 'bloque') blocked += 1;
      else pending += 1;
      if (s.syncStatus === 'synced') syncedRecently += 1;
      else stale += 1;
      devicesCount += s.devices.length;
      if (s.pendingPaymentRequest) pendingPaymentsCount += 1;
    }
    return {
      total: shops.length,
      active,
      suspended,
      blocked,
      pending,
      syncedRecently,
      stale,
      devicesCount,
      pendingPaymentsCount,
    };
  };

  const authenticateDevice = (
    req: HttpRequestLike,
    res: HttpResponseLike,
    boutiqueId: string,
    deviceId: string,
  ): { shop: ApkShopRecord; device: ApkDeviceRecord } | null => {
    const token = readBearerToken(req.headers);
    if (!token || token.length < 20) {
      res.status(401).json({
        ok: false,
        code: 'DEVICE_TOKEN_REQUIRED',
        error: 'Jeton d’appareil manquant ou invalide.',
      });
      return null;
    }
    const shop = state.shops[boutiqueId];
    if (!shop) {
      res.status(404).json({
        ok: false,
        code: 'SHOP_NOT_REGISTERED',
        error: 'Boutique introuvable dans le registre central.',
      });
      return null;
    }
    const device = shop.devices.find((d) => d.deviceId === deviceId);
    if (!device || !safeHashEqual(device.tokenHash, token)) {
      res.status(401).json({
        ok: false,
        code: 'DEVICE_TOKEN_INVALID',
        error: 'Authentification de l’appareil refusée.',
      });
      return null;
    }
    return { shop, device };
  };

  const buildDeviceSyncPayload = async (shop: ApkShopRecord, device: ApkDeviceRecord) => {
    const pendingCommands = shop.commands.filter(
      (cmd) => !cmd.ackedByDeviceIds.includes(device.deviceId),
    );
    let remoteConfig: GlobalRemoteConfig | null = null;
    let boutiqueOverride: BoutiqueRemoteOverride | null = null;
    let publicPlatformConfig: ApkPublicPlatformConfig | null = null;
    const loadGlobalRemote =
      options.loadGlobalRemoteConfig ?? options.storage?.loadGlobalRemoteConfig;
    const loadOverride =
      options.loadBoutiqueRemoteOverride ?? options.storage?.loadBoutiqueRemoteOverride;
    const loadPublicPlatform =
      options.loadPublicPlatformConfig ?? options.storage?.loadPublicPlatformConfig;

    if (loadGlobalRemote) {
      try {
        remoteConfig = await loadGlobalRemote();
        boutiqueOverride = loadOverride
          ? await loadOverride(shop.boutiqueId)
          : null;
      } catch (err) {
        console.warn('[apk-registry] Lecture de la configuration distante impossible:', err);
      }
    }
    if (loadPublicPlatform) {
      try {
        const loadedPublic = await loadPublicPlatform();
        if (loadedPublic) {
          const safePlans = isValidPlansList(loadedPublic.plans)
            ? upgradeLegacyStandardPlans(loadedPublic.plans, INITIAL_PLANS).plans
            : INITIAL_PLANS;
          publicPlatformConfig = {
            ...loadedPublic,
            plans: safePlans,
          };
        }
      } catch (err) {
        console.warn('[apk-registry] Lecture de la configuration publique impossible:', err);
      }
    }
    const subscriptionExpired = isSubscriptionExpired(shop, nowMs());
    return {
      boutiqueId: shop.boutiqueId,
      remoteConfig,
      boutiqueOverride,
      publicPlatformConfig,
      status: subscriptionExpired ? 'suspendu' : shop.status,
      statusReason: subscriptionExpired ? 'Abonnement expiré. Renouvelez-le auprès de l’administration.' : shop.statusReason,
      statusUpdatedAt: subscriptionExpired ? shop.subscriptionExpirationDate : shop.statusUpdatedAt,
      deviceRevoked: device.revoked,
      revokedReason: device.revokedReason,
      subscription: shop.subscriptionAuthoritative
        ? {
            authoritative: true,
            planId: shop.subscriptionPlanId,
            status: subscriptionExpired ? 'Expiré' : shop.subscriptionStatus,
            startDate: shop.subscriptionStartDate,
            expirationDate: shop.subscriptionExpirationDate,
          }
        : {
            authoritative: false,
            planId: shop.subscriptionPlanId,
            status: subscriptionExpired ? 'Expiré' : shop.subscriptionStatus,
            startDate: shop.subscriptionStartDate,
            expirationDate: shop.subscriptionExpirationDate,
          },
      pendingPaymentRequest: shop.pendingPaymentRequest,
      commands: pendingCommands,
      serverNowIso: new Date(nowMs()).toISOString(),
    };
  };

  const handleRegister = async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    const authUser = await options.authenticateMerchant(req, res);
    if (!authUser) return;
    const isVerifiedGoogleIdentity =
      authUser.emailVerified === true &&
      authUser.signInProvider === 'google.com' &&
      typeof authUser.email === 'string' &&
      authUser.email.trim().includes('@');
    const isVerifiedPasswordIdentity =
      authUser.signInProvider === 'password' &&
      typeof authUser.email === 'string' &&
      authUser.email.trim().includes('@');
    const isVerifiedPhonePinIdentity =
      Boolean(
        (authUser.phoneNumber || authUser.phoneVerified === true) &&
        authUser.pinVerified === true &&
        authUser.authMethod === 'phone_pin',
      );
    if (!isVerifiedGoogleIdentity && !isVerifiedPasswordIdentity && !isVerifiedPhonePinIdentity) {
      res.status(401).json({
        ok: false,
        code: 'VERIFIED_AUTH_METHOD_REQUIRED',
        error:
          'Une session Google vérifiée, une session e-mail/mot de passe Firebase ou une session téléphone + PIN validée par le serveur est obligatoire pour enregistrer une boutique.',
      });
      return;
    }
    const verifiedAuthProvider: 'google' | 'email' | 'phone_pin' = isVerifiedGoogleIdentity
      ? 'google'
      : isVerifiedPasswordIdentity
        ? 'email'
        : 'phone_pin';
    const ownerEmailMasked =
      typeof authUser.email === 'string' && authUser.email.trim().includes('@')
        ? maskEmailForAudit(authUser.email.trim())
        : undefined;
    const now = nowMs();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const boutiqueId = cleanText(body.boutiqueId, 128);
    const deviceId = cleanText(body.deviceId, 128);

    if (!SAFE_ID_RE.test(boutiqueId) || !SAFE_ID_RE.test(deviceId) || boutiqueId === 'BTK-VIERGE') {
      res.status(400).json({
        ok: false,
        code: 'INVALID_IDENTIFIER',
        error: 'Identifiant boutique ou appareil invalide.',
      });
      return;
    }

    const rateKey = extractClientKey(req.headers, boutiqueId);
    if (!allowRegister(rateKey, now)) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Trop de tentatives d’enregistrement. Réessayez dans une minute.',
      });
      return;
    }

    const shopName = cleanText(body.shopName, 120) || 'Boutique APK';
    const ownerName = cleanText(body.ownerName, 120) || 'Commerçant';
    const rawPhone = cleanText(body.ownerPhone, 40);
    const ownerPhoneMasked = rawPhone ? maskPhone(rawPhone) : '';
    const ownerPhoneHash = rawPhone ? hashValue(rawPhone.replace(/\D/g, '')) : '';
    const verifiedPhoneDigits = (authUser.phoneNumber || '').replace(/\D/g, '');
    const submittedPhoneDigits = rawPhone.replace(/\D/g, '');
    if (verifiedPhoneDigits && submittedPhoneDigits && verifiedPhoneDigits !== submittedPhoneDigits) {
      res.status(403).json({ ok: false, code: 'PHONE_IDENTITY_MISMATCH', error: 'Le numéro de la boutique ne correspond pas au numéro vérifié sur ce compte Firebase.' });
      return;
    }
    const city = cleanText(body.city, 80);
    const category = cleanText(body.category, 80);
    const platformRaw = cleanText(body.platform, 20).toLowerCase();
    const platform = (ALLOWED_PLATFORMS.has(platformRaw) ? platformRaw : 'unknown') as ApkDeviceRecord['platform'];
    const appVersion = cleanText(body.appVersion, 32) || 'unknown';
    const userAgentSummary = cleanText(body.userAgentSummary, 160);
    const nowIso = new Date(now).toISOString();
    const createdAt = cleanIso(body.createdAt, nowIso);
    const planIdRaw = cleanText(body.subscriptionPlanId, 40).toLowerCase();
    const planId = SAFE_PLAN_RE.test(planIdRaw) ? planIdRaw : 'decouverte';
    // L'inscription initiale ne peut jamais s'auto-activer depuis les données envoyées par l'APK.

    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const existingShop = state.shops[boutiqueId];
    const providedToken = readBearerToken(req.headers);

    if (existingShop && (!existingShop.ownerUid || existingShop.ownerUid !== authUser.uid)) {
      res.status(409).json({
        ok: false,
        code: existingShop.ownerUid ? 'SHOP_OWNER_MISMATCH' : 'LEGACY_SHOP_MIGRATION_REQUIRED',
        error: existingShop.ownerUid
          ? 'Cette boutique est déjà rattachée à un autre compte Firebase.'
          : 'Cette ancienne boutique doit être migrée et vérifiée avant de pouvoir être rattachée à un compte Firebase.',
      });
      return;
    }

    if (existingShop) {
      const existingDevice = existingShop.devices.find((d) => d.deviceId === deviceId);
      if (existingDevice) {
        if (!providedToken || !safeHashEqual(existingDevice.tokenHash, providedToken)) {
          res.status(403).json({
            ok: false,
            code: 'DEVICE_ALREADY_REGISTERED',
            error: 'Cet appareil est déjà enregistré. Jeton de synchronisation requis.',
          });
          return;
        }
        existingDevice.lastSeenAt = nowIso;
        existingDevice.appVersion = appVersion;
        existingDevice.platform = platform;
        existingDevice.userAgentSummary = userAgentSummary || existingDevice.userAgentSummary;
        existingShop.lastSeenAt = nowIso;
        existingShop.shopName = shopName;
        existingShop.ownerName = ownerName;
        if (body.clearOwnerPhoto === true) {
          existingShop.ownerPhotoDataUrl = undefined;
        } else if (typeof body.ownerPhotoDataUrl === 'string' && body.ownerPhotoDataUrl.length > 0) {
          const cleanedPhoto =
            body.ownerPhotoDataUrl.length >= 32 &&
            body.ownerPhotoDataUrl.length <= 120_000 &&
            /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.ownerPhotoDataUrl)
              ? body.ownerPhotoDataUrl
              : undefined;
          if (cleanedPhoto) {
            existingShop.ownerPhotoDataUrl = cleanedPhoto;
          }
        }
        if (city) existingShop.city = city;
        if (category) existingShop.category = category;
        if (ownerEmailMasked && !existingShop.ownerEmailMasked) {
          existingShop.ownerEmailMasked = ownerEmailMasked;
        }
        if (!existingShop.authProvider) {
          existingShop.authProvider = verifiedAuthProvider;
        }
        if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
        res.status(200).json({
          ok: true,
          reusedToken: true,
          sync: await buildDeviceSyncPayload(existingShop, existingDevice),
        });
        return;
      }

      if (existingShop.devices.length >= MAX_DEVICES_PER_SHOP) {
        res.status(429).json({
          ok: false,
          code: 'DEVICE_LIMIT_REACHED',
          error: 'Nombre maximal d’appareils atteint pour cette boutique.',
        });
        return;
      }

      // Ajout d'un nouvel appareil sur une boutique existante : si un hash téléphone est déjà connu, il doit correspondre.
      if (existingShop.ownerPhoneHash && ownerPhoneHash && existingShop.ownerPhoneHash !== ownerPhoneHash) {
        res.status(403).json({
          ok: false,
          code: 'OWNER_PHONE_MISMATCH',
          error: 'Impossible d’associer cet appareil à une boutique appartenant à un autre numéro.',
        });
        return;
      }

      const rawDeviceToken = crypto.randomBytes(32).toString('base64url');
      const newDevice: ApkDeviceRecord = {
        deviceId,
        platform,
        appVersion,
        userAgentSummary,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        // Un second appareil est visible dans la console mais reste bloqué jusqu'à son autorisation.
        revoked: true,
        revokedReason: 'Nouvel appareil en attente d’autorisation par l’administration.',
        tokenHash: hashValue(rawDeviceToken),
      };
      existingShop.devices.push(newDevice);
      existingShop.lastSeenAt = nowIso;
      if (ownerEmailMasked && !existingShop.ownerEmailMasked) {
        existingShop.ownerEmailMasked = ownerEmailMasked;
      }
      if (!existingShop.authProvider) {
        existingShop.authProvider = verifiedAuthProvider;
      }
      appendAudit({
        action: 'shop_registered',
        boutiqueId,
        actorUid: `device:${deviceId.slice(0, 24)}`,
        actorLabel: 'Nouvel appareil APK',
        reason: 'Association d’un appareil supplémentaire',
        details: `Plateforme=${platform}, v=${appVersion}`,
      });
      if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
      res.status(201).json({
        ok: true,
        deviceToken: rawDeviceToken,
        sync: await buildDeviceSyncPayload(existingShop, newDevice),
      });
      return;
    }

    const rawDeviceToken = crypto.randomBytes(32).toString('base64url');
    const newDevice: ApkDeviceRecord = {
      deviceId,
      platform,
      appVersion,
      userAgentSummary,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      revoked: false,
      revokedReason: '',
      tokenHash: hashValue(rawDeviceToken),
    };
    const newShop: ApkShopRecord = {
      boutiqueId,
      revision: 0,
      shopName,
      ownerName,
      ownerPhoneMasked,
      ownerPhoneHash,
      ...(ownerEmailMasked ? { ownerEmailMasked } : {}),
      authProvider: verifiedAuthProvider,
      ...(typeof body.ownerPhotoDataUrl === 'string' &&
      body.ownerPhotoDataUrl.length >= 32 &&
      body.ownerPhotoDataUrl.length <= 120_000 &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.ownerPhotoDataUrl)
        ? { ownerPhotoDataUrl: body.ownerPhotoDataUrl }
        : {}),
      city,
      category,
      accountMode: 'firebase',
      ownerUid: authUser.uid,
      createdAt,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      status: 'en_attente',
      statusReason: '',
      statusUpdatedAt: nowIso,
      statusUpdatedBy: 'system',
      subscriptionPlanId: planId,
      subscriptionStatus: 'En attente de paiement',
      subscriptionStartDate: nowIso,
      subscriptionExpirationDate: nowIso,
      subscriptionAuthoritative: true,
      pendingPaymentRequest: null,
      devices: [newDevice],
      commands: [],
    };
    state.shops[boutiqueId] = newShop;
    appendAudit({
      action: 'shop_registered',
      boutiqueId,
      actorUid: authUser.uid,
      actorLabel:
        verifiedAuthProvider === 'google'
          ? 'Commerçant vérifié Google'
          : verifiedAuthProvider === 'email'
            ? 'Commerçant Firebase E-mail'
            : 'Commerçant vérifié Téléphone + PIN',
      reason: 'Première synchronisation boutique centrale',
      details: `${shopName} (${verifiedAuthProvider}, ${platform}, v=${appVersion})`,
    });
    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
    res.status(201).json({
      ok: true,
      deviceToken: rawDeviceToken,
      sync: await buildDeviceSyncPayload(newShop, newDevice),
    });
  };

  const handleHeartbeat = async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    const authUser = await options.authenticateMerchant(req, res);
    if (!authUser) return;
    const now = nowMs();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const boutiqueId = cleanText(body.boutiqueId, 128);
    const deviceId = cleanText(body.deviceId, 128);

    if (!SAFE_ID_RE.test(boutiqueId) || !SAFE_ID_RE.test(deviceId)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_IDENTIFIER',
        error: 'Identifiant boutique ou appareil invalide.',
      });
      return;
    }

    if (!allowHeartbeat(`${boutiqueId}:${deviceId}`, now)) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Fréquence de synchronisation trop élevée.',
      });
      return;
    }

    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const authResult = authenticateDevice(req, res, boutiqueId, deviceId);
    if (!authResult) return;
    const { shop, device } = authResult;
    if (!shop.ownerUid || shop.ownerUid !== authUser.uid) {
      res.status(403).json({ ok: false, code: 'SHOP_OWNER_MISMATCH', error: 'Cette session Firebase ne possède pas cette boutique.' });
      return;
    }
    const nowIso = new Date(now).toISOString();

    device.lastSeenAt = nowIso;
    const appVersion = cleanText(body.appVersion, 32);
    if (appVersion) device.appVersion = appVersion;
    const ua = cleanText(body.userAgentSummary, 160);
    if (ua) device.userAgentSummary = ua;

    shop.lastSeenAt = nowIso;
    const shopName = cleanText(body.shopName, 120);
    if (shopName) shop.shopName = shopName;
    const ownerName = cleanText(body.ownerName, 120);
    if (ownerName) shop.ownerName = ownerName;
    const city = cleanText(body.city, 80);
    if (city) shop.city = city;
    const category = cleanText(body.category, 80);
    if (category) shop.category = category;
    if (
      !shop.ownerEmailMasked &&
      typeof authUser.email === 'string' &&
      authUser.email.trim().includes('@')
    ) {
      shop.ownerEmailMasked = maskEmailForAudit(authUser.email.trim());
    }
    if (!shop.authProvider) {
      if (authUser.signInProvider === 'google.com' && authUser.emailVerified === true) {
        shop.authProvider = 'google';
      } else if (authUser.signInProvider === 'password') {
        shop.authProvider = 'email';
      } else if (authUser.authMethod === 'phone_pin') {
        shop.authProvider = 'phone_pin';
      }
    }
    if (body.clearOwnerPhoto === true) {
      shop.ownerPhotoDataUrl = undefined;
    } else if (
      typeof body.ownerPhotoDataUrl === 'string' &&
      body.ownerPhotoDataUrl.length >= 32 &&
      body.ownerPhotoDataUrl.length <= 120_000 &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.ownerPhotoDataUrl)
    ) {
      shop.ownerPhotoDataUrl = body.ownerPhotoDataUrl;
    }

    // Ne met à jour le miroir d'abonnement depuis l'APK QUE si l'admin n'a pas encore imposé un état autoritaire
    if (!shop.subscriptionAuthoritative) {
      const planRaw = cleanText(body.subscriptionPlanId, 40).toLowerCase();
      if (SAFE_PLAN_RE.test(planRaw)) shop.subscriptionPlanId = planRaw;
      const subStatusRaw = cleanText(body.subscriptionStatus, 40);
      if (ALLOWED_SUB_STATUSES.has(subStatusRaw)) {
        shop.subscriptionStatus = subStatusRaw as ApkShopRecord['subscriptionStatus'];
      }
      if (typeof body.subscriptionStartDate === 'string') {
        shop.subscriptionStartDate = cleanIso(body.subscriptionStartDate, shop.subscriptionStartDate);
      }
      if (typeof body.subscriptionExpirationDate === 'string') {
        shop.subscriptionExpirationDate = cleanIso(
          body.subscriptionExpirationDate,
          shop.subscriptionExpirationDate,
        );
      }
    }

    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
    res.status(200).json({
      ok: true,
      sync: await buildDeviceSyncPayload(shop, device),
    });
  };

  const handleSubscriptionRequest = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authUser = await options.authenticateMerchant(req, res);
    if (!authUser) return;
    const now = nowMs();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const boutiqueId = cleanText(body.boutiqueId, 128);
    const deviceId = cleanText(body.deviceId, 128);

    if (!SAFE_ID_RE.test(boutiqueId) || !SAFE_ID_RE.test(deviceId)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_IDENTIFIER',
        error: 'Identifiant boutique ou appareil invalide.',
      });
      return;
    }

    if (!allowPaymentReq(boutiqueId, now)) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Trop de demandes de paiement envoyées. Réessayez plus tard.',
      });
      return;
    }

    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const authResult = authenticateDevice(req, res, boutiqueId, deviceId);
    if (!authResult) return;
    const { shop, device } = authResult;
    if (!shop.ownerUid || shop.ownerUid !== authUser.uid) {
      res.status(403).json({ ok: false, code: 'SHOP_OWNER_MISMATCH', error: 'Cette session Firebase ne possède pas cette boutique.' });
      return;
    }

    const planId = cleanText(body.planId, 40).toLowerCase();
    const provider = cleanText(body.provider, 48);
    const reference = cleanText(body.reference, 80);
    const amountRaw = Number(body.amountXof);
    const amountXof = Number.isFinite(amountRaw) && amountRaw >= 0 ? Math.round(amountRaw) : 0;
    const note = cleanText(body.note, 240);

    if (!SAFE_PLAN_RE.test(planId) || !provider || !reference) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_PAYMENT_REQUEST',
        error: 'Formule, opérateur et référence de paiement obligatoires.',
      });
      return;
    }

    const nowIso = new Date(now).toISOString();
    shop.pendingPaymentRequest = {
      requestId: `PAY-APK-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      planId,
      provider,
      reference,
      amountXof,
      note,
      requestedAt: nowIso,
    };
    if (shop.status === 'actif' && shop.subscriptionStatus !== 'Actif') {
      shop.subscriptionStatus = 'En attente de paiement';
    }
    shop.lastSeenAt = nowIso;
    device.lastSeenAt = nowIso;

    appendAudit({
      action: 'payment_request_submitted',
      boutiqueId,
      actorUid: `device:${deviceId.slice(0, 24)}`,
      actorLabel: shop.ownerName,
      reason: `Demande ${planId} via ${provider}`,
      details: `Ref=${reference}, Montant=${amountXof} FCFA`,
    });
    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
    res.status(200).json({
      ok: true,
      request: shop.pendingPaymentRequest,
      sync: await buildDeviceSyncPayload(shop, device),
    });
  };

  const handleCommandAck = async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    const authUser = await options.authenticateMerchant(req, res);
    if (!authUser) return;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const boutiqueId = cleanText(body.boutiqueId, 128);
    const deviceId = cleanText(body.deviceId, 128);
    const commandId = cleanText(body.commandId, 64);

    if (!SAFE_ID_RE.test(boutiqueId) || !SAFE_ID_RE.test(deviceId) || !commandId) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_IDENTIFIER',
        error: 'Paramètres d’accusé de réception invalides.',
      });
      return;
    }

    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const authResult = authenticateDevice(req, res, boutiqueId, deviceId);
    if (!authResult) return;
    const { shop, device } = authResult;
    if (!shop.ownerUid || shop.ownerUid !== authUser.uid) {
      res.status(403).json({ ok: false, code: 'SHOP_OWNER_MISMATCH', error: 'Cette session Firebase ne possède pas cette boutique.' });
      return;
    }

    const cmd = shop.commands.find((c) => c.commandId === commandId);
    if (cmd && !cmd.ackedByDeviceIds.includes(device.deviceId)) {
      cmd.ackedByDeviceIds.push(device.deviceId);
    }
    device.lastSeenAt = new Date(nowMs()).toISOString();
    shop.lastSeenAt = device.lastSeenAt;
    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
    res.status(200).json({ ok: true, commandId });
  };

  // --- ADMIN ROUTES (Owner Firebase ID Token + HMAC Admin Session required) ---

  const handleAdminListShops = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;
    if (!(await loadAllShopsFromStorage()) || !(await loadAuditLogsFromStorage())) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }

    const now = nowMs();
    const allShops = Object.values(state.shops)
      .map((s) => toPublicShopView(s, now))
      .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
    const stats = computeStats(allShops);

    const query = req.query ?? {};
    const search = cleanText(query.search, 120).toLowerCase();
    const statusFilter = cleanText(query.status, 32).toLowerCase();

    const filtered = allShops.filter((s) => {
      if (statusFilter && statusFilter !== 'all' && s.status !== statusFilter) {
        return false;
      }
      if (!search) return true;
      return (
        s.boutiqueId.toLowerCase().includes(search) ||
        s.shopName.toLowerCase().includes(search) ||
        s.ownerName.toLowerCase().includes(search) ||
        s.ownerPhoneMasked.toLowerCase().includes(search) ||
        (s.ownerEmailMasked || '').toLowerCase().includes(search) ||
        (s.authProvider || '').toLowerCase().includes(search) ||
        s.city.toLowerCase().includes(search)
      );
    });

    res.status(200).json({
      ok: true,
      stats,
      shops: filtered,
      auditLogs: [...state.auditLogs].reverse().slice(0, 120),
      serverNowIso: new Date(now).toISOString(),
    });
  };

  const handleAdminGetShopDetail = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;

    const boutiqueId = cleanText(req.params?.boutiqueId, 128);
    if (!(await loadShopFromStorage(boutiqueId)) || !(await loadAuditLogsFromStorage())) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const shop = state.shops[boutiqueId];
    if (!shop) {
      res.status(404).json({
        ok: false,
        code: 'SHOP_NOT_FOUND',
        error: 'Boutique APK introuvable.',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      shop: toPublicShopView(shop, nowMs()),
      auditLogs: [...state.auditLogs]
        .filter((e) => e.boutiqueId === boutiqueId)
        .reverse()
        .slice(0, 80),
    });
  };

  const handleAdminChangeShopStatus = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;

    const boutiqueId = cleanText(req.params?.boutiqueId, 128);
    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const shop = state.shops[boutiqueId];
    if (!shop) {
      res.status(404).json({
        ok: false,
        code: 'SHOP_NOT_FOUND',
        error: 'Boutique APK introuvable.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const nextStatus = cleanText(body.status, 32).toLowerCase() as ApkShopAccountStatus;
    const reason = cleanText(body.reason, 300);

    if (!ALLOWED_STATUSES.has(nextStatus)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_STATUS',
        error: 'Statut invalide (en_attente, actif, suspendu, bloque).',
      });
      return;
    }
    if ((nextStatus === 'suspendu' || nextStatus === 'bloque') && reason.length < 3) {
      res.status(400).json({
        ok: false,
        code: 'REASON_REQUIRED',
        error: 'Un motif explicite (min. 3 caractères) est obligatoire pour suspendre ou bloquer une boutique.',
      });
      return;
    }

    const actorLabel = maskEmailForAudit(authCtx.user.email);
    const prevStatus = shop.status;
    shop.status = nextStatus;
    shop.statusReason = reason || (nextStatus === 'actif' ? 'Réactivée par l’administration.' : '');
    shop.statusUpdatedAt = new Date(nowMs()).toISOString();
    shop.statusUpdatedBy = actorLabel;

    if (nextStatus === 'suspendu' || nextStatus === 'bloque') {
      shop.subscriptionStatus = 'Suspendu';
      shop.subscriptionAuthoritative = true;
      enqueueCommand(
        shop,
        nextStatus === 'bloque' ? 'block_shop' : 'suspend_shop',
        shop.statusReason,
        actorLabel,
      );
    } else if (nextStatus === 'actif') {
      if (shop.subscriptionStatus === 'Suspendu') {
        shop.subscriptionStatus = 'Actif';
      }
      enqueueCommand(
        shop,
        'reactivate_shop',
        shop.statusReason || 'Boutique réactivée par l’administration.',
        actorLabel,
      );
    }

    const audit = appendAudit({
      action: 'shop_status_changed',
      boutiqueId,
      actorUid: authCtx.user.uid,
      actorLabel,
      reason: shop.statusReason,
      details: `${prevStatus} -> ${nextStatus}`,
    });
    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }

    res.status(200).json({
      ok: true,
      shop: toPublicShopView(shop, nowMs()),
      audit,
    });
  };

  const handleAdminValidateSubscription = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;

    const boutiqueId = cleanText(req.params?.boutiqueId, 128);
    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const shop = state.shops[boutiqueId];
    if (!shop) {
      res.status(404).json({
        ok: false,
        code: 'SHOP_NOT_FOUND',
        error: 'Boutique APK introuvable.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const decision = cleanText(body.decision, 20).toLowerCase();
    const note = cleanText(body.note, 300);
    const actorLabel = maskEmailForAudit(authCtx.user.email);
    const now = nowMs();
    const nowIso = new Date(now).toISOString();

    if (decision !== 'approve' && decision !== 'reject' && decision !== 'approve_trial') {
      res.status(400).json({
        ok: false,
        code: 'INVALID_DECISION',
        error: 'Décision invalide (approve, approve_trial ou reject).',
      });
      return;
    }

    if (decision === 'reject') {
      const refInfo = shop.pendingPaymentRequest?.reference || '';
      shop.pendingPaymentRequest = null;
      if (shop.subscriptionStatus === 'En attente de paiement') {
        shop.subscriptionStatus = 'Expiré';
        shop.subscriptionAuthoritative = true;
      }
      enqueueCommand(
        shop,
        'subscription_updated',
        note || 'Demande de paiement refusée par l’administration.',
        actorLabel,
      );
      const audit = appendAudit({
        action: 'subscription_rejected',
        boutiqueId,
        actorUid: authCtx.user.uid,
        actorLabel,
        reason: note || 'Paiement non confirmé',
        details: refInfo ? `Ref=${refInfo}` : 'Rejet administratif',
      });
      if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
      res.status(200).json({
        ok: true,
        shop: toPublicShopView(shop, now),
        audit,
      });
      return;
    }

    if (decision === 'approve_trial') {
      if (shop.freeTrialGrantedAt) {
        res.status(409).json({
          ok: false,
          code: 'FREE_TRIAL_ALREADY_GRANTED',
          error: 'Cet essai gratuit de 48 heures a déjà été accordé à cette boutique.',
        });
        return;
      }
      if (shop.status !== 'en_attente' || shop.subscriptionStatus !== 'En attente de paiement') {
        res.status(409).json({
          ok: false,
          code: 'SHOP_NOT_ELIGIBLE_FOR_TRIAL',
          error: 'La boutique ne remplit plus les conditions pour recevoir un essai gratuit.',
        });
        return;
      }

      const trialExpiresAt = new Date(now + 48 * 60 * 60 * 1000).toISOString();
      shop.freeTrialGrantedAt = nowIso;
      shop.subscriptionPlanId = 'decouverte';
      shop.subscriptionStatus = 'Actif';
      shop.subscriptionStartDate = nowIso;
      shop.subscriptionExpirationDate = trialExpiresAt;
      shop.subscriptionAuthoritative = true;
      shop.status = 'actif';
      shop.statusReason = note || 'Essai gratuit de 48 heures approuvé par l’administration.';
      shop.statusUpdatedAt = nowIso;
      shop.statusUpdatedBy = actorLabel;

      enqueueCommand(
        shop,
        'subscription_updated',
        'Essai gratuit de 48 heures activé. Connectez-vous à Internet pour synchroniser votre accès.',
        actorLabel,
      );
      const audit = appendAudit({
        action: 'trial_approved',
        boutiqueId,
        actorUid: authCtx.user.uid,
        actorLabel,
        reason: shop.statusReason,
        details: `Essai 48h : ${nowIso} -> ${trialExpiresAt}`,
      });
      if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }
      res.status(200).json({
        ok: true,
        shop: toPublicShopView(shop, now),
        audit,
      });
      return;
    }

    const planRaw = cleanText(
      body.planId ?? shop.pendingPaymentRequest?.planId ?? shop.subscriptionPlanId,
      40,
    ).toLowerCase();
    const planId = SAFE_PLAN_RE.test(planRaw) ? planRaw : shop.subscriptionPlanId || 'standard';
    const rawDays = Number(body.durationDays);
    const durationDays =
      Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 730 ? Math.round(rawDays) : 30;
    const baseMs = Math.max(now, Date.parse(shop.subscriptionExpirationDate) || now);
    const nextExpIso = new Date(baseMs + durationDays * 86_400_000).toISOString();
    const refInfo = shop.pendingPaymentRequest?.reference || '';

    shop.subscriptionPlanId = planId;
    shop.subscriptionStatus = 'Actif';
    shop.subscriptionStartDate = nowIso;
    shop.subscriptionExpirationDate = nextExpIso;
    shop.subscriptionAuthoritative = true;
    shop.pendingPaymentRequest = null;
    if (shop.status === 'en_attente' || shop.status === 'suspendu') {
      shop.status = 'actif';
      shop.statusReason = note || 'Abonnement validé par l’administration.';
      shop.statusUpdatedAt = nowIso;
      shop.statusUpdatedBy = actorLabel;
    }

    enqueueCommand(
      shop,
      'subscription_updated',
      note || `Abonnement ${planId} activé pour ${durationDays} jour(s).`,
      actorLabel,
    );
    const audit = appendAudit({
      action: 'subscription_approved',
      boutiqueId,
      actorUid: authCtx.user.uid,
      actorLabel,
      reason: note || `Validation abonnement ${planId} (${durationDays}j)`,
      details: `${planId} jusqu’au ${nextExpIso.slice(0, 10)}${refInfo ? ` (Ref=${refInfo})` : ''}`,
    });
    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }

    res.status(200).json({
      ok: true,
      shop: toPublicShopView(shop, now),
      audit,
    });
  };

  const handleAdminToggleDeviceRevoke = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;

    const boutiqueId = cleanText(req.params?.boutiqueId, 128);
    const deviceId = cleanText(req.params?.deviceId, 128);
    if (!(await loadShopFromStorage(boutiqueId))) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }
    const shop = state.shops[boutiqueId];
    const device = shop?.devices.find((d) => d.deviceId === deviceId);
    if (!shop || !device) {
      res.status(404).json({
        ok: false,
        code: 'DEVICE_NOT_FOUND',
        error: 'Appareil introuvable.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const revoked = Boolean(body.revoked);
    const reason = cleanText(body.reason, 240);
    const actorLabel = maskEmailForAudit(authCtx.user.email);

    device.revoked = revoked;
    device.revokedReason = revoked ? reason || 'Appareil révoqué par l’administration.' : '';

    const audit = appendAudit({
      action: revoked ? 'device_revoked' : 'device_restored',
      boutiqueId,
      actorUid: authCtx.user.uid,
      actorLabel,
      reason: device.revokedReason || 'Appareil restauré',
      details: `deviceId=${deviceId}`,
    });
    if (!(await persistShop(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_WRITE_FAILED', error: 'Impossible de sauvegarder la modification dans le registre central. Réessayez.' });
        return;
      }

    res.status(200).json({
      ok: true,
      shop: toPublicShopView(shop, nowMs()),
      audit,
    });
  };

  const handleAdminQueueCommand = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const typeRaw = cleanText(body.type, 40);
    if (typeRaw !== 'announcement' && typeRaw !== 'refresh_config') {
      res.status(400).json({
        ok: false,
        code: 'INVALID_COMMAND',
        error: 'Commande distante non autorisée.',
      });
      return;
    }
    const type = typeRaw as Extract<ApkCommandType, 'announcement' | 'refresh_config'>;
    const scope = body.scope === 'all' ? 'all' : 'boutique';
    const boutiqueId = cleanText(body.boutiqueId, 128);
    const message = cleanText(body.message, 400);
    if (type === 'announcement' && message.length < 3) {
      res.status(400).json({
        ok: false,
        code: 'MESSAGE_REQUIRED',
        error: 'Le message à envoyer doit contenir au moins 3 caractères.',
      });
      return;
    }

    if (scope === 'all') {
      if (!(await loadAllShopsFromStorage())) {
        res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
        return;
      }
    } else {
      if (!SAFE_ID_RE.test(boutiqueId)) {
        res.status(400).json({ ok: false, code: 'INVALID_BOUTIQUE_ID', error: 'Identifiant boutique invalide.' });
        return;
      }
      if (!(await loadShopFromStorage(boutiqueId))) {
        res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
        return;
      }
      if (!state.shops[boutiqueId]) {
        res.status(404).json({ ok: false, code: 'SHOP_NOT_FOUND', error: 'Boutique introuvable.' });
        return;
      }
    }

    const targets =
      scope === 'all'
        ? Object.values(state.shops)
        : [state.shops[boutiqueId]];
    const actorLabel = maskEmailForAudit(authCtx.user.email);
    let queuedCount = 0;
    for (const shop of targets) {
      enqueueCommand(
        shop,
        type,
        type === 'announcement' ? message : 'Actualiser la configuration distante.',
        actorLabel,
      );
      appendAudit({
        action: 'command_queued',
        boutiqueId: shop.boutiqueId,
        actorUid: authCtx.user.uid,
        actorLabel,
        reason: type === 'announcement' ? 'Annonce administrateur' : 'Actualisation de configuration',
        details: type === 'announcement' ? message : 'Configuration globale et paramètres boutique à recharger.',
      });
      if (!(await persistShop(shop.boutiqueId))) {
        res.status(503).json({
          ok: false,
          code: 'REGISTRY_WRITE_FAILED',
          error: `Commande enregistrée pour ${queuedCount} boutique(s), mais une sauvegarde a échoué. Relancez pour les autres boutiques.`,
          queuedCount,
        });
        return;
      }
      queuedCount += 1;
    }

    res.status(200).json({ ok: true, queuedCount, scope, type });
  };

  const handleAdminGetAuditLogs = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const authCtx = await options.authenticateOwnerSession(req, res);
    if (!authCtx) return;
    if (!(await loadAuditLogsFromStorage())) {
      res.status(503).json({ ok: false, code: 'REGISTRY_UNAVAILABLE', error: 'Registre central temporairement indisponible.' });
      return;
    }

    res.status(200).json({
      ok: true,
      auditLogs: [...state.auditLogs].reverse().slice(0, 200),
    });
  };

  return {
    handleRegister,
    handleHeartbeat,
    handleSubscriptionRequest,
    handleCommandAck,
    handleAdminListShops,
    handleAdminGetShopDetail,
    handleAdminChangeShopStatus,
    handleAdminValidateSubscription,
    handleAdminToggleDeviceRevoke,
    handleAdminQueueCommand,
    handleAdminGetAuditLogs,
  };
}
