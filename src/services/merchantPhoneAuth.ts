import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  RecaptchaVerifier,
  signInWithCustomToken,
  signInWithPhoneNumber,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';

let webConfirmation: ConfirmationResult | null = null;
let webVerifier: RecaptchaVerifier | null = null;
let nativeVerificationId: string | null = null;
let nativePhoneAutoVerified = false;
let nativePhoneAutoVerificationHandle: { remove: () => Promise<void> } | null = null;

const NATIVE_PHONE_CODE_TIMEOUT_MS = 90_000;

function firebaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
}

export function formatMerchantPhoneAuthError(error: unknown): string {
  const code = firebaseErrorCode(error).toLowerCase();
  const message = error instanceof Error ? error.message : '';
  if (code.includes('native-plugin-missing')) return 'La fonction SMS native est absente de cet APK. Une nouvelle compilation Android avec le plugin Firebase Authentication est nécessaire.';
  if (code.includes('operation-not-allowed')) return 'La connexion par téléphone n’est pas activée dans Firebase Authentication. Activez le fournisseur Téléphone dans le projet BOUTIKA.';
  if (code.includes('captcha-check-failed') || code.includes('missing-client-identifier') || code.includes('recaptcha-container-missing')) return 'La vérification anti-robot Firebase a échoué. Vérifiez le domaine autorisé et la configuration reCAPTCHA du projet.';
  if (code.includes('phone-code-timeout')) return 'Firebase n’a pas confirmé l’envoi du SMS. Vérifiez Internet, le fournisseur Téléphone et l’autorisation du Burkina Faso (+226), puis réessayez.';
  if (code.includes('invalid-phone-number')) return 'Le numéro de téléphone est invalide. Utilisez le format international, par exemple +22670112233.';
  if (code.includes('too-many-requests') || code.includes('quota-exceeded')) return 'Firebase a temporairement limité les demandes SMS. Attendez avant de réessayer ou utilisez un numéro de test configuré dans Firebase.';
  if (code.includes('app-not-authorized') || code.includes('unauthorized-domain')) return 'Cette application ou ce domaine n’est pas autorisé par Firebase. Vérifiez le package Android, les empreintes SHA et les domaines autorisés.';
  if (code.includes('network-request-failed')) return 'Connexion Internet indisponible ou instable. Vérifiez le réseau puis réessayez.';
  if (code.includes('invalid-verification-code')) return 'Le code SMS est incorrect ou expiré. Demandez un nouveau code.';
  if (code.includes('session-expired')) return 'Le code SMS a expiré. Demandez un nouveau code.';
  if (code.includes('phone-number-already-exists')) return 'Ce numéro est déjà associé à un compte. Utilisez la connexion ou contactez l’administration.';
  return message || 'La vérification du numéro a échoué. Vérifiez la configuration Firebase et réessayez.';
}

interface PhonePinApiResponse {
  ok?: boolean;
  customToken?: string;
  error?: string;
  code?: string;
}

function requireAuth() {
  if (!auth) {
    throw new Error('Firebase Auth est indisponible. Vérifiez la configuration du projet.');
  }
  return auth;
}

async function postPhonePin(path: string, body: Record<string, unknown>, idToken?: string): Promise<PhonePinApiResponse> {
  const baseUrl = resolveApiBaseUrl();
  if (!baseUrl) {
    throw new Error('Le serveur central BOUTIKA n’est pas configuré dans cette version. Vérifiez VITE_API_BASE_URL avant de valider le compte.');
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(idToken ? { 'X-Firebase-ID-Token': idToken } : {}),
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null) as PhonePinApiResponse | null;
  if (!response.ok || !payload?.ok || !payload.customToken) {
    throw new Error(payload?.error || `Le serveur a refusé l’opération (HTTP ${response.status}).`);
  }
  return payload;
}

/**
 * Envoie un OTP via Firebase Authentication. Le code SMS n'est jamais transmis au serveur BOUTIKA.
 */
export async function requestMerchantPhoneOtp(phoneE164: string, recaptchaContainerId: string): Promise<'code-sent' | 'auto-verified'> {
  requireAuth();
  if (!/^\+[1-9]\d{7,14}$/.test(phoneE164)) {
    throw new Error('Le numéro doit être au format international (+226…).');
  }

  if (Capacitor.isNativePlatform()) {
    if (!Capacitor.isPluginAvailable('FirebaseAuthentication')) {
      throw Object.assign(
        new Error('Le module Firebase Authentication natif est absent de cet APK.'),
        { code: 'auth/native-plugin-missing' },
      );
    }
    nativeVerificationId = null;
    nativePhoneAutoVerified = false;
    await nativePhoneAutoVerificationHandle?.remove().catch(() => undefined);
    nativePhoneAutoVerificationHandle = null;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      const result = await new Promise<{ status: 'code-sent' | 'auto-verified'; verificationId?: string }>((resolve, reject) => {
        void (async () => {
          const codeHandle = await FirebaseAuthentication.addListener(
            'phoneCodeSent',
            (event) => {
              if (event.verificationId) resolve({ status: 'code-sent', verificationId: event.verificationId });
              else reject(new Error('Firebase a envoyé un événement SMS sans identifiant de vérification.'));
            },
          );
          handles.push(codeHandle);
          const failureHandle = await FirebaseAuthentication.addListener(
            'phoneVerificationFailed',
            (event) => reject(Object.assign(new Error(event.message || 'Échec de l’envoi du SMS.'), {
              code: event.code || 'auth/phone-verification-failed',
            })),
          );
          handles.push(failureHandle);
          nativePhoneAutoVerificationHandle = await FirebaseAuthentication.addListener(
            'phoneVerificationCompleted',
            () => {
              nativePhoneAutoVerified = true;
              resolve({ status: 'auto-verified' });
            },
          );
          timeoutId = setTimeout(
            () => reject(Object.assign(new Error('Firebase n’a pas confirmé l’envoi du SMS dans le délai prévu.'), { code: 'auth/phone-code-timeout' })),
            NATIVE_PHONE_CODE_TIMEOUT_MS,
          );
          await FirebaseAuthentication.signInWithPhoneNumber({ phoneNumber: phoneE164, timeout: 60 });
        })().catch(reject);
      });
      nativePhoneAutoVerified = result.status === 'auto-verified';
      nativeVerificationId = result.verificationId ?? null;
      if (result.status === 'auto-verified') {
        await nativePhoneAutoVerificationHandle?.remove().catch(() => undefined);
        nativePhoneAutoVerificationHandle = null;
      }
      return result.status;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      await Promise.all(handles.map((handle) => handle.remove().catch(() => undefined)));
    }
  }

  const container = typeof document !== 'undefined'
    ? document.getElementById(recaptchaContainerId)
    : null;
  if (!container) {
    throw Object.assign(
      new Error('Le composant de vérification reCAPTCHA est absent de la page d’inscription.'),
      { code: 'auth/recaptcha-container-missing' },
    );
  }
  if (webVerifier) {
    webVerifier.clear();
    webVerifier = null;
  }
  webConfirmation = null;
  webVerifier = new RecaptchaVerifier(requireAuth(), container, { size: 'invisible' });
  await webVerifier.render();
  webConfirmation = await signInWithPhoneNumber(requireAuth(), phoneE164, webVerifier);
  return 'code-sent';
}

export async function confirmMerchantPhoneOtpAndSetPin(params: {
  verificationCode: string;
  pin: string;
}): Promise<User> {
  if (!/^\d{6,12}$/.test(params.pin)) {
    throw new Error('Le PIN doit contenir de 6 à 12 chiffres.');
  }

  let idToken = '';
  if (Capacitor.isNativePlatform()) {
    if (!nativePhoneAutoVerified) {
      if (!nativeVerificationId) throw new Error('Demandez d’abord un code SMS.');
      if (!/^\d{6}$/.test(params.verificationCode)) {
        throw new Error('Le code SMS doit contenir 6 chiffres.');
      }
      await FirebaseAuthentication.confirmVerificationCode({
        verificationId: nativeVerificationId,
        verificationCode: params.verificationCode,
      });
    }
    const tokenResult = await FirebaseAuthentication.getIdToken();
    idToken = tokenResult.token;
    nativeVerificationId = null;
    nativePhoneAutoVerified = false;
    await nativePhoneAutoVerificationHandle?.remove().catch(() => undefined);
    nativePhoneAutoVerificationHandle = null;
  } else {
    if (!webConfirmation) throw new Error('Demandez d’abord un code SMS.');
    if (!/^\d{6}$/.test(params.verificationCode)) {
      throw new Error('Le code SMS doit contenir 6 chiffres.');
    }
    const result = await webConfirmation.confirm(params.verificationCode);
    idToken = await result.user.getIdToken();
    webConfirmation = null;
    webVerifier?.clear();
    webVerifier = null;
  }

  if (!idToken) throw new Error('Firebase n’a pas fourni de jeton de session vérifié.');
  const result = await postPhonePin('/api/auth/phone-pin/enroll', { pin: params.pin }, idToken);
  const signedIn = await signInWithCustomToken(requireAuth(), result.customToken!);
  return signedIn.user;
}

export async function loginMerchantWithPhonePin(phoneE164: string, pin: string): Promise<User> {
  if (!/^\+[1-9]\d{7,14}$/.test(phoneE164)) {
    throw new Error('Le numéro doit être au format international (+226…).');
  }
  if (!/^\d{6,12}$/.test(pin)) {
    throw new Error('Le PIN doit contenir de 6 à 12 chiffres.');
  }
  const result = await postPhonePin('/api/auth/phone-pin/login', { phoneE164, pin });
  const signedIn = await signInWithCustomToken(requireAuth(), result.customToken!);
  return signedIn.user;
}

export function resetMerchantPhoneAuthFlow(): void {
  nativeVerificationId = null;
  nativePhoneAutoVerified = false;
  void nativePhoneAutoVerificationHandle?.remove().catch(() => undefined);
  nativePhoneAutoVerificationHandle = null;
  webConfirmation = null;
  webVerifier?.clear();
  webVerifier = null;
}
