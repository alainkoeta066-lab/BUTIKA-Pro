import { describe, expect, it, vi } from 'vitest';
import { parseChromeMajor } from '../webviewCompat';

describe('webviewCompat — parseChromeMajor', () => {
  it('extrait la version majeure Chrome depuis un User-Agent Android WebView', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 10; SM-A105F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/108.0.5359.128 Mobile Safari/537.36';
    expect(parseChromeMajor(ua)).toBe(108);
  });

  it('renvoie null pour Firefox Mobile sans jeton Chrome', () => {
    const ua =
      'Mozilla/5.0 (Android 12; Mobile; rv:120.0) Gecko/120.0 Firefox/120.0';
    expect(parseChromeMajor(ua)).toBeNull();
  });

  it('renvoie null pour une chaîne vide', () => {
    expect(parseChromeMajor('')).toBeNull();
  });

  it('initialise src/firebase.ts et adminSecurityApi.ts sans planter même sans indexedDB/BroadcastChannel', async () => {
    vi.resetModules();
    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'capacitor:', origin: 'capacitor://localhost' },
    };
    try {
      const firebaseMod = await import('../../firebase');
      expect(firebaseMod.auth).toBeDefined();
      expect(firebaseMod.db).toBeDefined();
      expect(typeof firebaseMod.isAuthServiceAvailable).toBe('function');
      expect(typeof firebaseMod.getAuthInitError).toBe('function');
      const adminApi = await import('../../services/adminSecurityApi');
      const res = await adminApi.verifyServerAdminRole();
      expect(res.ok).toBe(false);
      expect(res.code).toBe('API_BASE_URL_MISSING');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
      vi.resetModules();
    }
  });

  it('expose une instance Auth utilisable (onAuthStateChanged) ou dégradée proprement sur Android WebView', async () => {
    vi.resetModules();
    const originalWindow = (globalThis as { window?: unknown }).window;
    const originalDocument = (globalThis as { document?: unknown }).document;
    const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'capacitor:', origin: 'capacitor://localhost' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    (globalThis as { document?: unknown }).document = {};
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent:
          'Mozilla/5.0 (Linux; Android 9; SM-A205F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/101.0.4951.61 Mobile Safari/537.36',
        onLine: true,
      },
    });
    try {
      const firebaseMod = await import('../../firebase');
      expect(firebaseMod.auth).toBeDefined();
      if (firebaseMod.isAuthServiceAvailable()) {
        expect(typeof (firebaseMod.auth as unknown as { onAuthStateChanged?: unknown }).onAuthStateChanged).toBe(
          'function',
        );
        expect(firebaseMod.getAuthInitError()).toBeNull();
      } else {
        expect(firebaseMod.auth.currentUser).toBeNull();
        expect(typeof firebaseMod.getAuthInitError()).toBe('string');
      }
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
      if (originalDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = originalDocument;
      }
      if (originalNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
      }
      vi.resetModules();
    }
  });
});
