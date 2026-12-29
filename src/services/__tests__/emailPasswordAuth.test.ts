import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendEmailVerification: vi.fn(),
  signInWithPhoneNumber: vi.fn(),
  nativeSignInWithPhoneNumber: vi.fn(),
  nativeGoogleSignIn: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithCredential: vi.fn(),
  firebaseSignOut: vi.fn(),
  getIdToken: vi.fn(),
  isNative: false,
}));

vi.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: { name: 'mock-resolver' },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    setCustomParameters = vi.fn();
    static credential = vi.fn(() => ({ providerId: 'google.com' }));
  },
  PhoneAuthProvider: { credential: vi.fn() },
  RecaptchaVerifier: class {
    clear = vi.fn();
  },
  createUserWithEmailAndPassword: mocks.createUserWithEmailAndPassword,
  signInWithEmailAndPassword: mocks.signInWithEmailAndPassword,
  sendPasswordResetEmail: mocks.sendPasswordResetEmail,
  sendEmailVerification: mocks.sendEmailVerification,
  signInWithPhoneNumber: mocks.signInWithPhoneNumber,
  signInWithPopup: mocks.signInWithPopup,
  signInWithCredential: mocks.signInWithCredential,
  signInWithCustomToken: vi.fn(),
  signOut: mocks.firebaseSignOut,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => mocks.isNative },
}));

vi.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: {
    signInWithGoogle: mocks.nativeGoogleSignIn,
    signInWithPhoneNumber: mocks.nativeSignInWithPhoneNumber,
    addListener: vi.fn(),
    signOut: vi.fn(),
  },
}));

vi.mock('../../firebase', () => ({
  auth: { name: 'mock-auth', currentUser: null },
  db: null,
  handleFirestoreError: vi.fn(),
  OperationType: { GET: 'get', LIST: 'list', CREATE: 'create', UPDATE: 'update', DELETE: 'delete', WRITE: 'write' },
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
}));

import { formatAuthErrorFr, signInWithGoogleCloud } from '../boutikaCloud';
import {
  isPhoneSmsAuthEnabled,
  PHONE_SMS_AUTH_ENABLED,
  requestMerchantPhoneOtp,
} from '../merchantPhoneAuth';
import {
  requestPasswordResetCloud,
  signInWithEmailPasswordCloud,
  signUpWithEmailPasswordCloud,
  verifyFirebaseTokenWithCentralServer,
} from '../emailPasswordAuth';

describe('BOUTIKA-Pro Auth — Google, E-mail/Mot de passe, serveur central & SMS désactivé', () => {
  const emailUser = {
    uid: 'uid-email-1',
    email: 'amina@boutique-bf.com',
    emailVerified: false,
    displayName: null,
    getIdToken: mocks.getIdToken,
  };

  const googleUser = {
    uid: 'uid-google-1',
    email: 'moussa@gmail.com',
    emailVerified: true,
    displayName: 'Moussa K.',
    getIdToken: mocks.getIdToken,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', { location: { origin: 'https://boutika-pro.run.app', hostname: 'boutika-pro.run.app' } });
    mocks.getIdToken.mockResolvedValue('firebase-id-token-123');
    mocks.sendEmailVerification.mockResolvedValue(undefined);
    mocks.firebaseSignOut.mockResolvedValue(undefined);
    mocks.isNative = false;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('inscrit et connecte un utilisateur avec Google (Firebase vérifié)', async () => {
    mocks.signInWithPopup.mockResolvedValueOnce({ user: googleUser });
    const signed = await signInWithGoogleCloud();
    expect(signed.uid).toBe('uid-google-1');
    expect(signed.emailVerified).toBe(true);
    expect(mocks.signInWithPopup).toHaveBeenCalledTimes(1);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          ok: true,
          uid: 'uid-google-1',
          email: 'moussa@gmail.com',
          emailVerified: true,
          signInProvider: 'google.com',
          authMethod: 'google',
        }),
      })),
    );
    const verified = await verifyFirebaseTokenWithCentralServer({
      idToken: 'firebase-id-token-123',
      expectedUid: 'uid-google-1',
    });
    expect(verified).toMatchObject({ ok: true, uid: 'uid-google-1', authMethod: 'google' });
  });

  it('inscrit un commerçant avec e-mail/mot de passe, envoie l’e-mail de confirmation et retourne le jeton ID sans stocker le mot de passe', async () => {
    const localStorageSet = vi.fn();
    vi.stubGlobal('localStorage', { setItem: localStorageSet, getItem: vi.fn(), removeItem: vi.fn() });
    mocks.createUserWithEmailAndPassword.mockResolvedValueOnce({ user: emailUser });

    const res = await signUpWithEmailPasswordCloud({
      email: '  Amina@Boutique-BF.com ',
      password: 'MotDePasseSolide!9',
      passwordConfirm: 'MotDePasseSolide!9',
    });

    expect(mocks.createUserWithEmailAndPassword).toHaveBeenCalledWith(
      { name: 'mock-auth', currentUser: null },
      'amina@boutique-bf.com',
      'MotDePasseSolide!9',
    );
    expect(mocks.sendEmailVerification).toHaveBeenCalledWith(emailUser);
    expect(mocks.getIdToken).toHaveBeenCalledWith(true);
    expect(res.idToken).toBe('firebase-id-token-123');
    expect(res.verificationEmailSent).toBe(true);
    expect(localStorageSet).not.toHaveBeenCalled();
  });

  it('connecte un commerçant existant avec e-mail/mot de passe', async () => {
    mocks.signInWithEmailAndPassword.mockResolvedValueOnce({
      user: { ...emailUser, emailVerified: true },
    });

    const res = await signInWithEmailPasswordCloud({
      email: 'amina@boutique-bf.com',
      password: 'MotDePasseSolide!9',
    });

    expect(res.uid).toBe('uid-email-1');
    expect(res.emailVerified).toBe(true);
    expect(res.idToken).toBe('firebase-id-token-123');
  });

  it('envoie un lien officiel de réinitialisation pour Mot de passe oublié', async () => {
    mocks.sendPasswordResetEmail.mockResolvedValueOnce(undefined);

    const res = await requestPasswordResetCloud('amina@boutique-bf.com');
    expect(res).toEqual({ ok: true, email: 'amina@boutique-bf.com' });
    expect(mocks.sendPasswordResetEmail).toHaveBeenCalledWith(
      { name: 'mock-auth', currentUser: null },
      'amina@boutique-bf.com',
    );
  });

  it('gère explicitement les erreurs compte existant, mot de passe incorrect, e-mail invalide et mots de passe différents', async () => {
    mocks.createUserWithEmailAndPassword.mockRejectedValueOnce({
      code: 'auth/email-already-in-use',
      message: 'email already in use',
    });
    await expect(
      signUpWithEmailPasswordCloud({
        email: 'amina@boutique-bf.com',
        password: 'password123',
        passwordConfirm: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'auth/email-already-in-use' });

    expect(formatAuthErrorFr({ code: 'auth/email-already-in-use' })).toContain('existe déjà');
    expect(formatAuthErrorFr({ code: 'auth/wrong-password' })).toContain('Mot de passe incorrect');
    expect(formatAuthErrorFr({ code: 'auth/invalid-email' })).toContain('invalide');
    expect(formatAuthErrorFr({ code: 'auth/weak-password' })).toContain('6 caractères');

    await expect(
      signUpWithEmailPasswordCloud({
        email: 'amina@boutique-bf.com',
        password: 'password123',
        passwordConfirm: 'autre123',
      }),
    ).rejects.toMatchObject({ code: 'auth/password-mismatch' });
  });

  it('refuse inscription, connexion, réinitialisation et validation serveur hors ligne', async () => {
    vi.stubGlobal('navigator', { onLine: false });

    await expect(
      signUpWithEmailPasswordCloud({
        email: 'amina@boutique-bf.com',
        password: 'password123',
        passwordConfirm: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'auth/network-request-failed' });

    await expect(
      signInWithEmailPasswordCloud({
        email: 'amina@boutique-bf.com',
        password: 'password123',
      }),
    ).rejects.toMatchObject({ code: 'auth/network-request-failed' });

    await expect(requestPasswordResetCloud('amina@boutique-bf.com')).rejects.toMatchObject({
      code: 'auth/network-request-failed',
    });

    const serverOffline = await verifyFirebaseTokenWithCentralServer({ idToken: 'token' });
    expect(serverOffline.ok).toBe(false);
    if (!serverOffline.ok) {
      expect(serverOffline.code).toBe('OFFLINE');
    }
    expect(mocks.createUserWithEmailAndPassword).not.toHaveBeenCalled();
    expect(mocks.signInWithEmailAndPassword).not.toHaveBeenCalled();
  });

  it('refuse la confirmation en cas d’échec de validation du serveur central ou d’UID discordant', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        headers: { get: () => 'application/json' },
        json: async () => ({
          ok: false,
          code: 'INVALID_FIREBASE_TOKEN',
          error: 'Jeton refusé par le serveur central.',
        }),
      })),
    );
    const rejected = await verifyFirebaseTokenWithCentralServer({ idToken: 'bad-token' });
    expect(rejected).toEqual({
      ok: false,
      status: 401,
      code: 'INVALID_FIREBASE_TOKEN',
      error: 'Jeton refusé par le serveur central.',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ ok: true, uid: 'autre-uid', emailVerified: true }),
      })),
    );
    const mismatch = await verifyFirebaseTokenWithCentralServer({
      idToken: 'good-token',
      expectedUid: 'uid-email-1',
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.code).toBe('UID_MISMATCH');
    }
  });

  it('bloque totalement l’envoi SMS tant que PHONE_SMS_AUTH_ENABLED est false', async () => {
    expect(PHONE_SMS_AUTH_ENABLED).toBe(false);
    expect(isPhoneSmsAuthEnabled()).toBe(false);

    const smsRes = await requestMerchantPhoneOtp({
      phoneRaw: '70123456',
      countryDialCode: '+226',
    });
    expect(smsRes.ok).toBe(false);
    if (!smsRes.ok) {
      expect(smsRes.error.toLowerCase()).toContain('bientôt disponible');
    }
    expect(mocks.signInWithPhoneNumber).not.toHaveBeenCalled();
    expect(mocks.nativeSignInWithPhoneNumber).not.toHaveBeenCalled();
  });

  it('applique une double vérification Google stricte (fournisseur, e-mail et emailVerified)', async () => {
    mocks.signInWithPopup.mockResolvedValueOnce({
      user: { ...googleUser, email: '   ' },
    });
    await expect(signInWithGoogleCloud()).rejects.toMatchObject({ code: 'auth/unverified-email' });

    mocks.signInWithPopup.mockResolvedValueOnce({
      user: {
        ...googleUser,
        providerData: [{ providerId: 'password' }],
      },
    });
    await expect(signInWithGoogleCloud()).rejects.toMatchObject({ code: 'auth/unverified-email' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          ok: true,
          uid: 'uid-google-1',
          email: 'moussa@gmail.com',
          emailVerified: true,
          signInProvider: 'password',
          authMethod: 'email',
        }),
      })),
    );
    const providerMismatch = await verifyFirebaseTokenWithCentralServer({
      idToken: 'good-token',
      expectedUid: 'uid-google-1',
      expectedProvider: 'google.com',
      expectedEmail: 'moussa@gmail.com',
      requireEmailVerified: true,
    });
    expect(providerMismatch).toMatchObject({ ok: false, code: 'PROVIDER_MISMATCH' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          ok: true,
          uid: 'uid-google-1',
          email: 'usurpateur@gmail.com',
          emailVerified: true,
          signInProvider: 'google.com',
          authMethod: 'google',
        }),
      })),
    );
    const emailMismatch = await verifyFirebaseTokenWithCentralServer({
      idToken: 'good-token',
      expectedUid: 'uid-google-1',
      expectedProvider: 'google.com',
      expectedEmail: 'moussa@gmail.com',
      requireEmailVerified: true,
    });
    expect(emailMismatch).toMatchObject({ ok: false, code: 'EMAIL_MISMATCH' });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          ok: true,
          uid: 'uid-google-1',
          email: 'moussa@gmail.com',
          emailVerified: false,
          signInProvider: 'google.com',
          authMethod: 'google',
        }),
      })),
    );
    const unverifiedEmail = await verifyFirebaseTokenWithCentralServer({
      idToken: 'good-token',
      expectedUid: 'uid-google-1',
      expectedProvider: 'google.com',
      expectedEmail: 'moussa@gmail.com',
      requireEmailVerified: true,
    });
    expect(unverifiedEmail).toMatchObject({ ok: false, code: 'EMAIL_NOT_VERIFIED' });
  });
});
