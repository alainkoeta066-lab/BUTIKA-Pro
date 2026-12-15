import { describe, expect, it } from 'vitest';
import { detectPlatformRuntime, getPlatformCapabilities } from '../platformRuntime';

describe('platformRuntime', () => {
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
