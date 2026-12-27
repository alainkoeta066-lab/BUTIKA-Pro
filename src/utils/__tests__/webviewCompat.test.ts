import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/firestore')>();
  const testDb = { __testFirestore: true };
  return {
    ...actual,
    doc: () => ({}),
    initializeFirestore: () => testDb,
    getFirestore: () => testDb,
  };
});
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

  it('valide une instance Auth modulaire v12 (sans tester auth.onAuthStateChanged) et permet onAuthStateChanged(auth, cb) + désabonnement', async () => {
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
      const { onAuthStateChanged } = await import('firebase/auth');

      if (firebaseMod.isAuthServiceAvailable()) {
        expect(firebaseMod.auth).not.toBeNull();
        expect(firebaseMod.auth?.app).toBeDefined();
        expect(firebaseMod.auth?.config).toBeDefined();
        expect(firebaseMod.getAuthInitError()).toBeNull();
        const unsubscribe = onAuthStateChanged(firebaseMod.auth!, () => {});
        expect(typeof unsubscribe).toBe('function');
        unsubscribe();
      } else {
        // Aucune fausse instance Auth ne doit être exposée en mode dégradé
        expect(firebaseMod.auth).toBeNull();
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

  it('retourne auth = null (jamais un faux objet vide) si initializeAuth/getAuth échoue', async () => {
    vi.resetModules();
    vi.doMock('firebase/auth', async (importOriginal) => {
      const actual = await importOriginal<typeof import('firebase/auth')>();
      return {
        ...actual,
        initializeAuth: () => {
          throw new Error('auth/invalid-api-key');
        },
        getAuth: () => {
          throw new Error('auth/invalid-api-key');
        },
      };
    });
    try {
      const firebaseMod = await import('../../firebase');
      expect(firebaseMod.auth).toBeNull();
      expect(firebaseMod.isAuthServiceAvailable()).toBe(false);
      expect(firebaseMod.getAuthInitError()).toContain('invalid-api-key');
    } finally {
      vi.doUnmock('firebase/auth');
      vi.resetModules();
    }
  });

  it('accepte un objet Auth modulaire v12 valide sans propriété onAuthStateChanged propre', async () => {
    vi.resetModules();
    const fakeAuth = { app: null as unknown, config: {}, currentUser: null };
    vi.doMock('firebase/auth', async (importOriginal) => {
      const actual = await importOriginal<typeof import('firebase/auth')>();
      return {
        ...actual,
        initializeAuth: (appInstance: unknown) => {
          fakeAuth.app = appInstance;
          return fakeAuth;
        },
        getAuth: (appInstance: unknown) => {
          fakeAuth.app = appInstance;
          return fakeAuth;
        },
      };
    });
    try {
      const firebaseMod = await import('../../firebase');
      expect('onAuthStateChanged' in fakeAuth).toBe(false);
      expect(firebaseMod.auth).toBe(fakeAuth);
      expect(firebaseMod.isAuthServiceAvailable()).toBe(true);
      expect(firebaseMod.getAuthInitError()).toBeNull();
    } finally {
      vi.doUnmock('firebase/auth');
      vi.resetModules();
    }
  });
});
