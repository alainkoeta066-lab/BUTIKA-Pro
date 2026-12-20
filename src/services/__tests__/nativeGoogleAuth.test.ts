import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const mockNativeState = vi.hoisted(() => {
  const isNativePlatformMock = vi.fn(() => true);
  const getPlatformMock = vi.fn(() => 'android');
  const pluginSignInWithGoogleMock = vi.fn();
  const pluginSignOutMock = vi.fn(() => Promise.resolve());
  const googleAuthInitializeMock = vi.fn(() => Promise.resolve());
  const googleAuthSignInMock = vi.fn();
  const googleAuthSignOutMock = vi.fn(() => Promise.resolve());
  const pluginsMock: {
    GoogleAuth?: {
      initialize?: typeof googleAuthInitializeMock;
      signIn: typeof googleAuthSignInMock;
      signOut?: typeof googleAuthSignOutMock;
    };
  } = {};
  const googleCredentialMock = vi.fn((idToken: string | null, accessToken: string | null) => ({
    providerId: 'google.com',
    idToken,
    accessToken,
  }));
  const signInWithCredentialMock = vi.fn();
  const getIdTokenMock = vi.fn(() => Promise.resolve('firebase-jwt-token'));
  const authMock = {
    currentUser: null as User | null,
    app: {
      options: {
        authDomain: 'strong-gearbox-c3bk6.firebaseapp.com',
        projectId: 'strong-gearbox-c3bk6',
      },
    },
  };
  return {
    isNativePlatformMock,
    getPlatformMock,
    pluginSignInWithGoogleMock,
    pluginSignOutMock,
    googleAuthInitializeMock,
    googleAuthSignInMock,
    googleAuthSignOutMock,
    pluginsMock,
    googleCredentialMock,
    signInWithCredentialMock,
    getIdTokenMock,
    authMock,
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: mockNativeState.isNativePlatformMock,
    getPlatform: mockNativeState.getPlatformMock,
    Plugins: mockNativeState.pluginsMock,
  },
}));

vi.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: {
    signInWithGoogle: mockNativeState.pluginSignInWithGoogleMock,
    signOut: mockNativeState.pluginSignOutMock,
  },
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: {
    credential: mockNativeState.googleCredentialMock,
  },
  signInWithCredential: mockNativeState.signInWithCredentialMock,
}));

vi.mock('../../firebase', () => ({
  auth: mockNativeState.authMock,
}));

import {
  GOOGLE_WEB_CLIENT_ID,
  signInWithNativeGoogle,
  signOutNativeGoogle,
} from '../nativeGoogleAuth';
import { clearAuthDiagnosticsForTests, getRecentAuthDiagnostics } from '../authDiagnostics';

describe('nativeGoogleAuth — SDK natif Android & repli GoogleSignIn', () => {
  beforeEach(() => {
    clearAuthDiagnosticsForTests();
    mockNativeState.isNativePlatformMock.mockReset();
    mockNativeState.isNativePlatformMock.mockReturnValue(true);
    mockNativeState.getPlatformMock.mockReset();
    mockNativeState.getPlatformMock.mockReturnValue('android');
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignOutMock.mockReset();
    mockNativeState.pluginSignOutMock.mockResolvedValue(undefined);
    mockNativeState.googleAuthInitializeMock.mockReset();
    mockNativeState.googleAuthInitializeMock.mockResolvedValue(undefined);
    mockNativeState.googleAuthSignInMock.mockReset();
    mockNativeState.googleAuthSignOutMock.mockReset();
    mockNativeState.googleAuthSignOutMock.mockResolvedValue(undefined);
    delete mockNativeState.pluginsMock.GoogleAuth;
    mockNativeState.googleCredentialMock.mockClear();
    mockNativeState.signInWithCredentialMock.mockReset();
    mockNativeState.getIdTokenMock.mockReset();
    mockNativeState.getIdTokenMock.mockResolvedValue('firebase-jwt-token');
    mockNativeState.authMock.currentUser = null;
  });

  it('synchronise Google Sign-In natif (skipNativeAuth: true) vers Firebase JS via signInWithCredential', async () => {
    const fakeUser = {
      uid: 'u-android-1',
      email: 'marchand@gmail.com',
      displayName: 'Aminata',
      photoURL: null,
      getIdToken: mockNativeState.getIdTokenMock,
    } as unknown as User;

    mockNativeState.pluginSignInWithGoogleMock.mockResolvedValueOnce({
      credential: { idToken: 'google-id-token-123', accessToken: null },
      user: { email: 'marchand@gmail.com', displayName: 'Aminata', photoUrl: null },
    });
    mockNativeState.signInWithCredentialMock.mockImplementationOnce(async () => {
      mockNativeState.authMock.currentUser = fakeUser;
      return { user: fakeUser };
    });

    const result = await signInWithNativeGoogle();

    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenCalledWith({
      skipNativeAuth: true,
    });
    expect(mockNativeState.googleCredentialMock).toHaveBeenCalledWith('google-id-token-123', null);
    expect(mockNativeState.signInWithCredentialMock).toHaveBeenCalledTimes(1);
    expect(mockNativeState.getIdTokenMock).toHaveBeenCalledTimes(1);
    expect(result.uid).toBe('u-android-1');
    expect(result.email).toBe('marchand@gmail.com');
  });

  it('bascule automatiquement vers useCredentialManager: false si Credential Manager échoue sur Android', async () => {
    const fakeUser = {
      uid: 'u-android-fallback',
      email: 'fallback@gmail.com',
      displayName: 'Moussa',
      photoURL: null,
      getIdToken: mockNativeState.getIdTokenMock,
    } as unknown as User;

    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('GetCredentialProviderConfigurationException: provider missing'))
      .mockResolvedValueOnce({
        credential: { idToken: 'google-id-token-fallback', accessToken: 'access-123' },
        user: { email: 'fallback@gmail.com', displayName: 'Moussa', photoUrl: null },
      });
    mockNativeState.signInWithCredentialMock.mockImplementationOnce(async () => {
      mockNativeState.authMock.currentUser = fakeUser;
      return { user: fakeUser };
    });

    const result = await signInWithNativeGoogle();

    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenNthCalledWith(1, {
      skipNativeAuth: true,
    });
    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenNthCalledWith(2, {
      skipNativeAuth: true,
      useCredentialManager: false,
    });
    expect(result.uid).toBe('u-android-fallback');
  });

  it('ne retente pas le fallback si l’utilisateur a annulé ou si le plugin n’est pas synchronisé', async () => {
    mockNativeState.pluginSignInWithGoogleMock.mockRejectedValueOnce(
      new Error('12501: Sign in canceled by user'),
    );
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/popup-closed-by-user',
    });
    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenCalledTimes(1);

    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock.mockRejectedValueOnce(
      new Error('Plugin is not implemented on Android'),
    );
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/capacitor-native-oauth-unsupported',
    });
    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenCalledTimes(1);
  });

  it('mappe les erreurs SHA-1 / DEVELOPER_ERROR vers auth/android-sha1-mismatch, enregistre un diagnostic sans secrets et gère signOutNativeGoogle', async () => {
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('Credential Manager unavailable for marchand@gmail.com'))
      .mockRejectedValueOnce(new Error('ApiException: 10: DEVELOPER_ERROR token=ya29.secret123'));

    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/android-sha1-mismatch',
    });

    const diagnostics = getRecentAuthDiagnostics();
    expect(diagnostics.length).toBeGreaterThanOrEqual(2);
    const lastEntry = diagnostics[diagnostics.length - 1];
    expect(lastEntry).toMatchObject({
      code: 'auth/android-sha1-mismatch',
      platform: 'android-apk',
      capacitorNativePlatform: true,
      capacitorPlatform: 'android',
      flow: 'native',
      step: 'native-google-signin-fallback',
      suspectedSource: 'android-sha1-or-google-services',
    });
    expect(lastEntry.message).not.toContain('ya29.secret123');
    expect(JSON.stringify(diagnostics)).not.toContain('marchand@gmail.com');

    await signOutNativeGoogle();
    expect(mockNativeState.pluginSignOutMock).toHaveBeenCalledTimes(1);
  });

  it('reconnaît les chaînes exactes Google Play Services ("10: ", "7: ", "13: ", "16: ", "28444") sans mot-clé texte', async () => {
    // 1. "10: " (DEVELOPER_ERROR exact sans libellé) -> auth/android-sha1-mismatch
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('com.google.android.gms.common.api.ApiException: 10: '))
      .mockRejectedValueOnce(new Error('10: '));

    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/android-sha1-mismatch',
    });

    // 2. "28444 Developer console is not set up correctly" -> auth/android-sha1-mismatch
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('28444 Developer console is not set up correctly.'))
      .mockRejectedValueOnce(new Error('28444 Developer console is not set up correctly.'));

    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/android-sha1-mismatch',
    });

    // 3. "7: " (NETWORK_ERROR exact) -> auth/network-request-failed
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('ApiException: 7: '))
      .mockRejectedValueOnce(new Error('7: '));

    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/network-request-failed',
    });

    // 4. "13: " annule immédiatement sans repli
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock.mockRejectedValueOnce(new Error('13: '));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/popup-closed-by-user',
    });
    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenCalledTimes(1);

    // 5. Code 16 / "Cannot find a matching credential" sur Credential Manager DOIT déclencher le repli GoogleSignInClient
    const fakeFallbackUser = {
      uid: 'u-android-16-fallback',
      email: 'commercant@gmail.com',
      displayName: 'Issa',
      photoURL: null,
      getIdToken: mockNativeState.getIdTokenMock,
    } as unknown as User;
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('ApiException: 16: Cannot find a matching credential.'))
      .mockResolvedValueOnce({
        credential: { idToken: 'google-id-token-16', accessToken: null },
        user: { email: 'commercant@gmail.com', displayName: 'Issa', photoUrl: null },
      });
    mockNativeState.signInWithCredentialMock.mockImplementationOnce(async () => {
      mockNativeState.authMock.currentUser = fakeFallbackUser;
      return { user: fakeFallbackUser };
    });

    const recovered = await signInWithNativeGoogle();
    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenCalledTimes(2);
    expect(mockNativeState.pluginSignInWithGoogleMock).toHaveBeenNthCalledWith(2, {
      skipNativeAuth: true,
      useCredentialManager: false,
    });
    expect(recovered.uid).toBe('u-android-16-fallback');

    // 6. Services Google Play absents ou obsolètes -> auth/android-play-services-unavailable
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('Credential Manager failed'))
      .mockRejectedValueOnce(new Error('SERVICE_VERSION_UPDATE_REQUIRED'));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/android-play-services-unavailable',
    });

    // 7. Aucun compte Google actif sur le téléphone -> auth/android-no-google-account
    mockNativeState.pluginSignInWithGoogleMock.mockReset();
    mockNativeState.pluginSignInWithGoogleMock
      .mockRejectedValueOnce(new Error('NoCredentialException: No credentials available'))
      .mockRejectedValueOnce(new Error('4: SIGN_IN_REQUIRED'));
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/android-no-google-account',
    });
  });

  it('utilise le pont natif @codetrix-studio/capacitor-google-auth (initialize avec clientId + GoogleAuth.signIn -> idToken -> signInWithCredential)', async () => {
    const fakeUser = {
      uid: 'u-googleauth-bridge',
      email: 'bridge@gmail.com',
      displayName: 'Seydou Bridge',
      photoURL: null,
      getIdToken: mockNativeState.getIdTokenMock,
    } as unknown as User;

    mockNativeState.pluginsMock.GoogleAuth = {
      initialize: mockNativeState.googleAuthInitializeMock,
      signIn: mockNativeState.googleAuthSignInMock,
      signOut: mockNativeState.googleAuthSignOutMock,
    };

    mockNativeState.googleAuthSignInMock.mockResolvedValueOnce({
      authentication: { idToken: 'codetrix-id-token', accessToken: 'codetrix-access-token' },
      email: 'bridge@gmail.com',
      displayName: 'Seydou Bridge',
    });
    mockNativeState.signInWithCredentialMock.mockImplementationOnce(async () => {
      mockNativeState.authMock.currentUser = fakeUser;
      return { user: fakeUser };
    });

    const user = await signInWithNativeGoogle();

    expect(mockNativeState.googleAuthInitializeMock).toHaveBeenCalledWith({
      clientId: GOOGLE_WEB_CLIENT_ID,
      scopes: ['profile', 'email'],
      grantOfflineAccess: true,
    });
    expect(mockNativeState.googleAuthSignInMock).toHaveBeenCalledTimes(1);
    expect(mockNativeState.pluginSignInWithGoogleMock).not.toHaveBeenCalled();
    expect(mockNativeState.googleCredentialMock).toHaveBeenCalledWith(
      'codetrix-id-token',
      'codetrix-access-token',
    );
    expect(mockNativeState.signInWithCredentialMock).toHaveBeenCalledTimes(1);
    expect(user.uid).toBe('u-googleauth-bridge');
    expect(user.email).toBe('bridge@gmail.com');

    await signOutNativeGoogle();
    expect(mockNativeState.googleAuthSignOutMock).toHaveBeenCalledTimes(1);
  });
});
