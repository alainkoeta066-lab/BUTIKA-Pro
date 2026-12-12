import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const mockState = vi.hoisted(() => {
  const isNativePlatform = vi.fn(() => true);
  const pluginSignInWithGoogle = vi.fn();
  const pluginSignOut = vi.fn(() => Promise.resolve());
  const credentialMock = vi.fn((idToken?: string | null, accessToken?: string | null) => ({
    providerId: 'google.com',
    idToken,
    accessToken,
  }));
  const signInWithCredentialMock = vi.fn();
  const authObj: { currentUser: User | null } = { currentUser: null };
  return {
    isNativePlatform,
    pluginSignInWithGoogle,
    pluginSignOut,
    credentialMock,
    signInWithCredentialMock,
    authObj,
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: mockState.isNativePlatform,
  },
}));

vi.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: {
    signInWithGoogle: mockState.pluginSignInWithGoogle,
    signOut: mockState.pluginSignOut,
  },
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: {
    credential: mockState.credentialMock,
  },
  signInWithCredential: mockState.signInWithCredentialMock,
}));

vi.mock('../../firebase', () => ({
  auth: mockState.authObj,
}));

import { signInWithNativeGoogle, signOutNativeGoogle } from '../nativeGoogleAuth';

describe('nativeGoogleAuth — synchronisation Android Capacitor ↔ Firebase JS', () => {
  beforeEach(() => {
    mockState.isNativePlatform.mockReset();
    mockState.isNativePlatform.mockReturnValue(true);
    mockState.pluginSignInWithGoogle.mockReset();
    mockState.pluginSignOut.mockReset();
    mockState.pluginSignOut.mockResolvedValue(undefined);
    mockState.credentialMock.mockClear();
    mockState.signInWithCredentialMock.mockReset();
    mockState.authObj.currentUser = null;
  });

  it('refuse de s’exécuter hors plateforme native Capacitor', async () => {
    mockState.isNativePlatform.mockReturnValue(false);
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/operation-not-supported-in-this-environment',
    });
    expect(mockState.pluginSignInWithGoogle).not.toHaveBeenCalled();
  });

  it('échange le idToken Google natif via signInWithCredential et vérifie auth.currentUser + getIdToken()', async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue('firebase-jwt-ok');
    const fakeUser = {
      uid: 'uid-android-42',
      email: 'marchand@gmail.com',
      displayName: 'Aminata',
      photoURL: 'https://example.com/p.png',
      getIdToken: getIdTokenMock,
    } as unknown as User;

    mockState.pluginSignInWithGoogle.mockResolvedValueOnce({
      credential: { idToken: 'google-id-token-sample', accessToken: null },
      user: { email: 'marchand@gmail.com', displayName: 'Aminata', photoUrl: null },
    });
    mockState.signInWithCredentialMock.mockImplementationOnce(async () => {
      mockState.authObj.currentUser = fakeUser;
      return { user: fakeUser };
    });

    const result = await signInWithNativeGoogle();

    expect(mockState.pluginSignInWithGoogle).toHaveBeenCalledWith();
    expect(mockState.credentialMock).toHaveBeenCalledWith('google-id-token-sample', null);
    expect(mockState.signInWithCredentialMock).toHaveBeenCalledTimes(1);
    expect(getIdTokenMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      user: fakeUser,
      uid: 'uid-android-42',
      email: 'marchand@gmail.com',
      displayName: 'Aminata',
      photoUrl: 'https://example.com/p.png',
    });
  });

  it('échoue avec auth/native-sync-failed si auth.currentUser n’est pas synchronisé', async () => {
    const fakeUser = {
      uid: 'uid-android-99',
      email: 'marchand@gmail.com',
      getIdToken: vi.fn().mockResolvedValue('jwt'),
    } as unknown as User;

    mockState.pluginSignInWithGoogle.mockResolvedValueOnce({
      credential: { idToken: 'google-id-token-sample' },
      user: null,
    });
    mockState.signInWithCredentialMock.mockResolvedValueOnce({ user: fakeUser });
    // auth.currentUser reste null volontairement

    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/native-sync-failed',
    });
  });

  it('bascule sur useCredentialManager: false si Credential Manager Android ne trouve aucun compte en cache', async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue('firebase-jwt-fallback');
    const fakeUser = {
      uid: 'uid-android-fallback',
      email: 'commercant.android@gmail.com',
      displayName: 'Ousmane',
      photoURL: null,
      getIdToken: getIdTokenMock,
    } as unknown as User;

    mockState.pluginSignInWithGoogle
      .mockRejectedValueOnce(new Error('No credentials available'))
      .mockResolvedValueOnce({
        credential: { idToken: 'google-id-token-fallback', accessToken: null },
        user: { email: 'commercant.android@gmail.com', displayName: 'Ousmane', photoUrl: null },
      });
    mockState.signInWithCredentialMock.mockImplementationOnce(async () => {
      mockState.authObj.currentUser = fakeUser;
      return { user: fakeUser };
    });

    const result = await signInWithNativeGoogle();

    expect(mockState.pluginSignInWithGoogle).toHaveBeenCalledTimes(2);
    expect(mockState.pluginSignInWithGoogle).toHaveBeenNthCalledWith(1);
    expect(mockState.pluginSignInWithGoogle).toHaveBeenNthCalledWith(2, {
      useCredentialManager: false,
    });
    expect(result.uid).toBe('uid-android-fallback');
  });

  it('traduit les erreurs natives Android (annulation, plugin absent, DEVELOPER_ERROR, réseau)', async () => {
    mockState.pluginSignInWithGoogle.mockRejectedValueOnce(new Error('User cancelled sign-in'));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/popup-closed-by-user',
    });

    mockState.pluginSignInWithGoogle.mockRejectedValueOnce(new Error('Plugin is not implemented'));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/capacitor-native-oauth-unsupported',
    });

    mockState.pluginSignInWithGoogle.mockRejectedValueOnce(new Error('10: DEVELOPER_ERROR'));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/app-not-authorized',
    });

    mockState.pluginSignInWithGoogle.mockRejectedValueOnce(new Error('7: NETWORK_ERROR'));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/network-request-failed',
    });
  });

  it('signOutNativeGoogle appelle FirebaseAuthentication.signOut uniquement sur plateforme native', async () => {
    mockState.isNativePlatform.mockReturnValue(false);
    await signOutNativeGoogle();
    expect(mockState.pluginSignOut).not.toHaveBeenCalled();

    mockState.isNativePlatform.mockReturnValue(true);
    await signOutNativeGoogle();
    expect(mockState.pluginSignOut).toHaveBeenCalledTimes(1);
  });
});
