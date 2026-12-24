import { describe, expect, it, vi } from 'vitest';
import { parseChromeMajor } from '../webviewCompat';

describe('webviewCompat — parseChromeMajor', () => {
  it('extrait la version majeure Chrome depuis un User-Agent Android WebView', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 10; SM-A105F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/108.0.5359.128 Mobile Safari/537.36';
    expect(parseChromeMajor(ua)).toBe(108);
  });

  it('reconnaît Chrome 101 utilisé par les anciennes WebView Android 9', () => {
    const ua =
      'Mozilla/5.0 (Linux; Android 9; SM-J730F) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/101.0.4951.61 Mobile Safari/537.36';
    expect(parseChromeMajor(ua)).toBe(101);
  });

  it('renvoie null pour Firefox Mobile sans jeton Chrome', () => {
    const ua =
      'Mozilla/5.0 (Android 12; Mobile; rv:120.0) Gecko/120.0 Firefox/120.0';
    expect(parseChromeMajor(ua)).toBeNull();
  });

  it('renvoie null pour une chaîne vide', () => {
    expect(parseChromeMajor('')).toBeNull();
  });

  it('initialise Auth sans IndexedDB/BroadcastChannel dans un environnement WebView ancien', async () => {
    vi.resetModules();
    vi.stubGlobal('window', {
      location: { protocol: 'capacitor:', origin: 'capacitor://localhost' },
    });
    vi.stubGlobal('document', {});
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('BroadcastChannel', undefined);
    try {
      const firebaseMod = await import('../../firebase');
      expect(firebaseMod.auth).not.toBeNull();
      expect(firebaseMod.isFirebaseAuthAvailable()).toBe(true);
      expect(firebaseMod.db).toBeDefined();
      const unsubscribe = firebaseMod.subscribeToFirebaseAuth(() => undefined);
      expect(typeof unsubscribe).toBe('function');
      unsubscribe?.();
      vi.stubGlobal('navigator', { onLine: false });
      await expect(firebaseMod.testConnection()).resolves.toBeUndefined();
      const adminApi = await import('../../services/adminSecurityApi');
      const res = await adminApi.verifyServerAdminRole();
      expect(res.ok).toBe(false);
      expect(res.code).toBe('API_BASE_URL_MISSING');
    } finally {
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });

  it('abonne le listener via la fonction modulaire et retourne son unsubscribe', async () => {
    vi.resetModules();
    const unsubscribe = vi.fn();
    const authInstance = {
      app: {},
      currentUser: null,
      onAuthStateChanged: vi.fn(),
    };
    const onAuthStateChanged = vi.fn(() => unsubscribe);
    vi.doMock('firebase/auth', () => ({
      browserLocalPersistence: {},
      browserPopupRedirectResolver: {},
      browserSessionPersistence: {},
      getAuth: vi.fn(() => authInstance),
      indexedDBLocalPersistence: {},
      initializeAuth: vi.fn(() => authInstance),
      inMemoryPersistence: {},
      onAuthStateChanged,
    }));
    try {
      const firebaseMod = await import('../../firebase');
      const result = firebaseMod.subscribeToFirebaseAuth(() => undefined);
      expect(onAuthStateChanged).toHaveBeenCalledWith(authInstance, expect.any(Function));
      expect(result).toBe(unsubscribe);
      result?.();
      expect(unsubscribe).toHaveBeenCalledOnce();
    } finally {
      vi.doUnmock('firebase/auth');
      vi.resetModules();
    }
  });

  it('refuse une pseudo-instance Auth et rend le démarrage local non bloquant', async () => {
    vi.resetModules();
    vi.stubGlobal('window', { location: { protocol: 'capacitor:', origin: 'capacitor://localhost' } });
    vi.stubGlobal('document', {});
    vi.stubGlobal('navigator', { onLine: true });
    vi.doMock('firebase/auth', async (importOriginal) => ({
      ...(await importOriginal<typeof import('firebase/auth')>()),
      initializeAuth: vi.fn(() => {
        throw new Error('WebView persistence unavailable');
      }),
      getAuth: vi.fn(() => ({ app: {}, currentUser: null })),
    }));
    try {
      const firebaseMod = await import('../../firebase');
      expect(firebaseMod.auth).toBeNull();
      expect(firebaseMod.isFirebaseAuthAvailable()).toBe(false);
      expect(firebaseMod.getFirebaseAuthInitError()).toContain('onAuthStateChanged indisponible');
      expect(firebaseMod.subscribeToFirebaseAuth(() => undefined)).toBeNull();
    } finally {
      vi.doUnmock('firebase/auth');
      vi.unstubAllGlobals();
      vi.resetModules();
    }
  });
});
