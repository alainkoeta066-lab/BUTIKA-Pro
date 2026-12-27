import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNative: true,
  nativeSignIn: vi.fn(),
  nativeSignOut: vi.fn(),
  signInWithCredential: vi.fn(),
  signInWithPopup: vi.fn(),
  firebaseSignOut: vi.fn(),
  googleCredential: vi.fn(() => ({ providerId: 'google.com', token: 'mock-id-token' })),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => mocks.isNative },
}));

vi.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: {
    signInWithGoogle: mocks.nativeSignIn,
    signOut: mocks.nativeSignOut,
  },
}));

vi.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: { name: 'mock-resolver' },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    setCustomParameters = vi.fn();
    static credential = mocks.googleCredential;
  },
  signInWithCredential: mocks.signInWithCredential,
  signInWithPopup: mocks.signInWithPopup,
  signOut: mocks.firebaseSignOut,
}));

vi.mock('../../firebase', () => ({
  auth: { currentUser: null },
}));

import {
  CLOUD_FALLBACK_TO_LOCAL_MSG,
  GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG,
  hasCapacitorGoogleAuthBridge,
  LOCAL_MODE_BACKUP_REMINDER,
  signInWithCapacitorGoogleAuthPlugin,
  signInWithNativeGoogle,
  signOutNativeGoogle,
} from '../nativeGoogleAuth';

describe('nativeGoogleAuth — sélection officielle du compte Google', () => {
  const verifiedUser = {
    uid: 'user-google-1',
    email: 'commercant@gmail.com',
    emailVerified: true,
    displayName: 'Commerçant Test',
    photoURL: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', {});
    mocks.isNative = true;
    mocks.nativeSignIn.mockResolvedValue({
      credential: { idToken: 'mock-id-token', accessToken: 'mock-access-token' },
    });
    mocks.signInWithCredential.mockResolvedValue({ user: verifiedUser });
    mocks.nativeSignOut.mockResolvedValue(undefined);
    mocks.firebaseSignOut.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('détecte le pont natif Android', () => {
    expect(hasCapacitorGoogleAuthBridge()).toBe(true);
  });

  it('ouvre le sélecteur natif Credential Manager et récupère le compte choisi', async () => {
    const result = await signInWithNativeGoogle();

    expect(mocks.nativeSignIn).toHaveBeenCalledTimes(1);
    expect(mocks.nativeSignIn).toHaveBeenCalledWith({
      skipNativeAuth: true,
      scopes: ['email', 'profile'],
      useCredentialManager: true,
    });
    expect(mocks.googleCredential).toHaveBeenCalledWith(
      'mock-id-token',
      'mock-access-token',
    );
    expect(mocks.signInWithCredential).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      uid: 'user-google-1',
      email: 'commercant@gmail.com',
      emailVerified: true,
      displayName: 'Commerçant Test',
    });
  });

  it('transmet uniquement un login_hint facultatif sans remplacer le sélecteur Google', async () => {
    await signInWithNativeGoogle('  commercant@gmail.com  ');
    expect(mocks.nativeSignIn).toHaveBeenCalledWith({
      skipNativeAuth: true,
      scopes: ['email', 'profile'],
      useCredentialManager: true,
      customParameters: [{ key: 'login_hint', value: 'commercant@gmail.com' }],
    });
  });

  it('refuse un compte non vérifié et ferme la session Firebase', async () => {
    mocks.signInWithCredential.mockResolvedValueOnce({
      user: { ...verifiedUser, emailVerified: false },
    });
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/unverified-email',
    });
    expect(mocks.firebaseSignOut).toHaveBeenCalledTimes(1);
  });

  it('refuse une réponse native sans jeton ID', async () => {
    mocks.nativeSignIn.mockResolvedValueOnce({ credential: { accessToken: 'access-only' } });
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/invalid-credential',
    });
  });

  it('garde le parcours Web distinct du sélecteur natif Android', async () => {
    mocks.isNative = false;
    mocks.signInWithPopup.mockResolvedValueOnce({ user: verifiedUser });
    const result = await signInWithNativeGoogle('commercant@gmail.com');
    expect(mocks.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(mocks.nativeSignIn).not.toHaveBeenCalled();
    expect(result.email).toBe('commercant@gmail.com');
  });

  it('signOutNativeGoogle nettoie la session native et Firebase', async () => {
    await expect(signOutNativeGoogle()).resolves.toBeUndefined();
    expect(mocks.nativeSignOut).toHaveBeenCalledTimes(1);
    expect(mocks.firebaseSignOut).toHaveBeenCalledTimes(1);
  });

  it('expose les messages d’information attendus', () => {
    expect(GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG).toContain('sélecteur officiel Android');
    expect(CLOUD_FALLBACK_TO_LOCAL_MSG).toContain('hors-ligne');
    expect(LOCAL_MODE_BACKUP_REMINDER.toLowerCase()).toContain('sauvegarde');
    expect(typeof signInWithCapacitorGoogleAuthPlugin).toBe('function');
  });
});
