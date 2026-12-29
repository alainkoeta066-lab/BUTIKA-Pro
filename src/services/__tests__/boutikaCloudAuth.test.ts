import { beforeEach, describe, expect, it, vi } from 'vitest';

const authMocks = vi.hoisted(() => ({
  signInWithPopup: vi.fn(),
  signInWithCredential: vi.fn(),
  signOut: vi.fn(),
  authCurrentUser: null as unknown,
}));

vi.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: { name: 'mock-resolver' },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    setCustomParameters = vi.fn();
    static credential = vi.fn(() => ({ idToken: 'fake-token' }));
  },
  signInWithPopup: authMocks.signInWithPopup,
  signInWithCredential: authMocks.signInWithCredential,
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
  formatAuthErrorFr,
  resetGoogleAuthStateForTests,
  signInAdminOwnerWithGoogle,
  signInWithGoogleCloud,
} from '../boutikaCloud';

describe('boutikaCloud — Google Auth commerçant actif', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authMocks.authCurrentUser = null;
    resetGoogleAuthStateForTests();
  });

  it('signInWithGoogleCloud exige la confirmation serveur du même UID, e-mail et fournisseur Google', async () => {
    const fakeUser = {
      uid: 'user-google-1',
      email: 'commercant@gmail.com',
      emailVerified: true,
      displayName: 'Commerçant Test',
      getIdToken: vi.fn(async () => 'merchant-id-token'),
      getIdTokenResult: vi.fn(async () => ({ token: 'merchant-id-token', signInProvider: 'google.com', claims: {} })),
    };
    authMocks.signInWithPopup.mockResolvedValueOnce({ user: fakeUser });
    const originalFetch = globalThis.fetch;
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({
        ok: true,
        uid: 'user-google-1',
        email: 'commercant@gmail.com',
        provider: 'google.com',
        emailVerified: true,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      const user = await signInWithGoogleCloud('commercant@gmail.com');
      expect(user).toEqual(fakeUser);
      expect(fakeUser.getIdTokenResult).toHaveBeenCalledWith(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/auth/verify-merchant'),
        expect.objectContaining({
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer merchant-id-token',
          },
          body: JSON.stringify({ expectedUid: 'user-google-1' }),
          cache: 'no-store',
        }),
      );
      expect(authMocks.signInWithPopup).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('déconnecte le compte Google si la seconde vérification serveur échoue', async () => {
    const fakeUser = {
      uid: 'user-google-2',
      email: 'refuse@gmail.com',
      emailVerified: true,
      getIdToken: vi.fn(async () => 'merchant-id-token'),
      getIdTokenResult: vi.fn(async () => ({ token: 'merchant-id-token', signInProvider: 'google.com', claims: {} })),
    };
    authMocks.signInWithPopup.mockResolvedValueOnce({ user: fakeUser });
    authMocks.signOut.mockResolvedValueOnce(undefined);
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => new Response(
      JSON.stringify({ ok: false, code: 'MERCHANT_IDENTITY_NOT_VERIFIED', error: 'Compte refusé par le serveur.' }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )) as unknown as typeof fetch;
    try {
      await expect(signInWithGoogleCloud()).rejects.toThrow('Compte refusé par le serveur.');
      expect(authMocks.signOut).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('signInWithGoogleCloud refuse un e-mail Google non vérifié et déconnecte', async () => {
    authMocks.signOut.mockResolvedValueOnce(undefined);
    authMocks.signInWithPopup.mockResolvedValueOnce({
      user: { uid: 'user-unverified', email: 'test@gmail.com', emailVerified: false },
    });
    await expect(signInWithGoogleCloud('test@gmail.com')).rejects.toMatchObject({
      code: 'auth/unverified-email',
    });
    expect(authMocks.signOut).toHaveBeenCalledTimes(1);
  });

  it('formatAuthErrorFr traduit les erreurs Google en français', () => {
    const msg = formatAuthErrorFr({ code: 'auth/popup-closed-by-user' });
    expect(msg.toLowerCase()).toContain('annulée');
  });

  it('signInAdminOwnerWithGoogle reste isolé pour la Console Admin Web', async () => {
    const fakeAdmin = { uid: 'admin-1', email: 'alainkoeta066@gmail.com', emailVerified: true };
    authMocks.signInWithPopup.mockResolvedValueOnce({ user: fakeAdmin });
    const user = await signInAdminOwnerWithGoogle('alainkoeta066@gmail.com');
    expect(user).toEqual(fakeAdmin);
    expect(authMocks.signInWithPopup).toHaveBeenCalledTimes(1);
  });
});
