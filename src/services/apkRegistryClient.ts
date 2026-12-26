import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';
import { APP_VERSION } from '../utils/appVersion';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import { buildStableDeviceId, summarizeUserAgent } from '../utils/remoteControl';
import { safeLoad, safeSave } from '../utils/safeStorage';
import type { BoutiqueProfile, BoutiqueRemoteOverride, GlobalRemoteConfig, SubscriptionRecord } from '../types/boutika';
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
  ownerUid?: string;
  shopName: string;
  ownerName: string;
  ownerPhoneMasked: string;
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

export interface ApkSyncResponsePayload {
  boutiqueId: string;
  remoteConfig: GlobalRemoteConfig | null;
  boutiqueOverride: BoutiqueRemoteOverride | null;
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

export function hasStoredApkDeviceToken(boutiqueId: string): boolean {
  return Boolean(getStoredDeviceToken(boutiqueId));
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

async function getOwnerIdTokenForAdmin(): Promise<string | null> {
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
    return await user.getIdToken(false);
  } catch {
    return null;
  }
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

  const firebaseIdToken = await getOwnerIdTokenForAdmin();
  if (!firebaseIdToken) {
    return {
      ok: false,
      state: 'error',
      error: 'Une session Firebase vérifiée est obligatoire pour enregistrer ou synchroniser une boutique. Aucune connexion locale autonome ne sera utilisée.',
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
      const res = await fetch(`${baseUrl}/api/apk/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${existingToken}`,
          'X-Firebase-ID-Token': firebaseIdToken,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = (await res.json()) as { ok?: boolean; sync?: ApkSyncResponsePayload };
        if (json.ok && json.sync) {
          return { ok: true, state: 'synced', sync: json.sync };
        }
      }
      // Si la boutique a été réinitialisée côté serveur (404), on retente un enregistrement propre.
      if (res.status !== 404) {
        const text = await res.json().catch(() => null);
        return {
          ok: false,
          state: 'error',
          error:
            (text && typeof text.error === 'string' && text.error) ||
            `Erreur serveur HTTP ${res.status}`,
        };
      }
    }

    const regRes = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Firebase-ID-Token': firebaseIdToken,
      },
      body: JSON.stringify(payload),
    });
    const regJson = (await regRes.json().catch(() => null)) as {
      ok?: boolean;
      deviceToken?: string;
      sync?: ApkSyncResponsePayload;
      error?: string;
    } | null;

    if (!regRes.ok || !regJson?.ok || !regJson.sync) {
      return {
        ok: false,
        state: 'error',
        error: regJson?.error || `Échec d’enregistrement serveur (HTTP ${regRes.status}).`,
      };
    }
    if (typeof regJson.deviceToken === 'string' && regJson.deviceToken.length >= 20) {
      saveStoredDeviceToken(boutique.id, regJson.deviceToken);
    }
    return { ok: true, state: 'synced', sync: regJson.sync };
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
  const firebaseIdToken = await getOwnerIdTokenForAdmin();
  if (!token || !firebaseIdToken) return false;
  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch {
    return false;
  }
  if (isNativeRuntimeWithoutApiBase(baseUrl)) return false;
  try {
    const res = await fetch(`${baseUrl}/api/apk/commands/ack`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Firebase-ID-Token': firebaseIdToken,
      },
      body: JSON.stringify({
        boutiqueId: params.boutiqueId,
        deviceId: buildStableDeviceId(),
        commandId: params.commandId,
      }),
    });
    return res.ok;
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
  const firebaseIdToken = await getOwnerIdTokenForAdmin();
  if (!token || !firebaseIdToken) {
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
    const res = await fetch(`${baseUrl}/api/apk/subscription-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Firebase-ID-Token': firebaseIdToken,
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
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!res.ok || !json?.ok) {
      return { ok: false, error: json?.error || `Erreur serveur HTTP ${res.status}.` };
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
  decision: 'approve' | 'reject' | 'approve_trial';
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

export async function sendAdminApkCommand(params: {
  adminSessionToken: string;
  scope: 'all' | 'boutique';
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
  return { ok: true, queuedCount: Number(result.data.queuedCount) || 0 };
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
