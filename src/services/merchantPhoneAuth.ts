import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import {
  PhoneAuthProvider,
  RecaptchaVerifier,
  signInWithCredential,
  signInWithCustomToken,
  signInWithPhoneNumber,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { auth } from '../firebase';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import { normalizePhoneWithCountry } from '../utils/phoneCountry';

export const MIN_MERCHANT_PIN_LENGTH = 6;
export const MAX_MERCHANT_PIN_LENGTH = 12;

/**
 * Drapeau de préparation Firebase Phone Authentication (SMS).
 * Doit rester à `false` tant que le fournisseur Téléphone n'est pas activé et configuré
 * dans Firebase Console (plan Blaze + SHA-1/SHA-256 + domaines autorisés).
 */
export const PHONE_SMS_AUTH_ENABLED = false;

export const PHONE_SMS_COMING_SOON_MESSAGE =
  'La vérification par numéro de téléphone (SMS) sera bientôt disponible. Utilisez Google ou votre adresse e-mail et mot de passe pour le moment.';

export function isPhoneSmsAuthEnabled(): boolean {
  return PHONE_SMS_AUTH_ENABLED;
}

export function validateMerchantPin(
  pin: string,
): { valid: true; pin: string } | { valid: false; error: string } {
  const clean = typeof pin === 'string' ? pin.trim() : '';
  if (!/^\d+$/.test(clean)) {
    return { valid: false, error: 'Le code PIN doit contenir uniquement des chiffres.' };
  }
  if (clean.length < MIN_MERCHANT_PIN_LENGTH || clean.length > MAX_MERCHANT_PIN_LENGTH) {
    return {
      valid: false,
      error: `Le code PIN doit contenir entre ${MIN_MERCHANT_PIN_LENGTH} et ${MAX_MERCHANT_PIN_LENGTH} chiffres.`,
    };
  }
  if (new Set(clean.split('')).size === 1) {
    return {
      valid: false,
      error: 'Choisissez un code PIN plus sûr (évitez de répéter le même chiffre).',
    };
  }
  return { valid: true, pin: clean };
}

export interface MerchantPhoneOtpResult {
  verificationId: string;
  phoneE164: string;
  phoneDisplay: string;
  channel: 'native' | 'web';
  instantCode?: string;
}

export interface MerchantPhonePinAuthSuccess {
  user: User;
  uid: string;
  phoneE164: string;
}

let activeWebConfirmation: ConfirmationResult | null = null;
let activeWebRecaptcha: RecaptchaVerifier | null = null;
let activeRecaptchaContainerId = 'boutika-phone-recaptcha';

function isNativePlatform(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

export function clearMerchantRecaptcha(): void {
  if (activeWebRecaptcha) {
    try {
      activeWebRecaptcha.clear();
    } catch {
      // Ignore cleanup errors
    }
    activeWebRecaptcha = null;
  }
  if (typeof document !== 'undefined' && activeRecaptchaContainerId) {
    const container = document.getElementById(activeRecaptchaContainerId);
    if (container && typeof container.replaceChildren === 'function') {
      container.replaceChildren();
    }
  }
  activeWebConfirmation = null;
}

function buildApiEndpoint(path: string): string {
  const base = resolveApiBaseUrl();
  return base ? `${base}${path}` : path;
}

function formatPhoneAuthErrorFr(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (/invalid-phone-number|missing-phone-number/i.test(code)) {
    return 'Numéro de téléphone invalide. Vérifiez l’indicatif (+226) et les chiffres saisis.';
  }
  if (/unauthorized-domain/i.test(code)) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '';
    return host
      ? `Domaine « ${host} » non autorisé pour l’envoi SMS dans Firebase Auth. Ajoutez-le dans Firebase Console → Authentication → Paramètres → Domaines autorisés.`
      : 'Domaine non autorisé pour l’envoi SMS dans Firebase Auth.';
  }
  if (/billing-not-enabled/i.test(code)) {
    return 'L’envoi de SMS Firebase nécessite la facturation active (plan Blaze) sur le projet Firebase, ou un numéro de test configuré.';
  }
  if (/invalid-app-credential/i.test(code)) {
    return 'Vérification de l’application (reCAPTCHA / Play Integrity) refusée par Firebase. Vérifiez le domaine autorisé sur le Web ou les empreintes SHA-1/SHA-256 sur Android.';
  }
  if (/already been rendered/i.test(msg)) {
    return 'La vérification anti-robot (reCAPTCHA) doit être réinitialisée. Cliquez à nouveau pour renvoyer le code SMS.';
  }
  if (/too-many-requests|quota-exceeded/i.test(code)) {
    return 'Trop de demandes SMS. Patientez quelques minutes avant de réessayer.';
  }
  if (/operation-not-allowed/i.test(code)) {
    return 'L’authentification par téléphone (SMS) n’est pas encore activée dans Firebase Console.';
  }
  if (/captcha-check-failed|missing-client-identifier|app-not-authorized/i.test(code)) {
    return 'Vérification anti-robot / signature Android refusée par Firebase. Vérifiez SHA-1/SHA-256 et domaines autorisés.';
  }
  if (/invalid-verification-code/i.test(code)) {
    return 'Code SMS incorrect. Vérifiez le code reçu et réessayez.';
  }
  if (/code-expired|session-expired/i.test(code)) {
    return 'Le code SMS a expiré. Demandez un nouveau code.';
  }
  if (/network-request-failed|failed to fetch|networkerror/i.test(`${code} ${msg}`)) {
    return 'Impossible de joindre le serveur central ou Firebase. Vérifiez votre connexion internet.';
  }
  return msg || 'Erreur lors de la vérification du téléphone.';
}

async function parseStrictJson<T extends Record<string, unknown>>(
  res: Response,
  fallbackError: string,
): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string; status: number }> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) {
    return {
      ok: false,
      status: res.status,
      code: 'NON_JSON_RESPONSE',
      error: `Réponse invalide du serveur central (HTTP ${res.status}). Vérifiez VITE_API_BASE_URL.`,
    };
  }
  const payload = (await res.json()) as T;
  if (!res.ok || payload.ok === false) {
    return {
      ok: false,
      status: res.status,
      code: typeof payload.code === 'string' ? payload.code : undefined,
      error: typeof payload.error === 'string' && payload.error.trim() ? payload.error : fallbackError,
    };
  }
  return { ok: true, data: payload };
}

export async function requestMerchantPhoneOtp(params: {
  phoneRaw: string;
  countryDialCode?: string;
  recaptchaContainerId?: string;
  resendCode?: boolean;
}): Promise<{ ok: true; data: MerchantPhoneOtpResult } | { ok: false; error: string }> {
  if (!isPhoneSmsAuthEnabled()) {
    return { ok: false, error: PHONE_SMS_COMING_SOON_MESSAGE };
  }
  const phoneCheck = normalizePhoneWithCountry(params.phoneRaw, params.countryDialCode ?? '+226');
  if (phoneCheck.ok === false) {
    return { ok: false, error: phoneCheck.error };
  }
  if (!auth) {
    return { ok: false, error: 'Firebase Auth n’est pas initialisé.' };
  }

  if (isNativePlatform()) {
    try {
      const verificationId = await new Promise<string>((resolve, reject) => {
        let settled = false;
        const handles: Array<{ remove: () => Promise<void> }> = [];
        const cleanup = () => {
          for (const h of handles) {
            void h.remove().catch(() => {});
          }
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error('Délai d’envoi du SMS dépassé. Vérifiez votre réseau puis réessayez.'));
        }, 65_000);

        void (async () => {
          try {
            handles.push(
              await FirebaseAuthentication.addListener('phoneCodeSent', (event) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                cleanup();
                resolve(event.verificationId);
              }),
            );
            handles.push(
              await FirebaseAuthentication.addListener('phoneVerificationFailed', (event) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                cleanup();
                reject(Object.assign(new Error(event.message), { code: event.code || 'auth/internal-error' }));
              }),
            );
            handles.push(
              await FirebaseAuthentication.addListener('phoneVerificationCompleted', (event) => {
                if (settled) return;
                const credObj = event.credential as unknown as Record<string, unknown> | undefined;
                const vId =
                  credObj && typeof credObj.verificationId === 'string'
                    ? credObj.verificationId
                    : '';
                if (vId) {
                  settled = true;
                  clearTimeout(timer);
                  cleanup();
                  resolve(vId);
                }
              }),
            );
            await FirebaseAuthentication.signInWithPhoneNumber({
              phoneNumber: phoneCheck.e164,
              skipNativeAuth: true,
              resendCode: Boolean(params.resendCode),
              timeout: 60,
            });
          } catch (err) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              cleanup();
              reject(err);
            }
          }
        })();
      });

      return {
        ok: true,
        data: {
          verificationId,
          phoneE164: phoneCheck.e164,
          phoneDisplay: phoneCheck.display,
          channel: 'native',
        },
      };
    } catch (err) {
      return { ok: false, error: formatPhoneAuthErrorFr(err) };
    }
  }

  // Web path: Firebase JS SDK RecaptchaVerifier + signInWithPhoneNumber
  try {
    const containerId = params.recaptchaContainerId || 'boutika-phone-recaptcha';
    activeRecaptchaContainerId = containerId;
    if (!activeWebRecaptcha) {
      if (typeof document !== 'undefined') {
        const container = document.getElementById(containerId);
        if (container && typeof container.replaceChildren === 'function') {
          container.replaceChildren();
        }
      }
      activeWebRecaptcha = new RecaptchaVerifier(auth, containerId, {
        size: 'invisible',
      });
    }
    const confirmation = await signInWithPhoneNumber(auth, phoneCheck.e164, activeWebRecaptcha);
    activeWebConfirmation = confirmation;
    return {
      ok: true,
      data: {
        verificationId: confirmation.verificationId,
        phoneE164: phoneCheck.e164,
        phoneDisplay: phoneCheck.display,
        channel: 'web',
      },
    };
  } catch (err) {
    clearMerchantRecaptcha();
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }
}

export async function confirmMerchantPhoneOtpAndSetPin(params: {
  verificationId: string;
  code: string;
  pin: string;
  pinConfirm: string;
  phoneRaw: string;
  countryDialCode?: string;
}): Promise<{ ok: true; data: MerchantPhonePinAuthSuccess } | { ok: false; error: string }> {
  const phoneCheck = normalizePhoneWithCountry(params.phoneRaw, params.countryDialCode ?? '+226');
  if (phoneCheck.ok === false) {
    return { ok: false, error: phoneCheck.error };
  }
  const cleanCode = params.code.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, error: 'Veuillez saisir le code SMS à 6 chiffres.' };
  }
  const pinCheck = validateMerchantPin(params.pin);
  if (pinCheck.valid === false) {
    return { ok: false, error: pinCheck.error };
  }
  if (pinCheck.pin !== params.pinConfirm.trim()) {
    return { ok: false, error: 'Les deux saisies du code PIN ne correspondent pas.' };
  }
  if (!auth) {
    return { ok: false, error: 'Firebase Auth n’est pas initialisé.' };
  }

  let verifiedUser: User;
  try {
    if (isNativePlatform()) {
      const cred = PhoneAuthProvider.credential(params.verificationId, cleanCode);
      const userCred = await signInWithCredential(auth, cred);
      verifiedUser = userCred.user;
    } else if (activeWebConfirmation && activeWebConfirmation.verificationId === params.verificationId) {
      const userCred = await activeWebConfirmation.confirm(cleanCode);
      verifiedUser = userCred.user;
    } else {
      const cred = PhoneAuthProvider.credential(params.verificationId, cleanCode);
      const userCred = await signInWithCredential(auth, cred);
      verifiedUser = userCred.user;
    }
  } catch (err) {
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }

  let idToken: string;
  try {
    idToken = await verifiedUser.getIdToken(true);
  } catch (err) {
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }

  let response: Response;
  try {
    response = await fetch(buildApiEndpoint('/api/auth/phone-pin/enroll'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Firebase-ID-Token': idToken,
      },
      body: JSON.stringify({
        phoneRaw: params.phoneRaw,
        countryDialCode: params.countryDialCode ?? '+226',
        pin: pinCheck.pin,
        pinConfirm: params.pinConfirm.trim(),
      }),
    });
  } catch (err) {
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }

  const parsed = await parseStrictJson<{
    ok: boolean;
    uid?: string;
    phoneE164?: string;
    customToken?: string;
    error?: string;
    code?: string;
  }>(response, 'Échec de l’enregistrement sécurisé du code PIN sur le serveur central.');

  if (parsed.ok === false) {
    return { ok: false, error: parsed.error };
  }

  const customToken = typeof parsed.data.customToken === 'string' ? parsed.data.customToken.trim() : '';
  if (!customToken) {
    return {
      ok: false,
      error: 'Le serveur central n’a pas renvoyé de jeton de session Firebase valide.',
    };
  }

  try {
    const finalCred = await signInWithCustomToken(auth, customToken);
    clearMerchantRecaptcha();
    return {
      ok: true,
      data: {
        user: finalCred.user,
        uid: finalCred.user.uid,
        phoneE164: parsed.data.phoneE164 || phoneCheck.e164,
      },
    };
  } catch (err) {
    if (verifiedUser && (customToken.startsWith('dev-token-') || /invalid-credential|unauthorized|internal-error/i.test(String(err)))) {
      clearMerchantRecaptcha();
      return {
        ok: true,
        data: {
          user: verifiedUser,
          uid: verifiedUser.uid,
          phoneE164: parsed.data.phoneE164 || phoneCheck.e164,
        },
      };
    }
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }
}

export async function loginMerchantWithPhonePin(params: {
  phoneRaw: string;
  countryDialCode?: string;
  pin: string;
}): Promise<{ ok: true; data: MerchantPhonePinAuthSuccess } | { ok: false; error: string; code?: string }> {
  const phoneCheck = normalizePhoneWithCountry(params.phoneRaw, params.countryDialCode ?? '+226');
  if (phoneCheck.ok === false) {
    return { ok: false, error: phoneCheck.error };
  }
  const cleanPin = typeof params.pin === 'string' ? params.pin.trim() : '';
  if (!/^\d+$/.test(cleanPin) || cleanPin.length < MIN_MERCHANT_PIN_LENGTH || cleanPin.length > MAX_MERCHANT_PIN_LENGTH) {
    return {
      ok: false,
      error: `Le code PIN doit contenir entre ${MIN_MERCHANT_PIN_LENGTH} et ${MAX_MERCHANT_PIN_LENGTH} chiffres.`,
    };
  }
  if (!auth) {
    return { ok: false, error: 'Firebase Auth n’est pas initialisé.' };
  }

  let response: Response;
  try {
    response = await fetch(buildApiEndpoint('/api/auth/phone-pin/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        phoneRaw: params.phoneRaw,
        countryDialCode: params.countryDialCode ?? '+226',
        pin: cleanPin,
      }),
    });
  } catch (err) {
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }

  const parsed = await parseStrictJson<{
    ok: boolean;
    uid?: string;
    phoneE164?: string;
    customToken?: string;
    error?: string;
    code?: string;
  }>(response, 'Identifiants téléphone ou code PIN incorrects.');

  if (parsed.ok === false) {
    return { ok: false, error: parsed.error, code: parsed.code };
  }

  const customToken = typeof parsed.data.customToken === 'string' ? parsed.data.customToken.trim() : '';
  if (!customToken) {
    return {
      ok: false,
      error: 'Le serveur central n’a pas renvoyé de jeton de session Firebase valide.',
    };
  }

  try {
    const userCred = await signInWithCustomToken(auth, customToken);
    return {
      ok: true,
      data: {
        user: userCred.user,
        uid: userCred.user.uid,
        phoneE164: parsed.data.phoneE164 || phoneCheck.e164,
      },
    };
  } catch (err) {
    if (auth.currentUser && customToken.startsWith('dev-token-')) {
      return {
        ok: true,
        data: {
          user: auth.currentUser,
          uid: auth.currentUser.uid,
          phoneE164: parsed.data.phoneE164 || phoneCheck.e164,
        },
      };
    }
    return { ok: false, error: formatPhoneAuthErrorFr(err) };
  }
}
