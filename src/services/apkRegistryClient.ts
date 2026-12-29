import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';
import { APP_VERSION } from '../utils/appVersion';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import { buildStableDeviceId, summarizeUserAgent } from '../utils/remoteControl';
import { safeLoad, safeSave } from '../utils/safeStorage';
import type {
  BoutiqueProfile,
  BoutiqueRemoteOverride,
  GlobalRemoteConfig,
  PublicPaymentConfig,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../types/boutika';
import { parseStrictAdminJsonResponse } from './adminSecurityApi';

export type ApkShopAccountStatus = 'en_attente' | 'actif' | 'suspendu' | 'bloque';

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
  type:
    | 'refresh_config'
    | 'suspend_shop'
    | 'reactivate_shop'
    | 'block_shop'
    | 'subscription_updated'
    | 'announcement';
  message: string;
  createdAt: string;
  createdByMasked: string;
  ackedByDeviceIds: string[];
}

export interface ApkDeviceView {
  deviceId: string;
  platform: 'android' | 'ios' | 'web' | 'unknown';
  appVersion: string;
  userAgentSummary: string;
  firstSeenAt: string;
  lastSeenAt: string;
  revoked: boolean;
  revokedReason: string;
}

export interface ApkShopAdminView {
  boutiqueId: string;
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
  devices: ApkDeviceView[];
  commands: ApkPendingCommand[];
}

export interface ApkAuditLogView {
  id: string;
  action: string;
  boutiqueId: string;
  actorUid: string;
  actorLabel: string;
  reason: string;
  details: string;
  createdAt: string;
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

export interface ApkPublicPlatformConfigPayload {
  plans: SubscriptionPlan[];
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  releaseNotes?: string;
  paymentOperators?: PublicPaymentConfig | null;
  updatedAt?: string;
}

export interface ApkSyncResponsePayload {
  boutiqueId: string;
  remoteConfig?: GlobalRemoteConfig | null;
  boutiqueOverride?: BoutiqueRemoteOverride | null;
  publicPlatformConfig?: ApkPublicPlatformConfigPayload | null;
  status: ApkShopAccountStatus;
  statusReason: string;
  statusUpdatedAt: string;
  deviceRevoked: boolean;
  revokedReason: string;
  subscription: {
    authoritative: boolean;
    planId: string;
    status: SubscriptionRecord['status'];
    startDate: string;
    expirationDate: string;
  };
  pendingPaymentRequest: ApkPendingPaymentRequest | null;
  commands: ApkPendingCommand[];
  serverNowIso: string;
}

interface StoredSyncCredentials {
  tokensByBoutique: Record<string, string>;
}

const SYNC_CREDS_KEY = 'boutika-apk-sync-creds-v1';

function isStoredCreds(u: unknown): u is StoredSyncCredentials {
  if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
  const r = u as Record<string, unknown>;
  return typeof r.tokensByBoutique === 'object' && r.tokensByBoutique !== null;
}

function getStoredDeviceToken(boutiqueId: string): string | null {
  const creds = safeLoad<StoredSyncCredentials>(SYNC_CREDS_KEY, isStoredCreds);
  const token = creds?.tokensByBoutique?.[boutiqueId];
  return typeof token === 'string' && token.length >= 20 ? token : null;
}

function saveStoredDeviceToken(boutiqueId: string, token: string): void {
  const existing = safeLoad<StoredSyncCredentials>(SYNC_CREDS_KEY, isStoredCreds) ?? {
    tokensByBoutique: {},
  };
  safeSave(SYNC_CREDS_KEY, {
    tokensByBoutique: {
      ...existing.tokensByBoutique,
      [boutiqueId]: token,
    },
  });
}

function clearStoredDeviceToken(boutiqueId: string): void {
  const existing = safeLoad<StoredSyncCredentials>(SYNC_CREDS_KEY, isStoredCreds);
  if (!existing || !(boutiqueId in existing.tokensByBoutique)) return;
  const next = { ...existing.tokensByBoutique };
  delete next[boutiqueId];
  safeSave(SYNC_CREDS_KEY, { tokensByBoutique: next });
}

function isNativeRuntimeWithoutApiBase(baseUrl: string): boolean {
  if (baseUrl) return false;
  if (typeof window === 'undefined' || !window.location) return false;
  const protocol = String(window.location.protocol || '').toLowerCase();
  return protocol === 'capacitor:' || protocol === 'file:';
}

function detectPlatformLabel(): 'android' | 'ios' | 'web' | 'unknown' {
  try {
    const p = typeof Capacitor?.getPlatform === 'function' ? Capacitor.getPlatform() : 'web';
    if (p === 'android' || p === 'ios' || p === 'web') return p;
  } catch {
    // ignore
  }
  return 'unknown';
}

async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (!auth) return null;
  if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
    try {
      await (auth as { authStateReady: () => Promise<void> }).authStateReady();
    } catch {
      // fall back to auth.currentUser
    }
  }
  const user = auth.currentUser;
  if (!user || typeof user.getIdToken !== 'function') return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

async function fetchApkWithFirebaseAuth(
  url: string,
  options: {
    method: 'POST';
    headers?: Record<string, string>;
    body: string;
  },
): Promise<{ response: Response; payload: Record<string, unknown> | null } | { error: string; unconfigured?: boolean }> {
  let idToken = await getFirebaseIdToken(false);
  if (!idToken) {
    return {
      error: 'Session Firebase requise pour synchroniser la boutique.',
      unconfigured: true,
    };
  }
  const execute = async (token: string) => {
    const response = await fetch(url, {
      method: options.method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
        'X-Firebase-ID-Token': token,
      },
      body: options.body,
    });
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    return { response, payload };
  };

  let attempt = await execute(idToken);
  if (
    attempt.response.status === 401 &&
    attempt.payload?.code === 'INVALID_FIREBASE_TOKEN'
  ) {
    const refreshed = await getFirebaseIdToken(true);
    if (refreshed && refreshed !== idToken) {
      idToken = refreshed;
      attempt = await execute(idToken);
    }
  }
  return attempt;
}

async function getOwnerIdTokenForAdmin(): Promise<string | null> {
  return getFirebaseIdToken(false);
}

export type LocalShopSyncResult =
  | {
      ok: true;
      state: 'synced';
      sync: ApkSyncResponsePayload;
    }
  | {
      ok: false;
      state: 'unconfigured' | 'offline' | 'error';
      error: string;
    };

export async function syncLocalShopWithServer(params: {
  boutique: BoutiqueProfile;
  subscription: SubscriptionRecord;
  ownerPhotoDataUrl?: string | null;
  clearOwnerPhoto?: boolean;
}): Promise<LocalShopSyncResult> {
  const { boutique, subscription, ownerPhotoDataUrl, clearOwnerPhoto } = params;
  if (!boutique.id || boutique.id === 'BTK-VIERGE') {
    return { ok: false, state: 'unconfigured', error: 'Aucune boutique active.' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, state: 'offline', error: 'Appareil hors ligne.' };
  }

  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch (err) {
    return {
      ok: false,
      state: 'unconfigured',
      error: err instanceof Error ? err.message : 'VITE_API_BASE_URL invalide.',
    };
  }
  if (isNativeRuntimeWithoutApiBase(baseUrl)) {
    return {
      ok: false,
      state: 'unconfigured',
      error: 'VITE_API_BASE_URL non configuré dans ce build APK.',
    };
  }

  const deviceId = buildStableDeviceId();
  const uaSummary = summarizeUserAgent();
  const existingToken = getStoredDeviceToken(boutique.id);

  const payload = {
    boutiqueId: boutique.id,
    deviceId,
    shopName: boutique.name,
    ownerName: boutique.ownerName,
    ownerPhone: boutique.phone,
    city: boutique.city,
    category: boutique.category,
    platform: detectPlatformLabel(),
    appVersion: APP_VERSION,
    userAgentSummary: uaSummary,
    createdAt: boutique.createdAt,
    subscriptionPlanId: subscription.planId,
    subscriptionStatus: subscription.status,
    subscriptionStartDate: subscription.startDate,
    subscriptionExpirationDate: subscription.expirationDate,
    ...(ownerPhotoDataUrl && ownerPhotoDataUrl.length >= 32
      ? { ownerPhotoDataUrl }
      : {}),
    ...(clearOwnerPhoto ? { clearOwnerPhoto: true } : {}),
  };

  try {
    if (existingToken) {
      const hbResult = await fetchApkWithFirebaseAuth(`${baseUrl}/api/apk/heartbeat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${existingToken}`,
        },
        body: JSON.stringify(payload),
      });
      if ('error' in hbResult) {
        return {
          ok: false,
          state: hbResult.unconfigured ? 'unconfigured' : 'error',
          error: hbResult.error,
        };
      }
      const { response: res, payload: json } = hbResult;
      if (res.ok && json?.ok && json.sync) {
        return { ok: true, state: 'synced', sync: json.sync as ApkSyncResponsePayload };
      }
      const errCode = typeof json?.code === 'string' ? json.code : '';
      const canRecoverByRegister =
        res.status === 404 ||
        (res.status === 401 &&
          (errCode === 'DEVICE_TOKEN_INVALID' || errCode === 'DEVICE_TOKEN_REQUIRED'));
      if (!canRecoverByRegister) {
        return {
          ok: false,
          state: 'error',
          error:
            (json && typeof json.error === 'string' && json.error) ||
            `Erreur serveur HTTP ${res.status}`,
        };
      }
      clearStoredDeviceToken(boutique.id);
    }

    const regResult = await fetchApkWithFirebaseAuth(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if ('error' in regResult) {
      return {
        ok: false,
        state: regResult.unconfigured ? 'unconfigured' : 'error',
        error: regResult.error,
      };
    }
    const { response: regRes, payload: regJson } = regResult;

    if (!regRes.ok || !regJson?.ok || !regJson.sync) {
      return {
        ok: false,
        state: 'error',
        error:
          (typeof regJson?.error === 'string' && regJson.error) ||
          `Échec d’enregistrement serveur (HTTP ${regRes.status}).`,
      };
    }
    if (typeof regJson.deviceToken === 'string' && regJson.deviceToken.length >= 20) {
      saveStoredDeviceToken(boutique.id, regJson.deviceToken);
    }
    return { ok: true, state: 'synced', sync: regJson.sync as ApkSyncResponsePayload };
  } catch (err) {
    return {
      ok: false,
      state: 'offline',
      error: err instanceof Error ? err.message : 'Serveur injoignable.',
    };
  }
}

export async function ackApkCommand(params: {
  boutiqueId: string;
  commandId: string;
}): Promise<boolean> {
  const token = getStoredDeviceToken(params.boutiqueId);
  if (!token) return false;
  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch {
    return false;
  }
  if (isNativeRuntimeWithoutApiBase(baseUrl)) return false;
  try {
    const res = await fetchApkWithFirebaseAuth(`${baseUrl}/api/apk/commands/ack`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        boutiqueId: params.boutiqueId,
        deviceId: buildStableDeviceId(),
        commandId: params.commandId,
      }),
    });
    if ('error' in res) return false;
    return res.response.ok;
  } catch {
    return false;
  }
}

export async function submitApkSubscriptionRequest(params: {
  boutiqueId: string;
  planId: string;
  provider: string;
  reference: string;
  amountXof: number;
  note?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const token = getStoredDeviceToken(params.boutiqueId);
  if (!token) {
    return {
      ok: false,
      error: 'Connectez d’abord la boutique à Internet pour l’enregistrer auprès du serveur.',
    };
  }
  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'VITE_API_BASE_URL invalide.',
    };
  }
  if (isNativeRuntimeWithoutApiBase(baseUrl)) {
    return {
      ok: false,
      error: 'VITE_API_BASE_URL non configuré dans ce build APK.',
    };
  }
  try {
    const reqResult = await fetchApkWithFirebaseAuth(`${baseUrl}/api/apk/subscription-request`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        boutiqueId: params.boutiqueId,
        deviceId: buildStableDeviceId(),
        planId: params.planId,
        provider: params.provider,
        reference: params.reference,
        amountXof: params.amountXof,
        note: params.note || '',
      }),
    });
    if ('error' in reqResult) {
      return { ok: false, error: reqResult.error };
    }
    const { response: res, payload: json } = reqResult;
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        error:
          (typeof json?.error === 'string' && json.error) ||
          `Erreur serveur HTTP ${res.status}.`,
      };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Serveur injoignable.' };
  }
}

// --- ADMIN CALLS (strict Owner ID token + X-Admin-Session) ---

async function adminApkFetch<T extends Record<string, unknown>>(
  path: string,
  adminSessionToken: string,
  init: RequestInit,
): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'VITE_API_BASE_URL invalide.' };
  }
  if (isNativeRuntimeWithoutApiBase(baseUrl)) {
    return {
      ok: false,
      code: 'API_BASE_URL_MISSING',
      error: 'VITE_API_BASE_URL est vide dans ce build natif.',
    };
  }
  const idToken = await getOwnerIdTokenForAdmin();
  if (!idToken || !adminSessionToken) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Session administrateur propriétaire requise.',
    };
  }
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Admin-Session': adminSessionToken,
        'X-Admin-Surface': 'admin',
        ...(init.headers || {}),
      },
    });
    const parsed = await parseStrictAdminJsonResponse<T>(res);
    if (parsed.kind !== 'ok') {
      return { ok: false, error: parsed.error, code: parsed.code };
    }
    if (!res.ok || parsed.data.ok === false) {
      return {
        ok: false,
        code: typeof parsed.data.code === 'string' ? parsed.data.code : undefined,
        error:
          (typeof parsed.data.error === 'string' && parsed.data.error) ||
          `Erreur serveur HTTP ${res.status}.`,
      };
    }
    return { ok: true, data: parsed.data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Réseau indisponible.' };
  }
}

export async function fetchAdminApkShops(
  adminSessionToken: string,
  filters?: { search?: string; status?: string },
): Promise<
  | {
      ok: true;
      stats: ApkRegistryStats;
      shops: ApkShopAdminView[];
      auditLogs: ApkAuditLogView[];
      serverNowIso: string;
    }
  | { ok: false; error: string; code?: string }
> {
  const params = new URLSearchParams();
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const result = await adminApkFetch<{
    ok: true;
    stats: ApkRegistryStats;
    shops: ApkShopAdminView[];
    auditLogs: ApkAuditLogView[];
    serverNowIso: string;
  }>(`/api/admin/apk/shops${qs}`, adminSessionToken, { method: 'GET' });
  if (!result.ok) return result;
  return {
    ok: true,
    stats: result.data.stats,
    shops: Array.isArray(result.data.shops) ? result.data.shops : [],
    auditLogs: Array.isArray(result.data.auditLogs) ? result.data.auditLogs : [],
    serverNowIso: result.data.serverNowIso || new Date().toISOString(),
  };
}

export async function updateAdminApkShopStatus(params: {
  adminSessionToken: string;
  boutiqueId: string;
  status: ApkShopAccountStatus;
  reason: string;
}): Promise<{ ok: true; shop: ApkShopAdminView } | { ok: false; error: string; code?: string }> {
  const result = await adminApkFetch<{ ok: true; shop: ApkShopAdminView }>(
    `/api/admin/apk/shops/${encodeURIComponent(params.boutiqueId)}/status`,
    params.adminSessionToken,
    {
      method: 'POST',
      body: JSON.stringify({ status: params.status, reason: params.reason }),
    },
  );
  if (!result.ok) return result;
  return { ok: true, shop: result.data.shop };
}

export async function validateAdminApkSubscription(params: {
  adminSessionToken: string;
  boutiqueId: string;
  decision: 'approve_trial' | 'approve' | 'reject';
  planId?: string;
  durationDays?: number;
  note?: string;
}): Promise<{ ok: true; shop: ApkShopAdminView } | { ok: false; error: string; code?: string }> {
  const result = await adminApkFetch<{ ok: true; shop: ApkShopAdminView }>(
    `/api/admin/apk/shops/${encodeURIComponent(params.boutiqueId)}/subscription`,
    params.adminSessionToken,
    {
      method: 'POST',
      body: JSON.stringify({
        decision: params.decision,
        planId: params.planId,
        durationDays: params.durationDays,
        note: params.note || '',
      }),
    },
  );
  if (!result.ok) return result;
  return { ok: true, shop: result.data.shop };
}

export async function toggleAdminApkDeviceRevocation(params: {
  adminSessionToken: string;
  boutiqueId: string;
  deviceId: string;
  revoked: boolean;
  reason: string;
}): Promise<{ ok: true; shop: ApkShopAdminView } | { ok: false; error: string; code?: string }> {
  const result = await adminApkFetch<{ ok: true; shop: ApkShopAdminView }>(
    `/api/admin/apk/shops/${encodeURIComponent(params.boutiqueId)}/devices/${encodeURIComponent(params.deviceId)}/revoke`,
    params.adminSessionToken,
    {
      method: 'POST',
      body: JSON.stringify({ revoked: params.revoked, reason: params.reason }),
    },
  );
  if (!result.ok) return result;
  return { ok: true, shop: result.data.shop };
}

export async function sendAdminApkCommand(params: {
  adminSessionToken: string;
  scope: 'boutique' | 'all';
  boutiqueId?: string;
  type: 'announcement' | 'refresh_config';
  message?: string;
}): Promise<{ ok: true; queuedCount: number } | { ok: false; error: string; code?: string }> {
  const result = await adminApkFetch<{ ok: true; queuedCount: number }>(
    '/api/admin/apk/commands',
    params.adminSessionToken,
    {
      method: 'POST',
      body: JSON.stringify({
        scope: params.scope,
        boutiqueId: params.boutiqueId,
        type: params.type,
        message: params.message || '',
      }),
    },
  );
  if (!result.ok) return result;
  return { ok: true, queuedCount: Number(result.data.queuedCount) || 1 };
}

export async function fetchPublicPlatformConfigFromApi(): Promise<{
  plans?: SubscriptionPlan[];
  release?: { latestAppVersion: string; apkDownloadUrl: string; releaseNotes?: string } | null;
  paymentOperators?: PublicPaymentConfig | null;
  remoteConfig?: GlobalRemoteConfig | null;
} | null> {
  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch {
    return null;
  }
  if (isNativeRuntimeWithoutApiBase(baseUrl)) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    const res = await fetch(`${baseUrl}/api/public/platform-config`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!json || json.ok !== true) return null;
    return {
      plans: Array.isArray(json.plans) ? (json.plans as SubscriptionPlan[]) : undefined,
      release:
        typeof json.release === 'object' && json.release !== null
          ? (json.release as { latestAppVersion: string; apkDownloadUrl: string; releaseNotes?: string })
          : undefined,
      paymentOperators:
        typeof json.paymentOperators === 'object' && json.paymentOperators !== null
          ? (json.paymentOperators as PublicPaymentConfig)
          : undefined,
      remoteConfig:
        typeof json.remoteConfig === 'object' && json.remoteConfig !== null
          ? (json.remoteConfig as GlobalRemoteConfig)
          : undefined,
    };
  } catch {
    return null;
  }
}
