import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const app = { options: { projectId: 'strong-gearbox-c3bk6', apiKey: 'test-api-key' } };
  return {
    app,
    initializeApp: vi.fn(() => app),
    getApps: vi.fn(() => []),
    initializeFirestore: vi.fn(() => ({ name: 'firestore-db' })),
    getFirestore: vi.fn(() => ({ name: 'fallback-db' })),
    doc: vi.fn(() => ({ path: '__boutika_runtime_check__/__probe__' })),
    getAuth: vi.fn(() => ({ app, config: {} })),
    initializeAuth: vi.fn(() => ({ app, config: {} })),
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
}));

vi.mock('firebase/app', () => ({
  getApps: mocks.getApps,
  initializeApp: mocks.initializeApp,
}));

vi.mock('firebase/auth', () => ({
  browserLocalPersistence: {},
  browserPopupRedirectResolver: {},
  browserSessionPersistence: {},
  getAuth: mocks.getAuth,
  indexedDBLocalPersistence: {},
  initializeAuth: mocks.initializeAuth,
  inMemoryPersistence: {},
}));

vi.mock('firebase/firestore', () => ({
  doc: mocks.doc,
  getDocFromServer: vi.fn(),
  getFirestore: mocks.getFirestore,
  initializeFirestore: mocks.initializeFirestore,
  persistentLocalCache: vi.fn(() => ({})),
  persistentMultipleTabManager: vi.fn(() => ({})),
}));

vi.mock('../../../firebase-applet-config.json', () => ({
  default: {
    projectId: 'strong-gearbox-c3bk6',
    apiKey: 'test-api-key',
    authDomain: 'strong-gearbox-c3bk6.firebaseapp.com',
    firestoreDatabaseId: 'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d',
  },
}));

describe('Firebase startup — contrôle du module-load', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('initialise Firestore sur la base BOUTIKA configurée et valide le service avant le démarrage', async () => {
    const firebase = await import('../../firebase');

    expect(mocks.initializeApp).toHaveBeenCalledTimes(1);
    expect(mocks.initializeFirestore).toHaveBeenCalledTimes(1);
    expect(mocks.initializeFirestore).toHaveBeenCalledWith(
      mocks.app,
      {},
      'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d',
    );
    expect(firebase.isFirestoreServiceAvailable()).toBe(true);
    expect(firebase.getFirestoreInitError()).toBeNull();
    expect(firebase.isAuthServiceAvailable()).toBe(true);
  });

  it('ne bascule pas silencieusement vers la base Firestore par défaut', async () => {
    await import('../../firebase');
    expect(mocks.getFirestore).not.toHaveBeenCalled();
    expect(mocks.initializeFirestore).toHaveBeenCalledWith(
      mocks.app,
      {},
      'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d',
    );
  });
});
