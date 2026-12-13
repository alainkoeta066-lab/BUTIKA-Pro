import { Capacitor } from '@capacitor/core';
import firebaseConfig from '../../firebase-applet-config.json';

export type AuthDiagnosticFlow =
  | 'native'
  | 'popup'
  | 'redirect'
  | 'redirect-result'
  | 'reauth'
  | 'onboarding';

export type AuthDiagnosticPlatform =
  | 'android-capacitor'
  | 'android-localhost-webview'
  | 'standalone-pwa'
  | 'mobile-web'
  | 'desktop-web'
  | 'server-or-test';

export type AuthFailureSource =
  | 'firebase-auth-handler'
  | 'google-oauth-config'
  | 'unauthorized-domain'
  | 'android-sha1-or-google-services'
  | 'native-plugin-missing'
  | 'native-js-session-sync'
  | 'popup-blocked'
  | 'user-cancelled'
  | 'network'
  | 'unverified-email'
  | 'redirect-pending'
  | 'unknown';

export interface AuthDiagnosticEntry {
  timestamp: string;
  code: string;
  message: string;
  platform: AuthDiagnosticPlatform;
  origin: string;
  authDomain: string;
  flow: AuthDiagnosticFlow;
  step: string;
  suspectedSource: AuthFailureSource;
}

const MAX_DIAGNOSTIC_ENTRIES = 20;
const recentAuthDiagnostics: AuthDiagnosticEntry[] = [];

export function detectAuthDiagnosticPlatform(): AuthDiagnosticPlatform {
  try {
    if (typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
      return 'android-capacitor';
    }
  } catch {
    // Ignore
  }
  if (typeof window === 'undefined') {
    return 'server-or-test';
  }
  const hostname = (window.location?.hostname || '').toLowerCase();
  const port = window.location?.port || '';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (hostname === 'localhost' && !port && /Android/i.test(ua)) {
    return 'android-localhost-webview';
  }
  try {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    if (
      nav?.standalone === true ||
      (typeof window.matchMedia === 'function' &&
        (window.matchMedia('(display-mode: standalone)').matches ||
          window.matchMedia('(display-mode: fullscreen)').matches ||
          window.matchMedia('(display-mode: minimal-ui)').matches))
    ) {
      return 'standalone-pwa';
    }
  } catch {
    // Ignore
  }
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
    return 'mobile-web';
  }
  return 'desktop-web';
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
  if (combined.includes('android-sha1-mismatch') || /\b(10:|12500|developer_error)\b/i.test(combined)) {
    return 'android-sha1-or-google-services';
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
  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'unknown';
  const authDomain = (firebaseConfig.authDomain || 'unknown').trim();
  const platform = detectAuthDiagnosticPlatform();
  const suspectedSource = classifyAuthFailureSource(code, rawMessage);

  const entry: AuthDiagnosticEntry = {
    timestamp: new Date().toISOString(),
    code,
    message,
    platform,
    origin,
    authDomain,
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
