import { auth, isFirebaseAuthAvailable } from '../firebase';
import type {
  AdminAlertRecord,
  AdminAlertStatus,
  AdminAuditLogAction,
  AdminAuditLogRecord,
  AdminIamCapabilities,
  BoutiqueAdminMetaRecord,
  PlatformEventRecord,
  PlatformEventSeverity,
  PlatformEventType,
  PlatformUserRole,
} from '../types/boutika';
import type { AdminSecurityEvent } from '../utils/adminSecurityServer';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';

export { resolveApiBaseUrl };

export interface AdminRoleStatusResponse {
  ok: boolean;
  authorized: boolean;
  denied?: boolean;
  role: PlatformUserRole;
  uid?: string;
  emailMasked?: string;
  verifiedVia?: string[];
  passcodeConfigured?: boolean;
  sessionRequired?: boolean;
  anotherSessionActive?: boolean;
  iamCapabilities?: AdminIamCapabilities;
  code?: string;
  error?: string;
}

export interface AdminSecurityStatusResponse {
  ok: boolean;
  ownerAuthorized?: boolean;
  ownerEmail?: string;
  passcodeConfigured?: boolean;
  passcodeSource?: 'env' | 'local-vault';
  sessionActive?: boolean;
  anotherSessionActive?: boolean;
  sessionExpiresAt?: number | null;
  lockedUntil?: number | null;
  retryAfterSeconds?: number;
  iamCapabilities?: AdminIamCapabilities;
  code?: string;
  error?: string;
}

export interface AdminVerifyResponse {
  ok: boolean;
  token?: string;
  expiresAt?: number;
  inactivityTimeoutMs?: number;
  replacedPreviousSession?: boolean;
  activeSessionStartedAt?: string;
  passcodeSource?: 'env' | 'local-vault';
  attemptsRemaining?: number;
  retryAfterSeconds?: number;
  lockedUntil?: number;
  code?: string;
  error?: string;
}

export interface AdminSecurityEventsResponse {
  ok: boolean;
  events?: AdminSecurityEvent[];
  passcodeSource?: 'env' | 'local-vault';
  sessionExpiresAt?: number;
  iamCapabilities?: AdminIamCapabilities;
  code?: string;
  error?: string;
}

export type StrictJsonParseResult<T extends Record<string, unknown>> =
  | { kind: 'ok'; data: T }
  | { kind: 'html_error'; status: number; code: 'INVALID_HTML_RESPONSE'; error: string }
  | { kind: 'invalid_json'; status: number; code: string; error: string };

export function isAdminSessionInvalidCode(code?: string): boolean {
  return (
    code === 'ADMIN_SESSION_REQUIRED' ||
    code === 'ADMIN_SESSION_EXPIRED' ||
    code === 'ADMIN_SESSION_REVOKED'
  );
}


function isNativeWebViewWithoutApiBase(url: string): boolean {
  if (!url.startsWith('/')) return false;
  if (typeof window === 'undefined' || !window.location) return false;
  const protocol = String(window.location.protocol || '').toLowerCase();
  return protocol === 'capacitor:' || protocol === 'file:';
}

async function getCurrentOwnerIdToken(forceRefresh = false): Promise<string | null> {
  if (!isFirebaseAuthAvailable() || !auth) return null;
  if (typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady === 'function') {
    try {
      await (auth as { authStateReady: () => Promise<void> }).authStateReady();
    } catch {
      // Ignore authStateReady errors and fall back to auth.currentUser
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

export async function parseStrictAdminJsonResponse<T extends Record<string, unknown>>(
  res: Response,
): Promise<StrictJsonParseResult<T>> {
  const contentType = (res.headers?.get?.('content-type') || '').toLowerCase();

  // Vérification impérative du Content-Type avant toute tentative de parsing JSON (jamais res.json() aveugle)
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    const hint =
      res.status === 404
        ? ' La route API backend (/api/admin/*) n’a pas répondu (vérifiez que le serveur Express à jour est démarré/redéployé, ou configurez VITE_API_BASE_URL si l’interface tourne en build statique/APK).'
        : '';
    return {
      kind: 'html_error',
      status: res.status,
      code: 'INVALID_HTML_RESPONSE',
      error: `Réponse serveur invalide (HTML reçu au lieu de JSON — HTTP ${res.status}) lors de la vérification du compte.${hint}`,
    };
  }

  if (
    contentType &&
    !contentType.includes('application/json') &&
    !contentType.includes('+json') &&
    !contentType.includes('text/json')
  ) {
    return {
      kind: 'invalid_json',
      status: res.status,
      code: 'INVALID_CONTENT_TYPE',
      error: `Réponse serveur non JSON reçue (${contentType} — HTTP ${res.status}) lors de la vérification administrateur.`,
    };
  }

  let raw = '';
  try {
    raw = await res.text();
  } catch {
    return {
      kind: 'invalid_json',
      status: res.status,
      code: `HTTP_${res.status}`,
      error: `Impossible de lire la réponse serveur (HTTP ${res.status}).`,
    };
  }

  if (/^\s*(<!doctype|<html|<head|<body)/i.test(raw)) {
    const hint =
      res.status === 404
        ? ' La route API backend (/api/admin/*) n’a pas répondu (serveur Express non démarré/redéployé ou VITE_API_BASE_URL manquant).'
        : '';
    return {
      kind: 'html_error',
      status: res.status,
      code: 'INVALID_HTML_RESPONSE',
      error: `Réponse serveur invalide (HTML reçu au lieu de JSON — HTTP ${res.status}) lors de la vérification du compte.${hint}`,
    };
  }

  if (!raw || !raw.trim()) {
    return {
      kind: 'invalid_json',
      status: res.status,
      code: `EMPTY_HTTP_${res.status}`,
      error: `Réponse JSON vide reçue du serveur (HTTP ${res.status}).`,
    };
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        kind: 'invalid_json',
        status: res.status,
        code: `INVALID_JSON_SHAPE_HTTP_${res.status}`,
        error: `Format JSON contractuel invalide reçu du serveur (HTTP ${res.status}).`,
      };
    }
    return { kind: 'ok', data: parsed as T };
  } catch {
    return {
      kind: 'invalid_json',
      status: res.status,
      code: `INVALID_JSON_HTTP_${res.status}`,
      error: `Réponse serveur invalide : le contenu reçu n’est pas du JSON valide (HTTP ${res.status}).`,
    };
  }
}

type FetchOutcome<T extends Record<string, unknown>> =
  | { kind: 'no_auth' }
  | { kind: 'network_error' }
  | { kind: 'parse_error'; status: number; code: string; error: string }
  | { kind: 'response'; res: Response; data: T };

async function fetchWithTokenRetry<T extends Record<string, unknown>>(
  url: string,
  initBuilder: (idToken: string) => RequestInit,
  forceRefreshFirst = false,
): Promise<FetchOutcome<T>> {
  if (isNativeWebViewWithoutApiBase(url)) {
    return {
      kind: 'parse_error',
      status: 0,
      code: 'API_BASE_URL_MISSING',
      error:
        'Configuration requise : VITE_API_BASE_URL est vide dans ce build natif/Capacitor. Définissez l’URL HTTPS du serveur Express puis reconstruisez l’application.',
    };
  }

  const initialToken = await getCurrentOwnerIdToken(forceRefreshFirst);
  if (!initialToken) return { kind: 'no_auth' };

  try {
    let res = await fetch(url, initBuilder(initialToken));
    let parsed = await parseStrictAdminJsonResponse<T>(res);

    if (
      !forceRefreshFirst &&
      res.status === 401 &&
      parsed.kind === 'ok' &&
      (parsed.data.code === 'INVALID_TOKEN' || parsed.data.code === 'AUTH_REQUIRED')
    ) {
      const refreshedToken = await getCurrentOwnerIdToken(true);
      if (refreshedToken) {
        res = await fetch(url, initBuilder(refreshedToken));
        parsed = await parseStrictAdminJsonResponse<T>(res);
      }
    }

    if (parsed.kind !== 'ok') {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[admin-api] Réponse non JSON reçue', {
          url,
          status: res.status,
          contentType: res.headers?.get?.('content-type') || 'none',
          code: parsed.code,
        });
      }
      return {
        kind: 'parse_error',
        status: parsed.status,
        code: parsed.code,
        error: parsed.error,
      };
    }

    return { kind: 'response', res, data: parsed.data };
  } catch {
    return { kind: 'network_error' };
  }
}

export async function verifyServerAdminRole(options?: {
  directAdminUrl?: boolean;
  forceRefresh?: boolean;
}): Promise<AdminRoleStatusResponse> {
  const outcome = await fetchWithTokenRetry<AdminRoleStatusResponse & Record<string, unknown>>(
    `${resolveApiBaseUrl()}/api/admin/auth/verify-owner`,
    (idToken) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };
      if (options?.directAdminUrl) {
        headers['X-Admin-Surface'] = 'direct-url';
      }
      return { method: 'POST', headers, body: '{}' };
    },
    Boolean(options?.forceRefresh),
  );

  if (outcome.kind === 'no_auth') {
    return {
      ok: false,
      authorized: false,
      denied: false,
      role: 'unauthenticated',
      code: 'AUTH_REQUIRED',
      error: 'Connexion Google requise.',
    };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      authorized: false,
      denied: false,
      role: 'unauthenticated',
      code: 'NETWORK_ERROR',
      error: 'Serveur de vérification de rôle inaccessible.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return {
      ok: false,
      authorized: false,
      denied: false,
      role: 'unauthenticated',
      code: outcome.code,
      error: outcome.error,
    };
  }

  const { res, data } = outcome;
  if (
    res.ok &&
    data.ok === true &&
    data.authorized === true &&
    data.role === 'platform_owner'
  ) {
    return { ...data, denied: false };
  }

  const isExplicitDenial =
    res.status === 403 &&
    data.authorized === false &&
    (data.code === 'ADMIN_FORBIDDEN' ||
      data.code === 'OWNER_ONLY_DENIED' ||
      data.code === 'EMAIL_NOT_VERIFIED');

  return {
    ok: false,
    authorized: false,
    denied: isExplicitDenial,
    role: data.role ?? (isExplicitDenial ? 'merchant' : 'unauthenticated'),
    iamCapabilities: data.iamCapabilities,
    code: data.code || `HTTP_${res.status}`,
    error:
      data.error ||
      `Vérification administrateur refusée par le serveur (HTTP ${res.status}).`,
  };
}

export async function fetchAdminSecurityStatus(
  adminSessionToken?: string | null,
): Promise<AdminSecurityStatusResponse> {
  const outcome = await fetchWithTokenRetry<AdminSecurityStatusResponse & Record<string, unknown>>(
    `${resolveApiBaseUrl()}/api/admin/auth/status`,
    (idToken) => {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${idToken}`,
      };
      if (adminSessionToken) {
        headers['X-Admin-Session'] = adminSessionToken;
      }
      return { method: 'GET', headers };
    },
  );

  if (outcome.kind === 'no_auth') {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Connexion Google propriétaire requise.',
    };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Serveur de sécurité Admin momentanément inaccessible.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return {
      ok: false,
      code: outcome.code,
      error: outcome.error,
    };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur Admin (HTTP ${outcome.res.status}).`,
      iamCapabilities: outcome.data.iamCapabilities,
    };
  }
  return outcome.data;
}

export async function setupAdminMasterPasscode(passcode: string): Promise<AdminVerifyResponse> {
  const outcome = await fetchWithTokenRetry<AdminVerifyResponse & Record<string, unknown>>(
    `${resolveApiBaseUrl()}/api/admin/auth/setup-passcode`,
    (idToken) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ passcode }),
    }),
  );

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Connexion Google propriétaire requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible de contacter le serveur de sécurité Admin.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error:
        outcome.data.error ||
        `Erreur serveur (${outcome.res.status}) lors de l’enregistrement du Code Maître.`,
    };
  }
  return outcome.data;
}

export async function verifyAdminMasterPasscode(
  passcode: string,
  options?: { takeoverActiveSession?: boolean },
): Promise<AdminVerifyResponse> {
  const outcome = await fetchWithTokenRetry<AdminVerifyResponse & Record<string, unknown>>(
    `${resolveApiBaseUrl()}/api/admin/auth/verify`,
    (idToken) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        passcode,
        takeoverActiveSession: Boolean(options?.takeoverActiveSession),
      }),
    }),
  );

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Connexion Google propriétaire requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible de vérifier le Code Maître auprès du serveur.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error:
        outcome.data.error ||
        `Erreur serveur (${outcome.res.status}) lors de la vérification du Code Maître.`,
      attemptsRemaining: outcome.data.attemptsRemaining,
      retryAfterSeconds: outcome.data.retryAfterSeconds,
      lockedUntil: outcome.data.lockedUntil,
      activeSessionStartedAt: outcome.data.activeSessionStartedAt,
    };
  }
  return outcome.data;
}

export async function changeAdminMasterPasscode(params: {
  adminSessionToken: string;
  currentPasscode: string;
  newPasscode: string;
}): Promise<{ ok: boolean; code?: string; sessionRevoked?: boolean; message?: string; error?: string }> {
  const outcome = await fetchWithTokenRetry<
    { ok: boolean; code?: string; sessionRevoked?: boolean; message?: string; error?: string } & Record<
      string,
      unknown
    >
  >(`${resolveApiBaseUrl()}/api/admin/auth/change-passcode`, (idToken) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'X-Admin-Session': params.adminSessionToken,
    },
    body: JSON.stringify({
      currentPasscode: params.currentPasscode,
      newPasscode: params.newPasscode,
    }),
  }));

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Connexion Google propriétaire requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Erreur réseau lors du changement de Code Maître.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function logoutAdminSession(adminSessionToken: string): Promise<void> {
  const idToken = await getCurrentOwnerIdToken();
  if (!idToken) return;
  try {
    await fetch(`${resolveApiBaseUrl()}/api/admin/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Admin-Session': adminSessionToken,
      },
      body: '{}',
    });
  } catch {
    // Le verrouillage client reste effectif même hors ligne
  }
}

export async function fetchAdminSecurityEvents(
  adminSessionToken: string,
): Promise<AdminSecurityEventsResponse> {
  const outcome = await fetchWithTokenRetry<AdminSecurityEventsResponse & Record<string, unknown>>(
    `${resolveApiBaseUrl()}/api/admin/security-events`,
    (idToken) => ({
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'X-Admin-Session': adminSessionToken,
      },
    }),
  );

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Journal sécurité indisponible.' };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Journal sécurité refusé (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function postPlatformEvent(params: {
  boutiqueId: string;
  boutiqueName: string;
  type: PlatformEventType;
  severity?: PlatformEventSeverity;
  message: string;
  detail?: string;
}): Promise<void> {
  const idToken = await getCurrentOwnerIdToken();
  if (!idToken) return;
  try {
    await fetch(`${resolveApiBaseUrl()}/api/platform-events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    // Non bloquant pour le flux marchand hors ligne
  }
}

export async function fetchAdminPlatformEvents(
  adminSessionToken: string,
  filters?: { boutiqueId?: string; type?: string; severity?: string },
): Promise<{ ok: boolean; events?: PlatformEventRecord[]; code?: string; error?: string }> {
  const query = new URLSearchParams();
  if (filters?.boutiqueId) query.set('boutiqueId', filters.boutiqueId);
  if (filters?.type) query.set('type', filters.type);
  if (filters?.severity) query.set('severity', filters.severity);
  const qs = query.toString() ? `?${query.toString()}` : '';

  const outcome = await fetchWithTokenRetry<
    { ok: boolean; events?: PlatformEventRecord[]; code?: string; error?: string } & Record<
      string,
      unknown
    >
  >(`${resolveApiBaseUrl()}/api/admin/platform-events${qs}`, (idToken) => ({
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'X-Admin-Session': adminSessionToken,
    },
  }));

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible de charger les événements plateforme.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function fetchAdminAuditLogs(
  adminSessionToken: string,
): Promise<{ ok: boolean; logs?: AdminAuditLogRecord[]; code?: string; error?: string }> {
  const outcome = await fetchWithTokenRetry<
    { ok: boolean; logs?: AdminAuditLogRecord[]; code?: string; error?: string } & Record<
      string,
      unknown
    >
  >(`${resolveApiBaseUrl()}/api/admin/audit-logs`, (idToken) => ({
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'X-Admin-Session': adminSessionToken,
    },
  }));

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return { ok: false, code: 'NETWORK_ERROR', error: 'Journal d’audit indisponible.' };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function recordAdminAuditLog(params: {
  adminSessionToken: string;
  action: AdminAuditLogAction;
  detail: string;
  targetBoutiqueId?: string;
  targetAlertId?: string;
  reason?: string;
}): Promise<{ ok: boolean; code?: string }> {
  const outcome = await fetchWithTokenRetry<{ ok: boolean; code?: string } & Record<string, unknown>>(
    `${resolveApiBaseUrl()}/api/admin/audit-logs`,
    (idToken) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Admin-Session': params.adminSessionToken,
      },
      body: JSON.stringify({
        action: params.action,
        detail: params.detail,
        targetBoutiqueId: params.targetBoutiqueId,
        targetAlertId: params.targetAlertId,
        reason: params.reason,
      }),
    }),
  );

  if (outcome.kind !== 'response') {
    return { ok: false };
  }
  return {
    ok: outcome.res.ok && outcome.data.ok === true,
    code: outcome.data.code,
  };
}

export async function changeShopStatusServer(params: {
  adminSessionToken: string;
  boutiqueId: string;
  boutiqueName: string;
  nextStatus: 'Actif' | 'Suspendu';
  reason: string;
  confirmed: boolean;
}): Promise<{ ok: boolean; auditLog?: AdminAuditLogRecord; code?: string; error?: string }> {
  const outcome = await fetchWithTokenRetry<
    { ok: boolean; auditLog?: AdminAuditLogRecord; code?: string; error?: string } & Record<
      string,
      unknown
    >
  >(
    `${resolveApiBaseUrl()}/api/admin/shops/${encodeURIComponent(params.boutiqueId)}/status`,
    (idToken) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Admin-Session': params.adminSessionToken,
      },
      body: JSON.stringify({
        boutiqueName: params.boutiqueName,
        nextStatus: params.nextStatus,
        reason: params.reason,
        confirmed: params.confirmed,
      }),
    }),
  );

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible de contacter le serveur pour modifier le statut.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function saveShopAdminNoteServer(params: {
  adminSessionToken: string;
  boutiqueId: string;
  internalNote: string;
}): Promise<{ ok: boolean; meta?: BoutiqueAdminMetaRecord; code?: string; error?: string }> {
  const outcome = await fetchWithTokenRetry<
    { ok: boolean; meta?: BoutiqueAdminMetaRecord; code?: string; error?: string } & Record<
      string,
      unknown
    >
  >(
    `${resolveApiBaseUrl()}/api/admin/shops/${encodeURIComponent(params.boutiqueId)}/notes`,
    (idToken) => ({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        'X-Admin-Session': params.adminSessionToken,
      },
      body: JSON.stringify({ internalNote: params.internalNote }),
    }),
  );

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible d’enregistrer la note interne.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function fetchAdminAlertsServer(
  adminSessionToken: string,
): Promise<{ ok: boolean; alerts?: AdminAlertRecord[]; code?: string; error?: string }> {
  const outcome = await fetchWithTokenRetry<
    { ok: boolean; alerts?: AdminAlertRecord[]; code?: string; error?: string } & Record<
      string,
      unknown
    >
  >(`${resolveApiBaseUrl()}/api/admin/alerts`, (idToken) => ({
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'X-Admin-Session': adminSessionToken,
    },
  }));

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible de charger les alertes.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}

export async function decideAdminAlertServer(params: {
  adminSessionToken: string;
  alertId: string;
  boutiqueId: string;
  boutiqueName: string;
  code: string;
  category: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  recommendedAction: string;
  status: AdminAlertStatus;
  internalNote: string;
}): Promise<{ ok: boolean; alert?: AdminAlertRecord; code?: string; error?: string }> {
  const outcome = await fetchWithTokenRetry<
    { ok: boolean; alert?: AdminAlertRecord; code?: string; error?: string } & Record<
      string,
      unknown
    >
  >(`${resolveApiBaseUrl()}/api/admin/alerts/decision`, (idToken) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'X-Admin-Session': params.adminSessionToken,
    },
    body: JSON.stringify({
      alertId: params.alertId,
      boutiqueId: params.boutiqueId,
      boutiqueName: params.boutiqueName,
      code: params.code,
      category: params.category,
      severity: params.severity,
      title: params.title,
      detail: params.detail,
      recommendedAction: params.recommendedAction,
      status: params.status,
      internalNote: params.internalNote,
    }),
  }));

  if (outcome.kind === 'no_auth') {
    return { ok: false, code: 'AUTH_REQUIRED', error: 'Authentification requise.' };
  }
  if (outcome.kind === 'network_error') {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Impossible de mettre à jour cette alerte.',
    };
  }
  if (outcome.kind === 'parse_error') {
    return { ok: false, code: outcome.code, error: outcome.error };
  }
  if (!outcome.res.ok || outcome.data.ok !== true) {
    return {
      ok: false,
      code: outcome.data.code || `HTTP_${outcome.res.status}`,
      error: outcome.data.error || `Erreur serveur (HTTP ${outcome.res.status}).`,
    };
  }
  return outcome.data;
}
