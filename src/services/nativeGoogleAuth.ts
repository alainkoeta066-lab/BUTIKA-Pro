import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  GoogleAuthProvider,
  signInWithCredential,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';

export const GOOGLE_WEB_CLIENT_ID = '';

export const GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG =
  'La connexion Google nécessite une connexion Internet et un compte Google valide.';

export const CLOUD_FALLBACK_TO_LOCAL_MSG =
  'La connexion au serveur est nécessaire pour ouvrir votre boutique. Réessayez lorsque Internet sera disponible. Conservez vos sauvegardes chiffrées (.boutika) dans un endroit sûr.';

export const LOCAL_MODE_BACKUP_REMINDER =
  'Les opérations hors ligne sont disponibles après validation initiale de la boutique par le serveur. Conservez aussi une sauvegarde chiffrée (.boutika) dans un endroit sûr.';

export interface NativeGoogleSignInResult {
  user: User;
  uid: string;
  email: string | null;
  displayName: string | null;
  photoUrl: string | null;
}

export function hasCapacitorGoogleAuthBridge(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() &&
      Capacitor.isPluginAvailable('FirebaseAuthentication')
    );
  } catch {
    return false;
  }
}

function createNativeGoogleUnavailableError(
  message: string,
  code = 'auth/native-google-unavailable',
): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

export async function signInWithCapacitorGoogleAuthPlugin(): Promise<NativeGoogleSignInResult> {
  let isNative = false;
  try {
    isNative = Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }
  if (!isNative) {
    throw createNativeGoogleUnavailableError(
      'La connexion Google native est disponible uniquement dans l’application Android/iOS.',
    );
  }
  if (!hasCapacitorGoogleAuthBridge()) {
    throw createNativeGoogleUnavailableError(
      'Le module Firebase Authentication natif est absent de cet APK. Recompilez l’application après installation du plugin et synchronisation Capacitor.',
      'auth/native-plugin-missing',
    );
  }
  if (!auth) {
    throw createNativeGoogleUnavailableError('Le service Firebase Auth est indisponible.');
  }

  const result = await FirebaseAuthentication.signInWithGoogle({
    skipNativeAuth: true,
    scopes: ['email', 'profile'],
    customParameters: [{ key: 'prompt', value: 'select_account' }],
  });

  const idToken = result.credential?.idToken;
  if (!idToken) {
    throw createNativeGoogleUnavailableError(
      'Google n’a pas retourné de jeton d’identité. Vérifiez la configuration OAuth Firebase et les empreintes SHA.',
    );
  }

  const firebaseCredential = GoogleAuthProvider.credential(
    idToken,
    result.credential?.accessToken,
  );
  const signedIn = await signInWithCredential(auth, firebaseCredential);
  const user = signedIn.user;

  return {
    user,
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoUrl: user.photoURL,
  };
}

export async function signInWithNativeGoogle(): Promise<NativeGoogleSignInResult> {
  return signInWithCapacitorGoogleAuthPlugin();
}

export async function signOutNativeGoogle(): Promise<void> {
  // La session active est gérée par Firebase JS Auth et fermée par signOutCloud().
}
