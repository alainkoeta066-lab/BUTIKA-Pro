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

export function readBrowserPlatformSnapshot(): PlatformEnvSnapshot {
  const isNativeCapacitor = Capacitor.isNativePlatform();
  const capacitorPlatform = Capacitor.getPlatform();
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
