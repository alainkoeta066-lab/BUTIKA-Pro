import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const mockState = vi.hoisted(() => {
  const createdProviders: Array<{ setCustomParameters: ReturnType<typeof vi.fn> }> = [];
  const signInWithPopupMock = vi.fn();
  const signOutMock = vi.fn();
  const authStateReadyMock = vi.fn(() => Promise.resolve());
  const resolverSentinel = { type: 'mock-browser-popup-redirect-resolver' };
  return {
    createdProviders,
    signInWithPopupMock,
    signOutMock,
    authStateReadyMock,
    resolverSentinel,
  };
});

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
    getRedirectResult: vi.fn(() => Promise.resolve(null)),
    reauthenticateWithPopup: vi.fn(),
    signInWithPopup: mockState.signInWithPopupMock,
    signInWithRedirect: vi.fn(),
    signOut: mockState.signOutMock,
  };
});

vi.mock('../../firebase', () => ({
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
  auth: {
    authStateReady: mockState.authStateReadyMock,
    currentUser: null,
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

import {
  formatAuthErrorFr,
  isPendingPromiseAssertionError,
  signInWithGoogleCloud,
} from '../boutikaCloud';

describe('boutikaCloud — sécurisation signInWithGoogleCloud & erreurs popup', () => {
  beforeEach(() => {
    mockState.createdProviders.length = 0;
    mockState.signInWithPopupMock.mockReset();
    mockState.signOutMock.mockReset();
    mockState.authStateReadyMock.mockClear();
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

  it('identifie et traduit proprement l’assertion Firebase Pending promise was never set', () => {
    const assertionErr = new Error(
      'INTERNAL ASSERTION FAILED: Pending promise was never set',
    );
    expect(isPendingPromiseAssertionError(assertionErr)).toBe(true);
    expect(isPendingPromiseAssertionError(new Error('Autre erreur'))).toBe(false);
    expect(formatAuthErrorFr(assertionErr)).toContain('interrompue avant la fin');
    expect(
      formatAuthErrorFr({ code: 'auth/cancelled-popup-request' }),
    ).toContain('interrompue avant la fin');
    expect(formatAuthErrorFr({ code: 'auth/web-storage-unsupported' })).toContain(
      'stockage du navigateur',
    );
    expect(formatAuthErrorFr({ code: 'auth/popup-closed-by-user' })).toBe(
      'Connexion annulée avant la fin.',
    );
    expect(
      formatAuthErrorFr(new Error('{"error":"Missing or insufficient permissions."}'))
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
});
