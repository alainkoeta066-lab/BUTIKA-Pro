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
function extractNativeErrorParts(error: unknown): {
  code: string;
  message: string;
  combined: string;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? '');
  return { code, message, combined: `${code} ${message}`.trim() };
}

function isPluginMissingError(combined: string): boolean {
  return /not implemented|unimplemented|plugin is not installed|FirebaseAuthentication.*not available/i.test(
    combined,
  );
}

function isExplicitUserCancel(combined: string, phase: 'primary' | 'fallback'): boolean {
  if (/cannot find a matching credential|no credentials available|no google account|play services|too many canceled|temporarily blocked|account reauth failed/i.test(combined)) {
    return false;
  }
  if (
    /(?:^|[^\d])12501(?::|\b)|SIGN_IN_CANCELLED|GetCredentialCancellationException|GET_CREDENTIAL_CANCELLATION_EXCEPTION|activity is cancel(?:ed|led)|cancel(?:ed|led) by (?:the )?user|user cancel(?:ed|led)|dismissed by (?:the )?user|request was cancel(?:ed|led)|aborted by (?:the )?user/i.test(
      combined,
    )
  ) {
    return true;
  }
  if (phase === 'primary') {
    // Sur Credential Manager, le code GMS 16 signifie souvent "Cannot find a matching credential"
    // ou blocage temporaire OneTap : ne PAS bloquer le repli vers GoogleSignInClient (useCredentialManager: false).
    return /(?:^|[^\d])13(?::|\b)/i.test(combined);
  }
  return /(?:^|[^\d])(?:13|16)(?::|\b)|cancel|dismissed|aborted/i.test(combined);
}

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
  let usedFallback = false;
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

      const { combined: combinedPrimary } = extractNativeErrorParts(primaryError);
      if (isExplicitUserCancel(combinedPrimary, 'primary') || isPluginMissingError(combinedPrimary)) {
        throw primaryError;
      }

      // Repli automatique vers le sélecteur de compte Google Play Services classique
      // (couvre Android < 14, Tecno/Infinix/Itel sans Credential Manager, code GMS 16, NoCredentialException, etc.)
      usedFallback = true;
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
    const { code: rawCode, combined: combinedErr } = extractNativeErrorParts(error);

    let mappedError: unknown = error;
    if (isExplicitUserCancel(combinedErr, usedFallback ? 'fallback' : 'primary')) {
      mappedError = Object.assign(new Error('Connexion Google annulée.'), {
        code: 'auth/popup-closed-by-user',
      });
    } else if (isPluginMissingError(combinedErr)) {
      mappedError = Object.assign(new Error('Plugin natif Google Sign-In non synchronisé dans l’APK.'), {
        code: 'auth/capacitor-native-oauth-unsupported',
      });
    } else if (
      /DEVELOPER_ERROR|(?:^|[^\d])10(?::|\b)|\b12500\b|\b28444\b|developer console is not set up|caller not verified|sha-?1|google-services|default_web_client_id|WILL_BE_OVERRIDDEN/i.test(
        combinedErr,
      )
    ) {
      mappedError = Object.assign(
        new Error('Empreinte SHA-1 ou fichier google-services.json non reconnu pour l’APK com.boutika.'),
        { code: 'auth/android-sha1-mismatch' },
      );
    } else if (
      /SERVICE_MISSING|SERVICE_DISABLED|SERVICE_INVALID|SERVICE_VERSION_UPDATE_REQUIRED|Google Play services.*(?:out of date|missing|disabled|update|required)|API is not available/i.test(
        combinedErr,
      )
    ) {
      mappedError = Object.assign(
        new Error('Services Google Play absents ou obsolètes sur ce téléphone Android.'),
        { code: 'auth/android-play-services-unavailable' },
      );
    } else if (
      /NoCredentialException|no credentials available|cannot find a matching credential|add an account|no google account|SIGN_IN_REQUIRED|(?:^|[^\d])4(?::|\b)/i.test(
        combinedErr,
      )
    ) {
      mappedError = Object.assign(
        new Error('Aucun compte Google actif détecté sur ce téléphone Android.'),
        { code: 'auth/android-no-google-account' },
      );
    } else if (
      rawCode.includes('network-request-failed') ||
      /(?:^|[^\d])7(?::|\b)|network error|timeout|offline|failed to connect/i.test(combinedErr)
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
