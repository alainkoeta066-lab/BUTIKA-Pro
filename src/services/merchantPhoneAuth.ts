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
export async function requestMerchantPhoneOtp(phoneE164: string, recaptchaContainerId: string): Promise<void> {
  requireAuth();
  if (!/^\\+[1-9]\\d{7,14}$/.test(phoneE164)) {
    throw new Error('Le numéro doit être au format international (+226…).');
  }

  if (Capacitor.isNativePlatform()) {
    nativeVerificationId = null;
    let codeHandle: { remove: () => Promise<void> } | null = null;
    let failureHandle: { remove: () => Promise<void> } | null = null;
    try {
      const sent = new Promise<string>((resolve, reject) => {
        void (async () => {
          codeHandle = await FirebaseAuthentication.addListener('phoneCodeSent', (event) => resolve(event.verificationId));
          failureHandle = await FirebaseAuthentication.addListener('phoneVerificationFailed', (event) => reject(new Error(event.message || 'Échec de l’envoi du SMS.')));
          await FirebaseAuthentication.signInWithPhoneNumber({ phoneNumber: phoneE164, timeout: 60 });
        })().catch(reject);
      });
      nativeVerificationId = await sent;
    } finally {
      await codeHandle?.remove().catch(() => undefined);
      await failureHandle?.remove().catch(() => undefined);
    }
    return;
  }

  if (webVerifier) {
    webVerifier.clear();
    webVerifier = null;
  }
  webVerifier = new RecaptchaVerifier(requireAuth(), recaptchaContainerId, { size: 'invisible' });
  webConfirmation = await signInWithPhoneNumber(requireAuth(), phoneE164, webVerifier);
}

export async function confirmMerchantPhoneOtpAndSetPin(params: {
  verificationCode: string;
  pin: string;
}): Promise<User> {
  if (!/^\\d{6,12}$/.test(params.pin)) {
    throw new Error('Le PIN doit contenir de 6 à 12 chiffres.');
  }
  if (!/^\\d{6}$/.test(params.verificationCode)) {
    throw new Error('Le code SMS doit contenir 6 chiffres.');
  }

  let idToken = '';
  if (Capacitor.isNativePlatform()) {
    if (!nativeVerificationId) throw new Error('Demandez d’abord un code SMS.');
    await FirebaseAuthentication.confirmVerificationCode({
      verificationId: nativeVerificationId,
      verificationCode: params.verificationCode,
    });
    const tokenResult = await FirebaseAuthentication.getIdToken();
    idToken = tokenResult.token;
    nativeVerificationId = null;
  } else {
    if (!webConfirmation) throw new Error('Demandez d’abord un code SMS.');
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
  if (!/^\\+[1-9]\\d{7,14}$/.test(phoneE164)) {
    throw new Error('Le numéro doit être au format international (+226…).');
  }
  if (!/^\\d{6,12}$/.test(pin)) {
    throw new Error('Le PIN doit contenir de 6 à 12 chiffres.');
  }
  const result = await postPhonePin('/api/auth/phone-pin/login', { phoneE164, pin });
  const signedIn = await signInWithCustomToken(requireAuth(), result.customToken!);
  return signedIn.user;
}

export function resetMerchantPhoneAuthFlow(): void {
  nativeVerificationId = null;
  webConfirmation = null;
  webVerifier?.clear();
  webVerifier = null;
}
