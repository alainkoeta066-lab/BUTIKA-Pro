import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  type User,
} from 'firebase/auth';
import { auth } from '../firebase';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import { formatAuthErrorFr } from './boutikaCloud';

export const MIN_EMAIL_PASSWORD_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface EmailPasswordAuthSuccess {
  user: User;
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
  verificationEmailSent?: boolean;
}

export interface CentralServerSessionResult {
  ok: true;
  uid: string;
  email?: string;
  emailVerified: boolean;
  signInProvider?: string;
  authMethod?: string;
  doubleVerified?: boolean;
  serverNowIso?: string;
}

export type CentralServerSessionResponse =
  | CentralServerSessionResult
  | {
      ok: false;
      code: string;
      error: string;
      status?: number;
    };

export function isDeviceOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function validateEmailAddress(
  rawEmail: string,
): { valid: true; email: string } | { valid: false; error: string } {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
  if (!email) {
    return { valid: false, error: 'Veuillez saisir votre adresse e-mail.' };
  }
  if (email.length > 160 || !EMAIL_PATTERN.test(email)) {
    return { valid: false, error: 'Adresse e-mail invalide. Vérifiez le format (ex. nom@exemple.com).' };
  }
  return { valid: true, email };
}

export function validateEmailPassword(
  password: string,
  options?: { confirmPassword?: string; isRegistration?: boolean },
): { valid: true } | { valid: false; error: string } {
  if (typeof password !== 'string' || password.length === 0) {
    return { valid: false, error: 'Veuillez saisir votre mot de passe.' };
  }
  if (options?.isRegistration && password.length < MIN_EMAIL_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Le mot de passe doit contenir au moins ${MIN_EMAIL_PASSWORD_LENGTH} caractères.`,
    };
  }
  if (options?.confirmPassword !== undefined && password !== options.confirmPassword) {
    return {
      valid: false,
      error: 'Les deux mots de passe ne correspondent pas.',
    };
  }
  return { valid: true };
}

function createOfflineAuthError(): Error & { code: string } {
  return Object.assign(
    new Error('Connexion Internet requise pour vous inscrire ou vous connecter.'),
    { code: 'auth/network-request-failed' },
  );
}

function assertAuthReady(): NonNullable<typeof auth> {
  if (!auth) {
    throw Object.assign(
      new Error('Le service Firebase Authentication est indisponible pour le moment.'),
      { code: 'auth/service-unavailable' },
    );
  }
  return auth;
}

/**
 * Crée un compte Firebase Authentication E-mail / Mot de passe.
 * Ne stocke jamais le mot de passe en clair et renvoie un Firebase ID Token frais.
 */
export async function signUpWithEmailPasswordCloud(params: {
  email: string;
  password: string;
  passwordConfirm: string;
}): Promise<EmailPasswordAuthSuccess> {
  if (!isDeviceOnline()) {
    throw createOfflineAuthError();
  }
  const emailCheck = validateEmailAddress(params.email);
  if (emailCheck.valid === false) {
    throw Object.assign(new Error(emailCheck.error), { code: 'auth/invalid-email' });
  }
  const passwordCheck = validateEmailPassword(params.password, {
    confirmPassword: params.passwordConfirm,
    isRegistration: true,
  });
  if (passwordCheck.valid === false) {
    const code =
      params.password !== params.passwordConfirm
        ? 'auth/password-mismatch'
        : params.password.length < MIN_EMAIL_PASSWORD_LENGTH
          ? 'auth/weak-password'
          : 'auth/missing-password';
    throw Object.assign(new Error(passwordCheck.error), { code });
  }

  const firebaseAuth = assertAuthReady();
  const credential = await createUserWithEmailAndPassword(
    firebaseAuth,
    emailCheck.email,
    params.password,
  );

  let verificationEmailSent = false;
  if (!credential.user.emailVerified && typeof sendEmailVerification === 'function') {
    try {
      await sendEmailVerification(credential.user);
      verificationEmailSent = true;
    } catch {
      // Non bloquant : l'utilisateur pourra renvoyer l'e-mail depuis l'interface.
    }
  }

  const idToken = await credential.user.getIdToken(true);
  if (!idToken) {
    throw Object.assign(
      new Error('Impossible de récupérer le jeton de vérification Firebase.'),
      { code: 'auth/invalid-credential' },
    );
  }

  return {
    user: credential.user,
    uid: credential.user.uid,
    email: credential.user.email || emailCheck.email,
    emailVerified: Boolean(credential.user.emailVerified),
    idToken,
    verificationEmailSent,
  };
}

/**
 * Connecte un commerçant existant via Firebase Authentication E-mail / Mot de passe.
 * Ne stocke jamais le mot de passe en clair et renvoie un Firebase ID Token frais.
 */
export async function signInWithEmailPasswordCloud(params: {
  email: string;
  password: string;
}): Promise<EmailPasswordAuthSuccess> {
  if (!isDeviceOnline()) {
    throw createOfflineAuthError();
  }
  const emailCheck = validateEmailAddress(params.email);
  if (emailCheck.valid === false) {
    throw Object.assign(new Error(emailCheck.error), { code: 'auth/invalid-email' });
  }
  const passwordCheck = validateEmailPassword(params.password, { isRegistration: false });
  if (passwordCheck.valid === false) {
    throw Object.assign(new Error(passwordCheck.error), { code: 'auth/missing-password' });
  }

  const firebaseAuth = assertAuthReady();
  const credential = await signInWithEmailAndPassword(
    firebaseAuth,
    emailCheck.email,
    params.password,
  );
  const idToken = await credential.user.getIdToken(true);
  if (!idToken) {
    throw Object.assign(
      new Error('Impossible de récupérer le jeton de vérification Firebase.'),
      { code: 'auth/invalid-credential' },
    );
  }

  return {
    user: credential.user,
    uid: credential.user.uid,
    email: credential.user.email || emailCheck.email,
    emailVerified: Boolean(credential.user.emailVerified),
    idToken,
  };
}

/**
 * Envoie un lien Firebase officiel de réinitialisation de mot de passe.
 */
export async function requestPasswordResetCloud(email: string): Promise<{ ok: true; email: string }> {
  if (!isDeviceOnline()) {
    throw createOfflineAuthError();
  }
  const emailCheck = validateEmailAddress(email);
  if (emailCheck.valid === false) {
    throw Object.assign(new Error(emailCheck.error), { code: 'auth/invalid-email' });
  }
  const firebaseAuth = assertAuthReady();
  await sendPasswordResetEmail(firebaseAuth, emailCheck.email);
  return { ok: true, email: emailCheck.email };
}

/**
 * Renvoie l'e-mail officiel de vérification Firebase pour l'utilisateur courant.
 */
export async function resendVerificationEmailCloud(user?: User | null): Promise<boolean> {
  if (!isDeviceOnline()) {
    throw createOfflineAuthError();
  }
  const targetUser = user ?? auth?.currentUser ?? null;
  if (!targetUser || targetUser.emailVerified) return false;
  await sendEmailVerification(targetUser);
  return true;
}

/**
 * Vérifie obligatoirement le Firebase ID Token auprès du serveur central BOUTIKA-Pro.
 * Aucune inscription ou connexion n'est confirmée si le serveur refuse ou est injoignable.
 */
export async function verifyFirebaseTokenWithCentralServer(params: {
  idToken: string;
  expectedUid?: string;
  expectedProvider?: 'google.com' | 'password';
  expectedEmail?: string;
  requireEmailVerified?: boolean;
}): Promise<CentralServerSessionResponse> {
  if (!isDeviceOnline()) {
    return {
      ok: false,
      code: 'OFFLINE',
      error: 'Connexion Internet requise pour valider votre session auprès du serveur central.',
    };
  }
  const token = typeof params.idToken === 'string' ? params.idToken.trim() : '';
  if (!token) {
    return {
      ok: false,
      code: 'MISSING_FIREBASE_TOKEN',
      error: 'Jeton d’authentification Firebase manquant.',
    };
  }

  let baseUrl = '';
  try {
    baseUrl = resolveApiBaseUrl();
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_API_BASE_URL',
      error:
        err instanceof Error
          ? err.message
          : 'Adresse du serveur central invalide (VITE_API_BASE_URL).',
    };
  }
  const endpoint = baseUrl ? `${baseUrl}/api/auth/verify-session` : '/api/auth/verify-session';

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Firebase-ID-Token': token,
      },
      body: JSON.stringify({
        ...(params.expectedUid ? { expectedUid: params.expectedUid } : {}),
        ...(params.expectedEmail ? { expectedEmail: params.expectedEmail } : {}),
        ...(params.expectedProvider ? { expectedProvider: params.expectedProvider } : {}),
      }),
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        status: res.status,
        code: 'NON_JSON_RESPONSE',
        error: `Réponse invalide du serveur central (HTTP ${res.status}). Vérifiez la connexion serveur.`,
      };
    }

    const payload = (await res.json()) as Record<string, unknown>;
    if (!res.ok || payload.ok !== true || typeof payload.uid !== 'string') {
      return {
        ok: false,
        status: res.status,
        code: typeof payload.code === 'string' ? payload.code : 'SERVER_VALIDATION_FAILED',
        error:
          typeof payload.error === 'string' && payload.error.trim()
            ? payload.error
            : `Validation refusée par le serveur central (HTTP ${res.status}).`,
      };
    }

    if (params.expectedUid && payload.uid !== params.expectedUid) {
      return {
        ok: false,
        status: 401,
        code: 'UID_MISMATCH',
        error: 'L’identité vérifiée par le serveur ne correspond pas à votre session Firebase.',
      };
    }

    const serverProvider =
      typeof payload.signInProvider === 'string' ? payload.signInProvider : undefined;
    if (params.expectedProvider && serverProvider !== params.expectedProvider) {
      return {
        ok: false,
        status: 403,
        code: 'PROVIDER_MISMATCH',
        error: 'Le fournisseur d’authentification confirmé par le serveur ne correspond pas à la méthode choisie.',
      };
    }

    const serverEmail =
      typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined;
    if (params.expectedEmail) {
      const normalizedExpected = params.expectedEmail.trim().toLowerCase();
      if (!serverEmail || serverEmail !== normalizedExpected) {
        return {
          ok: false,
          status: 403,
          code: 'EMAIL_MISMATCH',
          error: 'L’adresse e-mail confirmée par le serveur ne correspond pas au compte connecté.',
        };
      }
    }

    if (params.requireEmailVerified && payload.emailVerified !== true) {
      return {
        ok: false,
        status: 403,
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Votre adresse e-mail doit être vérifiée pour poursuivre avec cette méthode.',
      };
    }

    return {
      ok: true,
      uid: payload.uid,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      emailVerified: payload.emailVerified === true,
      signInProvider: serverProvider,
      authMethod: typeof payload.authMethod === 'string' ? payload.authMethod : undefined,
      doubleVerified: payload.doubleVerified === true,
      serverNowIso: typeof payload.serverNowIso === 'string' ? payload.serverNowIso : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      code: 'SERVER_UNREACHABLE',
      error:
        err instanceof Error && err.message
          ? `Serveur central injoignable. Vérifiez votre connexion Internet puis réessayez. (${formatAuthErrorFr(err)})`
          : 'Serveur central injoignable. Vérifiez votre connexion Internet puis réessayez.',
    };
  }
}
