import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { GoogleAuthProvider, signInWithCredential, type User } from 'firebase/auth';
import { auth } from '../firebase';
import { recordAuthDiagnosticEvent } from './authDiagnostics';

export interface NativeGoogleSignInResult {
  user: User;
  uid: string;
  email: string | null;
  displayName: string | null;
  photoUrl: string | null;
}

/**
 * Authentification Google native pour l'APK Android (Capacitor) via `@capacitor-firebase/authentication`.
 *
 * Stratégie de synchronisation officielle (skipNativeAuth: true) :
 * 1. Le plugin ouvre le sélecteur Google natif Android (Credential Manager / Google Play Services),
 *    sans jamais passer par une WebView OAuth (évite `auth/unauthorized-domain` sur `localhost`,
 *    `403: disallowed_useragent` et `The requested action is invalid.`).
 * 2. Le Google OAuth `idToken` retourné par la couche native est immédiatement échangé via
 *    `GoogleAuthProvider.credential(idToken)` + `signInWithCredential(auth, credential)` sur
 *    l'instance unique Firebase JavaScript (`src/firebase.ts`).
 * 3. Vérification obligatoire que `auth.currentUser` est initialisé et qu'un Firebase ID token
 *    valide peut être récupéré (requis par Firestore et les routes backend `/api/*`).
 *
 * SÉCURITÉ : aucun jeton (`idToken` / `accessToken`) n'est jamais journalisé, affiché ni stocké
 * dans localStorage ou Firestore.
 */
export async function signInWithNativeGoogle(): Promise<NativeGoogleSignInResult> {
  if (!Capacitor.isNativePlatform()) {
    const envErr = Object.assign(
      new Error('Cette méthode est réservée à l’application native Android.'),
      { code: 'auth/operation-not-supported-in-this-environment' },
    );
    recordAuthDiagnosticEvent({
      flow: 'native',
      step: 'native-platform-guard',
      error: envErr,
    });
    throw envErr;
  }

  let currentStep = 'native-credential-manager';
  try {
    let result;
    try {
      result = await FirebaseAuthentication.signInWithGoogle({
        skipNativeAuth: true,
      });
    } catch (primaryError: unknown) {
      recordAuthDiagnosticEvent({
        flow: 'native',
        step: 'native-credential-manager',
        error: primaryError,
      });

      const primaryCode =
        typeof primaryError === 'object' && primaryError !== null && 'code' in primaryError
          ? String((primaryError as { code?: unknown }).code)
          : '';
      const primaryMsg = primaryError instanceof Error ? primaryError.message : String(primaryError ?? '');
      const combinedPrimary = `${primaryCode} ${primaryMsg}`;
      const isUserCanceled = /cancel|dismissed|aborted|\b12501\b|\b16:/i.test(combinedPrimary);
      const isPluginMissing = /not implemented|unimplemented|plugin is not installed/i.test(
        combinedPrimary,
      );

      if (isUserCanceled || isPluginMissing) {
        throw primaryError;
      }

      // Repli automatique vers le sélecteur de compte Google Play Services classique
      // (couvre Android < 14, Tecno/Infinix/Itel sans Credential Manager, NoCredentialException, etc.)
      currentStep = 'native-google-signin-fallback';
      result = await FirebaseAuthentication.signInWithGoogle({
        skipNativeAuth: true,
        useCredentialManager: false,
      });
    }

    currentStep = 'native-credential-extract';
    const googleIdToken = result.credential?.idToken;
    const googleAccessToken = result.credential?.accessToken;
    if (!googleIdToken && !googleAccessToken) {
      throw Object.assign(
        new Error(
          'Impossible de récupérer les identifiants Google natifs. Vérifiez google-services.json et les empreintes SHA-1/SHA-256 dans Firebase Console.',
        ),
        { code: 'auth/invalid-credential' },
      );
    }

    currentStep = 'native-firebase-sync';
    const credential = GoogleAuthProvider.credential(googleIdToken ?? null, googleAccessToken ?? null);
    const userCredential = await signInWithCredential(auth, credential);

    if (!auth.currentUser || auth.currentUser.uid !== userCredential.user.uid) {
      throw Object.assign(
        new Error('La session Firebase JavaScript n’est pas initialisée après la connexion Google native.'),
        { code: 'auth/native-sync-failed' },
      );
    }

    // Valide qu'un jeton Firebase JS authentifié est bien émis pour Firestore & le backend Express
    currentStep = 'native-id-token';
    const firebaseIdToken = await auth.currentUser.getIdToken();
    if (!firebaseIdToken) {
      throw Object.assign(
        new Error('Impossible de récupérer le jeton Firebase après la connexion native.'),
        { code: 'auth/native-sync-failed' },
      );
    }

    return {
      user: userCredential.user,
      uid: userCredential.user.uid,
      email: userCredential.user.email ?? result.user?.email ?? null,
      displayName: userCredential.user.displayName ?? result.user?.displayName ?? null,
      photoUrl: userCredential.user.photoURL ?? result.user?.photoUrl ?? null,
    };
  } catch (error: unknown) {
    const rawCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    const rawMsg = error instanceof Error ? error.message : String(error ?? '');
    const combinedErr = `${rawCode} ${rawMsg}`;

    let mappedError: unknown = error;
    if (/cancel|dismissed|aborted|\b12501\b|\b16:/i.test(combinedErr)) {
      mappedError = Object.assign(new Error('Connexion Google annulée.'), {
        code: 'auth/popup-closed-by-user',
      });
    } else if (/not implemented|unimplemented|plugin is not installed/i.test(combinedErr)) {
      mappedError = Object.assign(new Error('Plugin natif Google Sign-In non synchronisé dans l’APK.'), {
        code: 'auth/capacitor-native-oauth-unsupported',
      });
    } else if (
      /DEVELOPER_ERROR|\b10:\b|\b12500\b|sha-?1|google-services|default_web_client_id|WILL_BE_OVERRIDDEN/i.test(
        combinedErr,
      )
    ) {
      mappedError = Object.assign(
        new Error('Empreinte SHA-1 ou fichier google-services.json non reconnu pour l’APK com.boutika.'),
        { code: 'auth/android-sha1-mismatch' },
      );
    } else if (
      rawCode.includes('network-request-failed') ||
      /\b7:\s*network|network error|timeout|offline/i.test(combinedErr)
    ) {
      mappedError = Object.assign(new Error('Erreur réseau lors de la connexion Google Android.'), {
        code: 'auth/network-request-failed',
      });
    }

    recordAuthDiagnosticEvent({
      flow: 'native',
      step: currentStep,
      error: mappedError,
    });
    throw mappedError;
  }
}

/**
 * Déconnecte aussi la session Google native sur Android afin de permettre
 * le changement de compte Google lors de la prochaine connexion.
 */
export async function signOutNativeGoogle(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await FirebaseAuthentication.signOut();
  } catch {
    // Silencieux si la couche native n'avait pas de session active
  }
}
