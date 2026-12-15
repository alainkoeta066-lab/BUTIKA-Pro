import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const mockState = vi.hoisted(() => {
  const createdProviders: Array<{ setCustomParameters: ReturnType<typeof vi.fn> }> = [];
  const signInWithPopupMock = vi.fn();
  const signInWithRedirectMock = vi.fn();
  const getRedirectResultMock = vi.fn();
  const signOutMock = vi.fn();
  const isNativePlatformMock = vi.fn(() => false);
  const getPlatformMock = vi.fn(() => 'web');
  const authStateReadyMock = vi.fn(() => Promise.resolve());
  const signInWithNativeGoogleMock = vi.fn();
  const signOutNativeGoogleMock = vi.fn(() => Promise.resolve());
  const resolverSentinel = { type: 'mock-browser-popup-redirect-resolver' };
  return {
    createdProviders,
    signInWithPopupMock,
    signInWithRedirectMock,
    getRedirectResultMock,
    signOutMock,
    isNativePlatformMock,
    getPlatformMock,
    authStateReadyMock,
    signInWithNativeGoogleMock,
    signOutNativeGoogleMock,
    resolverSentinel,
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: mockState.isNativePlatformMock,
    getPlatform: mockState.getPlatformMock,
  },
}));

vi.mock('firebase/auth', () => {
  class MockGoogleAuthProvider {
    setCustomParameters = vi.fn();
    constructor() {
      mockState.createdProviders.push(this);
    }
  }
  return {
    GoogleAuthProvider: MockGoogleAuthProvider,
    browserPopupRedirectResolver: mockState.resolverSentinel,
    getRedirectResult: mockState.getRedirectResultMock,
    reauthenticateWithPopup: vi.fn(),
    signInWithPopup: mockState.signInWithPopupMock,
    signInWithRedirect: mockState.signInWithRedirectMock,
    signOut: mockState.signOutMock,
  };
});

vi.mock('../../firebase', () => ({
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
  auth: {
    authStateReady: mockState.authStateReadyMock,
    currentUser: null,
    app: {
      options: {
        authDomain: 'strong-gearbox-c3bk6.firebaseapp.com',
        projectId: 'strong-gearbox-c3bk6',
      },
    },
  },
  db: {},
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: vi.fn((err: unknown) => {
    throw err;
  }),
}));

vi.mock('../nativeGoogleAuth', () => ({
  signInWithNativeGoogle: mockState.signInWithNativeGoogleMock,
  signOutNativeGoogle: mockState.signOutNativeGoogleMock,
}));

import {
  canUseSameOriginAuthRedirect,
  consumeGoogleRedirectResult,
  formatAuthErrorFr,
  isPendingPromiseAssertionError,
  resetGoogleAuthStateForTests,
  resetPendingGoogleRedirect,
  signInWithGoogleCloud,
  signOutCloud,
  validatePublicWebOAuthOrigin,
} from '../boutikaCloud';
import { normalizeApiBaseUrl } from '../../utils/apiBaseUrl';
import {
  classifyAuthFailureSource,
  clearAuthDiagnosticsForTests,
  collectAuthEnvironmentSnapshot,
  getRecentAuthDiagnostics,
  recordAuthDiagnosticEvent,
  sanitizeDiagnosticMessage,
} from '../authDiagnostics';

describe('boutikaCloud — sécurisation signInWithGoogleCloud, redirect OAuth & erreurs', () => {
  beforeEach(() => {
    clearAuthDiagnosticsForTests();
    resetGoogleAuthStateForTests();
    mockState.createdProviders.length = 0;
    mockState.signInWithPopupMock.mockReset();
    mockState.signInWithRedirectMock.mockReset();
    mockState.getRedirectResultMock.mockReset();
    mockState.getRedirectResultMock.mockResolvedValue(null);
    mockState.signOutMock.mockReset();
    mockState.isNativePlatformMock.mockReset();
    mockState.isNativePlatformMock.mockReturnValue(false);
    mockState.getPlatformMock.mockReset();
    mockState.getPlatformMock.mockReturnValue('web');
    mockState.authStateReadyMock.mockClear();
    mockState.signInWithNativeGoogleMock.mockReset();
    mockState.signOutNativeGoogleMock.mockReset();
    mockState.signOutNativeGoogleMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('déduplique les appels simultanés à signInWithGoogleCloud pour éviter l’annulation Firebase PopupOperation', async () => {
    let resolvePopup!: (value: { user: User }) => void;
    const popupDeferred = new Promise<{ user: User }>((resolve) => {
      resolvePopup = resolve;
    });
    mockState.signInWithPopupMock.mockReturnValue(popupDeferred);

    const first = signInWithGoogleCloud('commercant@gmail.com');
    const second = signInWithGoogleCloud('autre@gmail.com');

    // Doit être invoqué SYNCHRONEMENT dans le geste utilisateur (crucial sur Safari iOS / Chrome Android)
    expect(mockState.signInWithPopupMock).toHaveBeenCalledTimes(1);
    expect(mockState.createdProviders).toHaveLength(1);
    expect(mockState.createdProviders[0].setCustomParameters).toHaveBeenCalledWith({
      prompt: 'select_account',
      login_hint: 'commercant@gmail.com',
    });

    const fakeUser = { uid: 'u-123', email: 'commercant@gmail.com' } as User;
    resolvePopup({ user: fakeUser });

    const [u1, u2] = await Promise.all([first, second]);
    expect(u1).toBe(fakeUser);
    expect(u2).toBe(fakeUser);
  });

  it('crée un GoogleAuthProvider neuf à chaque nouvelle tentative après résolution ou échec', async () => {
    mockState.signInWithPopupMock.mockRejectedValueOnce(
      Object.assign(new Error('closed'), { code: 'auth/popup-closed-by-user' }),
    );
    await expect(signInWithGoogleCloud()).rejects.toThrow();

    const fakeUser = { uid: 'u-456', email: 'test2@gmail.com' } as User;
    mockState.signInWithPopupMock.mockResolvedValueOnce({ user: fakeUser });

    const nextUser = await signInWithGoogleCloud('  test2@gmail.com  ');
    expect(nextUser).toBe(fakeUser);
    expect(mockState.createdProviders).toHaveLength(2);
    expect(mockState.createdProviders[0].setCustomParameters).toHaveBeenCalledWith({
      prompt: 'select_account',
    });
    expect(mockState.createdProviders[1].setCustomParameters).toHaveBeenCalledWith({
      prompt: 'select_account',
      login_hint: 'test2@gmail.com',
    });
  });

  it('déduplique getRedirectResult, valide getIdToken() au retour OAuth et remonte les erreurs OAuth', async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue('valid-firebase-jwt');
    const fakeUser = {
      uid: 'u-redirect',
      email: 'redirect@gmail.com',
      getIdToken: getIdTokenMock,
    } as unknown as User;
    mockState.getRedirectResultMock.mockResolvedValueOnce({ user: fakeUser });

    const [r1, r2] = await Promise.all([
      consumeGoogleRedirectResult(),
      consumeGoogleRedirectResult(),
    ]);
    expect(mockState.getRedirectResultMock).toHaveBeenCalledTimes(1);
    expect(getIdTokenMock).toHaveBeenCalledTimes(1);
    expect(r1).toBe(fakeUser);
    expect(r2).toBe(fakeUser);

    resetGoogleAuthStateForTests();
    const redirectErr = Object.assign(new Error('The requested action is invalid.'), {
      code: 'auth/invalid-action-code',
    });
    mockState.getRedirectResultMock.mockRejectedValueOnce(redirectErr);
    const onError = vi.fn();
    const failed = await consumeGoogleRedirectResult(onError);
    expect(failed).toBeNull();
    expect(onError).toHaveBeenCalledWith(redirectErr);
  });

  it('utilise signInWithNativeGoogle dans l’APK Android Capacitor et ne lance JAMAIS signInWithPopup ni signInWithRedirect', async () => {
    mockState.isNativePlatformMock.mockReturnValue(true);
    mockState.getPlatformMock.mockReturnValue('android');
    const nativeUser = { uid: 'u-native-1', email: 'apk@gmail.com' } as User;
    mockState.signInWithNativeGoogleMock.mockResolvedValueOnce({
      user: nativeUser,
      uid: 'u-native-1',
      email: 'apk@gmail.com',
      displayName: 'Commerçant APK',
      photoUrl: null,
    });

    const user = await signInWithGoogleCloud('apk@gmail.com');
    expect(user).toBe(nativeUser);
    expect(mockState.signInWithNativeGoogleMock).toHaveBeenCalledTimes(1);
    expect(mockState.signInWithPopupMock).not.toHaveBeenCalled();
    expect(mockState.signInWithRedirectMock).not.toHaveBeenCalled();
    expect(await consumeGoogleRedirectResult()).toBeNull();
    expect(mockState.getRedirectResultMock).not.toHaveBeenCalled();

    // Déconnexion synchronisée native + JS sur APK
    mockState.signOutMock.mockResolvedValueOnce(undefined);
    await signOutCloud();
    expect(mockState.signOutNativeGoogleMock).toHaveBeenCalledTimes(1);
    expect(mockState.signOutMock).toHaveBeenCalledTimes(1);
  });

  it('ne déconnecte pas le plugin natif sur navigateur web', async () => {
    mockState.isNativePlatformMock.mockReturnValue(false);
    mockState.signOutMock.mockResolvedValueOnce(undefined);
    await signOutCloud();
    expect(mockState.signOutNativeGoogleMock).not.toHaveBeenCalled();
    expect(mockState.signOutMock).toHaveBeenCalledTimes(1);
  });

  it('autorise signInWithRedirect uniquement en contexte same-origin Firebase Hosting (et jamais sur *.run.app ni en PWA standalone)', async () => {
    mockState.isNativePlatformMock.mockReturnValue(false);

    // 1. Cross-origin (*.run.app) : bloque signInWithRedirect pour éviter le lancement Chrome + "The requested action is invalid."
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'ais-pre-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app',
        origin: 'https://ais-pre-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36' },
      matchMedia: () => ({ matches: false }),
    });
    // Même référence self === top pour ne pas être considéré en iframe
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;
    expect(canUseSameOriginAuthRedirect()).toBe(false);

    mockState.signInWithPopupMock.mockRejectedValueOnce(
      Object.assign(new Error('popup blocked'), { code: 'auth/popup-blocked' }),
    );
    await expect(signInWithGoogleCloud()).rejects.toMatchObject({
      code: 'auth/popup-blocked',
    });
    expect(mockState.signInWithRedirectMock).not.toHaveBeenCalled();

    // 2. PWA installée en mode standalone : bloque signInWithRedirect même sur authDomain
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'strong-gearbox-c3bk6.firebaseapp.com',
        origin: 'https://strong-gearbox-c3bk6.firebaseapp.com',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36' },
      matchMedia: (q: string) => ({ matches: q.includes('standalone') }),
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;
    expect(canUseSameOriginAuthRedirect()).toBe(false);

    mockState.signInWithPopupMock.mockRejectedValueOnce(
      Object.assign(new Error('popup blocked'), { code: 'auth/popup-blocked' }),
    );
    await expect(signInWithGoogleCloud()).rejects.toMatchObject({
      code: 'auth/popup-blocked',
    });
    expect(mockState.signInWithRedirectMock).not.toHaveBeenCalled();

    // 3. Même origine Firebase Hosting dans Chrome Android : appelle directement signInWithRedirect (jamais 2 mécanismes en même temps)
    mockState.signInWithPopupMock.mockClear();
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'strong-gearbox-c3bk6.firebaseapp.com',
        origin: 'https://strong-gearbox-c3bk6.firebaseapp.com',
        protocol: 'https:',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36' },
      matchMedia: (q: string) => ({ matches: q.includes('coarse') }),
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;
    expect(canUseSameOriginAuthRedirect()).toBe(true);

    mockState.signInWithRedirectMock.mockRejectedValueOnce(
      Object.assign(new Error('network fail'), { code: 'auth/network-request-failed' }),
    );

    await expect(signInWithGoogleCloud()).rejects.toMatchObject({
      code: 'auth/network-request-failed',
    });
    expect(mockState.signInWithPopupMock).not.toHaveBeenCalled();
    expect(mockState.signInWithRedirectMock).toHaveBeenCalledTimes(1);

    // 4. Navigateur de bureau same-origin : tente popup puis bascule en redirect uniquement si popup bloquée
    mockState.signInWithPopupMock.mockClear();
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'strong-gearbox-c3bk6.firebaseapp.com',
        origin: 'https://strong-gearbox-c3bk6.firebaseapp.com',
        protocol: 'https:',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36' },
      matchMedia: () => ({ matches: false }),
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;

    mockState.signInWithPopupMock.mockRejectedValueOnce(
      Object.assign(new Error('popup blocked'), { code: 'auth/popup-blocked' }),
    );
    mockState.signInWithRedirectMock.mockRejectedValueOnce(
      Object.assign(new Error('network fail'), { code: 'auth/network-request-failed' }),
    );

    await expect(signInWithGoogleCloud()).rejects.toMatchObject({
      code: 'auth/network-request-failed',
    });
    expect(mockState.signInWithPopupMock).toHaveBeenCalledTimes(1);
    expect(mockState.signInWithRedirectMock).toHaveBeenCalledTimes(2);
  });

  it('distingue les 4 contextes (Chrome public, WebView Capacitor, APK Android, Bureau) et interdit redirectUrl=https://localhost/ hors dev/APK', async () => {
    // A. Site public ouvert dans Chrome Android : origine publique vérifiée, jamais https://localhost/
    mockState.isNativePlatformMock.mockReturnValue(false);
    mockState.getPlatformMock.mockReturnValue('web');
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'ais-pre-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app',
        origin: 'https://ais-pre-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app',
        protocol: 'https:',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0 Mobile Safari/537.36' },
      matchMedia: (q: string) => ({ matches: q.includes('coarse') }),
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;

    const chromePublicSnap = collectAuthEnvironmentSnapshot();
    expect(chromePublicSnap).toMatchObject({
      runtimeContext: 'public-chrome-web',
      origin: 'https://ais-pre-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app',
      authDomain: 'strong-gearbox-c3bk6.firebaseapp.com',
      projectId: 'strong-gearbox-c3bk6',
      matchesExpectedFirebaseProject: true,
      localhostRedirectRisk: false,
    });
    const publicValidation = validatePublicWebOAuthOrigin();
    expect(publicValidation.ok).toBe(true);
    expect(publicValidation.snapshot.origin).not.toContain('localhost');

    // B. Serveur local de développement http://localhost:3000 : autorisé pour le dev local
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'localhost',
        origin: 'http://localhost:3000',
        protocol: 'http:',
        port: '3000',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/125.0' },
      matchMedia: () => ({ matches: false }),
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;
    expect(collectAuthEnvironmentSnapshot().runtimeContext).toBe('desktop-browser');
    expect(validatePublicWebOAuthOrigin().ok).toBe(true);

    // C. WebView Capacitor https://localhost/ : détection immédiate + blocage OAuth Web avant toute URL /__/auth/handler
    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'localhost',
        origin: 'https://localhost',
        protocol: 'https:',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 Chrome/120.0' },
      matchMedia: () => ({ matches: false }),
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;

    const webviewSnap = collectAuthEnvironmentSnapshot();
    expect(webviewSnap.runtimeContext).toBe('capacitor-webview');
    expect(webviewSnap.localhostRedirectRisk).toBe(true);
    expect(validatePublicWebOAuthOrigin()).toMatchObject({
      ok: false,
      reason: 'android-localhost-webview',
    });

    await expect(signInWithGoogleCloud()).rejects.toMatchObject({
      code: 'auth/capacitor-native-oauth-unsupported',
    });
    expect(mockState.signInWithPopupMock).not.toHaveBeenCalled();
    expect(mockState.signInWithRedirectMock).not.toHaveBeenCalled();
    expect(await consumeGoogleRedirectResult()).toBeNull();
    expect(mockState.getRedirectResultMock).not.toHaveBeenCalled();

    // D. APK Android natif (Capacitor.isNativePlatform() === true, getPlatform() === 'android')
    mockState.isNativePlatformMock.mockReturnValue(true);
    mockState.getPlatformMock.mockReturnValue('android');
    const apkSnap = collectAuthEnvironmentSnapshot();
    expect(apkSnap).toMatchObject({
      runtimeContext: 'android-apk',
      capacitorNativePlatform: true,
      capacitorPlatform: 'android',
      localhostRedirectRisk: false,
    });
  });

  it('traduit proprement tous les codes d’erreur Firebase Auth, OAuth et Firestore', () => {
    const assertionErr = new Error(
      'INTERNAL ASSERTION FAILED: Pending promise was never set',
    );
    expect(isPendingPromiseAssertionError(assertionErr)).toBe(true);
    expect(isPendingPromiseAssertionError(new Error('Autre erreur'))).toBe(false);
    expect(formatAuthErrorFr(assertionErr)).toContain('interrompue avant la fin');
    expect(formatAuthErrorFr({ code: 'auth/cancelled-popup-request' })).toContain(
      'interrompue avant la fin',
    );
    expect(formatAuthErrorFr({ code: 'auth/unauthorized-domain' })).toContain('non autorisé');
    expect(formatAuthErrorFr({ code: 'auth/invalid-action-code' })).toContain(
      'The requested action is invalid',
    );
    expect(formatAuthErrorFr(new Error('The requested action is invalid.'))).toContain(
      'redirection Google',
    );
    expect(formatAuthErrorFr({ code: 'auth/operation-not-allowed' })).toContain(
      'pas encore activée',
    );
    expect(formatAuthErrorFr({ code: 'auth/popup-blocked' })).toContain('bloquée');
    expect(formatAuthErrorFr({ code: 'auth/popup-closed-by-user' })).toBe(
      'Connexion annulée avant la fin.',
    );
    expect(formatAuthErrorFr({ code: 'auth/redirect-operation-pending' })).toContain(
      'déjà en cours',
    );
    expect(formatAuthErrorFr({ code: 'auth/network-request-failed' })).toContain(
      'Connexion internet instable',
    );
    expect(formatAuthErrorFr({ code: 'auth/invalid-credential' })).toContain(
      'invalides ou expirées',
    );
    expect(
      formatAuthErrorFr({ code: 'auth/account-exists-with-different-credential' }),
    ).toContain('autre méthode de connexion');
    expect(formatAuthErrorFr({ code: 'auth/app-not-authorized' })).toContain(
      'strong-gearbox-c3bk6.firebaseapp.com/__/auth/handler',
    );
    expect(formatAuthErrorFr(new Error('redirect_uri_mismatch'))).toContain(
      'configuration OAuth',
    );
    expect(formatAuthErrorFr({ code: 'auth/capacitor-native-oauth-unsupported' })).toContain(
      'APK Android',
    );
    expect(formatAuthErrorFr({ code: 'auth/native-sync-failed' })).toContain(
      'synchronisation de session Firebase',
    );
    expect(formatAuthErrorFr({ code: 'auth/web-storage-unsupported' })).toContain(
      'stockage du navigateur',
    );
    expect(
      formatAuthErrorFr(new Error('{"error":"Missing or insufficient permissions."}')),
    ).toContain('Permissions Firestore insuffisantes');
    expect(formatAuthErrorFr({ code: 'permission-denied' })).toContain(
      'Permissions Firestore insuffisantes',
    );
    expect(
      formatAuthErrorFr({ code: 'auth/operation-not-supported-in-this-environment' }),
    ).toContain('Chrome ou Safari');
    expect(formatAuthErrorFr(new Error('Error 403: disallowed_useragent'))).toContain(
      'Chrome ou Safari',
    );
    expect(
      formatAuthErrorFr(
        new Error('{"error":"Failed to get document because the client is offline."}'),
      ),
    ).toContain('Connexion internet instable');
    expect(
      formatAuthErrorFr(new Error('{"error":"Document already exists"}')),
    ).toContain('existe déjà');
    expect(formatAuthErrorFr({ code: 'auth/android-sha1-mismatch' })).toContain('SHA-1');
    expect(formatAuthErrorFr({ code: 'auth/android-play-services-unavailable' })).toContain(
      'services Google Play',
    );
    expect(formatAuthErrorFr({ code: 'auth/android-no-google-account' })).toContain(
      'Aucun compte Google actif',
    );
    expect(formatAuthErrorFr({ code: 'auth/unverified-email' })).toContain('pas vérifiée');
  });

  it('enregistre des diagnostics sécurisés sans jamais exposer de tokens ni d’e-mails', () => {
    expect(
      sanitizeDiagnosticMessage(
        'Failed for user@example.com with ya29.a0AfH6SMC123 and AIzaSyDummyKeyValue1234567890 and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig',
      ),
    ).toBe(
      'Failed for [EMAIL_REDACTED] with [OAUTH_TOKEN_REDACTED] and [API_KEY_REDACTED] and [JWT_REDACTED]',
    );

    expect(
      classifyAuthFailureSource('auth/invalid-action-code', 'The requested action is invalid.'),
    ).toBe('firebase-auth-handler');
    expect(classifyAuthFailureSource('auth/unauthorized-domain', '')).toBe('unauthorized-domain');
    expect(classifyAuthFailureSource('auth/android-sha1-mismatch', '10: DEVELOPER_ERROR')).toBe(
      'android-sha1-or-google-services',
    );
    expect(
      classifyAuthFailureSource('auth/android-play-services-unavailable', 'SERVICE_DISABLED'),
    ).toBe('android-play-services');
    expect(classifyAuthFailureSource('auth/android-no-google-account', 'NoCredentialException')).toBe(
      'android-no-account',
    );
    expect(classifyAuthFailureSource('auth/app-not-authorized', 'redirect_uri_mismatch')).toBe(
      'google-oauth-config',
    );
    expect(classifyAuthFailureSource('auth/native-sync-failed', '')).toBe(
      'native-js-session-sync',
    );

    const entry = recordAuthDiagnosticEvent({
      flow: 'redirect-result',
      step: 'web-redirect-result',
      error: Object.assign(
        new Error('The requested action is invalid for owner@boutika.bf'),
        { code: 'auth/invalid-action-code' },
      ),
    });

    expect(entry.code).toBe('auth/invalid-action-code');
    expect(entry.authDomain).toBe('strong-gearbox-c3bk6.firebaseapp.com');
    expect(entry.suspectedSource).toBe('firebase-auth-handler');
    expect(entry.message).not.toContain('owner@boutika.bf');
    expect(getRecentAuthDiagnostics()).toHaveLength(1);
  });

  it('pickPrimaryBoutiqueDoc sélectionne la vraie boutique active et ignore un doublon vide', async () => {
    const { pickPrimaryBoutiqueDoc } = await import('../boutikaCloud');
    expect(pickPrimaryBoutiqueDoc([])).toBeNull();

    const emptyNewer = {
      id: 'btk-empty',
      data: () => ({
        boutiqueId: 'btk-empty',
        salesCount: 0,
        productsCount: 0,
        subscriptionStatus: 'Actif',
        createdAt: { seconds: 2000 },
      }),
    };
    const realShop = {
      id: 'btk-real',
      data: () => ({
        boutiqueId: 'btk-real',
        salesCount: 12,
        productsCount: 8,
        subscriptionStatus: 'En attente de paiement',
        createdAt: { seconds: 1000 },
      }),
    };
    expect(pickPrimaryBoutiqueDoc([emptyNewer, realShop])?.id).toBe('btk-real');

    const activeZero = {
      id: 'btk-active',
      data: () => ({
        boutiqueId: 'btk-active',
        salesCount: 0,
        productsCount: 0,
        subscriptionStatus: 'Actif',
        createdAt: { seconds: 3000 },
      }),
    };
    const pendingZero = {
      id: 'btk-pending',
      data: () => ({
        boutiqueId: 'btk-pending',
        salesCount: 0,
        productsCount: 0,
        subscriptionStatus: 'En attente de paiement',
        createdAt: { seconds: 1000 },
      }),
    };
    expect(pickPrimaryBoutiqueDoc([pendingZero, activeZero])?.id).toBe('btk-active');

    const olderActive = {
      id: 'btk-older',
      data: () => ({
        boutiqueId: 'btk-older',
        salesCount: 0,
        productsCount: 0,
        subscriptionStatus: 'Actif',
        createdAt: { seconds: 500 },
      }),
    };
    expect(pickPrimaryBoutiqueDoc([activeZero, olderActive])?.id).toBe('btk-older');
  });

  it('normalizeApiBaseUrl interdit http:// et localhost/127.0.0.1 en production tout en les autorisant en dev', () => {
    expect(normalizeApiBaseUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(normalizeApiBaseUrl('https://api.boutika.app/')).toBe('https://api.boutika.app');
    expect(normalizeApiBaseUrl('https://api.boutika.app/', { isProd: true })).toBe(
      'https://api.boutika.app',
    );
    expect(normalizeApiBaseUrl('http://api.boutika.app', { isProd: true })).toBe('');
    expect(normalizeApiBaseUrl('https://localhost:3000', { isProd: true })).toBe('');
    expect(normalizeApiBaseUrl('https://127.0.0.1:3000', { isProd: true })).toBe('');
    expect(() =>
      normalizeApiBaseUrl('http://api.boutika.app', { isProd: true, throwOnInvalidProd: true }),
    ).toThrow(/HTTPS/i);
    expect(() =>
      normalizeApiBaseUrl('https://localhost:3000', { isProd: true, throwOnInvalidProd: true }),
    ).toThrow(/locale interdite/i);
    expect(() =>
      normalizeApiBaseUrl('https://127.0.0.1:3000', { isProd: true, throwOnInvalidProd: true }),
    ).toThrow(/locale interdite/i);
  });

  it('débloque signInWithGoogleCloud après retour navigateur (pageshow bfcache) ou resetPendingGoogleRedirect', async () => {
    mockState.isNativePlatformMock.mockReturnValue(false);
    const listeners = new Map<string, Set<(evt: Event) => void>>();

    vi.stubGlobal('window', {
      self: {},
      top: {},
      location: {
        hostname: 'strong-gearbox-c3bk6.firebaseapp.com',
        origin: 'https://strong-gearbox-c3bk6.firebaseapp.com',
        protocol: 'https:',
        port: '',
      },
      navigator: { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0 Mobile Safari/537.36' },
      matchMedia: (q: string) => ({ matches: q.includes('coarse') }),
      addEventListener: (name: string, fn: (evt: Event) => void) => {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: (evt: Event) => void) => {
        listeners.get(name)?.delete(fn);
      },
    });
    (globalThis.window as { self: unknown; top: unknown }).top = globalThis.window.self;

    // 1. La navigation redirect démarre puis l'utilisateur appuie sur Retour Android -> pageshow(persisted: true)
    mockState.signInWithRedirectMock.mockResolvedValueOnce(undefined);
    const pendingAttempt = signInWithGoogleCloud('nouveau@gmail.com');
    await Promise.resolve();
    await Promise.resolve();

    const pageShowHandlers = Array.from(listeners.get('pageshow') ?? []);
    expect(pageShowHandlers.length).toBeGreaterThanOrEqual(1);
    for (const handler of pageShowHandlers) {
      handler({ persisted: true } as unknown as Event);
    }

    await expect(pendingAttempt).rejects.toMatchObject({
      code: 'auth/popup-closed-by-user',
    });

    // 2. Un nouvel essai immédiat ne reste PAS bloqué dans auth/redirect-operation-pending
    mockState.signInWithRedirectMock.mockResolvedValueOnce(undefined);
    const secondAttempt = signInWithGoogleCloud('nouveau@gmail.com');
    await Promise.resolve();
    await Promise.resolve();
    expect(mockState.signInWithRedirectMock).toHaveBeenCalledTimes(2);

    // 3. resetPendingGoogleRedirect débloque proprement aussi si appelé explicitement
    resetPendingGoogleRedirect();
    await expect(secondAttempt).rejects.toMatchObject({
      code: 'auth/popup-closed-by-user',
    });
  });
});
