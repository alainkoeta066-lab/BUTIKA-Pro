import { beforeEach, describe, expect, it, vi } from 'vitest';

const authMocks = vi.hoisted(() => ({
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  getRedirectResult: vi.fn(),
  signOut: vi.fn(),
  authCurrentUser: null as unknown,
}));

vi.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: { name: 'mock-resolver' },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    setCustomParameters = vi.fn();
  },
  signInWithPopup: authMocks.signInWithPopup,
  signInWithRedirect: authMocks.signInWithRedirect,
  getRedirectResult: authMocks.getRedirectResult,
  signOut: authMocks.signOut,
}));

vi.mock('../../firebase', () => ({
  auth: {
    get currentUser() {
      return authMocks.authCurrentUser;
    },
  },
  db: {},
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
  OperationType: { CREATE: 'create', UPDATE: 'update', DELETE: 'delete', GET: 'get', LIST: 'list', WRITE: 'write' },
  handleFirestoreError: vi.fn(),
}));

import {
  consumeGoogleRedirectResult,
  formatAuthErrorFr,
  resetGoogleAuthStateForTests,
  signInAdminOwnerWithGoogle,
  signInWithGoogleCloud,
  verifyGoogleAccountForShopLock,
} from '../boutikaCloud';

describe('boutikaCloud — authentification Google commerçant et Admin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.authCurrentUser = null;
    resetGoogleAuthStateForTests();
  });

  it('consumeGoogleRedirectResult retourne null sans jamais appeler getRedirectResult au démarrage', async () => {
    const res = await consumeGoogleRedirectResult();
    expect(res).toBeNull();
    expect(authMocks.getRedirectResult).not.toHaveBeenCalled();
    expect(authMocks.signInWithRedirect).not.toHaveBeenCalled();
    expect(authMocks.signInWithPopup).not.toHaveBeenCalled();
  });

  it('signInWithGoogleCloud ouvre une popup interactive et retourne l’utilisateur Firebase', async () => {
    const merchant = { uid: 'merchant-1', email: 'commercant@gmail.com', emailVerified: true };
    authMocks.signInWithPopup.mockResolvedValueOnce({ user: merchant });
    const user = await signInWithGoogleCloud('commercant@gmail.com');
    expect(user).toEqual(merchant);
    expect(authMocks.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(authMocks.signInWithRedirect).not.toHaveBeenCalled();
  });

  it('verifyGoogleAccountForShopLock refuse la vérification Google pour les commerçants', async () => {
    const res = await verifyGoogleAccountForShopLock({
      expectedUid: 'uid-123',
      expectedEmail: 'commercant@gmail.com',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.toLowerCase()).toContain('code pin');
    }
    expect(authMocks.signInWithPopup).not.toHaveBeenCalled();
  });

  it('formatAuthErrorFr traduit auth/merchant-google-disabled en français clair', () => {
    const msg = formatAuthErrorFr({ code: 'auth/merchant-google-disabled' });
    expect(msg.toLowerCase()).toContain('désactivée');
    expect(msg.toLowerCase()).toContain('code pin');
  });

  it('explique que la Console Admin doit être ouverte dans un navigateur, sans accuser le plugin commerçant', () => {
    const msg = formatAuthErrorFr({
      code: 'auth/admin-console-web-only',
      message: 'La Console Admin propriétaire est réservée au navigateur Web (Chrome / Firefox / Edge) et ne se connecte pas depuis l’APK commerçant.',
    });
    expect(msg).toContain('Console Admin');
    expect(msg).toContain('APK commerçant');
    expect(msg).not.toContain('plugin Google natif non installé');
  });

  it('signInAdminOwnerWithGoogle reste isolé pour la Console Admin Web', async () => {
    const fakeAdmin = { uid: 'admin-1', email: 'alainkoeta066@gmail.com', emailVerified: true };
    authMocks.signInWithPopup.mockResolvedValueOnce({ user: fakeAdmin });
    const user = await signInAdminOwnerWithGoogle('alainkoeta066@gmail.com');
    expect(user).toEqual(fakeAdmin);
    expect(authMocks.signInWithPopup).toHaveBeenCalledTimes(1);
  });
});
