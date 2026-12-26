import { Capacitor } from '@capacitor/core';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from '../firebase';

export type AuthDiagnosticFlow =
  | 'native'
  | 'popup'
  | 'redirect'
  | 'redirect-result'
  | 'reauth'
  | 'onboarding';

export type AuthRuntimeContext =
  | 'public-chrome-web'
  | 'capacitor-webview'
  | 'android-apk'
  | 'desktop-browser'
  | 'server-or-test';

export type AuthDiagnosticPlatform =
  | AuthRuntimeContext
  | 'android-capacitor'
  | 'android-localhost-webview'
  | 'standalone-pwa'
  | 'mobile-web'
  | 'desktop-web';

export type AuthFailureSource =
  | 'firebase-auth-handler'
  | 'google-oauth-config'
  | 'unauthorized-domain'
  | 'android-sha1-or-google-services'
  | 'android-play-services'
  | 'android-no-account'
  | 'native-plugin-missing'
  | 'native-js-session-sync'
  | 'popup-blocked'
  | 'user-cancelled'
  | 'network'
  | 'unverified-email'
  | 'redirect-pending'
  | 'unknown';

export interface AuthEnvironmentSnapshot {
  runtimeContext: AuthRuntimeContext;
  runtimeLabel: string;
  origin: string;
  hostname: string;
  protocol: string;
  port: string;
  capacitorNativePlatform: boolean;
  capacitorPlatform: string;
  authDomain: string;
  projectId: string;
  matchesExpectedFirebaseProject: boolean;
  localhostRedirectRisk: boolean;
}

export interface AuthDiagnosticEntry {
  timestamp: string;
  code: string;
  message: string;
  platform: AuthRuntimeContext;
  runtimeLabel: string;
  origin: string;
  hostname: string;
  protocol: string;
  capacitorNativePlatform: boolean;
  capacitorPlatform: string;
  authDomain: string;
  projectId: string;
  localhostRedirectRisk: boolean;
  flow: AuthDiagnosticFlow;
  step: string;
  suspectedSource: AuthFailureSource;
}

const MAX_DIAGNOSTIC_ENTRIES = 20;
const recentAuthDiagnostics: AuthDiagnosticEntry[] = [];

function readCapacitorRuntime(): { isNative: boolean; platform: string } {
  let isNative = false;
  let platform = 'web';
  try {
    if (typeof Capacitor?.isNativePlatform === 'function') {
      isNative = Boolean(Capacitor.isNativePlatform());
    }
    if (typeof Capacitor?.getPlatform === 'function') {
      platform = String(Capacitor.getPlatform() || (isNative ? 'android' : 'web'));
    } else if (isNative) {
      platform = 'android';
    }
  } catch {
    // Ignore si le bridge Capacitor n'est pas disponible en test Node
  }
  return { isNative, platform };
}

function readFirebaseRuntimeOptions(): {
  authDomain: string;
  projectId: string;
  matchesExpected: boolean;
} {
  const opts = (
    auth as { app?: { options?: { authDomain?: string; projectId?: string } } } | null | undefined
  )?.app?.options;
  const authDomain = (opts?.authDomain || firebaseConfig.authDomain || 'unknown').trim();
  const projectId = (opts?.projectId || firebaseConfig.projectId || 'unknown').trim();
  const matchesExpected =
    authDomain === firebaseConfig.authDomain && projectId === firebaseConfig.projectId;
  return { authDomain, projectId, matchesExpected };
}

function isLikelyMobileFormFactor(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      return true;
    }
  } catch {
    // Ignore
  }
  if (typeof navigator !== 'undefined') {
    const navWithUaData = navigator as Navigator & {
      userAgentData?: { mobile?: boolean };
    };
    if (typeof navWithUaData.userAgentData?.mobile === 'boolean') {
      return navWithUaData.userAgentData.mobile;
    }
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
      return true;
    }
  }
  return false;
}

/**
 * Analyse l'environnement réel d'exécution sans jamais déduire la plateforme uniquement du User-Agent.
 * Distingue explicitement :
 * 1. Site public ouvert dans Chrome / navigateur mobile (`public-chrome-web`)
 * 2. WebView Capacitor (`capacitor-webview`)
 * 3. APK Android (`android-apk`)
 * 4. Navigateur de bureau (`desktop-browser`)
 */
export function collectAuthEnvironmentSnapshot(): AuthEnvironmentSnapshot {
  const { isNative, platform: capacitorPlatform } = readCapacitorRuntime();
  const { authDomain, projectId, matchesExpected } = readFirebaseRuntimeOptions();

  if (typeof window === 'undefined' && !isNative) {
    return {
      runtimeContext: 'server-or-test',
      runtimeLabel: 'Serveur / Environnement de test',
      origin: 'unknown',
      hostname: 'unknown',
      protocol: 'unknown',
      port: '',
      capacitorNativePlatform: false,
      capacitorPlatform,
      authDomain,
      projectId,
      matchesExpectedFirebaseProject: matchesExpected,
      localhostRedirectRisk: false,
    };
  }

  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'unknown';
  const hostname =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname.toLowerCase()
      : '';
  const protocol =
    typeof window !== 'undefined' && window.location?.protocol
      ? window.location.protocol.toLowerCase()
      : '';
  const port = typeof window !== 'undefined' && window.location?.port ? window.location.port : '';

  const isCapacitorWebViewScheme =
    protocol === 'capacitor:' ||
    protocol === 'file:' ||
    (hostname === 'localhost' && !port && (protocol === 'https:' || capacitorPlatform !== 'web')) ||
    (hostname === 'localhost' && !port && typeof window !== 'undefined' && /Android/i.test(navigator?.userAgent || ''));

  // Détection de risque : une session Web (non native) utilisant https://localhost (origine WebView Capacitor)
  const localhostRedirectRisk =
    !isNative &&
    (protocol === 'capacitor:' ||
      protocol === 'file:' ||
      (hostname === 'localhost' && !port && protocol === 'https:') ||
      isCapacitorWebViewScheme);

  let runtimeContext: AuthRuntimeContext;
  let runtimeLabel: string;

  if (isNative && capacitorPlatform === 'android') {
    runtimeContext = 'android-apk';
    runtimeLabel = 'APK Android natif (Capacitor)';
  } else if (isNative || capacitorPlatform !== 'web' || isCapacitorWebViewScheme) {
    runtimeContext = 'capacitor-webview';
    runtimeLabel = 'WebView Capacitor (origine locale embarquée)';
  } else if (isLikelyMobileFormFactor()) {
    runtimeContext = 'public-chrome-web';
    runtimeLabel = 'Site public ouvert dans navigateur mobile (Chrome/Safari)';
  } else {
    runtimeContext = 'desktop-browser';
    runtimeLabel = 'Navigateur de bureau';
  }

  return {
    runtimeContext,
    runtimeLabel,
    origin,
    hostname,
    protocol,
    port,
    capacitorNativePlatform: isNative,
    capacitorPlatform,
    authDomain,
    projectId,
    matchesExpectedFirebaseProject: matchesExpected,
    localhostRedirectRisk,
  };
}

export function detectAuthDiagnosticPlatform(): AuthRuntimeContext {
  return collectAuthEnvironmentSnapshot().runtimeContext;
}

export function sanitizeDiagnosticMessage(raw: string): string {
  return raw
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDACTED]')
    .replace(/ya29\.[A-Za-z0-9_-]+/g, '[OAUTH_TOKEN_REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[API_KEY_REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL_REDACTED]')
    .trim()
    .slice(0, 240);
}

export function classifyAuthFailureSource(code: string, message: string): AuthFailureSource {
  const combined = `${code} ${message}`.toLowerCase();
  if (
    combined.includes('invalid-action-code') ||
    combined.includes('expired-action-code') ||
    combined.includes('requested action is invalid') ||
    combined.includes('missing initial state')
  ) {
    return 'firebase-auth-handler';
  }
  if (combined.includes('redirect-operation-pending')) {
    return 'redirect-pending';
  }
  if (combined.includes('android-sha1-mismatch') || /\b(10:|12500|28444|developer_error)\b/i.test(combined)) {
    return 'android-sha1-or-google-services';
  }
  if (combined.includes('android-play-services-unavailable')) {
    return 'android-play-services';
  }
  if (combined.includes('android-no-google-account')) {
    return 'android-no-account';
  }
  if (combined.includes('native-plugin-missing')) {
    return 'native-plugin-missing';
  }
  if (combined.includes('admin-console-web-only')) {
    return 'admin-console-web-only';
  }
  if (combined.includes('capacitor-native-oauth-unsupported')) {
    return 'native-plugin-missing';
  }
  if (combined.includes('native-sync-failed')) {
    return 'native-js-session-sync';
  }
  if (combined.includes('unauthorized-domain')) {
    return 'unauthorized-domain';
  }
  if (
    combined.includes('app-not-authorized') ||
    combined.includes('redirect_uri_mismatch') ||
    combined.includes('invalid-oauth-client-id') ||
    combined.includes('unauthorized-continue-uri') ||
    combined.includes('invalid-continue-uri') ||
    combined.includes('operation-not-allowed')
  ) {
    return 'google-oauth-config';
  }
  if (combined.includes('unverified-email') || combined.includes('email not verified')) {
    return 'unverified-email';
  }
  if (combined.includes('popup-closed-by-user') || /\b(12501|canceled|cancelled)\b/i.test(combined)) {
    return 'user-cancelled';
  }
  if (combined.includes('popup-blocked')) {
    return 'popup-blocked';
  }
  if (
    combined.includes('network-request-failed') ||
    combined.includes('unavailable') ||
    combined.includes('deadline-exceeded') ||
    combined.includes('offline')
  ) {
    return 'network';
  }
  return 'unknown';
}

export function recordAuthDiagnosticEvent(params: {
  flow: AuthDiagnosticFlow;
  step: string;
  error: unknown;
}): AuthDiagnosticEntry {
  const code =
    typeof params.error === 'object' && params.error !== null && 'code' in params.error
      ? String((params.error as { code?: unknown }).code || 'unknown')
      : 'unknown';
  const rawMessage =
    params.error instanceof Error
      ? params.error.message
      : typeof params.error === 'object' && params.error !== null && 'message' in params.error
        ? String((params.error as { message?: unknown }).message)
        : String(params.error ?? '');
  const message = sanitizeDiagnosticMessage(rawMessage);
  const env = collectAuthEnvironmentSnapshot();
  const suspectedSource = classifyAuthFailureSource(code, rawMessage);

  const entry: AuthDiagnosticEntry = {
    timestamp: new Date().toISOString(),
    code,
    message,
    platform: env.runtimeContext,
    runtimeLabel: env.runtimeLabel,
    origin: env.origin,
    hostname: env.hostname,
    protocol: env.protocol,
    capacitorNativePlatform: env.capacitorNativePlatform,
    capacitorPlatform: env.capacitorPlatform,
    authDomain: env.authDomain,
    projectId: env.projectId,
    localhostRedirectRisk: env.localhostRedirectRisk,
    flow: params.flow,
    step: params.step,
    suspectedSource,
  };

  recentAuthDiagnostics.push(entry);
  if (recentAuthDiagnostics.length > MAX_DIAGNOSTIC_ENTRIES) {
    recentAuthDiagnostics.shift();
  }

  console.warn('[boutika-auth-diagnostic]', entry);
  return entry;
}

export function getRecentAuthDiagnostics(): readonly AuthDiagnosticEntry[] {
  return [...recentAuthDiagnostics];
}

export function clearAuthDiagnosticsForTests(): void {
  recentAuthDiagnostics.length = 0;
}
