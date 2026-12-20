import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectPlatformRuntime,
  getPlatformCapabilities,
  isNativeApp,
  isWebView,
} from '../platformRuntime';

describe('platformRuntime', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('identifie correctement l’APK Android Capacitor', () => {
    const caps = getPlatformCapabilities({
      isNativeCapacitor: true,
      capacitorPlatform: 'android',
      hasTauriGlobal: false,
      hasElectronBridge: false,
      isStandaloneDisplayMode: false,
    });
    expect(caps.runtime).toBe('android-capacitor');
    expect(caps.isNativeMobile).toBe(true);
    expect(caps.isDesktopExe).toBe(false);
    expect(caps.supportsNativeGoogleSignIn).toBe(true);
    expect(caps.supportsBrowserGoogleOAuth).toBe(false);
    expect(caps.supportsLocalPhoneAccount).toBe(true);
  });

  it('détecte isNativeApp() et isWebView() selon window.Capacitor, le User-Agent Android WebView et Chrome', () => {
    // 1. APK natif via window.Capacitor.isNativePlatform()
    vi.stubGlobal('window', {
      Capacitor: { isNativePlatform: () => true },
      location: { protocol: 'https:', hostname: 'localhost', port: '' },
    });
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36' });
    expect(isNativeApp()).toBe(true);
    expect(isWebView()).toBe(true);

    // 2. Android WebView (UA "; wv)") même sans pont Capacitor injecté
    vi.stubGlobal('window', {
      location: { protocol: 'https:', hostname: 'boutika.bf', port: '' },
    });
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 13; TECNO CK6; wv) Chrome/120.0.6099.144 Mobile Safari/537.36',
    });
    expect(isNativeApp()).toBe(false);
    expect(isWebView()).toBe(true);

    // 3. Capacitor localhost sans port de dev
    vi.stubGlobal('window', {
      location: { protocol: 'https:', hostname: 'localhost', port: '' },
    });
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0' });
    expect(isNativeApp()).toBe(false);
    expect(isWebView()).toBe(true);

    // 4. Chrome mobile/desktop normal ou serveur dev http://localhost:3000
    vi.stubGlobal('window', {
      location: { protocol: 'http:', hostname: 'localhost', port: '3000' },
    });
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/125.0.0.0 Mobile Safari/537.36',
    });
    expect(isNativeApp()).toBe(false);
    expect(isWebView()).toBe(false);
  });

  it('identifie un futur conteneur Windows Tauri (.exe)', () => {
    const caps = getPlatformCapabilities({
      isNativeCapacitor: false,
      capacitorPlatform: 'web',
      hasTauriGlobal: true,
      hasElectronBridge: false,
      isStandaloneDisplayMode: false,
    });
    expect(caps.runtime).toBe('desktop-tauri');
    expect(caps.isNativeMobile).toBe(false);
    expect(caps.isDesktopExe).toBe(true);
    expect(caps.supportsNativeGoogleSignIn).toBe(false);
    expect(caps.supportsBrowserGoogleOAuth).toBe(true);
    expect(caps.primaryLocalStorage).toBe('indexeddb-sqlite-capable');
  });

  it('identifie un futur conteneur Electron (.exe)', () => {
    expect(
      detectPlatformRuntime({
        isNativeCapacitor: false,
        capacitorPlatform: 'web',
        hasTauriGlobal: false,
        hasElectronBridge: true,
        isStandaloneDisplayMode: false,
      }),
    ).toBe('desktop-electron');
  });

  it('distingue PWA installée et navigateur classique', () => {
    expect(
      detectPlatformRuntime({
        isNativeCapacitor: false,
        capacitorPlatform: 'web',
        isStandaloneDisplayMode: true,
      }),
    ).toBe('pwa-standalone');

    expect(
      detectPlatformRuntime({
        isNativeCapacitor: false,
        capacitorPlatform: 'web',
        isStandaloneDisplayMode: false,
      }),
    ).toBe('web-browser');
  });
});
