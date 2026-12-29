import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { IMG_PAGNE_WAX, slugifyBoutique } from '../data/boutikaSeed';
import { normalizeOfficialPlans } from '../data/initialPlans.ts';
import {
  APP_VERSION,
  type AppReleaseInfo,
  MAX_UPDATE_URL_LENGTH,
  normalizeUpdateUrlInput,
  sanitizeUpdateUrl,
} from '../utils/appVersion';
import { isValidPlanIdSlug } from '../utils/publicTariffs';
import { computeCumulativeExpirationDate } from '../utils/subscriptionReminders';
import {
  FREE_TRIAL_MAX_MS,
  addExactDurationIso,
  clampTrialExpirationDate,
  hasTimeComponent,
  isSubscriptionPeriodExpired,
  toSubscriptionIsoUtc,
} from '../utils/trialLimits';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  SUPER_ADMIN_EMAIL,
} from '../firebase';
import { signInWithNativeGoogle, signOutNativeGoogle } from './nativeGoogleAuth';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import { isNativeApp, isWebView } from '../utils/platformRuntime';
import {
  collectAuthEnvironmentSnapshot,
  recordAuthDiagnosticEvent,
  type AuthEnvironmentSnapshot,
} from './authDiagnostics';
import {
  assertMerchantSupportWindowOpen,
  sanitizeSupportMessageBody,
} from '../utils/supportSchedule';
import type {
  AdminMerchantRecord,
  AiPlatformSettings,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  GlobalRemoteConfig,
  MerchantAccessStatus,
  PaymentMethodBF,
  PaymentSettingsHistoryEntry,
  PaymentSettingsRecord,
  PlanId,
  PlatformPaymentRecord,
  PublicPaymentConfig,
  SaleLineItem,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  SupportMessage,
  SupportMessageSender,
  SupportMessageTopic,
  SupportThreadSummary,
  UnsupportedQuestionEntry,
} from '../types/boutika';
import {
  areBothOperatorsConfigured,
  createEmptyPaymentSettings,
  extractPublicPaymentConfig,
  generateMerchantId,
  generateTrialId,
  validateBfMobileMoneyNumber,
} from '../utils/billingStateMachine';

export function isSuperAdminEmail(email?: string | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
}

let activeGoogleSignInPromise: Promise<User> | null = null;
let activeRedirectResultPromise: Promise<User | null> | null = null;
let redirectNavigationPending = false;
let cancelPendingRedirectFn: ((reasonCode?: string) => void) | null = null;
let pendingRedirectTimer: ReturnType<typeof setTimeout> | null = null;

export function resetPendingGoogleRedirect(): void {
  if (pendingRedirectTimer !== null) {
    clearTimeout(pendingRedirectTimer);
    pendingRedirectTimer = null;
  }
  redirectNavigationPending = false;
  activeGoogleSignInPromise = null;
  if (cancelPendingRedirectFn) {
    const fn = cancelPendingRedirectFn;
    cancelPendingRedirectFn = null;
    fn('auth/popup-closed-by-user');
  }
}

export function resetGoogleAuthStateForTests(): void {
  if (pendingRedirectTimer !== null) {
    clearTimeout(pendingRedirectTimer);
    pendingRedirectTimer = null;
  }
  cancelPendingRedirectFn = null;
  activeGoogleSignInPromise = null;
  activeRedirectResultPromise = null;
  redirectNavigationPending = false;
}

function createMerchantGoogleDisabledError(): Error & { code: string } {
  return Object.assign(
    new Error(
      'L’authentification Google est désactivée pour les commerçants. Utilisez votre numéro de téléphone et votre code PIN personnel.',
    ),
    { code: 'auth/merchant-google-disabled' },
  );
}

export function isPendingPromiseAssertionError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message)
        : typeof error === 'string'
          ? error
          : '';
  return message.includes('Pending promise was never set');
}

function isRunningInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export { isNativeApp, isWebView };

export function isNativeCapacitorWebView(): boolean {
  return isNativeApp();
}

export function isAndroidCapacitorLocalhostWebView(): boolean {
  const env = collectAuthEnvironmentSnapshot();
  return (
    env.runtimeContext === 'capacitor-webview' ||
    env.localhostRedirectRisk ||
    (!isNativeApp() && isWebView())
  );
}

export function validatePublicWebOAuthOrigin(): {
  ok: boolean;
  reason?: 'android-localhost-webview' | 'auth-domain-mismatch';
  snapshot: AuthEnvironmentSnapshot;
} {
  const snapshot = collectAuthEnvironmentSnapshot();
  if (!snapshot.capacitorNativePlatform && (snapshot.localhostRedirectRisk || snapshot.runtimeContext === 'capacitor-webview')) {
    return { ok: false, reason: 'android-localhost-webview', snapshot };
  }
  if (!snapshot.authDomain || snapshot.authDomain === 'unknown') {
    return { ok: false, reason: 'auth-domain-mismatch', snapshot };
  }
  return { ok: true, snapshot };
}

export function isStandalonePwaMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    if (nav?.standalone === true) return true;
    return (
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches)
    );
  } catch {
    return false;
  }
}

export function isEmbeddedSocialBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /\b(FBAN|FBAV|Instagram|Line\/|TikTok|Snapchat|MicroMessenger|WhatsApp)\b/i.test(ua);
}

/**
 * `signInWithRedirect` vers `strong-gearbox-c3bk6.firebaseapp.com/__/auth/handler` échoue sur les
 * navigateurs mobiles modernes et PWA installées dès que l'application tourne sur un autre domaine
 * (ex. `*.run.app`) à cause du partitionnement du stockage (`The requested action is invalid.`).
 * On n'autorise donc le repli `signInWithRedirect` qu'en contexte strictement same-origin Firebase Hosting.
 */
export function canUseSameOriginAuthRedirect(): boolean {
  if (
    isNativeCapacitorWebView() ||
    isAndroidCapacitorLocalhostWebView() ||
    isRunningInsideIframe() ||
    isEmbeddedSocialBrowser() ||
    isStandalonePwaMode()
  ) {
    return false;
  }
  if (typeof window === 'undefined') return false;
  const host = (window.location?.hostname || '').trim().toLowerCase();
  if (!host) return false;
  const authDomainHost = (firebaseConfig.authDomain || '').trim().toLowerCase().split(':')[0];
  const projectId = (firebaseConfig.projectId || '').trim().toLowerCase();
  if (authDomainHost && host === authDomainHost) return true;
  if (projectId && (host === `${projectId}.firebaseapp.com` || host === `${projectId}.web.app`)) {
    return true;
  }
  return false;
}

/**
 * Désactivé pour les commerçants : aucun appel Google OAuth ni getRedirectResult au démarrage.
 */
export async function consumeGoogleRedirectResult(
  _onError?: (err: unknown) => void,
): Promise<User | null> {
  return null;
}

/**
 * Vérifie une seconde fois l'identité Google auprès du serveur central Firebase Admin.
 * Aucun parcours marchand ne continue si le serveur n'a pas confirmé le même UID/e-mail.
 */
async function verifyMerchantIdentityWithServer(
  user: User,
  requiredProvider?: string,
): Promise<string> {
  if (!user.uid) {
    throw Object.assign(new Error('Identité Firebase absente.'), { code: 'auth/invalid-user' });
  }

  const tokenResult = await user.getIdTokenResult(true);
  const idToken = tokenResult.token;
  const provider = tokenResult.signInProvider || '';
  if (!idToken || !provider || (requiredProvider && provider !== requiredProvider)) {
    throw Object.assign(new Error('Le fournisseur Firebase ne correspond pas à la méthode de connexion sélectionnée.'), {
      code: 'auth/invalid-user-token',
    });
  }

  const isVerifiedEmailProvider =
    (provider === 'google.com' || provider === 'password') &&
    user.emailVerified === true &&
    Boolean(user.email);
  const isVerifiedPhoneProvider =
    (provider === 'phone' && Boolean(user.phoneNumber)) ||
    (provider === 'custom' &&
      Boolean(user.phoneNumber) &&
      tokenResult.claims.pinVerified === true &&
      tokenResult.claims.phoneVerified === true &&
      tokenResult.claims.authMethod === 'phone_pin');

  if (!isVerifiedEmailProvider && !isVerifiedPhoneProvider) {
    throw Object.assign(
      new Error('Compte Google/e-mail vérifié ou compte téléphone déjà confirmé par le serveur requis.'),
      { code: 'auth/unverified-identity' },
    );
  }

  const apiBase = resolveApiBaseUrl();
  if (isNativeApp() && !apiBase) {
    throw Object.assign(
      new Error('Serveur central non configuré dans cet APK. Définissez VITE_API_BASE_URL puis reconstruisez l’application.'),
      { code: 'auth/merchant-server-unavailable' },
    );
  }

  let response: Response;
  try {
    response = await fetch(`${apiBase}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ expectedUid: user.uid }),
      cache: 'no-store',
    });
  } catch {
    throw Object.assign(
      new Error('Le serveur central est inaccessible. Votre inscription n’a pas été validée. Réessayez avec une connexion Internet.'),
      { code: 'auth/merchant-server-unavailable' },
    );
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json') && !contentType.includes('+json')) {
    throw Object.assign(
      new Error(`Réponse invalide du serveur central (HTTP ${response.status}). L’inscription est bloquée par sécurité.`),
      { code: 'auth/merchant-server-invalid-response' },
    );
  }

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; uid?: string; email?: string; provider?: string; emailVerified?: boolean; phoneVerified?: boolean; error?: string }
    | null;
  if (!response.ok || payload?.ok !== true) {
    throw Object.assign(
      new Error(payload?.error || `Le serveur central a refusé la vérification de l’identité (HTTP ${response.status}).`),
      { code: 'auth/merchant-server-verification-failed' },
    );
  }

  const emailMatches =
    isVerifiedEmailProvider &&
    payload.email?.trim().toLowerCase() === user.email?.trim().toLowerCase() &&
    payload.emailVerified === true;
  const phoneMatches = isVerifiedPhoneProvider && payload.phoneVerified === true;
  if (
    payload.uid !== user.uid ||
    payload.provider !== provider ||
    (!emailMatches && !phoneMatches)
  ) {
    throw Object.assign(
      new Error('La vérification serveur ne correspond pas au compte Firebase sélectionné. Déconnexion de sécurité effectuée.'),
      { code: 'auth/merchant-identity-mismatch' },
    );
  }

  return idToken;
}

/**
 * Connexion Google commerçant : Firebase Auth côté appareil, puis vérification
 * cryptographique indépendante du Firebase ID Token par le serveur central.
 */
export async function signInWithGoogleCloud(emailHint?: string): Promise<User> {
  const res = await signInWithNativeGoogle(emailHint);
  try {
    await verifyMerchantIdentityWithServer(res.user, 'google.com');
    return res.user;
  } catch (error) {
    await signOutNativeGoogle().catch(() => {});
    throw error;
  }
}

/**
 * RÉSERVÉ EXCLUSIVEMENT À LA CONSOLE ADMIN (/admin — propriétaire plateforme).
 * Ne doit JAMAIS être appelé par un parcours commerçant (inscription, connexion, verrouillage ou paramètres).
 */
export async function signInAdminOwnerWithGoogle(emailHint?: string): Promise<User> {
  if (activeGoogleSignInPromise) {
    return activeGoogleSignInPromise;
  }
  if (isNativeApp() || isWebView()) {
    const err = Object.assign(
      new Error(
        'La Console Admin propriétaire nécessite un navigateur Web standard (Chrome / Firefox / Edge).',
      ),
      { code: 'auth/capacitor-native-oauth-unsupported' },
    );
    throw err;
  }
  if (!auth) {
    throw Object.assign(
      new Error('Le service Firebase Auth est indisponible pour la Console Admin.'),
      { code: 'auth/service-unavailable' },
    );
  }
  const cleanHint = typeof emailHint === 'string' ? emailHint.trim() : '';
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters(
    cleanHint && cleanHint.includes('@')
      ? { prompt: 'select_account', login_hint: cleanHint }
      : { prompt: 'select_account' },
  );
  const popupPromise = browserPopupRedirectResolver
    ? signInWithPopup(auth, provider, browserPopupRedirectResolver)
    : signInWithPopup(auth, provider);
  const run = popupPromise.then((res) => res.user);
  activeGoogleSignInPromise = run;
  try {
    return await run;
  } finally {
    if (activeGoogleSignInPromise === run) {
      activeGoogleSignInPromise = null;
    }
  }
}

export async function signOutCloud(): Promise<void> {
  if (!auth) {
    return;
  }
  await signOut(auth);
}

export async function verifyGoogleAccountForShopLock(_params: {
  expectedUid?: string | null;
  expectedEmail?: string | null;
}): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  return {
    ok: false,
    error:
      'La vérification Google est désactivée pour les commerçants. Utilisez votre code PIN personnel local.',
  };
}

function unwrapErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message)
        : typeof error === 'string'
          ? error
          : '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Pas du JSON structuré
    }
  }
  return trimmed;
}

export function formatAuthErrorFr(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMessage = unwrapErrorMessage(error);
  const lowerMessage = rawMessage.toLowerCase();

  if (code.includes('merchant-google-disabled')) {
    return 'L’authentification Google est désactivée pour les commerçants. Utilisez votre numéro de téléphone et votre code PIN personnel.';
  }
  if (code.includes('android-sha1-mismatch')) {
    return 'Connexion Google Android bloquée pour cet APK (empreinte SHA-1 de signature ou écran OAuth Google non reconnu pour com.boutika). Vérifiez le SHA-1 dans Firebase Console et recompilez l’APK, ou créez votre boutique immédiatement avec votre numéro (+ PIN).';
  }
  if (code.includes('android-play-services-unavailable')) {
    return 'Les services Google Play sont absents, désactivés ou obsolètes sur ce téléphone Android. Mettez à jour « Google Play Services » depuis le Play Store ou utilisez le compte téléphone (+ PIN) sans Google.';
  }
  if (code.includes('android-no-google-account')) {
    return 'Aucun compte Google actif n’a été détecté sur ce téléphone. Ajoutez un compte Gmail dans les Paramètres Android → Comptes, ou créez votre boutique directement avec votre numéro (+ PIN).';
  }
  if (code.includes('unverified-email') || lowerMessage.includes('email not verified')) {
    return 'Votre adresse Google n’est pas vérifiée. Utilisez un compte Gmail vérifié pour créer ou retrouver votre boutique Cloud.';
  }
  if (code.includes('native-sync-failed')) {
    return 'Connexion Google Android réussie mais la synchronisation de session Firebase a échoué. Vérifiez votre connexion internet puis réessayez.';
  }
  if (code.includes('capacitor-native-oauth-unsupported')) {
    return 'Sauvegarde Cloud Google disponible dans la version Chrome/PWA (plugin Google natif non installé dans cet APK Android). Votre boutique fonctionne 100% hors-ligne sur cet appareil.';
  }
  if (code.includes('redirect-operation-pending')) {
    return 'Une redirection de connexion Google est déjà en cours. Patientez quelques secondes puis réessayez.';
  }
  if (
    code.includes('invalid-action-code') ||
    code.includes('expired-action-code') ||
    lowerMessage.includes('requested action is invalid')
  ) {
    return 'La session de redirection Google a expiré ou est invalide (« The requested action is invalid »). Revenez sur la page principale dans Chrome ou Safari, autorisez les fenêtres pop-up/cookies et relancez la connexion Google.';
  }
  if (
    isPendingPromiseAssertionError(error) ||
    code.includes('cancelled-popup-request') ||
    code.includes('internal-error')
  ) {
    return 'La connexion Google a été interrompue avant la fin. Cliquez à nouveau sur « Se connecter avec Google ».';
  }
  if (code.includes('popup-closed-by-user')) {
    return 'Connexion annulée avant la fin.';
  }
  if (code.includes('popup-blocked')) {
    return 'Fenêtre de connexion Google bloquée par le navigateur : autorisez les fenêtres pop-up pour ce site puis réessayez.';
  }
  if (code.includes('web-storage-unsupported')) {
    return 'Le stockage du navigateur bloque la connexion Google (autorisez les cookies tiers ou quittez la navigation privée).';
  }
  if (
    code.includes('operation-not-supported-in-this-environment') ||
    /disallowed_useragent/i.test(rawMessage)
  ) {
    return 'Ce navigateur intégré (WhatsApp, Facebook…) bloque la connexion Google. Ouvrez l’application dans Chrome ou Safari puis réessayez.';
  }
  if (
    code.includes('network-request-failed') ||
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    lowerMessage.includes('the client is offline') ||
    lowerMessage.includes('unavailable') ||
    lowerMessage.includes('deadline-exceeded') ||
    lowerMessage.includes('network')
  ) {
    return 'Connexion internet instable ou serveur Cloud momentanément indisponible. Vérifiez votre réseau puis réessayez.';
  }
  if (code.includes('unauthorized-domain')) {
    const host =
      typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '';
    return host
      ? `Domaine « ${host} » non autorisé dans Firebase Auth. Ajoutez ce domaine dans Firebase Console → Authentication → Paramètres → Domaines autorisés.`
      : 'Domaine non autorisé dans Firebase Auth pour cette URL.';
  }
  if (
    code.includes('app-not-authorized') ||
    code.includes('invalid-api-key') ||
    code.includes('invalid-oauth-client-id') ||
    code.includes('unauthorized-continue-uri') ||
    code.includes('invalid-continue-uri') ||
    lowerMessage.includes('redirect_uri_mismatch')
  ) {
    return 'Erreur de configuration OAuth Firebase : vérifiez le domaine autorisé et l’URI de redirection https://strong-gearbox-c3bk6.firebaseapp.com/__/auth/handler dans Google Cloud / Firebase Console.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'La connexion Google n’est pas encore activée dans Firebase Console → Authentication → Méthode de connexion.';
  }
  if (code.includes('invalid-credential')) {
    return 'Les informations d’authentification Google sont invalides ou expirées. Recommencez la connexion avec votre compte Google.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'Un compte existe déjà avec cette adresse e-mail via une autre méthode de connexion. Utilisez le même mode de connexion que lors de votre inscription.';
  }
  if (code.includes('user-disabled')) {
    return 'Ce compte Google est désactivé dans Firebase Authentication.';
  }
  if (code.includes('resource-exhausted') || lowerMessage.includes('quota')) {
    return 'Le service Cloud est temporairement saturé. Patientez une minute puis réessayez.';
  }
  if (isTargetIdAlreadyExistsError(error)) {
    return 'Synchronisation Cloud interrompue temporairement. Reconnexion automatique en cours… Si le problème persiste, rechargez la page.';
  }
  if (code.includes('already-exists') || lowerMessage.includes('already exists')) {
    return 'Un enregistrement identique existe déjà dans le Cloud. Rechargez la page puis réessayez.';
  }
  if (
    code.includes('permission-denied') ||
    rawMessage.includes('Missing or insufficient permissions') ||
    lowerMessage.includes('permission-denied')
  ) {
    return 'Permissions Firestore insuffisantes pour accéder à votre boutique Cloud. Vérifiez que votre adresse Google est bien vérifiée, déconnectez-vous puis reconnectez-vous.';
  }
  return rawMessage || 'Impossible de finaliser la connexion Google.';
}

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 72);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function clampInt(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function sanitizePaymentLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, 32);
}

function asPaymentMethod(value: unknown): PaymentMethodBF {
  const cleaned = sanitizePaymentLabel(value);
  if (cleaned.length >= 2) {
    return cleaned;
  }
  return 'Espèces';
}

function asPaymentsList(value: unknown): PaymentMethodBF[] {
  if (!Array.isArray(value)) return ['Espèces', 'Orange Money'];
  const seen = new Set<string>();
  const out: PaymentMethodBF[] = [];
  for (const item of value) {
    const cleaned = sanitizePaymentLabel(item);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 6) break;
  }
  return out.length > 0 ? out : ['Espèces', 'Orange Money'];
}

function mapDocToBoutique(data: DocumentData): {
  boutique: BoutiqueProfile;
  subscription: SubscriptionRecord;
  merchantRecord: AdminMerchantRecord;
} {
  const boutiqueId = asString(data.boutiqueId, 'btk-cloud');
  const logoRaw = asString(data.logoPreset, 'gold-loom');
  const logoPreset: BoutiqueProfile['logoPreset'] =
    logoRaw === 'emerald-crown' ||
    logoRaw === 'electric-arch' ||
    logoRaw === 'midnight-seal'
      ? logoRaw
      : 'gold-loom';
  const planIdRaw = asString(data.planId, 'standard');
  const planId: PlanId = isValidPlanIdSlug(planIdRaw) ? planIdRaw : 'standard';
  const statusRaw = asString(data.subscriptionStatus, 'Actif');
  const rawStatus: SubscriptionStatus =
    statusRaw === 'En attente de paiement' ||
    statusRaw === 'Expiré' ||
    statusRaw === 'Suspendu' ||
    statusRaw === 'Annulé'
      ? statusRaw
      : 'Actif';

  const createdAtRaw = data.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
  const createdAtMs =
    typeof createdAtRaw?.toMillis === 'function'
      ? createdAtRaw.toMillis()
      : typeof createdAtRaw?.seconds === 'number'
        ? createdAtRaw.seconds * 1000
        : null;

  const rawStartDate = asString(data.subscriptionStartDate, '');
  const rawExpirationDate = asString(data.subscriptionExpirationDate, '');

  // Pour les anciens essais gratuits enregistrés sans heure (YYYY-MM-DD),
  // on s'appuie sur le timestamp serveur createdAt pour appliquer exactement 48h.
  let startDate = rawStartDate;
  let expirationDate = rawExpirationDate;
  if (planId === 'decouverte') {
    if (!hasTimeComponent(rawStartDate) && createdAtMs !== null && Number.isFinite(createdAtMs)) {
      startDate = toSubscriptionIsoUtc(createdAtMs);
      expirationDate = toSubscriptionIsoUtc(createdAtMs + FREE_TRIAL_MAX_MS);
    } else if (rawStartDate) {
      expirationDate = clampTrialExpirationDate(rawStartDate, rawExpirationDate);
    }
  }

  const periodExpired =
    rawStatus === 'Actif' &&
    isSubscriptionPeriodExpired({
      planId,
      startDate,
      expirationDate,
      createdAtMs,
    });
  const status: SubscriptionStatus = periodExpired ? 'Expiré' : rawStatus;

  const ownerUidRaw = asString(data.ownerUid, '').trim();
  const boutique: BoutiqueProfile = {
    id: boutiqueId,
    ...(ownerUidRaw ? { ownerUid: ownerUidRaw } : {}),
    subdomainSlug: asString(data.subdomainSlug, slugifyBoutique(asString(data.name, 'boutique'))),
    name: asString(data.name, 'Boutique'),
    logoPreset,
    ownerName: asString(data.ownerName, 'Propriétaire'),
    phone: asString(data.phone, '+226 00 00 00 00'),
    city: asString(data.city, 'Ouahigouya'),
    address: asString(data.address, ''),
    openingHours: asString(data.openingHours, '08h00 - 20h00'),
    category: asString(data.category, 'Commerce général'),
    acceptedPayments: asPaymentsList(data.acceptedPayments),
    currency: asString(data.currency, 'F CFA'),
  };

  const subscription: SubscriptionRecord = {
    planId,
    status,
    startDate,
    expirationDate,
    autoRenew: asBool(data.autoRenew, false),
  };

  const merchantIdRaw = asString(data.merchantId, '').trim();
  const accessStatusRaw = asString(data.accessStatus, '').trim() as MerchantAccessStatus | '';
  const merchantRecord: AdminMerchantRecord = {
    id: boutiqueId,
    boutiqueId,
    ...(merchantIdRaw ? { merchantId: merchantIdRaw } : {}),
    ...(accessStatusRaw ? { accessStatus: accessStatusRaw } : {}),
    ...(ownerUidRaw ? { ownerUid: ownerUidRaw } : {}),
    ...(asString(data.ownerEmail, '').trim() ? { ownerEmail: asString(data.ownerEmail, '').trim() } : {}),
    subdomainSlug: boutique.subdomainSlug,
    boutiqueName: boutique.name,
    ownerName: boutique.ownerName,
    phone: boutique.phone,
    city: boutique.city,
    address: boutique.address,
    openingHours: boutique.openingHours,
    category: boutique.category,
    acceptedPayments: boutique.acceptedPayments,
    currency: boutique.currency,
    planId,
    status,
    subscriptionStartDate: subscription.startDate,
    expirationDate: subscription.expirationDate,
    autoRenew: subscription.autoRenew,
    monthlyRevenueFCFA: clampInt(data.monthlyRevenueFCFA),
    productsCount: clampInt(data.productsCount),
    salesCount: clampInt(data.salesCount),
  };

  return { boutique, subscription, merchantRecord };
}

function mapDocToProduct(data: DocumentData): BoutikaProduct {
  const prod: BoutikaProduct = {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    name: asString(data.name),
    description: asString(data.description),
    imageUrl: asString(data.imageUrl, IMG_PAGNE_WAX),
    category: asString(data.category),
    costPrice: clampInt(data.costPrice),
    sellingPrice: clampInt(data.sellingPrice),
    quantity: clampInt(data.quantity),
    alertThreshold: clampInt(data.alertThreshold),
    createdAt: asString(data.createdAtStr),
  };
  if (typeof data.wholesalePrice === 'number' && Number.isFinite(data.wholesalePrice) && data.wholesalePrice > 0) {
    prod.wholesalePrice = clampInt(data.wholesalePrice);
  }
  if (typeof data.wholesaleMinQty === 'number' && Number.isFinite(data.wholesaleMinQty) && data.wholesaleMinQty > 0) {
    prod.wholesaleMinQty = clampInt(data.wholesaleMinQty);
  }
  return prod;
}

function mapDocToMovement(data: DocumentData): StockMovement {
  const typeRaw = asString(data.type, 'Entrée');
  const type: StockMovement['type'] =
    typeRaw === 'Sortie' || typeRaw === 'Vente' || typeRaw === 'Annulation' ? typeRaw : 'Entrée';
  const rawDelta = typeof data.quantityDelta === 'number' ? data.quantityDelta : Number(data.quantityDelta);
  const quantityDelta = Number.isFinite(rawDelta) ? Math.round(rawDelta) : 0;
  return {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    productId: asString(data.productId),
    productName: asString(data.productName),
    type,
    quantityDelta,
    reason: asString(data.reason),
    createdAt: asString(data.createdAtStr),
  };
}

function mapDocToSale(data: DocumentData): BoutikaSale {
  const status: BoutikaSale['status'] =
    asString(data.status) === 'Annulée' ? 'Annulée' : 'Validée';
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: SaleLineItem[] = rawItems.map((it) => {
    const row = typeof it === 'object' && it !== null ? (it as Record<string, unknown>) : {};
    const qty = Math.max(1, clampInt(row.quantity));
    const unitPrice = clampInt(row.unitPrice);
    const line: SaleLineItem = {
      productId: asString(row.productId),
      productName: asString(row.productName),
      quantity: qty,
      unitPrice,
      lineTotal: clampInt(row.lineTotal) || qty * unitPrice,
    };
    if (typeof row.unitCost === 'number' && Number.isFinite(row.unitCost)) {
      line.unitCost = clampInt(row.unitCost);
    }
    if (row.priceTier === 'detail' || row.priceTier === 'gros') {
      line.priceTier = row.priceTier;
    }
    return line;
  });
  const sale: BoutikaSale = {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    items,
    subtotal: clampInt(data.subtotal),
    discount: clampInt(data.discount),
    total: clampInt(data.total),
    paymentMethod: asPaymentMethod(data.paymentMethod),
    clientName: asString(data.clientName, 'Client comptoir'),
    status,
    createdAt: asString(data.createdAtStr),
  };
  if (typeof data.paidAmount === 'number' && Number.isFinite(data.paidAmount)) {
    sale.paidAmount = clampInt(data.paidAmount);
  }
  if (typeof data.creditRemaining === 'number' && Number.isFinite(data.creditRemaining)) {
    sale.creditRemaining = clampInt(data.creditRemaining);
  }
  if (typeof data.cancelReason === 'string' && data.cancelReason.trim()) {
    sale.cancelReason = data.cancelReason;
  }
  return sale;
}

function mapDocToOrder(data: DocumentData): BoutikaOrder {
  const statusRaw = asString(data.status, 'En attente');
  const status: BoutikaOrder['status'] =
    statusRaw === 'En préparation' || statusRaw === 'Livrée' || statusRaw === 'Annulée'
      ? statusRaw
      : 'En attente';
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: SaleLineItem[] = rawItems.map((it) => {
    const row = typeof it === 'object' && it !== null ? (it as Record<string, unknown>) : {};
    const qty = Math.max(1, clampInt(row.quantity));
    const unitPrice = clampInt(row.unitPrice);
    return {
      productId: asString(row.productId),
      productName: asString(row.productName),
      quantity: qty,
      unitPrice,
      lineTotal: clampInt(row.lineTotal) || qty * unitPrice,
    };
  });
  return {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    clientName: asString(data.clientName),
    clientPhone: asString(data.clientPhone),
    items,
    total: clampInt(data.total),
    paymentMethod: asPaymentMethod(data.paymentMethod),
    status,
    createdAt: asString(data.createdAtStr),
  };
}

function mapDocToClient(data: DocumentData): BoutikaClient {
  return {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    name: asString(data.name),
    phone: asString(data.phone),
    city: asString(data.city),
    totalSpent: clampInt(data.totalSpent),
    ordersCount: clampInt(data.ordersCount),
    creditBalance: clampInt(data.creditBalance),
    lastVisit: asString(data.lastVisit),
  };
}

function mapDocToExpense(data: DocumentData): BoutikaExpense {
  return {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    label: asString(data.label),
    category: asString(data.category),
    amount: clampInt(data.amount),
    date: asString(data.date),
  };
}

function mapDocToMemory(data: DocumentData): BoutiqueMemoryEntry {
  const catRaw = asString(data.category, 'preferences');
  const category: BoutiqueMemoryEntry['category'] =
    catRaw === 'conversational' || catRaw === 'documentary' ? catRaw : 'preferences';
  const confidence: BoutiqueMemoryEntry['confidence'] =
    asString(data.confidence) === 'Document importé'
      ? 'Document importé'
      : 'Confirmé par le commerçant';
  const out: BoutiqueMemoryEntry = {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    category,
    title: asString(data.title),
    content: asString(data.content),
    sourceLabel: asString(data.sourceLabel),
    confidence,
    createdAt: asString(data.createdAtStr),
    updatedAt: asString(data.updatedAtStr),
    archived: asBool(data.archived, false),
  };
  if (typeof data.documentMeta === 'object' && data.documentMeta !== null) {
    const dm = data.documentMeta as Record<string, unknown>;
    const fileTypeRaw = asString(dm.fileType, 'Note fournisseur');
    const fileType: NonNullable<BoutiqueMemoryEntry['documentMeta']>['fileType'] =
      fileTypeRaw === 'PDF' || fileTypeRaw === 'Catalogue' || fileTypeRaw === 'Liste de prix'
        ? fileTypeRaw
        : 'Note fournisseur';
    out.documentMeta = {
      fileName: asString(dm.fileName),
      fileType,
      sizeLabel: asString(dm.sizeLabel),
      indexedChunks: clampInt(dm.indexedChunks),
    };
  }
  return out;
}

function mapDocToSubPayment(data: DocumentData): SubscriptionPayment {
  const providerRaw = asString(data.provider, 'Orange Money');
  const provider: SubscriptionPayment['provider'] =
    providerRaw === 'Moov Money' || providerRaw === 'Agrégateur UEMOA'
      ? providerRaw
      : 'Orange Money';
  const statusRaw = asString(data.status, 'En attente');
  const status: SubscriptionPayment['status'] =
    statusRaw === 'Échoué' || statusRaw === 'Confirmé' || statusRaw === 'Confirmé (Démo)'
      ? statusRaw
      : 'En attente';
  return {
    id: asString(data.id),
    date: asString(data.date),
    planName: asString(data.planName),
    amountFCFA: clampInt(data.amountFCFA),
    provider,
    reference: asString(data.reference),
    status,
  };
}

export interface MerchantCloudState {
  loading: boolean;
  error?: string | null;
  boutique: BoutiqueProfile | null;
  subscription: SubscriptionRecord | null;
  subscriptionPayments: SubscriptionPayment[];
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  memories: BoutiqueMemoryEntry[];
}

function extractCreatedAtMillis(data: DocumentData): number {
  const raw = data?.createdAt;
  if (raw && typeof raw === 'object') {
    if ('toMillis' in raw && typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
      return Number((raw as { toMillis: () => number }).toMillis()) || Number.MAX_SAFE_INTEGER;
    }
    if ('seconds' in raw && typeof (raw as { seconds?: unknown }).seconds === 'number') {
      return (raw as { seconds: number }).seconds * 1000;
    }
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  return Number.MAX_SAFE_INTEGER;
}

export function pickPrimaryBoutiqueDoc<T extends { data: () => DocumentData }>(
  docs: readonly T[],
): T | null {
  if (docs.length === 0) return null;
  if (docs.length === 1) return docs[0];
  const scored = [...docs].sort((a, b) => {
    const da = a.data() || {};
    const dbData = b.data() || {};
    const activityA =
      (typeof da.salesCount === 'number' ? da.salesCount : 0) +
      (typeof da.productsCount === 'number' ? da.productsCount : 0);
    const activityB =
      (typeof dbData.salesCount === 'number' ? dbData.salesCount : 0) +
      (typeof dbData.productsCount === 'number' ? dbData.productsCount : 0);
    if (activityB !== activityA) return activityB - activityA;

    const activeA = da.subscriptionStatus === 'Actif' ? 1 : 0;
    const activeB = dbData.subscriptionStatus === 'Actif' ? 1 : 0;
    if (activeB !== activeA) return activeB - activeA;

    return extractCreatedAtMillis(da) - extractCreatedAtMillis(dbData);
  });
  return scored[0] ?? null;
}

function isTargetIdAlreadyExistsError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase();
  return msg.includes('target id already exists');
}

function isTransientFirestoreNetworkError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    msg.includes('the client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network') ||
    msg.includes('failed to get document because the client is offline')
  );
}

async function withOperationTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error('deadline-exceeded'), { code: 'deadline-exceeded' })),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function findExistingMerchantBoutiqueId(ownerUid: string): Promise<string | null> {
  const cleanUid = ownerUid.trim();
  if (!cleanUid) return null;
  const q = query(collection(db, 'boutiques'), where('ownerUid', '==', cleanUid));
  const retryDelays = [0, 900];
  for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
    if (retryDelays[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
    }
    try {
      const serverSnap = await withOperationTimeout(getDocsFromServer(q), 6000);
      const primary = pickPrimaryBoutiqueDoc(serverSnap.docs);
      if (!primary) return null;
      const data = primary.data();
      return asString(data.boutiqueId, primary.id) || null;
    } catch (err) {
      if (!isTransientFirestoreNetworkError(err) || attempt === retryDelays.length - 1) {
        break;
      }
    }
  }
  try {
    const snap = await withOperationTimeout(getDocs(q), 4000);
    const primary = pickPrimaryBoutiqueDoc(snap.docs);
    if (!primary) return null;
    const data = primary.data();
    return asString(data.boutiqueId, primary.id) || null;
  } catch {
    return null;
  }
}

export interface AdminCloudState {
  loading: boolean;
  error?: string | null;
  merchants: AdminMerchantRecord[];
  platformPayments: PlatformPaymentRecord[];
  unsupportedQuestions: UnsupportedQuestionEntry[];
  plans: SubscriptionPlan[] | null;
  platformSettings: AiPlatformSettings | null;
}

export function subscribeMerchantCloudData(
  ownerUid: string,
  onUpdate: (state: MerchantCloudState) => void,
): Unsubscribe {
  const current: MerchantCloudState = {
    loading: true,
    error: null,
    boutique: null,
    subscription: null,
    subscriptionPayments: [],
    products: [],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    memories: [],
  };
  const RECOVERY_DELAYS_MS = [800, 1800, 3200];
  let subUnsubs: Unsubscribe[] = [];
  let unsubBoutique: Unsubscribe | null = null;
  let activeBoutiqueId: string | null = null;
  let cancelled = false;
  let serverConfirmed = false;
  let serverProbeStarted = false;
  let recoveryScheduled = false;
  let recoveryAttempts = 0;
  let recoveryTimer: ReturnType<typeof setTimeout> | null = null;

  const emit = () => {
    if (!cancelled) {
      onUpdate({ ...current });
    }
  };

  const safeUnsub = (u: Unsubscribe | null) => {
    if (!u) return;
    try {
      u();
    } catch {
      // Ignore une erreur lors de la libération d'un écouteur déjà interrompu par le SDK
    }
  };

  const clearSubListeners = () => {
    const toClose = subUnsubs;
    subUnsubs = [];
    for (const u of toClose) {
      safeUnsub(u);
    }
  };

  const clearBoutiqueListener = () => {
    const toClose = unsubBoutique;
    unsubBoutique = null;
    safeUnsub(toClose);
  };

  const clearRecoveryTimer = () => {
    if (recoveryTimer !== null) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
  };

  let startBoutiqueListener: () => void = () => {};

  const scheduleStreamRecovery = (err: unknown) => {
    if (cancelled || recoveryScheduled) return;
    recoveryScheduled = true;
    clearBoutiqueListener();
    clearSubListeners();
    activeBoutiqueId = null;
    clearRecoveryTimer();

    if (recoveryAttempts >= RECOVERY_DELAYS_MS.length) {
      current.loading = false;
      current.error =
        'La synchronisation Cloud a été interrompue par une collision interne de session. Rechargez la page pour relancer la synchronisation.';
      emit();
      return;
    }

    const delayMs = RECOVERY_DELAYS_MS[recoveryAttempts];
    recoveryAttempts += 1;
    console.warn(
      `[boutikaCloud] Collision Target ID détectée (${err instanceof Error ? err.message : String(err)}), réattachement ${recoveryAttempts}/${RECOVERY_DELAYS_MS.length} dans ${delayMs}ms.`,
    );
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      if (cancelled) return;
      recoveryScheduled = false;
      startBoutiqueListener();
    }, delayMs);
  };

  const attachBoutiqueDoc = (docData: DocumentData) => {
    const mapped = mapDocToBoutique(docData);
    current.boutique = mapped.boutique;
    current.subscription = mapped.subscription;
    current.error = null;
    current.loading = false;

    if (activeBoutiqueId !== mapped.boutique.id) {
      clearSubListeners();
      activeBoutiqueId = mapped.boutique.id;
      const bId = mapped.boutique.id;

      const reportSubError = (err: unknown, path: string) => {
        if (isTargetIdAlreadyExistsError(err)) {
          scheduleStreamRecovery(err);
          return;
        }
        try {
          handleFirestoreError(err, OperationType.LIST, path);
        } catch {
          // Déjà journalisé de manière structurée ; évite une exception non gérée qui couperait la synchro multi-appareils
        }
      };

      subUnsubs.push(
        onSnapshot(
          query(collection(db, `boutiques/${bId}/products`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.products = s.docs.map((d) => mapDocToProduct(d.data()));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/products`),
        ),
        onSnapshot(
          query(collection(db, `boutiques/${bId}/movements`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.movements = s.docs
              .map((d) => mapDocToMovement(d.data()))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/movements`),
        ),
        onSnapshot(
          query(collection(db, `boutiques/${bId}/sales`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.sales = s.docs
              .map((d) => mapDocToSale(d.data()))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/sales`),
        ),
        onSnapshot(
          query(collection(db, `boutiques/${bId}/orders`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.orders = s.docs
              .map((d) => mapDocToOrder(d.data()))
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/orders`),
        ),
        onSnapshot(
          query(collection(db, `boutiques/${bId}/clients`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.clients = s.docs.map((d) => mapDocToClient(d.data()));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/clients`),
        ),
        onSnapshot(
          query(collection(db, `boutiques/${bId}/expenses`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.expenses = s.docs
              .map((d) => mapDocToExpense(d.data()))
              .sort((a, b) => b.date.localeCompare(a.date));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/expenses`),
        ),
        onSnapshot(
          query(collection(db, `boutiques/${bId}/memories`), where('ownerUid', '==', ownerUid)),
          (s) => {
            current.memories = s.docs.map((d) => mapDocToMemory(d.data()));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/memories`),
        ),
        onSnapshot(
          query(
            collection(db, `boutiques/${bId}/subscriptionPayments`),
            where('ownerUid', '==', ownerUid),
          ),
          (s) => {
            current.subscriptionPayments = s.docs
              .map((d) => mapDocToSubPayment(d.data()))
              .sort((a, b) => b.date.localeCompare(a.date));
            emit();
          },
          (err) => reportSubError(err, `boutiques/${bId}/subscriptionPayments`),
        ),
      );
    }

    emit();
  };

  const applyEmptyConfirmed = () => {
    clearSubListeners();
    activeBoutiqueId = null;
    current.loading = false;
    current.error = null;
    current.boutique = null;
    current.subscription = null;
    current.products = [];
    current.movements = [];
    current.sales = [];
    current.orders = [];
    current.clients = [];
    current.expenses = [];
    current.memories = [];
    current.subscriptionPayments = [];
    emit();
  };

  const qBoutique = query(
    collection(db, 'boutiques'),
    where('ownerUid', '==', ownerUid),
  );

  const runServerBoutiqueProbe = () => {
    if (serverProbeStarted || cancelled) return;
    serverProbeStarted = true;
    void (async () => {
      const retryDelays = [0, 1200, 2500];
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
        if (cancelled || serverConfirmed) return;
        if (retryDelays[attempt] > 0) {
          await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
          if (cancelled || serverConfirmed) return;
        }
        try {
          const serverSnap = await getDocsFromServer(qBoutique);
          if (cancelled) return;
          serverConfirmed = true;
          recoveryAttempts = 0;
          const primary = pickPrimaryBoutiqueDoc(serverSnap.docs);
          if (!primary) {
            applyEmptyConfirmed();
            return;
          }
          attachBoutiqueDoc(primary.data());
          return;
        } catch (err) {
          lastErr = err;
          if (!isTransientFirestoreNetworkError(err)) {
            break;
          }
        }
      }
      if (cancelled || serverConfirmed) return;
      serverProbeStarted = false;
      const isOffline =
        isTransientFirestoreNetworkError(lastErr) ||
        (typeof navigator !== 'undefined' && !navigator.onLine);
      current.loading = false;
      current.error = isOffline
        ? 'Impossible de joindre le Cloud pour retrouver votre boutique. Vérifiez votre connexion internet puis appuyez sur « Réessayer ».'
        : formatAuthErrorFr(lastErr);
      emit();
    })();
  };

  const handleOnlineRecovery = () => {
    if (cancelled || serverConfirmed) return;
    current.loading = true;
    current.error = null;
    emit();
    runServerBoutiqueProbe();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnlineRecovery);
  }

  startBoutiqueListener = () => {
    if (cancelled) return;
    clearBoutiqueListener();
    unsubBoutique = onSnapshot(
      qBoutique,
      (snap) => {
        if (cancelled) return;
        if (!snap.metadata.fromCache) {
          serverConfirmed = true;
          recoveryAttempts = 0;
        }

        if (snap.empty) {
          // Sur un nouveau téléphone, le premier snapshot vient du cache local vide :
          // attendre la réponse réelle du serveur avant d'afficher "Aucune boutique".
          if (snap.metadata.fromCache && !serverConfirmed) {
            current.loading = true;
            current.error = null;
            emit();
            runServerBoutiqueProbe();
            return;
          }
          applyEmptyConfirmed();
          return;
        }

        const primary = pickPrimaryBoutiqueDoc(snap.docs);
        if (!primary) {
          applyEmptyConfirmed();
          return;
        }
        attachBoutiqueDoc(primary.data());
      },
      (err) => {
        if (isTargetIdAlreadyExistsError(err)) {
          scheduleStreamRecovery(err);
          return;
        }
        try {
          handleFirestoreError(err, OperationType.LIST, 'boutiques');
        } catch {
          // Journalisé de manière structurée par handleFirestoreError ; on évite un blocage silencieux
        }
        current.loading = false;
        current.error = formatAuthErrorFr(err);
        emit();
      },
    );
  };

  startBoutiqueListener();

  return () => {
    cancelled = true;
    clearRecoveryTimer();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnlineRecovery);
    }
    clearBoutiqueListener();
    clearSubListeners();
  };
}

export function subscribeAdminCloudData(onUpdate: (state: AdminCloudState) => void): Unsubscribe {
  const current: AdminCloudState = {
    loading: true,
    error: null,
    merchants: [],
    platformPayments: [],
    unsupportedQuestions: [],
    plans: null,
    platformSettings: null,
  };
  const RECOVERY_DELAYS_MS = [800, 1800, 3200];
  const errorsBySource: Record<string, string> = {};
  let activeUnsubs: Unsubscribe[] = [];
  let cancelled = false;
  let recoveryScheduled = false;
  let recoveryAttempts = 0;
  let recoveryTimer: ReturnType<typeof setTimeout> | null = null;

  const emit = () => {
    if (cancelled) return;
    const messages = Object.values(errorsBySource);
    current.error = messages.length > 0 ? messages.join(' · ') : null;
    onUpdate({ ...current });
  };

  const clearAdminListeners = () => {
    const toClose = activeUnsubs;
    activeUnsubs = [];
    for (const u of toClose) {
      try {
        u();
      } catch {
        // Ignore une erreur lors de la libération d'un écouteur déjà interrompu par le SDK
      }
    }
  };

  const clearRecoveryTimer = () => {
    if (recoveryTimer !== null) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
  };

  const clearListenerError = (sourceKey: string) => {
    if (sourceKey in errorsBySource) {
      delete errorsBySource[sourceKey];
    }
  };

  let startAdminListeners: () => void = () => {};

  const scheduleAdminRecovery = (err: unknown) => {
    if (cancelled || recoveryScheduled) return;
    recoveryScheduled = true;
    clearAdminListeners();
    clearRecoveryTimer();

    if (recoveryAttempts >= RECOVERY_DELAYS_MS.length) {
      errorsBySource.stream =
        'La synchronisation Cloud a été interrompue par une collision interne de session. Rechargez la page pour relancer la synchronisation.';
      current.loading = false;
      emit();
      return;
    }

    const delayMs = RECOVERY_DELAYS_MS[recoveryAttempts];
    recoveryAttempts += 1;
    console.warn(
      `[boutikaCloud] Collision Target ID admin détectée (${err instanceof Error ? err.message : String(err)}), réattachement ${recoveryAttempts}/${RECOVERY_DELAYS_MS.length} dans ${delayMs}ms.`,
    );
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      if (cancelled) return;
      recoveryScheduled = false;
      startAdminListeners();
    }, delayMs);
  };

  const reportListenerError = (
    sourceKey: string,
    label: string,
    err: unknown,
    operationType: OperationType,
    path: string,
  ) => {
    if (isTargetIdAlreadyExistsError(err)) {
      scheduleAdminRecovery(err);
      return;
    }
    try {
      handleFirestoreError(err, operationType, path);
    } catch {
      // Journalisé de manière structurée sans exception non interceptée dans onSnapshot
    }
    errorsBySource[sourceKey] = `${label} : ${formatAuthErrorFr(err)}`;
    current.loading = false;
    emit();
  };

  startAdminListeners = () => {
    if (cancelled) return;
    clearAdminListeners();
    delete errorsBySource.stream;

    activeUnsubs = [
      onSnapshot(
        query(collection(db, 'boutiques'), orderBy('updatedAt', 'desc')),
        (snap) => {
          if (cancelled) return;
          if (!snap.metadata.fromCache) {
            recoveryAttempts = 0;
          }
          clearListenerError('boutiques');
          current.merchants = snap.docs.map((d) => mapDocToBoutique(d.data()).merchantRecord);
          current.loading = false;
          emit();
        },
        (err) => reportListenerError('boutiques', 'Boutiques', err, OperationType.LIST, 'boutiques'),
      ),
      onSnapshot(
        query(collection(db, 'adminPayments'), orderBy('createdAt', 'desc')),
        (snap) => {
          if (cancelled) return;
          clearListenerError('adminPayments');
          current.platformPayments = snap.docs.map((d) => {
            const data = d.data();
            const providerRaw = asString(data.provider, 'Orange Money');
            const provider: PlatformPaymentRecord['provider'] =
              providerRaw === 'Moov Money' || providerRaw === 'Agrégateur UEMOA'
                ? providerRaw
                : 'Orange Money';
            const statusRaw = asString(data.status, 'En attente');
            const status: PlatformPaymentRecord['status'] =
              statusRaw === 'Suspendu' ||
              statusRaw === 'Confirmé (Démo)' ||
              statusRaw === 'Confirmé' ||
              statusRaw === 'Refusé'
                ? statusRaw
                : 'En attente';
            const planIdRaw = asString(data.planId);
            const planId: PlanId | undefined = isValidPlanIdSlug(planIdRaw)
              ? planIdRaw
              : undefined;
            const boutiqueId = asString(data.boutiqueId);
            const paymentId = asString(data.paymentId);
            return {
              id: asString(data.id, d.id),
              ...(boutiqueId ? { boutiqueId } : {}),
              ...(paymentId ? { paymentId } : {}),
              ...(planId ? { planId } : {}),
              boutiqueName: asString(data.boutiqueName),
              ownerName: asString(data.ownerName),
              planName: asString(data.planName),
              amountFCFA: clampInt(data.amountFCFA),
              provider,
              reference: asString(data.reference),
              date: asString(data.date),
              status,
            };
          });
          emit();
        },
        (err) =>
          reportListenerError('adminPayments', 'Paiements', err, OperationType.LIST, 'adminPayments'),
      ),
      onSnapshot(
        query(collection(db, 'unsupportedQuestions'), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => {
          if (cancelled) return;
          clearListenerError('unsupportedQuestions');
          current.unsupportedQuestions = snap.docs.map((d) => {
            const data = d.data();
            const bName = asString(data.boutiqueName, 'Boutique');
            const label = asString(data.createdAtLabel);
            const samples = Array.isArray(data.closestSamples)
              ? data.closestSamples.filter((s): s is string => typeof s === 'string').slice(0, 3)
              : [];
            return {
              id: asString(data.id),
              text: `[${bName}] ${asString(data.text)}`,
              createdAt: label,
              closestSamples: samples,
            };
          });
          emit();
        },
        (err) =>
          reportListenerError(
            'unsupportedQuestions',
            'Questions non reconnues',
            err,
            OperationType.LIST,
            'unsupportedQuestions',
          ),
      ),
      onSnapshot(
        doc(db, 'platformConfig', 'settings'),
        (snap) => {
          if (cancelled) return;
          clearListenerError('platformConfig');
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data.plans)) {
              current.plans = data.plans as SubscriptionPlan[];
            }
            if (typeof data.platformSettings === 'object' && data.platformSettings !== null) {
              current.platformSettings = data.platformSettings as AiPlatformSettings;
            }
          }
          emit();
        },
        (err) =>
          reportListenerError(
            'platformConfig',
            'Configuration plateforme',
            err,
            OperationType.GET,
            'platformConfig/settings',
          ),
      ),
    ];
  };

  startAdminListeners();

  return () => {
    cancelled = true;
    clearRecoveryTimer();
    clearAdminListeners();
  };
}

export async function createCloudBoutique(params: {
  user: User;
  boutiqueInput: Omit<BoutiqueProfile, 'id' | 'subdomainSlug'>;
  plan: SubscriptionPlan;
  provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  startDate: string;
  expirationDate: string;
  skipDuplicateCheck?: boolean;
}): Promise<string> {
  const { user, boutiqueInput, plan, provider, startDate, expirationDate, skipDuplicateCheck } =
    params;

  // Vérification serveur obligatoire au moment même de l'inscription (y compris après restauration de session).
  await verifyMerchantIdentityWithServer(user);

  // Empêche la création d'un doublon vide si ce compte Google possède déjà une boutique Cloud
  if (!skipDuplicateCheck) {
    const existingBoutiqueId = await findExistingMerchantBoutiqueId(user.uid);
    if (existingBoutiqueId) {
      return existingBoutiqueId;
    }
  }

  const allowedPresets: ReadonlyArray<BoutiqueProfile['logoPreset']> = [
    'emerald-crown',
    'electric-arch',
    'gold-loom',
    'midnight-seal',
  ];
  const safeLogoPreset: BoutiqueProfile['logoPreset'] = allowedPresets.includes(
    boutiqueInput.logoPreset,
  )
    ? boutiqueInput.logoPreset
    : 'gold-loom';

  const safeProvider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA' =
    provider === 'Moov Money' || provider === 'Agrégateur UEMOA' ? provider : 'Orange Money';

  const safePlanId: PlanId = isValidPlanIdSlug(plan.id) ? plan.id : 'decouverte';
  const safePlanName = (plan.name?.trim() || 'Essai Gratuit (2 jours)').slice(0, 80);

  const cleanName = (boutiqueInput.name.trim() || 'Ma Boutique').slice(0, 120);
  const cleanOwner = (boutiqueInput.ownerName.trim() || user.displayName || 'Propriétaire').slice(
    0,
    120,
  );
  const rawPhone = boutiqueInput.phone.trim();
  const cleanPhone = (rawPhone.length >= 4 ? rawPhone : '+226 00 00 00 00').slice(0, 32);
  const cleanCity = (boutiqueInput.city.trim() || 'Ouagadougou').slice(0, 80);
  const cleanCategory = (boutiqueInput.category.trim() || 'Commerce général').slice(0, 80);
  const rawEmail = (user.email || '').trim();
  const cleanOwnerEmail = (rawEmail.length >= 3 ? rawEmail : 'contact@boutika.ai').slice(0, 160);
  const slug = (slugifyBoutique(cleanName) || 'ma-boutique').slice(0, 80);
  const uidPrefix = user.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'merchant';
  const uniqueNonce = `${Date.now().toString(36)}-${uidPrefix.slice(0, 5)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
  const boutiqueId = sanitizeId(`btk-${uidPrefix}-${slug}`, `btk-${uidPrefix}`);
  const payRefPrefix =
    safeProvider === 'Orange Money' ? 'OM' : safeProvider === 'Moov Money' ? 'MM' : 'AG';
  const ref = `${payRefPrefix}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const paymentId = sanitizeId(`PAY-${uniqueNonce}`, `PAY-${Date.now()}`);
  const txId = sanitizeId(`TX-${uniqueNonce}`, `TX-${Date.now()}`);

  // Conformité Phase D / firestore.rules : aucun nouvel inscrit ne s'auto-active.
  // Tout essai 48 h démarre uniquement après autorisation explicite de l'administrateur.
  const merchantId = generateMerchantId();
  const trialId = generateTrialId(merchantId);
  const accessStatus: MerchantAccessStatus =
    safePlanId === 'decouverte' ? 'ESSAI_EN_ATTENTE' : 'INSCRIPTION_EN_ATTENTE';
  const resolvedStatus: SubscriptionStatus = 'En attente de paiement';
  const resolvedStart = hasTimeComponent(startDate) ? startDate : toSubscriptionIsoUtc();
  const resolvedRawExp = hasTimeComponent(expirationDate)
    ? expirationDate
    : addExactDurationIso(resolvedStart, plan.durationDays || (safePlanId === 'decouverte' ? 2 : 30));
  const resolvedExp =
    safePlanId === 'decouverte'
      ? clampTrialExpirationDate(resolvedStart, resolvedRawExp)
      : resolvedRawExp;

  const phoneCheck = validateBfMobileMoneyNumber(cleanPhone);
  const digitsOnly = cleanPhone.replace(/\D/g, '').slice(0, 15);
  const phoneE164 = phoneCheck.ok
    ? phoneCheck.e164
    : `+${digitsOnly.length >= 7 ? digitsOnly : '22600000000'}`;
  const phoneDisplay = phoneCheck.ok
    ? phoneCheck.display
    : cleanPhone.length >= 8
      ? cleanPhone
      : '+226 00 00 00 00';

  const rawPayments = Array.isArray(boutiqueInput.acceptedPayments)
    ? boutiqueInput.acceptedPayments.map((m) => asPaymentMethod(m))
    : [];
  const dedupedPayments = Array.from(new Set(rawPayments)).slice(0, 6);
  const safeAcceptedPayments: PaymentMethodBF[] =
    dedupedPayments.length > 0 ? dedupedPayments : ['Espèces'];
  const paymentDateStr = resolvedStart.slice(0, 10);
  const safeCurrency = (boutiqueInput.currency?.trim() || 'F CFA').slice(0, 24);

  const boutiquePayload = {
    boutiqueId,
    ownerUid: user.uid,
    ownerEmail: cleanOwnerEmail,
    merchantId,
    accessStatus,
    subdomainSlug: slug,
    name: cleanName,
    logoPreset: safeLogoPreset,
    ownerName: cleanOwner,
    phone: cleanPhone,
    city: cleanCity,
    address: (boutiqueInput.address || '').trim().slice(0, 200),
    openingHours: (boutiqueInput.openingHours || '').trim().slice(0, 80),
    category: cleanCategory,
    acceptedPayments: safeAcceptedPayments,
    currency: safeCurrency,
    planId: safePlanId,
    subscriptionStatus: resolvedStatus,
    subscriptionStartDate: resolvedStart.slice(0, 32),
    subscriptionExpirationDate: resolvedExp.slice(0, 32),
    autoRenew: false,
    monthlyRevenueFCFA: 0,
    productsCount: 0,
    salesCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const merchantProfilePayload = {
    merchantId,
    ownerUid: user.uid,
    phoneE164: phoneE164.slice(0, 20),
    phoneDisplay: phoneDisplay.slice(0, 32),
    ownerName: cleanOwner,
    city: cleanCity,
    primaryBoutiqueId: boutiqueId,
    primaryBoutiqueName: cleanName,
    accessStatus,
    hasUsedFreeTrial: false,
    ...(safePlanId === 'decouverte' ? { trialId } : {}),
    duplicateFlagged: false,
    firstRegisteredAt: resolvedStart.slice(0, 32),
    phoneChangedCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const trialRequestPayload = {
    trialId,
    merchantId,
    boutiqueId,
    ownerUid: user.uid,
    status: 'EN_ATTENTE' as const,
    requestedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const subPaymentPayload = {
    id: paymentId,
    boutiqueId,
    ownerUid: user.uid,
    date: paymentDateStr,
    planId: safePlanId,
    planName: safePlanName,
    amountFCFA: clampInt(plan.priceFCFA),
    provider: safeProvider,
    reference: ref,
    status: 'En attente',
    createdAt: serverTimestamp(),
  };

  const adminPaymentPayload = {
    id: txId,
    boutiqueId,
    paymentId,
    ownerUid: user.uid,
    boutiqueName: cleanName,
    ownerName: cleanOwner,
    planId: safePlanId,
    planName: safePlanName,
    amountFCFA: clampInt(plan.priceFCFA),
    provider: safeProvider,
    reference: ref,
    date: paymentDateStr,
    status: 'En attente',
    createdAt: serverTimestamp(),
  };

  const commitAll = async () => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'boutiques', boutiqueId), boutiquePayload);
    batch.set(doc(db, 'merchants', merchantId), merchantProfilePayload);
    if (safePlanId === 'decouverte') {
      batch.set(doc(db, 'merchantTrials', trialId), trialRequestPayload);
    }
    batch.set(
      doc(db, `boutiques/${boutiqueId}/subscriptionPayments`, paymentId),
      subPaymentPayload,
    );
    batch.set(doc(db, 'adminPayments', txId), adminPaymentPayload);
    await batch.commit();
  };

  const verifyCloudRegistration = async (): Promise<void> => {
    const [boutiqueSnapshot, merchantSnapshot] = await Promise.all([
      getDocFromServer(doc(db, 'boutiques', boutiqueId)),
      getDocFromServer(doc(db, 'merchants', merchantId)),
    ]);
    if (!boutiqueSnapshot.exists() || !merchantSnapshot.exists()) {
      throw new Error('Écriture centrale incomplète : boutique ou profil commerçant introuvable après validation Firestore.');
    }
    const savedBoutique = boutiqueSnapshot.data();
    const savedMerchant = merchantSnapshot.data();
    if (
      savedBoutique.boutiqueId !== boutiqueId ||
      savedBoutique.ownerUid !== user.uid ||
      savedBoutique.ownerEmail?.toLowerCase() !== cleanOwnerEmail.toLowerCase() ||
      savedMerchant.merchantId !== merchantId ||
      savedMerchant.ownerUid !== user.uid ||
      savedMerchant.primaryBoutiqueId !== boutiqueId
    ) {
      throw new Error('Contrôle après écriture refusé : les données enregistrées ne correspondent pas au compte Firebase connecté.');
    }
  };

  try {
    await commitAll();
  } catch (firstErr) {
    // Un seul nouvel essai après rafraîchissement du jeton ; aucune écriture partielle n'est autorisée.
    const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
    const code =
      typeof firstErr === 'object' && firstErr !== null && 'code' in firstErr
        ? String((firstErr as { code?: unknown }).code)
        : '';
    if (
      (code.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) &&
      typeof user.getIdToken === 'function'
    ) {
      try {
        await user.getIdToken(true);
        await new Promise((resolve) => setTimeout(resolve, 400));
        await commitAll();
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.WRITE, `boutiques/${boutiqueId}`);
      }
    } else {
      handleFirestoreError(firstErr, OperationType.WRITE, `boutiques/${boutiqueId}`);
    }
  }

  // Deuxième contrôle indépendant : lecture depuis le serveur Firestore, jamais depuis le cache local.
  await verifyCloudRegistration();
  return boutiqueId;
}

export async function updateCloudBoutiqueProfile(
  boutique: BoutiqueProfile,
  summary?: { monthlyRevenueFCFA: number; productsCount: number; salesCount: number },
): Promise<void> {
  const path = `boutiques/${boutique.id}`;
  try {
    await updateDoc(doc(db, 'boutiques', boutique.id), {
      subdomainSlug: slugifyBoutique(boutique.name),
      name: boutique.name.trim().slice(0, 120),
      logoPreset: boutique.logoPreset,
      ownerName: boutique.ownerName.trim().slice(0, 120),
      phone: boutique.phone.trim().slice(0, 32),
      city: boutique.city.trim().slice(0, 80),
      address: boutique.address.trim().slice(0, 200),
      openingHours: boutique.openingHours.trim().slice(0, 80),
      category: boutique.category.trim().slice(0, 80),
      acceptedPayments: boutique.acceptedPayments.slice(0, 6),
      currency: (boutique.currency || 'F CFA').slice(0, 24),
      ...(summary
        ? {
            monthlyRevenueFCFA: clampInt(summary.monthlyRevenueFCFA),
            productsCount: clampInt(summary.productsCount),
            salesCount: clampInt(summary.salesCount),
          }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleCloudMerchantStatus(
  boutiqueId: string,
  nextStatus: SubscriptionStatus,
): Promise<void> {
  const path = `boutiques/${boutiqueId}`;
  try {
    await updateDoc(doc(db, 'boutiques', boutiqueId), {
      subscriptionStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Transitions an expired active boutique in Firestore to `'Expiré'` (silent on error).
 */
export async function markCloudBoutiqueExpired(boutiqueId: string): Promise<void> {
  if (!boutiqueId) return;
  try {
    await updateDoc(doc(db, 'boutiques', boutiqueId), {
      subscriptionStatus: 'Expiré',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Le statut effectif reste bloqué localement et côté serveur même si l'écriture échoue (hors ligne / règles).
  }
}

export function subscribeAppRelease(
  onUpdate: (release: AppReleaseInfo | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'appReleases', 'latest'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data();
      const latestAppVersion = asString(data.latestAppVersion).trim();
      const apkDownloadUrl = asString(data.apkDownloadUrl).trim();
      const releaseNotes = asString(data.releaseNotes).trim();
      if (!latestAppVersion) {
        onUpdate(null);
        return;
      }
      onUpdate({
        latestAppVersion,
        apkDownloadUrl,
        ...(releaseNotes ? { releaseNotes } : {}),
      });
    },
    () => {
      // Hors ligne ou non joignable : ne pas interrompre l'utilisation locale
    },
  );
}

export function subscribePublicPlatformConfig(
  onUpdate: (data: {
    plans: SubscriptionPlan[] | null;
    platformSettings: AiPlatformSettings | null;
    release?: AppReleaseInfo | null;
    paymentOperators?: PublicPaymentConfig | null;
  }) => void,
): Unsubscribe {
  let publicLoaded = false;

  const unsubPublic = onSnapshot(
    doc(db, 'platformConfig', 'public'),
    (snap) => {
      if (!snap.exists()) {
        if (!publicLoaded && auth?.currentUser?.emailVerified) {
          void getDoc(doc(db, 'platformConfig', 'settings'))
            .then((settingsSnap) => {
              if (!settingsSnap.exists() || publicLoaded) return;
              const sData = settingsSnap.data();
              onUpdate({
                plans: Array.isArray(sData.plans) ? normalizeOfficialPlans(sData.plans as SubscriptionPlan[]) : null,
                platformSettings:
                  typeof sData.platformSettings === 'object' && sData.platformSettings !== null
                    ? (sData.platformSettings as AiPlatformSettings)
                    : null,
              });
            })
            .catch(() => {});
        }
        return;
      }

      publicLoaded = true;
      const data = snap.data();
      const latestAppVersion = asString(data.latestAppVersion).trim();
      const apkDownloadUrl = asString(data.apkDownloadUrl).trim();
      const releaseNotes = asString(data.releaseNotes).trim();
      const parsedOperators = parsePublicPaymentOperators(data.paymentOperators);
      onUpdate({
        plans: Array.isArray(data.plans) ? normalizeOfficialPlans(data.plans as SubscriptionPlan[]) : null,
        platformSettings: null,
        ...(parsedOperators ? { paymentOperators: parsedOperators } : {}),
        ...(latestAppVersion
          ? {
              release: {
                latestAppVersion,
                apkDownloadUrl,
                ...(releaseNotes ? { releaseNotes } : {}),
              },
            }
          : {}),
      });
    },
    () => {
      // Silencieux en mode local / hors ligne
    },
  );

  return () => {
    unsubPublic();
  };
}

export async function checkPublicPlatformConfigExists(): Promise<boolean | null> {
  try {
    const snap = await getDoc(doc(db, 'platformConfig', 'public'));
    return snap.exists();
  } catch {
    return null;
  }
}

export async function fetchPublicPlatformConfigOnce(): Promise<{
  plans?: SubscriptionPlan[];
  release?: AppReleaseInfo | null;
  paymentOperators?: PublicPaymentConfig | null;
  remoteConfig?: GlobalRemoteConfig | null;
} | null> {
  try {
    const [publicSnap, releaseSnap, paymentSnap, remoteSnap] = await Promise.all([
      getDoc(doc(db, 'platformConfig', 'public')).catch(() => null),
      getDoc(doc(db, 'appReleases', 'latest')).catch(() => null),
      getDoc(doc(db, 'paymentSettings', 'public')).catch(() => null),
      getDoc(doc(db, 'remoteConfig', 'global')).catch(() => null),
    ]);

    const pData = publicSnap?.exists() ? publicSnap.data() : null;
    const rData = releaseSnap?.exists() ? releaseSnap.data() : null;
    const payData = paymentSnap?.exists() ? paymentSnap.data() : null;
    const gData = remoteSnap?.exists() ? (remoteSnap.data() as Record<string, unknown>) : null;

    if (!pData && !rData && !payData && !gData) {
      return null;
    }

    const plans = Array.isArray(pData?.plans) ? (pData.plans as SubscriptionPlan[]) : undefined;
    const latestAppVersion = asString(pData?.latestAppVersion).trim() || asString(rData?.latestAppVersion).trim();
    const apkDownloadUrl = asString(pData?.apkDownloadUrl).trim() || asString(rData?.apkDownloadUrl).trim();
    const releaseNotes = asString(pData?.releaseNotes).trim() || asString(rData?.releaseNotes).trim();

    const paymentOperators =
      parsePublicPaymentOperators(pData?.paymentOperators) ??
      (payData
        ? {
            orangeMoney: parseOperatorMap(payData.orangeMoney),
            moovMoney: parseOperatorMap(payData.moovMoney),
            paymentSystemActive: Boolean(payData.paymentSystemEnabled),
            instructions: asString(payData.instructions).trim().slice(0, 500),
          }
        : undefined);

    const remoteConfig = gData
      ? ({
          ...gData,
          id: 'global',
        } as GlobalRemoteConfig)
      : undefined;

    return {
      plans,
      release: latestAppVersion
        ? {
            latestAppVersion,
            apkDownloadUrl,
            ...(releaseNotes ? { releaseNotes } : {}),
          }
        : undefined,
      paymentOperators,
      remoteConfig,
    };
  } catch {
    return null;
  }
}

export async function saveCloudPlatformConfig(
  userUid: string,
  plans: SubscriptionPlan[],
  platformSettings: AiPlatformSettings,
): Promise<void> {
  const path = 'platformConfig/settings';
  const latestAppVersion = (platformSettings.latestAppVersion || APP_VERSION).trim().slice(0, 24);
  const rawApkInput = (platformSettings.apkDownloadUrl || '').trim();
  let safeApkUrl = '';
  if (rawApkInput) {
    const normalizedInput = normalizeUpdateUrlInput(rawApkInput);
    const validated = sanitizeUpdateUrl(normalizedInput);
    if (!validated || validated.length > MAX_UPDATE_URL_LENGTH) {
      throw new Error(
        `Lien de mise à jour invalide, trop long ou espace développeur bloqué (max ${MAX_UPDATE_URL_LENGTH} caractères, lien public https://... uniquement, ou vide pour mise à jour auto sur le site public).`,
      );
    }
    safeApkUrl = validated;
  }
  const releaseNotes = (platformSettings.releaseNotes || '').trim().slice(0, 300);
  const normalizedSettings: AiPlatformSettings = {
    ...platformSettings,
    latestAppVersion,
    apkDownloadUrl: safeApkUrl,
    ...(releaseNotes ? { releaseNotes } : { releaseNotes: '' }),
  };

  const sanitizedPlans: SubscriptionPlan[] = normalizeOfficialPlans(plans).map((plan) => {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(plan)) {
      if (value !== undefined) {
        clean[key] = value;
      }
    }
    return clean as unknown as SubscriptionPlan;
  });

  const cleanSettings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(normalizedSettings)) {
    if (value !== undefined) {
      cleanSettings[key] = value;
    }
  }

  let existingPaymentOperators: PublicPaymentConfig | null = null;
  try {
    const publicSnap = await getDoc(doc(db, 'platformConfig', 'public'));
    if (publicSnap.exists()) {
      existingPaymentOperators = parsePublicPaymentOperators(publicSnap.data().paymentOperators);
    }
    if (!existingPaymentOperators) {
      const paymentSnap = await getDoc(doc(db, 'paymentSettings', 'public'));
      if (paymentSnap.exists()) {
        const payData = paymentSnap.data();
        existingPaymentOperators = {
          orangeMoney: parseOperatorMap(payData.orangeMoney),
          moovMoney: parseOperatorMap(payData.moovMoney),
          paymentSystemActive: Boolean(payData.paymentSystemEnabled),
          instructions: asString(payData.instructions).trim().slice(0, 500),
        };
      }
    }
  } catch {
    // Non bloquant : la sauvegarde principale continue
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'platformConfig', 'settings'), {
    plans: sanitizedPlans,
    platformSettings: cleanSettings,
    updatedByUid: userUid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'platformConfig', 'public'), {
    plans: sanitizedPlans,
    latestAppVersion,
    apkDownloadUrl: safeApkUrl,
    ...(releaseNotes ? { releaseNotes } : {}),
    ...(existingPaymentOperators ? { paymentOperators: existingPaymentOperators } : {}),
    updatedByUid: userUid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'appReleases', 'latest'), {
    latestAppVersion,
    apkDownloadUrl: safeApkUrl,
    ...(releaseNotes ? { releaseNotes } : {}),
    updatedByUid: userUid,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertCloudProduct(
  ownerUid: string,
  product: BoutikaProduct,
  isNew: boolean,
  nextProductsCount?: number,
): Promise<void> {
  const id = sanitizeId(product.id, `PRD-${Date.now()}`);
  const path = `boutiques/${product.boutiqueId}/products/${id}`;
  const batch = writeBatch(db);

  const wholesalePrice =
    typeof product.wholesalePrice === 'number' &&
    Number.isFinite(product.wholesalePrice) &&
    product.wholesalePrice > 0
      ? clampInt(product.wholesalePrice)
      : 0;
  const wholesaleMinQty =
    typeof product.wholesaleMinQty === 'number' &&
    Number.isFinite(product.wholesaleMinQty) &&
    product.wholesaleMinQty > 0
      ? clampInt(product.wholesaleMinQty)
      : 0;

  const payload = {
    id,
    boutiqueId: product.boutiqueId,
    ownerUid,
    name: product.name.trim().slice(0, 120),
    description: product.description.trim().slice(0, 500),
    imageUrl: (product.imageUrl || IMG_PAGNE_WAX).trim().slice(0, 300),
    category: product.category.trim().slice(0, 80),
    costPrice: clampInt(product.costPrice),
    sellingPrice: clampInt(product.sellingPrice),
    wholesalePrice,
    wholesaleMinQty,
    quantity: clampInt(product.quantity),
    alertThreshold: clampInt(product.alertThreshold),
    createdAtStr: product.createdAt,
    updatedAt: serverTimestamp(),
  };

  if (isNew) {
    batch.set(doc(db, `boutiques/${product.boutiqueId}/products`, id), payload);
    if (typeof nextProductsCount === 'number') {
      batch.update(doc(db, 'boutiques', product.boutiqueId), {
        productsCount: clampInt(nextProductsCount),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    batch.update(doc(db, `boutiques/${product.boutiqueId}/products`, id), {
      name: payload.name,
      description: payload.description,
      imageUrl: payload.imageUrl,
      category: payload.category,
      costPrice: payload.costPrice,
      sellingPrice: payload.sellingPrice,
      wholesalePrice: payload.wholesalePrice,
      wholesaleMinQty: payload.wholesaleMinQty,
      quantity: payload.quantity,
      alertThreshold: payload.alertThreshold,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudProduct(
  boutiqueId: string,
  productId: string,
  nextProductsCount: number,
): Promise<void> {
  const path = `boutiques/${boutiqueId}/products/${productId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, `boutiques/${boutiqueId}/products`, productId));
  batch.update(doc(db, 'boutiques', boutiqueId), {
    productsCount: clampInt(nextProductsCount),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createCloudMovement(
  ownerUid: string,
  movement: StockMovement,
  nextProductQuantity?: number,
): Promise<void> {
  const id = sanitizeId(movement.id, `MOV-${Date.now()}`);
  const path = `boutiques/${movement.boutiqueId}/movements/${id}`;
  const batch = writeBatch(db);
  batch.set(doc(db, `boutiques/${movement.boutiqueId}/movements`, id), {
    id,
    boutiqueId: movement.boutiqueId,
    ownerUid,
    productId: movement.productId,
    productName: movement.productName.trim().slice(0, 120),
    type: movement.type,
    quantityDelta: Math.round(movement.quantityDelta),
    reason: movement.reason.trim().slice(0, 200),
    createdAtStr: movement.createdAt,
    createdAt: serverTimestamp(),
  });
  if (typeof nextProductQuantity === 'number') {
    batch.update(doc(db, `boutiques/${movement.boutiqueId}/products`, movement.productId), {
      quantity: clampInt(nextProductQuantity),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function createCloudSale(params: {
  ownerUid: string;
  sale: BoutikaSale;
  movements: StockMovement[];
  stockUpdates: { productId: string; nextQuantity: number }[];
  clientCreate?: BoutikaClient;
  clientUpdate?: {
    clientId: string;
    ordersCount: number;
    totalSpent: number;
    creditBalance?: number;
    lastVisit: string;
  };
  boutiqueMetrics: { monthlyRevenueFCFA: number; productsCount: number; salesCount: number };
}): Promise<void> {
  const { ownerUid, sale, movements, stockUpdates, clientCreate, clientUpdate, boutiqueMetrics } =
    params;
  const saleId = sanitizeId(sale.id, `VTE-${Date.now()}`);
  const path = `boutiques/${sale.boutiqueId}/sales/${saleId}`;
  const batch = writeBatch(db);

  const cleanItems = sale.items.slice(0, 50).map((it) => ({
    productId: it.productId,
    productName: it.productName.trim().slice(0, 120),
    quantity: Math.max(1, clampInt(it.quantity)),
    unitPrice: clampInt(it.unitPrice),
    lineTotal: clampInt(it.lineTotal),
    ...(typeof it.unitCost === 'number' && Number.isFinite(it.unitCost)
      ? { unitCost: clampInt(it.unitCost) }
      : {}),
    ...(it.priceTier === 'detail' || it.priceTier === 'gros' ? { priceTier: it.priceTier } : {}),
  }));

  const salePayload: Record<string, unknown> = {
    id: saleId,
    boutiqueId: sale.boutiqueId,
    ownerUid,
    items: cleanItems,
    subtotal: clampInt(sale.subtotal),
    discount: clampInt(sale.discount),
    total: clampInt(sale.total),
    paymentMethod: sale.paymentMethod,
    clientName: sale.clientName.trim().slice(0, 120),
    status: sale.status,
    createdAtStr: sale.createdAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof sale.paidAmount === 'number') {
    salePayload.paidAmount = clampInt(sale.paidAmount);
  }
  if (typeof sale.creditRemaining === 'number') {
    salePayload.creditRemaining = clampInt(sale.creditRemaining);
  }
  batch.set(doc(db, `boutiques/${sale.boutiqueId}/sales`, saleId), salePayload);

  for (const m of movements) {
    const mId = sanitizeId(m.id, `MOV-${Date.now()}`);
    batch.set(doc(db, `boutiques/${sale.boutiqueId}/movements`, mId), {
      id: mId,
      boutiqueId: sale.boutiqueId,
      ownerUid,
      productId: m.productId,
      productName: m.productName.trim().slice(0, 120),
      type: m.type,
      quantityDelta: Math.round(m.quantityDelta),
      reason: m.reason.trim().slice(0, 200),
      createdAtStr: m.createdAt,
      createdAt: serverTimestamp(),
    });
  }

  for (const upd of stockUpdates) {
    batch.update(doc(db, `boutiques/${sale.boutiqueId}/products`, upd.productId), {
      quantity: clampInt(upd.nextQuantity),
      updatedAt: serverTimestamp(),
    });
  }

  if (clientCreate) {
    batch.set(doc(db, `boutiques/${sale.boutiqueId}/clients`, clientCreate.id), {
      id: clientCreate.id,
      boutiqueId: sale.boutiqueId,
      ownerUid,
      name: clientCreate.name.trim().slice(0, 120),
      phone: clientCreate.phone.trim().slice(0, 32),
      city: clientCreate.city.trim().slice(0, 80),
      totalSpent: clampInt(clientCreate.totalSpent),
      ordersCount: clampInt(clientCreate.ordersCount),
      creditBalance: clampInt(clientCreate.creditBalance),
      lastVisit: clientCreate.lastVisit,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (clientUpdate) {
    const clientPatch: Record<string, unknown> = {
      ordersCount: clampInt(clientUpdate.ordersCount),
      totalSpent: clampInt(clientUpdate.totalSpent),
      lastVisit: clientUpdate.lastVisit,
      updatedAt: serverTimestamp(),
    };
    if (typeof clientUpdate.creditBalance === 'number') {
      clientPatch.creditBalance = clampInt(clientUpdate.creditBalance);
    }
    batch.update(doc(db, `boutiques/${sale.boutiqueId}/clients`, clientUpdate.clientId), clientPatch);
  }

  batch.update(doc(db, 'boutiques', sale.boutiqueId), {
    monthlyRevenueFCFA: clampInt(boutiqueMetrics.monthlyRevenueFCFA),
    productsCount: clampInt(boutiqueMetrics.productsCount),
    salesCount: clampInt(boutiqueMetrics.salesCount),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function cancelCloudSale(params: {
  ownerUid: string;
  boutiqueId: string;
  saleId: string;
  cancelReason: string;
  movements: StockMovement[];
  stockUpdates: { productId: string; nextQuantity: number }[];
  clientCreditRevert?: { clientId: string; totalSpent: number; creditBalance: number };
  boutiqueMetrics: { monthlyRevenueFCFA: number; productsCount: number; salesCount: number };
}): Promise<void> {
  const {
    ownerUid,
    boutiqueId,
    saleId,
    cancelReason,
    movements,
    stockUpdates,
    clientCreditRevert,
    boutiqueMetrics,
  } = params;
  const path = `boutiques/${boutiqueId}/sales/${saleId}`;
  const batch = writeBatch(db);

  batch.update(doc(db, `boutiques/${boutiqueId}/sales`, saleId), {
    status: 'Annulée',
    cancelReason: cancelReason.trim().slice(0, 200),
    updatedAt: serverTimestamp(),
  });

  for (const m of movements) {
    const mId = sanitizeId(m.id, `MOV-${Date.now()}`);
    batch.set(doc(db, `boutiques/${boutiqueId}/movements`, mId), {
      id: mId,
      boutiqueId,
      ownerUid,
      productId: m.productId,
      productName: m.productName.trim().slice(0, 120),
      type: m.type,
      quantityDelta: Math.round(m.quantityDelta),
      reason: m.reason.trim().slice(0, 200),
      createdAtStr: m.createdAt,
      createdAt: serverTimestamp(),
    });
  }

  for (const upd of stockUpdates) {
    batch.update(doc(db, `boutiques/${boutiqueId}/products`, upd.productId), {
      quantity: clampInt(upd.nextQuantity),
      updatedAt: serverTimestamp(),
    });
  }

  if (clientCreditRevert) {
    batch.update(doc(db, `boutiques/${boutiqueId}/clients`, clientCreditRevert.clientId), {
      totalSpent: clampInt(clientCreditRevert.totalSpent),
      creditBalance: clampInt(clientCreditRevert.creditBalance),
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'boutiques', boutiqueId), {
    monthlyRevenueFCFA: clampInt(boutiqueMetrics.monthlyRevenueFCFA),
    productsCount: clampInt(boutiqueMetrics.productsCount),
    salesCount: clampInt(boutiqueMetrics.salesCount),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createCloudOrder(ownerUid: string, order: BoutikaOrder): Promise<void> {
  const id = sanitizeId(order.id, `CMD-${Date.now()}`);
  const path = `boutiques/${order.boutiqueId}/orders/${id}`;
  try {
    await setDoc(doc(db, `boutiques/${order.boutiqueId}/orders`, id), {
      id,
      boutiqueId: order.boutiqueId,
      ownerUid,
      clientName: order.clientName.trim().slice(0, 120),
      clientPhone: order.clientPhone.trim().slice(0, 32),
      items: order.items.slice(0, 50),
      total: clampInt(order.total),
      paymentMethod: order.paymentMethod,
      status: order.status,
      createdAtStr: order.createdAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCloudOrderStatus(
  boutiqueId: string,
  orderId: string,
  status: BoutikaOrder['status'],
): Promise<void> {
  const path = `boutiques/${boutiqueId}/orders/${orderId}`;
  try {
    await updateDoc(doc(db, `boutiques/${boutiqueId}/orders`, orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createCloudClient(ownerUid: string, client: BoutikaClient): Promise<void> {
  const id = sanitizeId(client.id, `CLI-${Date.now()}`);
  const path = `boutiques/${client.boutiqueId}/clients/${id}`;
  try {
    await setDoc(doc(db, `boutiques/${client.boutiqueId}/clients`, id), {
      id,
      boutiqueId: client.boutiqueId,
      ownerUid,
      name: client.name.trim().slice(0, 120),
      phone: client.phone.trim().slice(0, 32),
      city: client.city.trim().slice(0, 80),
      totalSpent: clampInt(client.totalSpent),
      ordersCount: clampInt(client.ordersCount),
      creditBalance: clampInt(client.creditBalance),
      lastVisit: client.lastVisit,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function recordCloudCreditRepayment(
  boutiqueId: string,
  clientId: string,
  nextCreditBalance: number,
  lastVisit: string,
): Promise<void> {
  const path = `boutiques/${boutiqueId}/clients/${clientId}`;
  try {
    await updateDoc(doc(db, `boutiques/${boutiqueId}/clients`, clientId), {
      creditBalance: clampInt(nextCreditBalance),
      lastVisit,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createCloudExpense(ownerUid: string, expense: BoutikaExpense): Promise<void> {
  const id = sanitizeId(expense.id, `DEP-${Date.now()}`);
  const path = `boutiques/${expense.boutiqueId}/expenses/${id}`;
  try {
    await setDoc(doc(db, `boutiques/${expense.boutiqueId}/expenses`, id), {
      id,
      boutiqueId: expense.boutiqueId,
      ownerUid,
      label: expense.label.trim().slice(0, 160),
      category: expense.category.trim().slice(0, 80),
      amount: clampInt(expense.amount),
      date: expense.date,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createCloudMemory(ownerUid: string, mem: BoutiqueMemoryEntry): Promise<void> {
  const id = sanitizeId(mem.id, `MEM-${Date.now()}`);
  const path = `boutiques/${mem.boutiqueId}/memories/${id}`;
  const payload: Record<string, unknown> = {
    id,
    boutiqueId: mem.boutiqueId,
    ownerUid,
    category: mem.category,
    title: mem.title.trim().slice(0, 140),
    content: mem.content.trim().slice(0, 2000),
    sourceLabel: mem.sourceLabel.trim().slice(0, 120),
    confidence: mem.confidence,
    archived: Boolean(mem.archived),
    createdAtStr: mem.createdAt,
    updatedAtStr: mem.updatedAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (mem.documentMeta) {
    payload.documentMeta = mem.documentMeta;
  }
  try {
    await setDoc(doc(db, `boutiques/${mem.boutiqueId}/memories`, id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCloudMemory(
  boutiqueId: string,
  memoryId: string,
  patch: { title?: string; content?: string; archived?: boolean; updatedAtStr: string },
): Promise<void> {
  const path = `boutiques/${boutiqueId}/memories/${memoryId}`;
  const clean: Record<string, unknown> = {
    updatedAtStr: patch.updatedAtStr,
    updatedAt: serverTimestamp(),
  };
  if (typeof patch.title === 'string') clean.title = patch.title.trim().slice(0, 140);
  if (typeof patch.content === 'string') clean.content = patch.content.trim().slice(0, 2000);
  if (typeof patch.archived === 'boolean') clean.archived = patch.archived;
  try {
    await updateDoc(doc(db, `boutiques/${boutiqueId}/memories`, memoryId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCloudMemory(boutiqueId: string, memoryId: string): Promise<void> {
  const path = `boutiques/${boutiqueId}/memories/${memoryId}`;
  try {
    await deleteDoc(doc(db, `boutiques/${boutiqueId}/memories`, memoryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function renewCloudSubscription(params: {
  ownerUid: string;
  boutique: BoutiqueProfile;
  plan: SubscriptionPlan;
  provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  startDate: string;
}): Promise<string> {
  const { ownerUid, boutique, plan, provider, startDate } = params;
  const refPrefix = provider === 'Orange Money' ? 'OM' : provider === 'Moov Money' ? 'MM' : 'AG';
  const ref = `${refPrefix}-${Date.now().toString().slice(-6)}`;
  const payId = sanitizeId(`PAY-${Date.now().toString().slice(-6)}`, `PAY-${Date.now()}`);
  const txId = sanitizeId(`TX-${Date.now().toString().slice(-6)}`, `TX-${Date.now()}`);

  const batch = writeBatch(db);
  batch.set(doc(db, `boutiques/${boutique.id}/subscriptionPayments`, payId), {
    id: payId,
    boutiqueId: boutique.id,
    ownerUid,
    date: startDate.slice(0, 24),
    planId: plan.id,
    planName: plan.name.trim().slice(0, 80),
    amountFCFA: clampInt(plan.priceFCFA),
    provider,
    reference: ref,
    status: 'En attente',
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'adminPayments', txId), {
    id: txId,
    boutiqueId: boutique.id,
    paymentId: payId,
    ownerUid,
    boutiqueName: boutique.name.trim().slice(0, 120),
    ownerName: boutique.ownerName.trim().slice(0, 120),
    planId: plan.id,
    planName: plan.name.trim().slice(0, 80),
    amountFCFA: clampInt(plan.priceFCFA),
    provider,
    reference: ref,
    date: startDate.slice(0, 24),
    status: 'En attente',
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return ref;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `boutiques/${boutique.id}/subscriptionPayments/${payId}`);
  }
}

async function resolveSubscriptionPaymentRef(tx: PlatformPaymentRecord) {
  if (!tx.boutiqueId) return null;
  if (tx.paymentId) {
    const snap = await getDoc(doc(db, `boutiques/${tx.boutiqueId}/subscriptionPayments`, tx.paymentId));
    if (snap.exists()) return snap.ref;
  }
  if (tx.reference) {
    const q = query(
      collection(db, `boutiques/${tx.boutiqueId}/subscriptionPayments`),
      where('reference', '==', tx.reference),
      limit(1),
    );
    const res = await getDocs(q);
    if (!res.empty) return res.docs[0].ref;
  }
  return null;
}

export async function approveCloudAdminPayment(params: {
  tx: PlatformPaymentRecord;
  plans: SubscriptionPlan[];
  today: string;
  expirationDate: string;
}): Promise<void> {
  const { tx, plans, today, expirationDate } = params;
  const resolvedPlan =
    (tx.planId ? plans.find((p) => p.id === tx.planId) : undefined) ||
    plans.find((p) => p.name.trim().toLowerCase() === tx.planName.trim().toLowerCase()) ||
    plans.find((p) => p.id === 'standard') ||
    plans[0];

  const activationMs = Date.now();
  const activationIso = toSubscriptionIsoUtc(activationMs);
  let finalExpiration =
    resolvedPlan.id === 'decouverte'
      ? clampTrialExpirationDate(
          activationIso,
          hasTimeComponent(expirationDate)
            ? expirationDate
            : addExactDurationIso(activationMs, resolvedPlan.durationDays || 2),
        )
      : hasTimeComponent(expirationDate)
        ? expirationDate
        : addExactDurationIso(activationMs, resolvedPlan.durationDays || 30);

  try {
    let linkedMerchantId = '';
    if (tx.boutiqueId) {
      const boutiqueSnap = await getDoc(doc(db, 'boutiques', tx.boutiqueId));
      if (boutiqueSnap.exists()) {
        const bData = boutiqueSnap.data() as Record<string, unknown>;
        if (typeof bData.merchantId === 'string') {
          linkedMerchantId = bData.merchantId.trim();
        }
        if (resolvedPlan.id !== 'decouverte') {
          const currentExp = typeof bData.subscriptionExpirationDate === 'string'
            ? bData.subscriptionExpirationDate
            : '';
          const currentStatus = typeof bData.subscriptionStatus === 'string'
            ? (bData.subscriptionStatus as SubscriptionStatus)
            : undefined;
          const currentPlanId = typeof bData.planId === 'string'
            ? (bData.planId as PlanId)
            : undefined;
          finalExpiration = computeCumulativeExpirationDate({
            currentExpirationDate: currentExp,
            currentStatus,
            currentPlanId,
            newPlanId: resolvedPlan.id,
            durationDays: resolvedPlan.durationDays || 30,
            today,
            nowMs: activationMs,
          });
        }
      }
    }

    const merchantSnap =
      /^MCH-BTK-[A-Za-z0-9_\-]{4,40}$/.test(linkedMerchantId)
        ? await getDoc(doc(db, 'merchants', linkedMerchantId))
        : null;

    const nextAccessStatus =
      resolvedPlan.id === 'decouverte' ? 'ESSAI_ACTIF' : 'ABONNEMENT_ACTIF';

    const subPayRef = await resolveSubscriptionPaymentRef(tx);
    const batch = writeBatch(db);
    batch.update(doc(db, 'adminPayments', tx.id), { status: 'Confirmé' });
    if (subPayRef) {
      batch.update(subPayRef, { status: 'Confirmé' });
    }
    if (tx.boutiqueId) {
      batch.update(doc(db, 'boutiques', tx.boutiqueId), {
        planId: resolvedPlan.id,
        subscriptionStatus: 'Actif',
        accessStatus: nextAccessStatus,
        subscriptionStartDate: activationIso.slice(0, 32),
        subscriptionExpirationDate: finalExpiration.slice(0, 32),
        updatedAt: serverTimestamp(),
      });
    }
    if (merchantSnap?.exists()) {
      batch.update(merchantSnap.ref, {
        accessStatus: nextAccessStatus,
        ...(resolvedPlan.id === 'decouverte' ? { hasUsedFreeTrial: true } : {}),
        lastDecisionNote: 'Paiement / abonnement validé par l’administration.',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `adminPayments/${tx.id}`);
  }
}

export async function rejectCloudAdminPayment(tx: PlatformPaymentRecord): Promise<void> {
  try {
    const subPayRef = await resolveSubscriptionPaymentRef(tx);
    const batch = writeBatch(db);
    batch.update(doc(db, 'adminPayments', tx.id), { status: 'Refusé' });
    if (subPayRef) {
      batch.update(subPayRef, { status: 'Échoué' });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `adminPayments/${tx.id}`);
  }
}

export async function recordCloudUnsupportedQuestion(params: {
  ownerUid: string;
  boutiqueId: string;
  boutiqueName: string;
  text: string;
  createdAtLabel: string;
  closestSamples: string[];
}): Promise<void> {
  const id = sanitizeId(
    `UNSUP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    `UNSUP-${Date.now()}`,
  );
  const path = `unsupportedQuestions/${id}`;
  try {
    await setDoc(doc(db, 'unsupportedQuestions', id), {
      id,
      boutiqueId: params.boutiqueId,
      boutiqueName: params.boutiqueName.trim().slice(0, 120),
      ownerUid: params.ownerUid,
      text: params.text.trim().slice(0, 500),
      createdAtLabel: params.createdAtLabel.slice(0, 32),
      closestSamples: params.closestSamples.slice(0, 3),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function importLocalShopToCloud(params: {
  user: User;
  existingCloudBoutiqueId?: string | null;
  boutique: BoutiqueProfile;
  plan: SubscriptionPlan;
  provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  startDate: string;
  expirationDate: string;
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  memories: BoutiqueMemoryEntry[];
}): Promise<{ boutiqueId: string; uploadedItems: number }> {
  const {
    user,
    existingCloudBoutiqueId,
    boutique,
    plan,
    provider,
    startDate,
    expirationDate,
    products,
    movements,
    sales,
    orders,
    clients,
    expenses,
    memories,
  } = params;

  const validSales = sales.filter((s) => s.status === 'Validée');
  const monthPrefix = startDate.slice(0, 7);
  const monthlyRevenueFCFA = validSales
    .filter((s) => s.createdAt.startsWith(monthPrefix))
    .reduce((acc, s) => acc + clampInt(s.total), 0);

  let boutiqueId = existingCloudBoutiqueId?.trim() || '';
  const existingIds = {
    products: new Set<string>(),
    movements: new Set<string>(),
    sales: new Set<string>(),
    orders: new Set<string>(),
    clients: new Set<string>(),
    expenses: new Set<string>(),
    memories: new Set<string>(),
  };

  if (!boutiqueId) {
    boutiqueId = await createCloudBoutique({
      user,
      boutiqueInput: {
        name: boutique.name,
        logoPreset: boutique.logoPreset,
        ownerName: boutique.ownerName,
        phone: boutique.phone,
        city: boutique.city,
        address: boutique.address,
        openingHours: boutique.openingHours,
        category: boutique.category,
        acceptedPayments: boutique.acceptedPayments,
        currency: boutique.currency,
      },
      plan,
      provider,
      startDate,
      expirationDate,
    });
  } else {
    await updateCloudBoutiqueProfile(
      { ...boutique, id: boutiqueId },
      {
        monthlyRevenueFCFA,
        productsCount: products.length,
        salesCount: validSales.length,
      },
    );

    const colNames = [
      'products',
      'movements',
      'sales',
      'orders',
      'clients',
      'expenses',
      'memories',
    ] as const;
    await Promise.all(
      colNames.map(async (colName) => {
        const snap = await getDocs(
          query(collection(db, `boutiques/${boutiqueId}/${colName}`), where('ownerUid', '==', user.uid)),
        );
        snap.docs.forEach((d) => existingIds[colName].add(d.id));
      }),
    );
  }

  const operations: Array<{ refPath: string; id: string; data: Record<string, unknown> }> = [];

  for (const p of products) {
    const id = sanitizeId(p.id, `PRD-${Date.now()}`);
    if (existingIds.products.has(id)) continue;
    const wholesalePrice =
      typeof p.wholesalePrice === 'number' && Number.isFinite(p.wholesalePrice) && p.wholesalePrice > 0
        ? clampInt(p.wholesalePrice)
        : 0;
    const wholesaleMinQty =
      typeof p.wholesaleMinQty === 'number' && Number.isFinite(p.wholesaleMinQty) && p.wholesaleMinQty > 0
        ? clampInt(p.wholesaleMinQty)
        : 0;
    operations.push({
      refPath: `boutiques/${boutiqueId}/products`,
      id,
      data: {
        id,
        boutiqueId,
        ownerUid: user.uid,
        name: (p.name || 'Article').trim().slice(0, 120),
        description: (p.description || '').trim().slice(0, 500),
        imageUrl: (p.imageUrl || IMG_PAGNE_WAX).trim().slice(0, 300),
        category: (p.category || 'Divers').trim().slice(0, 80),
        costPrice: clampInt(p.costPrice),
        sellingPrice: clampInt(p.sellingPrice),
        wholesalePrice,
        wholesaleMinQty,
        quantity: clampInt(p.quantity),
        alertThreshold: clampInt(p.alertThreshold),
        createdAtStr: (p.createdAt || startDate).slice(0, 24),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const m of movements) {
    const id = sanitizeId(m.id, `MVT-${Date.now()}`);
    if (existingIds.movements.has(id)) continue;
    operations.push({
      refPath: `boutiques/${boutiqueId}/movements`,
      id,
      data: {
        id,
        boutiqueId,
        ownerUid: user.uid,
        productId: sanitizeId(m.productId, 'PRD-0'),
        productName: (m.productName || 'Article').trim().slice(0, 120),
        type: m.type,
        quantityDelta: Math.round(m.quantityDelta),
        reason: (m.reason || 'Mouvement').trim().slice(0, 200),
        createdAtStr: (m.createdAt || startDate).slice(0, 32),
        createdAt: serverTimestamp(),
      },
    });
  }

  for (const s of sales) {
    if (!s.items || s.items.length === 0) continue;
    const id = sanitizeId(s.id, `VTE-${Date.now()}`);
    if (existingIds.sales.has(id)) continue;
    const cleanItems = s.items.slice(0, 50).map((it) => ({
      productId: it.productId,
      productName: (it.productName || 'Article').trim().slice(0, 120),
      quantity: Math.max(1, clampInt(it.quantity)),
      unitPrice: clampInt(it.unitPrice),
      lineTotal: clampInt(it.lineTotal),
      ...(typeof it.unitCost === 'number' && Number.isFinite(it.unitCost)
        ? { unitCost: clampInt(it.unitCost) }
        : {}),
      ...(it.priceTier === 'detail' || it.priceTier === 'gros' ? { priceTier: it.priceTier } : {}),
    }));
    const saleData: Record<string, unknown> = {
      id,
      boutiqueId,
      ownerUid: user.uid,
      items: cleanItems,
      subtotal: clampInt(s.subtotal),
      discount: clampInt(s.discount),
      total: clampInt(s.total),
      paymentMethod: s.paymentMethod,
      clientName: (s.clientName || 'Client comptoir').trim().slice(0, 120),
      status: s.status,
      createdAtStr: (s.createdAt || startDate).slice(0, 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof s.paidAmount === 'number' && Number.isFinite(s.paidAmount)) {
      saleData.paidAmount = clampInt(s.paidAmount);
    }
    if (typeof s.creditRemaining === 'number' && Number.isFinite(s.creditRemaining)) {
      saleData.creditRemaining = clampInt(s.creditRemaining);
    }
    if (typeof s.cancelReason === 'string' && s.cancelReason.trim()) {
      saleData.cancelReason = s.cancelReason.trim().slice(0, 200);
    }
    operations.push({ refPath: `boutiques/${boutiqueId}/sales`, id, data: saleData });
  }

  for (const o of orders) {
    if (!o.items || o.items.length === 0) continue;
    const id = sanitizeId(o.id, `CMD-${Date.now()}`);
    if (existingIds.orders.has(id)) continue;
    operations.push({
      refPath: `boutiques/${boutiqueId}/orders`,
      id,
      data: {
        id,
        boutiqueId,
        ownerUid: user.uid,
        clientName: (o.clientName || 'Client').trim().slice(0, 120),
        clientPhone: (o.clientPhone || '').trim().slice(0, 32),
        items: o.items.slice(0, 50),
        total: clampInt(o.total),
        paymentMethod: o.paymentMethod,
        status: o.status,
        createdAtStr: (o.createdAt || startDate).slice(0, 32),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const c of clients) {
    const id = sanitizeId(c.id, `CLI-${Date.now()}`);
    if (existingIds.clients.has(id)) continue;
    operations.push({
      refPath: `boutiques/${boutiqueId}/clients`,
      id,
      data: {
        id,
        boutiqueId,
        ownerUid: user.uid,
        name: (c.name || 'Client').trim().slice(0, 120),
        phone: (c.phone || '').trim().slice(0, 32),
        city: (c.city || '').trim().slice(0, 80),
        totalSpent: clampInt(c.totalSpent),
        ordersCount: clampInt(c.ordersCount),
        creditBalance: clampInt(c.creditBalance),
        lastVisit: (c.lastVisit || startDate).slice(0, 24),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const e of expenses) {
    const id = sanitizeId(e.id, `DEP-${Date.now()}`);
    if (existingIds.expenses.has(id)) continue;
    operations.push({
      refPath: `boutiques/${boutiqueId}/expenses`,
      id,
      data: {
        id,
        boutiqueId,
        ownerUid: user.uid,
        label: (e.label || 'Dépense').trim().slice(0, 160),
        category: (e.category || 'Charges boutique').trim().slice(0, 80),
        amount: clampInt(e.amount),
        date: (e.date || startDate).slice(0, 24),
        createdAt: serverTimestamp(),
      },
    });
  }

  for (const mem of memories) {
    const id = sanitizeId(mem.id, `MEM-${Date.now()}`);
    if (existingIds.memories.has(id)) continue;
    const memData: Record<string, unknown> = {
      id,
      boutiqueId,
      ownerUid: user.uid,
      category: mem.category,
      title: (mem.title || 'Mémoire').trim().slice(0, 140),
      content: (mem.content || 'Note').trim().slice(0, 2000),
      sourceLabel: (mem.sourceLabel || 'Import local').trim().slice(0, 120),
      confidence: mem.confidence,
      archived: Boolean(mem.archived),
      createdAtStr: (mem.createdAt || startDate).slice(0, 24),
      updatedAtStr: (mem.updatedAt || startDate).slice(0, 24),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (mem.documentMeta) {
      memData.documentMeta = mem.documentMeta;
    }
    operations.push({ refPath: `boutiques/${boutiqueId}/memories`, id, data: memData });
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
    const chunk = operations.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(doc(db, op.refPath, op.id), op.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `boutiques/${boutiqueId}`);
    }
  }

  if (operations.length > 0) {
    await updateCloudBoutiqueProfile(
      { ...boutique, id: boutiqueId },
      {
        monthlyRevenueFCFA,
        productsCount: products.length,
        salesCount: validSales.length,
      },
    );
  }

  return { boutiqueId, uploadedItems: operations.length };
}

export interface AdminBoutiqueDetail {
  boutiqueId: string;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  movements: StockMovement[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  subscriptionPayments: SubscriptionPayment[];
  memories: BoutiqueMemoryEntry[];
}

export async function fetchAdminBoutiqueDetail(boutiqueId: string): Promise<AdminBoutiqueDetail> {
  const safeId = sanitizeId(boutiqueId, 'btk');
  const [
    productsSnap,
    salesSnap,
    movementsSnap,
    expensesSnap,
    subPaySnap,
    memoriesSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, `boutiques/${safeId}/products`), limit(200))),
    getDocs(query(collection(db, `boutiques/${safeId}/sales`), limit(200))),
    getDocs(query(collection(db, `boutiques/${safeId}/movements`), limit(200))),
    getDocs(query(collection(db, `boutiques/${safeId}/expenses`), limit(150))),
    getDocs(query(collection(db, `boutiques/${safeId}/subscriptionPayments`), limit(100))),
    getDocs(query(collection(db, `boutiques/${safeId}/memories`), limit(100))),
  ]);

  return {
    boutiqueId: safeId,
    products: productsSnap.docs.map((d) => mapDocToProduct(d.data())),
    sales: salesSnap.docs
      .map((d) => ({
        ...mapDocToSale(d.data()),
        clientName: 'Client comptoir (masqué)',
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    movements: movementsSnap.docs
      .map((d) => mapDocToMovement(d.data()))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    orders: [],
    clients: [],
    expenses: expensesSnap.docs
      .map((d) => mapDocToExpense(d.data()))
      .sort((a, b) => b.date.localeCompare(a.date)),
    subscriptionPayments: subPaySnap.docs
      .map((d) => mapDocToSubPayment(d.data()))
      .sort((a, b) => b.date.localeCompare(a.date)),
    memories: memoriesSnap.docs.map((d) => mapDocToMemory(d.data())),
  };
}

export async function fetchPlatformComplianceAudit(
  merchants: AdminMerchantRecord[],
): Promise<Record<string, AdminBoutiqueDetail>> {
  const results: Record<string, AdminBoutiqueDetail> = {};
  const targets = merchants.slice(0, 30);
  const chunkSize = 4;

  for (let i = 0; i < targets.length; i += chunkSize) {
    const batchTargets = targets.slice(i, i + chunkSize);
    const settled = await Promise.allSettled(
      batchTargets.map((m) => fetchAdminBoutiqueDetail(m.boutiqueId)),
    );
    settled.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        results[batchTargets[idx].boutiqueId] = res.value;
      }
    });
  }

  return results;
}

function mapDocToSupportThread(data: DocumentData): SupportThreadSummary {
  const senderRole: SupportMessageSender =
    asString(data.lastSenderRole) === 'admin' ? 'admin' : 'merchant';
  return {
    boutiqueId: asString(data.boutiqueId),
    boutiqueName: asString(data.boutiqueName, 'Boutique'),
    ownerUid: asString(data.ownerUid),
    ownerName: asString(data.ownerName, 'Commerçant'),
    lastMessagePreview: asString(data.lastMessagePreview),
    lastSenderRole: senderRole,
    lastMessageAtStr: asString(data.lastMessageAtStr),
    unreadByAdmin: Math.min(999, clampInt(data.unreadByAdmin)),
    unreadByMerchant: Math.min(999, clampInt(data.unreadByMerchant)),
  };
}

function mapDocToSupportMessage(data: DocumentData): SupportMessage {
  const senderRole: SupportMessageSender =
    asString(data.senderRole) === 'admin' ? 'admin' : 'merchant';
  const rawTopic = asString(data.topic, 'general');
  const topic: SupportMessageTopic =
    rawTopic === 'trial_limit' ||
    rawTopic === 'payment' ||
    rawTopic === 'bug' ||
    rawTopic === 'subscription'
      ? rawTopic
      : 'general';
  return {
    id: asString(data.id),
    boutiqueId: asString(data.boutiqueId),
    ownerUid: asString(data.ownerUid),
    senderRole,
    senderUid: asString(data.senderUid),
    senderLabel: asString(data.senderLabel, senderRole === 'admin' ? 'Administration BOUTIKA' : 'Boutique'),
    body: asString(data.body),
    topic,
    createdAtStr: asString(data.createdAtStr),
  };
}

export function subscribeAdminSupportThreads(
  onUpdate: (threads: SupportThreadSummary[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'supportThreads'), orderBy('updatedAt', 'desc'), limit(120)),
    (snap) => {
      onUpdate(snap.docs.map((d) => mapDocToSupportThread(d.data())));
    },
    (err) => {
      console.warn('[supportThreads] Erreur listener Admin:', err);
      onError?.(err);
    },
  );
}

export function subscribeMerchantSupportThread(
  boutiqueId: string,
  onUpdate: (thread: SupportThreadSummary | null) => void,
): Unsubscribe {
  const cleanId = boutiqueId.trim();
  if (!cleanId) {
    onUpdate(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'supportThreads', cleanId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapDocToSupportThread(snap.data()));
    },
    () => {
      // Silencieux hors ligne
    },
  );
}

export function subscribeBoutiqueSupportMessages(params: {
  boutiqueId: string;
  ownerUid?: string;
  isAdminMode?: boolean;
  onUpdate: (messages: SupportMessage[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const cleanBoutiqueId = params.boutiqueId.trim();
  if (!cleanBoutiqueId) {
    params.onUpdate([]);
    return () => {};
  }

  const colRef = collection(db, `boutiques/${cleanBoutiqueId}/supportMessages`);
  const q = params.isAdminMode
    ? query(colRef, orderBy('createdAt', 'asc'), limit(150))
    : query(colRef, where('ownerUid', '==', (params.ownerUid || '').trim()), limit(150));

  return onSnapshot(
    q,
    (snap) => {
      const mapped = snap.docs
        .map((d) => ({
          msg: mapDocToSupportMessage(d.data()),
          ts: extractCreatedAtMillis(d.data()),
        }))
        .sort((a, b) => {
          if (a.ts !== b.ts) return a.ts - b.ts;
          return a.msg.createdAtStr.localeCompare(b.msg.createdAtStr);
        })
        .map((item) => item.msg);
      params.onUpdate(mapped);
    },
    (err) => {
      params.onError?.(err);
    },
  );
}

export async function sendSupportMessage(params: {
  boutiqueId: string;
  boutiqueName: string;
  ownerUid: string;
  ownerName: string;
  senderUid: string;
  senderRole: SupportMessageSender;
  senderLabel: string;
  body: string;
  topic?: SupportMessageTopic;
  existingThread?: SupportThreadSummary | null;
  nowMs?: number;
}): Promise<void> {
  if (params.senderRole === 'merchant') {
    assertMerchantSupportWindowOpen(params.nowMs ?? Date.now());
  }

  const cleanBody = sanitizeSupportMessageBody(params.body);
  if (!cleanBody) {
    throw new Error('Veuillez saisir un message avant l’envoi.');
  }

  const cleanBoutiqueId = params.boutiqueId.trim();
  const cleanOwnerUid = params.ownerUid.trim();
  if (!cleanBoutiqueId || !cleanOwnerUid) {
    throw new Error('Identifiant boutique ou propriétaire manquant.');
  }

  const msgId = sanitizeId(
    `MSG-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    `MSG-${Date.now()}`,
  );
  const nowStr = toSubscriptionIsoUtc();
  const topic: SupportMessageTopic = params.topic ?? 'general';
  const preview = cleanBody.replace(/\s+/g, ' ').slice(0, 180);

  let threadSnapData: SupportThreadSummary | null =
    params.existingThread !== undefined ? params.existingThread : null;
  if (params.existingThread === undefined) {
    try {
      const existingDoc = await getDoc(doc(db, 'supportThreads', cleanBoutiqueId));
      if (existingDoc.exists()) {
        threadSnapData = mapDocToSupportThread(existingDoc.data());
      }
    } catch {
      threadSnapData = null;
    }
  }

  const nextUnreadByAdmin =
    params.senderRole === 'merchant'
      ? Math.min(999, Math.max(1, (threadSnapData?.unreadByAdmin ?? 0) + 1))
      : 0;
  const nextUnreadByMerchant =
    params.senderRole === 'admin'
      ? Math.min(999, Math.max(1, (threadSnapData?.unreadByMerchant ?? 0) + 1))
      : 0;

  const batch = writeBatch(db);
  batch.set(doc(db, `boutiques/${cleanBoutiqueId}/supportMessages`, msgId), {
    id: msgId,
    boutiqueId: cleanBoutiqueId,
    ownerUid: cleanOwnerUid,
    senderRole: params.senderRole,
    senderUid: params.senderUid.trim(),
    senderLabel: (params.senderLabel || 'Boutique').trim().slice(0, 120),
    body: cleanBody,
    topic,
    createdAtStr: nowStr,
    createdAt: serverTimestamp(),
  });

  const threadRef = doc(db, 'supportThreads', cleanBoutiqueId);
  if (threadSnapData) {
    batch.update(threadRef, {
      boutiqueName: (params.boutiqueName || 'Boutique').trim().slice(0, 120),
      ownerName: (params.ownerName || 'Commerçant').trim().slice(0, 120),
      lastMessagePreview: preview,
      lastSenderRole: params.senderRole,
      lastMessageAtStr: nowStr,
      unreadByAdmin: nextUnreadByAdmin,
      unreadByMerchant: nextUnreadByMerchant,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(threadRef, {
      boutiqueId: cleanBoutiqueId,
      boutiqueName: (params.boutiqueName || 'Boutique').trim().slice(0, 120),
      ownerUid: cleanOwnerUid,
      ownerName: (params.ownerName || 'Commerçant').trim().slice(0, 120),
      lastMessagePreview: preview,
      lastSenderRole: params.senderRole,
      lastMessageAtStr: nowStr,
      unreadByAdmin: nextUnreadByAdmin,
      unreadByMerchant: nextUnreadByMerchant,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `boutiques/${cleanBoutiqueId}/supportMessages/${msgId}`);
  }
}

export async function markSupportThreadRead(params: {
  boutiqueId: string;
  readerRole: SupportMessageSender;
}): Promise<void> {
  const cleanId = params.boutiqueId.trim();
  if (!cleanId) return;
  try {
    await updateDoc(
      doc(db, 'supportThreads', cleanId),
      params.readerRole === 'admin'
        ? { unreadByAdmin: 0, updatedAt: serverTimestamp() }
        : { unreadByMerchant: 0, updatedAt: serverTimestamp() },
    );
  } catch {
    // Le fil n'existe pas encore ou l'appareil est hors ligne : sans incidence
  }
}

function maskAdminEmailForHistory(email?: string | null): string {
  const clean = typeof email === 'string' ? email.trim() : '';
  const at = clean.indexOf('@');
  if (at <= 0) return 'admin';
  const prefix = clean.slice(0, Math.min(2, at));
  return `${prefix}***${clean.slice(at)}`;
}

function parseOperatorMap(raw: unknown): {
  number: string;
  beneficiaryName: string;
  active: boolean;
} {
  if (!raw || typeof raw !== 'object') {
    return { number: '', beneficiaryName: '', active: false };
  }
  const obj = raw as Record<string, unknown>;
  return {
    number: asString(obj.number).trim().slice(0, 32),
    beneficiaryName: asString(obj.beneficiaryName).trim().slice(0, 120),
    active: Boolean(obj.active),
  };
}

function parsePublicPaymentOperators(raw: unknown): PublicPaymentConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.orangeMoney !== 'object' || typeof obj.moovMoney !== 'object') return null;
  return {
    orangeMoney: parseOperatorMap(obj.orangeMoney),
    moovMoney: parseOperatorMap(obj.moovMoney),
    paymentSystemActive: Boolean(obj.paymentSystemActive),
    instructions: asString(obj.instructions).trim().slice(0, 500),
  };
}

function formatPaymentSettingsTimestamp(raw: unknown): string {
  if (!raw) return '';
  if (typeof raw === 'string') return raw;
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'toDate' in raw &&
    typeof (raw as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return '';
    }
  }
  return '';
}

function parsePaymentSettingsDoc(raw: DocumentData): PaymentSettingsRecord {
  const empty = createEmptyPaymentSettings();
  return {
    id: 'current',
    orangeMoney: parseOperatorMap(raw.orangeMoney),
    moovMoney: parseOperatorMap(raw.moovMoney),
    instructions: asString(raw.instructions).trim().slice(0, 500),
    paymentSystemEnabled: Boolean(raw.paymentSystemEnabled),
    updatedByUid: asString(raw.updatedByUid).trim(),
    updatedAt: formatPaymentSettingsTimestamp(raw.updatedAt) || empty.updatedAt,
  };
}

/**
 * Public-safe listener for active Orange Money BF / Moov Money BF reception numbers.
 * Never returns admin UIDs, history, or unconfigured/inactive numbers.
 */
export function subscribePublicPaymentConfig(
  onUpdate: (config: PublicPaymentConfig | null) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'paymentSettings', 'public'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data();
      onUpdate({
        orangeMoney: parseOperatorMap(data.orangeMoney),
        moovMoney: parseOperatorMap(data.moovMoney),
        paymentSystemActive: Boolean(data.paymentSystemEnabled),
        instructions: asString(data.instructions).trim().slice(0, 500),
      });
    },
    () => {
      // Hors ligne ou non configuré : aucune fuite ni valeur fictive
    },
  );
}

/**
 * Admin-only real-time listener for full payment reception config and immutable history.
 */
export function subscribeAdminPaymentSettings(params: {
  onSettings: (settings: PaymentSettingsRecord) => void;
  onHistory: (entries: PaymentSettingsHistoryEntry[]) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const unsubCurrent = onSnapshot(
    doc(db, 'paymentSettings', 'current'),
    (snap) => {
      if (!snap.exists()) {
        params.onSettings(createEmptyPaymentSettings());
        return;
      }
      params.onSettings(parsePaymentSettingsDoc(snap.data()));
    },
    (err) => {
      params.onError?.(err);
    },
  );

  const historyQuery = query(
    collection(db, 'paymentSettings', 'current', 'history'),
    orderBy('createdAt', 'desc'),
    limit(25),
  );
  const unsubHistory = onSnapshot(
    historyQuery,
    (snap) => {
      const items: PaymentSettingsHistoryEntry[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: asString(data.id) || d.id,
          orangeMoney: parseOperatorMap(data.orangeMoney),
          moovMoney: parseOperatorMap(data.moovMoney),
          paymentSystemEnabled: Boolean(data.paymentSystemEnabled),
          changeSummary: asString(data.changeSummary).trim(),
          changedByUid: asString(data.changedByUid).trim(),
          changedByEmailMasked: asString(data.changedByEmailMasked).trim() || 'admin',
          createdAt: formatPaymentSettingsTimestamp(data.createdAt),
        };
      });
      params.onHistory(items);
    },
    (err) => {
      params.onError?.(err);
    },
  );

  return () => {
    unsubCurrent();
    unsubHistory();
  };
}

/**
 * Saves Orange Money BF & Moov Money BF reception numbers, publishes only active verified
 * operators to public config, and appends an immutable history record atomically.
 * Never allows enabling the payment system until BOTH operators are validly configured.
 */
export async function saveCloudPaymentSettings(params: {
  adminUid: string;
  adminEmail?: string | null;
  orangeMoney: { number: string; beneficiaryName: string; active: boolean };
  moovMoney: { number: string; beneficiaryName: string; active: boolean };
  instructions: string;
  paymentSystemEnabled: boolean;
  previous?: PaymentSettingsRecord | null;
}): Promise<{ saved: PaymentSettingsRecord; publicConfig: PublicPaymentConfig }> {
  const { adminUid, adminEmail, instructions, previous } = params;

  const normalizeOp = (
    label: 'Orange Money BF' | 'Moov Money BF',
    op: { number: string; beneficiaryName: string; active: boolean },
  ) => {
    const rawNum = op.number.trim();
    let formattedNumber = '';
    if (rawNum) {
      const check = validateBfMobileMoneyNumber(rawNum);
      if (!check.ok) {
        throw new Error(`${label} : ${check.error}`);
      }
      formattedNumber = check.display;
    }
    return {
      number: formattedNumber,
      beneficiaryName: op.beneficiaryName.trim().slice(0, 120),
      active: Boolean(formattedNumber) && Boolean(op.active),
    };
  };

  const orangeClean = normalizeOp('Orange Money BF', params.orangeMoney);
  const moovClean = normalizeOp('Moov Money BF', params.moovMoney);
  const instructionsClean = instructions.trim().slice(0, 500);

  const readiness = areBothOperatorsConfigured({
    orangeMoney: orangeClean,
    moovMoney: moovClean,
  });

  if (params.paymentSystemEnabled && !readiness.ready) {
    throw new Error(
      `Configuration incomplète : les deux opérateurs (Orange Money BF et Moov Money BF) doivent être renseignés avant d’activer le système de paiement (manquant : ${readiness.missingOperators.join(', ')}).`,
    );
  }
  if (params.paymentSystemEnabled && !orangeClean.active && !moovClean.active) {
    throw new Error(
      'Activez au moins un des deux opérateurs (Orange Money BF ou Moov Money BF) pour ouvrir les paiements.',
    );
  }

  const effectiveEnabled = Boolean(
    params.paymentSystemEnabled && readiness.ready && (orangeClean.active || moovClean.active),
  );

  const draftRecord: PaymentSettingsRecord = {
    id: 'current',
    orangeMoney: orangeClean,
    moovMoney: moovClean,
    instructions: instructionsClean,
    paymentSystemEnabled: effectiveEnabled,
    updatedByUid: adminUid,
    updatedAt: new Date().toISOString(),
  };

  const publicConfig = extractPublicPaymentConfig(draftRecord);

  const changes: string[] = [];
  if (
    previous?.orangeMoney.number !== orangeClean.number ||
    previous?.orangeMoney.active !== orangeClean.active ||
    previous?.orangeMoney.beneficiaryName !== orangeClean.beneficiaryName
  ) {
    changes.push(
      `Orange Money BF : ${orangeClean.number || 'vide'} (${orangeClean.active ? 'actif' : 'inactif'})`,
    );
  }
  if (
    previous?.moovMoney.number !== moovClean.number ||
    previous?.moovMoney.active !== moovClean.active ||
    previous?.moovMoney.beneficiaryName !== moovClean.beneficiaryName
  ) {
    changes.push(
      `Moov Money BF : ${moovClean.number || 'vide'} (${moovClean.active ? 'actif' : 'inactif'})`,
    );
  }
  if (previous?.paymentSystemEnabled !== effectiveEnabled) {
    changes.push(effectiveEnabled ? 'Système de paiement activé' : 'Système de paiement désactivé');
  }
  if (previous?.instructions !== instructionsClean) {
    changes.push('Instructions de paiement mises à jour');
  }
  const changeSummary = (changes.join(' · ') || 'Configuration de paiement enregistrée').slice(
    0,
    300,
  );

  const historyId = sanitizeId(`PSET-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, `PSET-${Date.now()}`);

  const batch = writeBatch(db);
  batch.set(doc(db, 'paymentSettings', 'current'), {
    id: 'current',
    orangeMoney: orangeClean,
    moovMoney: moovClean,
    instructions: instructionsClean,
    paymentSystemEnabled: effectiveEnabled,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'paymentSettings', 'public'), {
    id: 'public',
    orangeMoney: publicConfig.orangeMoney,
    moovMoney: publicConfig.moovMoney,
    instructions: publicConfig.instructions ?? '',
    paymentSystemEnabled: publicConfig.paymentSystemActive,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'paymentSettings', 'current', 'history', historyId), {
    id: historyId,
    orangeMoney: orangeClean,
    moovMoney: moovClean,
    paymentSystemEnabled: effectiveEnabled,
    changeSummary,
    changedByUid: adminUid,
    changedByEmailMasked: maskAdminEmailForHistory(adminEmail),
    createdAt: serverTimestamp(),
  });

  try {
    const publicPlatformSnap = await getDoc(doc(db, 'platformConfig', 'public'));
    if (publicPlatformSnap.exists()) {
      batch.update(doc(db, 'platformConfig', 'public'), {
        paymentOperators: {
          orangeMoney: publicConfig.orangeMoney,
          moovMoney: publicConfig.moovMoney,
          paymentSystemActive: publicConfig.paymentSystemActive,
          instructions: publicConfig.instructions ?? '',
        },
        updatedByUid: adminUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non bloquant : paymentSettings/public reste la source active
  }

  try {
    await batch.commit();
    return { saved: draftRecord, publicConfig };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'paymentSettings/current');
  }
}


