import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';

export const GOOGLE_WEB_CLIENT_ID =
  '933004437311-erlu8lm9jq7cl23mttseqtejmkoourfo.apps.googleusercontent.com';

export const GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG =
  'La connexion Google utilise le sélecteur officiel Android ou la fenêtre Google sécurisée sur le Web.';

export const CLOUD_FALLBACK_TO_LOCAL_MSG =
  'Votre boutique reste accessible hors-ligne après authentification et enregistrement sur le serveur central.';

export const LOCAL_MODE_BACKUP_REMINDER =
  'Pensez à exporter régulièrement une sauvegarde chiffrée (.boutika) en complément de la synchronisation centralisée.';

export interface NativeGoogleSignInResult {
  user: User;
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoUrl: string | null;
}

export function hasCapacitorGoogleAuthBridge(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

function normalizeEmailHint(loginHint?: string): string | undefined {
  if (typeof loginHint !== 'string') return undefined;
  const trimmed = loginHint.trim();
  return trimmed.includes('@') ? trimmed : undefined;
}

function mapNativeGoogleError(err: unknown): Error & { code: string } {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (/sign_in_canceled|canceled|cancelled|12501|no credential|user dismissed/i.test(`${rawCode} ${msg}`)) {
    return Object.assign(new Error('Connexion Google annulée par l’utilisateur.'), {
      code: 'auth/popup-closed-by-user',
    });
  }
  if (/developer_error|10:|sha-?1|fingerprint|app not authorized/i.test(`${rawCode} ${msg}`)) {
    return Object.assign(
      new Error(
        'Configuration Google Android invalide pour com.boutika (vérifiez SHA-1/SHA-256 et google-services.json dans Firebase Console).',
      ),
      { code: 'auth/android-sha1-mismatch' },
    );
  }
  if (/play services|service_missing|service_disabled|service_version_update/i.test(`${rawCode} ${msg}`)) {
    return Object.assign(
      new Error('Les services Google Play sont indisponibles ou obsolètes sur cet appareil Android.'),
      { code: 'auth/android-play-services-unavailable' },
    );
  }
  if (/no google account|accounts_unavailable/i.test(`${rawCode} ${msg}`)) {
    return Object.assign(
      new Error('Aucun compte Google actif n’est configuré sur cet appareil Android.'),
      { code: 'auth/android-no-google-account' },
    );
  }
  if (/network|offline|timeout|unable to resolve host/i.test(`${rawCode} ${msg}`)) {
    return Object.assign(
      new Error('Connexion internet instable ou indisponible pour contacter Google.'),
      { code: 'auth/network-request-failed' },
    );
  }

  return Object.assign(
    new Error(msg || 'Impossible de finaliser la connexion Google Android.'),
    { code: rawCode || 'auth/internal-error' },
  );
}

export async function signInWithNativeGoogle(loginHint?: string): Promise<NativeGoogleSignInResult> {
  const cleanHint = normalizeEmailHint(loginHint);
  if (!auth) {
    throw Object.assign(new Error('Firebase Auth non initialisé.'), {
      code: 'auth/service-unavailable',
    });
  }

  if (hasCapacitorGoogleAuthBridge()) {
    let userCredential;
    try {
      const result = await FirebaseAuthentication.signInWithGoogle({
        skipNativeAuth: true,
        scopes: ['email', 'profile'],
        useCredentialManager: true,
        ...(cleanHint ? { customParameters: [{ key: 'login_hint', value: cleanHint }] } : {}),
      });
      const idToken = result.credential?.idToken;
      const accessToken = result.credential?.accessToken;
      if (!idToken) {
        throw Object.assign(
          new Error('Jeton d’authentification Google manquant (idToken).'),
          { code: 'auth/invalid-credential' },
        );
      }
      const credential = GoogleAuthProvider.credential(idToken, accessToken);
      userCredential = await signInWithCredential(auth, credential);
    } catch (err) {
      throw mapNativeGoogleError(err);
    }

    const hasGoogleProvider =
      !Array.isArray(userCredential.user.providerData) ||
      userCredential.user.providerData.length === 0 ||
      userCredential.user.providerData.some((p) => p?.providerId === 'google.com');
    const cleanEmail =
      typeof userCredential.user.email === 'string' ? userCredential.user.email.trim() : '';

    if (userCredential.user.emailVerified !== true || !cleanEmail.includes('@') || !hasGoogleProvider) {
      await signOut(auth).catch(() => {});
      throw Object.assign(
        new Error('Votre compte Google n’a pas pu être vérifié (adresse e-mail vérifiée Google requise).'),
        { code: 'auth/unverified-email' },
      );
    }

    return {
      user: userCredential.user,
      uid: userCredential.user.uid,
      email: cleanEmail,
      emailVerified: true,
      displayName: userCredential.user.displayName,
      photoUrl: userCredential.user.photoURL,
    };
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters(
    cleanHint ? { prompt: 'select_account', login_hint: cleanHint } : { prompt: 'select_account' },
  );

  const userCredential = browserPopupRedirectResolver
    ? await signInWithPopup(auth, provider, browserPopupRedirectResolver)
    : await signInWithPopup(auth, provider);

  const hasGoogleProvider =
    !Array.isArray(userCredential.user.providerData) ||
    userCredential.user.providerData.length === 0 ||
    userCredential.user.providerData.some((p) => p?.providerId === 'google.com');
  const cleanEmail =
    typeof userCredential.user.email === 'string' ? userCredential.user.email.trim() : '';

  if (userCredential.user.emailVerified !== true || !cleanEmail.includes('@') || !hasGoogleProvider) {
    await signOut(auth).catch(() => {});
    throw Object.assign(
      new Error('Votre compte Google n’a pas pu être vérifié (adresse e-mail vérifiée Google requise).'),
      { code: 'auth/unverified-email' },
    );
  }

  return {
    user: userCredential.user,
    uid: userCredential.user.uid,
    email: cleanEmail,
    emailVerified: true,
    displayName: userCredential.user.displayName,
    photoUrl: userCredential.user.photoURL,
  };
}

export async function signOutNativeGoogle(): Promise<void> {
  if (hasCapacitorGoogleAuthBridge()) {
    try {
      await FirebaseAuthentication.signOut();
    } catch {
      // Ignore native sign-out error so JS Auth signOut always runs
    }
  }
  if (auth) {
    await signOut(auth);
  }
}

export const signInWithCapacitorGoogleAuthPlugin = signInWithNativeGoogle;
