import { Capacitor } from '@capacitor/core';

export type PlatformRuntimeKind =
  | 'android-capacitor'
  | 'desktop-tauri'
  | 'desktop-electron'
  | 'pwa-standalone'
  | 'web-browser';

export interface PlatformCapabilities {
  runtime: PlatformRuntimeKind;
  isNativeMobile: boolean;
  isDesktopExe: boolean;
  supportsNativeGoogleSignIn: boolean;
  supportsBrowserGoogleOAuth: boolean;
  supportsLocalPhoneAccount: boolean;
  primaryLocalStorage: 'indexeddb-sqlite-capable' | 'indexeddb';
  supportsEncryptedBoutikaFileExport: boolean;
}

export interface PlatformEnvSnapshot {
  isNativeCapacitor?: boolean;
  capacitorPlatform?: string;
  hasTauriGlobal?: boolean;
  hasElectronBridge?: boolean;
  isStandaloneDisplayMode?: boolean;
}

export function isNativeApp(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const winCap = (window as Window & {
        Capacitor?: { isNativePlatform?: () => boolean };
      }).Capacitor;
      if (typeof winCap?.isNativePlatform === 'function') {
        return Boolean(winCap.isNativePlatform());
      }
    }
    return typeof Capacitor?.isNativePlatform === 'function' && Boolean(Capacitor.isNativePlatform());
  } catch {
    return false;
  }
}

export function isWebView(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isNativeApp()) return true;
    const protocol = (window.location?.protocol || '').toLowerCase();
    const hostname = (window.location?.hostname || '').toLowerCase();
    const port = window.location?.port || '';
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';

    if (protocol === 'capacitor:' || protocol === 'file:') return true;

    // Android WebView standard (; wv) ou Version/x.x Chrome/...
    if (/;\s*wv\)/i.test(ua)) return true;
    if (/Android/i.test(ua) && /\bVersion\/\d+\.\d+\b/i.test(ua) && /\bChrome\/\d+/i.test(ua)) {
      return true;
    }

    // WebView Capacitor servie depuis https://localhost (sans port de dev)
    if (hostname === 'localhost' && !port && (protocol === 'https:' || /Android/i.test(ua))) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export function isAndroidDevice(userAgentOverride?: string): boolean {
  try {
    if (
      isNativeApp() &&
      typeof Capacitor?.getPlatform === 'function' &&
      Capacitor.getPlatform() === 'android'
    ) {
      return true;
    }
    const ua =
      userAgentOverride !== undefined
        ? userAgentOverride
        : typeof navigator !== 'undefined'
          ? navigator.userAgent || ''
          : '';
    return /Android/i.test(ua);
  } catch {
    return false;
  }
}

export function readBrowserPlatformSnapshot(): PlatformEnvSnapshot {
  const isNativeCapacitor = isNativeApp();
  const capacitorPlatform =
    typeof Capacitor?.getPlatform === 'function' ? Capacitor.getPlatform() : 'web';
  if (typeof window === 'undefined') {
    return {
      isNativeCapacitor,
      capacitorPlatform,
      hasTauriGlobal: false,
      hasElectronBridge: false,
      isStandaloneDisplayMode: false,
    };
  }
  const win = window as Window & {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
    boutikaDesktop?: { engine?: string };
    process?: { versions?: { electron?: string } };
  };
  const hasTauriGlobal = Boolean(win.__TAURI__ || win.__TAURI_INTERNALS__);
  const hasElectronBridge = Boolean(
    win.boutikaDesktop?.engine === 'electron' || win.process?.versions?.electron,
  );
  const isStandaloneDisplayMode =
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  return {
    isNativeCapacitor,
    capacitorPlatform,
    hasTauriGlobal,
    hasElectronBridge,
    isStandaloneDisplayMode,
  };
}

export function detectPlatformRuntime(
  snapshot: PlatformEnvSnapshot = readBrowserPlatformSnapshot(),
): PlatformRuntimeKind {
  if (snapshot.isNativeCapacitor && snapshot.capacitorPlatform === 'android') {
    return 'android-capacitor';
  }
  if (snapshot.hasTauriGlobal) {
    return 'desktop-tauri';
  }
  if (snapshot.hasElectronBridge) {
    return 'desktop-electron';
  }
  if (snapshot.isStandaloneDisplayMode) {
    return 'pwa-standalone';
  }
  return 'web-browser';
}

export function getPlatformCapabilities(
  snapshot?: PlatformEnvSnapshot,
): PlatformCapabilities {
  const runtime = detectPlatformRuntime(snapshot);
  const isNativeMobile = runtime === 'android-capacitor';
  const isDesktopExe = runtime === 'desktop-tauri' || runtime === 'desktop-electron';

  return {
    runtime,
    isNativeMobile,
    isDesktopExe,
    supportsNativeGoogleSignIn: isNativeMobile,
    supportsBrowserGoogleOAuth: !isNativeMobile,
    supportsLocalPhoneAccount: true,
    primaryLocalStorage: isNativeMobile || isDesktopExe ? 'indexeddb-sqlite-capable' : 'indexeddb',
    supportsEncryptedBoutikaFileExport: true,
  };
}
