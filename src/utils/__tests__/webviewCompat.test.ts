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
});
