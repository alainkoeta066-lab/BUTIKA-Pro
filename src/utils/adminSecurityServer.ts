import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extractBearerToken,
  type HttpRequestLike,
  type HttpResponseLike,
  type VerifiedFirebaseUser,
} from './assistantSecurity.ts';
import type {
  AdminIamCapabilities,
  AdminServerDiagnostics,
  PlatformUserRole,
} from '../types/boutika.ts';

export const ADMIN_OWNER_EMAIL = 'alainkoeta066@gmail.com';
export const ADMIN_SESSION_TTL_MS = 30 * 60 * 1000;
export const ADMIN_INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;
export const ADMIN_MAX_FAILED_ATTEMPTS = 5;
export const ADMIN_LOCKOUT_MS = 15 * 60 * 1000;
export const ADMIN_PASSCODE_MIN_LENGTH = 8;
export const ADMIN_MAX_EVENTS = 120;

export const DEFAULT_NO_IAM_CAPABILITIES: AdminIamCapabilities = {
  mode: 'no-iam-idtoken-only',
  idTokenVerificationEnabled: true,
  revocationCheckEnabled: false,
  customClaimsWriteEnabled: false,
  adminFirestoreSdkEnabled: false,
  ownerVerificationSources: [
    'Firebase ID Token (verifyIdToken)',
    'email_verified === true',
    'ADMIN_OWNER_EMAIL / ADMIN_OWNER_UID serveur',
    'Custom Claims (lecture si présents)',
    'HMAC-SHA256 X-Admin-Session (session unique) + Code Maître scrypt',
  ],
  limitations: [
    'Mode sans IAM actif : verifyIdToken(token) vérifie la signature RSA et l’expiration localement sans verifyIdToken(token, true) (vérification de révocation Firebase en temps réel inactive).',
    'Écriture automatique des Custom Claims (platformOwner / role) indisponible sans rôle IAM Firebase Auth Admin.',
    'Le registre APK et le hash du Code Maître utilisent Firebase Admin Firestore lorsque le compte de service Cloud Run est configuré ; les autres opérations admin restent soumises aux contrôles Firebase ID Token et règles Firestore.',
  ],
  requiredIamRolesForFullAdminSdk: [
    'roles/firebaseauth.viewer (vérification révocation temps réel)',
    'roles/firebaseauth.admin (écriture Custom Claims)',
    'roles/datastore.user (accès serveur Firebase Admin Firestore)',
  ],
};

export type AdminSecurityEventType =
  | 'OWNER_ACCESS_DENIED'
  | 'PASSCODE_CONFIGURED'
  | 'PASSCODE_CHANGED'
  | 'ADMIN_LOGIN_SUCCESS'
  | 'ADMIN_LOGIN_FAILED'
  | 'ADMIN_BRUTE_FORCE_LOCKED'
  | 'ADMIN_CONCURRENT_ATTEMPT'
  | 'ADMIN_SESSION_REPLACED'
  | 'ADMIN_SESSION_EXPIRED'
  | 'ADMIN_LOGOUT';

export interface AdminSecurityEvent {
  id: string;
  timestamp: string;
  type: AdminSecurityEventType;
  actorEmail: string;
  severity: 'info' | 'warning' | 'critical';
  detail: string;
}

export interface PersistedPasscodeRecord {
  salt: string;
  hash: string;
  updatedAt: string;
}

export interface AdminPasscodeStorage {
  load(): Promise<PersistedPasscodeRecord | null>;
  save(record: PersistedPasscodeRecord): Promise<void>;
  isFirestoreActive?: () => boolean;
}

export interface AdminSessionPayload {
  uid: string;
  email: string;
  iat: number;
  exp: number;
  jti: string;
}

interface ActiveAdminSession {
  jti: string;
  uid: string;
  email: string;
  iat: number;
  exp: number;
  lastActivityAt: number;
}

interface FailedAttemptBucket {
  count: number;
  lockedUntil: number;
}

export interface AdminSecurityManagerOptions {
  verifyIdToken: (token: string) => Promise<VerifiedFirebaseUser>;
  ownerEmail?: string;
  ownerUid?: string;
  checkFirestoreAdminDoc?: (uid: string, idToken: string) => Promise<boolean>;
  iamCapabilities?: AdminIamCapabilities;
  isAdminFirestoreSdkEnabled?: () => boolean;
  getRuntimeDiagnostics?: () => Partial<AdminServerDiagnostics>;
  onSecurityEvent?: (event: AdminSecurityEvent) => void;
  envPasscode?: string;
  sessionSecret?: string;
  passcodeStorage?: AdminPasscodeStorage;
  stateFilePath?: string;
  sessionTtlMs?: number;
  inactivityTimeoutMs?: number;
  maxFailedAttempts?: number;
  lockoutMs?: number;
  now?: () => number;
}

function normalizeEmail(email: string | undefined | null): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function getHeaderSingle(
  headers: Record<string, string | string[] | undefined>,
  targetName: string,
): string | undefined {
  const lower = targetName.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64');
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function hashPasscodeWithSalt(passcode: string, salt: string): string {
  return crypto.scryptSync(passcode, salt, 64).toString('hex');
}

function verifyPasscodeAgainstRecord(passcode: string, record: PersistedPasscodeRecord): boolean {
  const derivedHex = hashPasscodeWithSalt(passcode, record.salt);
  const derivedBuf = Buffer.from(derivedHex, 'hex');
  const storedBuf = Buffer.from(record.hash, 'hex');
  if (derivedBuf.length !== storedBuf.length || storedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(derivedBuf, storedBuf);
}

export function maskEmailForAudit(email: string | undefined): string {
  const clean = normalizeEmail(email);
  if (!clean || !clean.includes('@')) return 'inconnu';
  const [local, domain] = clean.split('@');
  if (local.length <= 2) return `${local[0] ?? '*'}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

function classifyVerifyTokenError(err: unknown): {
  status: 401 | 503;
  code: 'FIREBASE_CONFIG_MISSING' | 'TOKEN_REVOKED' | 'INVALID_TOKEN';
  error: string;
} {
  const errCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  if (errCode === 'FIREBASE_CONFIG_MISSING') {
    return {
      status: 503,
      code: 'FIREBASE_CONFIG_MISSING',
      error: 'Configuration Firebase absente ou invalide côté serveur (firebase-applet-config.json).',
    };
  }
  if (
    errCode === 'TOKEN_REVOKED' ||
    errCode === 'auth/id-token-revoked' ||
    errCode === 'auth/user-disabled'
  ) {
    return {
      status: 401,
      code: 'TOKEN_REVOKED',
      error: 'Ce jeton Google a été révoqué ou désactivé. Reconnectez-vous.',
    };
  }
  return {
    status: 401,
    code: 'INVALID_TOKEN',
    error: 'Session Google invalide ou expirée.',
  };
}

export function createAdminSecurityManager(options: AdminSecurityManagerOptions) {
  const ownerEmail = normalizeEmail(
    typeof options.ownerEmail === 'string' && options.ownerEmail.trim().length > 0
      ? options.ownerEmail
      : ADMIN_OWNER_EMAIL,
  );
  const configuredOwnerUid = typeof options.ownerUid === 'string' ? options.ownerUid.trim() : '';
  const baseIamCapabilities = options.iamCapabilities ?? DEFAULT_NO_IAM_CAPABILITIES;
  const envPasscodeRaw = (options.envPasscode ?? '').trim();
  const hasEnvPasscode = envPasscodeRaw.length >= ADMIN_PASSCODE_MIN_LENGTH;
  const sessionSecret =
    (options.sessionSecret ?? '').trim() || crypto.randomBytes(32).toString('hex');
  const stateFilePath =
    options.stateFilePath ?? path.resolve(process.cwd(), '.boutika-admin-security.json');
  const sessionTtlMs = Math.max(60_000, options.sessionTtlMs ?? ADMIN_SESSION_TTL_MS);
  const inactivityTimeoutMs = Math.max(
    30_000,
    Math.min(sessionTtlMs, options.inactivityTimeoutMs ?? ADMIN_INACTIVITY_TIMEOUT_MS),
  );
  const maxFailedAttempts = Math.max(3, options.maxFailedAttempts ?? ADMIN_MAX_FAILED_ATTEMPTS);
  const lockoutMs = Math.max(60_000, options.lockoutMs ?? ADMIN_LOCKOUT_MS);
  const now = options.now ?? (() => Date.now());

  const failedBuckets = new Map<string, FailedAttemptBucket>();
  const revokedJtis = new Set<string>();
  const securityEvents: AdminSecurityEvent[] = [];
  let activeSession: ActiveAdminSession | null = null;
  let sessionMutex: Promise<void> = Promise.resolve();

  const withSessionLock = async <T>(fn: () => Promise<T>): Promise<T> => {
    const previous = sessionMutex;
    let release!: () => void;
    sessionMutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  };

  const pushEvent = (entry: Omit<AdminSecurityEvent, 'id' | 'timestamp'>) => {
    const evt: AdminSecurityEvent = {
      id: `SEC-${now()}-${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date(now()).toISOString(),
      ...entry,
    };
    securityEvents.unshift(evt);
    if (securityEvents.length > ADMIN_MAX_EVENTS) {
      securityEvents.length = ADMIN_MAX_EVENTS;
    }
    options.onSecurityEvent?.(evt);
  };

  const tmpFallbackPath = path.join(
    os.tmpdir(),
    `.boutika-admin-sec-${crypto.createHash('sha256').update(stateFilePath).digest('hex').slice(0, 12)}.json`,
  );
  let activeWritablePath = stateFilePath;
  let memoryPasscodeRecord: PersistedPasscodeRecord | null = null;
  let storagePasscodeRecord: PersistedPasscodeRecord | null = null;
  let passcodeStorageLoaded = false;
  let passcodeStorageLoadPromise: Promise<boolean> | null = null;

  const ensurePasscodeStorageLoaded = async (): Promise<boolean> => {
    if (!options.passcodeStorage || passcodeStorageLoaded) return true;
    if (passcodeStorageLoadPromise) return passcodeStorageLoadPromise;
    passcodeStorageLoadPromise = (async () => {
      try {
        storagePasscodeRecord = await options.passcodeStorage!.load();
        if (storagePasscodeRecord) {
          memoryPasscodeRecord = storagePasscodeRecord;
        } else {
          // One-time migration: if an older persistent deployment still has the
          // local hash file, copy the salted hash to Firestore before relying on it.
          const legacyRecord = readPersistedRecord();
          if (legacyRecord) {
            await options.passcodeStorage!.save(legacyRecord);
            storagePasscodeRecord = legacyRecord;
            memoryPasscodeRecord = legacyRecord;
            console.info('[admin-security] Ancien hash du Code Maître migré vers Firestore.');
          }
        }
        passcodeStorageLoaded = true;
        return true;
      } catch (err) {
        console.error('[admin-security] Lecture du code maître dans Firestore impossible:', err);
        passcodeStorageLoadPromise = null;
        return false;
      }
    })();
    return passcodeStorageLoadPromise;
  };

  const readPersistedRecord = (): PersistedPasscodeRecord | null => {
    if (storagePasscodeRecord) return storagePasscodeRecord;
    const candidates =
      activeWritablePath === stateFilePath ? [stateFilePath, tmpFallbackPath] : [activeWritablePath];
    for (const filePath of candidates) {
      try {
        if (!fs.existsSync(filePath)) continue;
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedPasscodeRecord>;
        if (
          typeof parsed.salt === 'string' &&
          parsed.salt.length >= 16 &&
          typeof parsed.hash === 'string' &&
          parsed.hash.length >= 64
        ) {
          return {
            salt: parsed.salt,
            hash: parsed.hash,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
          };
        }
      } catch {
        // Essaie l'emplacement suivant
      }
    }
    return memoryPasscodeRecord;
  };

  const writePersistedRecord = async (passcode: string): Promise<PersistedPasscodeRecord> => {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscodeWithSalt(passcode, salt);
    const record: PersistedPasscodeRecord = {
      salt,
      hash,
      updatedAt: new Date(now()).toISOString(),
    };
    if (options.passcodeStorage) {
      await options.passcodeStorage.save(record);
      memoryPasscodeRecord = record;
      storagePasscodeRecord = record;
      passcodeStorageLoaded = true;
      return record;
    }

    memoryPasscodeRecord = record;
    const serialized = JSON.stringify(record, null, 2);
    try {
      fs.writeFileSync(stateFilePath, serialized, { encoding: 'utf8', mode: 0o600 });
      activeWritablePath = stateFilePath;
    } catch {
      try {
        fs.writeFileSync(tmpFallbackPath, serialized, { encoding: 'utf8', mode: 0o600 });
        activeWritablePath = tmpFallbackPath;
      } catch {
        // Conservé en mémoire serveur si le système de fichiers est entièrement en lecture seule
      }
    }
    return record;
  };

  const isPasscodeConfigured = (): boolean => {
    return hasEnvPasscode || readPersistedRecord() !== null;
  };

  const getDiagnostics = (): AdminServerDiagnostics => {
    const runtime = options.getRuntimeDiagnostics?.() ?? {};
    const usingFirestoreStorage =
      storagePasscodeRecord !== null &&
      (options.passcodeStorage?.isFirestoreActive ? options.passcodeStorage.isFirestoreActive() : true);
    const passcodeSource: 'env' | 'local-vault' | 'firestore' | 'unconfigured' =
      usingFirestoreStorage
        ? 'firestore'
        : readPersistedRecord() !== null
          ? 'local-vault'
          : hasEnvPasscode
            ? 'env'
            : 'unconfigured';
    return {
      firebaseConfigLoaded: runtime.firebaseConfigLoaded ?? true,
      firebaseAdminInitialized: runtime.firebaseAdminInitialized ?? true,
      verifyIdTokenOperational: runtime.verifyIdTokenOperational ?? true,
      revocationCheckOperational:
        runtime.revocationCheckOperational ?? baseIamCapabilities.revocationCheckEnabled,
      adminFirestoreRestConfigured: runtime.adminFirestoreRestConfigured ?? true,
      activeSessionEnforced: true,
      inactivityTimeoutMinutes: Math.round(inactivityTimeoutMs / 60_000),
      maxSessionMinutes: Math.round(sessionTtlMs / 60_000),
      passcodeSource,
      lastCheckedAt: new Date(now()).toISOString(),
    };
  };

  const getIamCapabilities = (): AdminIamCapabilities => {
    const diagnostics = getDiagnostics();
    return {
      ...baseIamCapabilities,
      adminFirestoreSdkEnabled:
        options.isAdminFirestoreSdkEnabled?.() ?? baseIamCapabilities.adminFirestoreSdkEnabled,
      revocationCheckEnabled: diagnostics.revocationCheckOperational,
      diagnostics,
    };
  };

  const verifyMasterPasscode = (candidate: string): boolean => {
    if (!candidate || candidate.length < ADMIN_PASSCODE_MIN_LENGTH) return false;
    const stored = readPersistedRecord();
    if (stored) return verifyPasscodeAgainstRecord(candidate, stored);
    if (hasEnvPasscode) return constantTimeStringEqual(candidate, envPasscodeRaw);
    return false;
  };

  const isActiveSessionAlive = (session: ActiveAdminSession | null, currentTime: number): boolean => {
    if (!session) return false;
    if (revokedJtis.has(session.jti)) return false;
    if (session.exp <= currentTime) return false;
    if (currentTime - session.lastActivityAt > inactivityTimeoutMs) return false;
    return true;
  };

  const pruneExpiredActiveSession = (): void => {
    if (!activeSession) return;
    const currentTime = now();
    if (isActiveSessionAlive(activeSession, currentTime)) return;
    const expiredByInactivity = currentTime - activeSession.lastActivityAt > inactivityTimeoutMs;
    const actorEmail = maskEmailForAudit(activeSession.email);
    revokedJtis.add(activeSession.jti);
    activeSession = null;
    pushEvent({
      type: 'ADMIN_SESSION_EXPIRED',
      actorEmail,
      severity: 'info',
      detail: expiredByInactivity
        ? `Session Admin expirée automatiquement après ${Math.round(inactivityTimeoutMs / 60_000)} min d’inactivité.`
        : `Session Admin expirée (durée maximale de ${Math.round(sessionTtlMs / 60_000)} min atteinte).`,
    });
  };

  const signAdminSession = (user: VerifiedFirebaseUser): { token: string; expiresAt: number } => {
    const iat = now();
    const exp = iat + sessionTtlMs;
    const jti = crypto.randomBytes(16).toString('hex');
    const normalizedEmail = normalizeEmail(user.email);
    const payload: AdminSessionPayload = {
      uid: user.uid,
      email: normalizedEmail,
      iat,
      exp,
      jti,
    };
    activeSession = {
      jti,
      uid: user.uid,
      email: normalizedEmail,
      iat,
      exp,
      lastActivityAt: iat,
    };
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signature = crypto
      .createHmac('sha256', sessionSecret)
      .update(encodedPayload, 'utf8')
      .digest();
    const token = `${encodedPayload}.${base64UrlEncode(signature)}`;
    return { token, expiresAt: exp };
  };

  const verifyAdminSessionToken = (
    token: string | undefined,
    user: VerifiedFirebaseUser,
    opts?: { touchActivity?: boolean },
  ):
    | { valid: true; payload: AdminSessionPayload }
    | {
        valid: false;
        code: 'ADMIN_SESSION_REQUIRED' | 'ADMIN_SESSION_EXPIRED' | 'ADMIN_SESSION_REVOKED';
        reason: string;
      } => {
    if (!token || typeof token !== 'string') {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Jeton de session Admin absent.',
      };
    }
    const parts = token.trim().split('.');
    if (parts.length !== 2) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Format de session Admin invalide.',
      };
    }
    const [encodedPayload, encodedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', sessionSecret)
      .update(encodedPayload, 'utf8')
      .digest();
    const actualSig = base64UrlDecode(encodedSig);
    if (!actualSig || actualSig.length !== expectedSig.length) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Signature Admin invalide.',
      };
    }
    if (!crypto.timingSafeEqual(actualSig, expectedSig)) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Signature Admin altérée.',
      };
    }
    const rawPayloadBuf = base64UrlDecode(encodedPayload);
    if (!rawPayloadBuf) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Session Admin illisible.',
      };
    }
    let parsed: AdminSessionPayload;
    try {
      parsed = JSON.parse(rawPayloadBuf.toString('utf8')) as AdminSessionPayload;
    } catch {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Session Admin corrompue.',
      };
    }
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.jti !== 'string'
    ) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Champs session Admin manquants.',
      };
    }
    if (revokedJtis.has(parsed.jti)) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REVOKED',
        reason: 'Session Admin verrouillée, remplacée ou révoquée.',
      };
    }
    const currentTime = now();
    if (parsed.exp <= currentTime) {
      if (activeSession?.jti === parsed.jti) {
        pruneExpiredActiveSession();
      }
      return {
        valid: false,
        code: 'ADMIN_SESSION_EXPIRED',
        reason: 'Session Admin expirée (30 min écoulées).',
      };
    }
    if (parsed.uid !== user.uid || normalizeEmail(parsed.email) !== normalizeEmail(user.email)) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REQUIRED',
        reason: 'Session Admin liée à un autre compte.',
      };
    }
    if (!activeSession || activeSession.jti !== parsed.jti) {
      return {
        valid: false,
        code: 'ADMIN_SESSION_REVOKED',
        reason: 'Cette session Admin n’est plus active ou a été remplacée par une autre connexion.',
      };
    }
    if (currentTime - activeSession.lastActivityAt > inactivityTimeoutMs) {
      pruneExpiredActiveSession();
      return {
        valid: false,
        code: 'ADMIN_SESSION_EXPIRED',
        reason: 'Session Admin expirée après inactivité. Reconnectez-vous avec votre Code Maître.',
      };
    }
    if (opts?.touchActivity !== false) {
      activeSession.lastActivityAt = currentTime;
    }
    return { valid: true, payload: parsed };
  };

  const resolveUserOwnerStatus = async (
    user: VerifiedFirebaseUser,
    idToken: string,
  ): Promise<{
    authorized: boolean;
    role: PlatformUserRole;
    verifiedVia: string[];
  }> => {
    if (!user.uid || !user.emailVerified) {
      return {
        authorized: false,
        role: user.role === 'employee' ? 'employee' : 'merchant',
        verifiedVia: [],
      };
    }

    const actorEmail = normalizeEmail(user.email);
    const verifiedVia: string[] = [];

    const hasPlatformClaim = user.platformOwner === true || user.role === 'platform_owner';
    if (hasPlatformClaim) {
      verifiedVia.push('custom_claims');
    }

    const emailMatchesOwner = actorEmail.length > 0 && actorEmail === ownerEmail;
    if (emailMatchesOwner) {
      verifiedVia.push('owner_email_verified');
    }

    let firestoreAdminVerified = false;
    if (options.checkFirestoreAdminDoc) {
      try {
        firestoreAdminVerified = await options.checkFirestoreAdminDoc(user.uid, idToken);
        if (firestoreAdminVerified) {
          verifiedVia.push('firestore_admins_doc');
        }
      } catch {
        firestoreAdminVerified = false;
      }
    }

    const uidMatchesEnv = !configuredOwnerUid || user.uid === configuredOwnerUid;
    if (configuredOwnerUid && user.uid === configuredOwnerUid) {
      verifiedVia.push('owner_uid_match');
    }

    // Bloque explicitement les employés (même si email/claim usurpé) et tout commerçant autre que le propriétaire vérifié
    const explicitNonOwnerClaim =
      user.role === 'employee' ||
      (user.role === 'merchant' && user.platformOwner !== true && !emailMatchesOwner);

    // Verrouillage strict sur un compte Google propriétaire unique (e-mail vérifié obligatoire + UID si configuré)
    const authorized =
      !explicitNonOwnerClaim &&
      emailMatchesOwner &&
      uidMatchesEnv;

    if (authorized) {
      return {
        authorized: true,
        role: 'platform_owner',
        verifiedVia,
      };
    }

    return {
      authorized: false,
      role: user.role === 'employee' ? 'employee' : 'merchant',
      verifiedVia: [],
    };
  };

  const authenticateSignedInUser = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<{ user: VerifiedFirebaseUser; idToken: string } | null> => {
    const bearer = extractBearerToken(getHeaderSingle(req.headers, 'authorization'));
    if (!bearer) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Jeton d’authentification Google requis.',
      });
      return null;
    }

    let user: VerifiedFirebaseUser;
    try {
      user = await options.verifyIdToken(bearer);
    } catch (err) {
      const classified = classifyVerifyTokenError(err);
      res.status(classified.status).json({
        ok: false,
        code: classified.code,
        error: classified.error,
      });
      return null;
    }

    if (!user.uid || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        code: 'UNVERIFIED_ACCOUNT',
        error: 'Compte Google vérifié requis.',
      });
      return null;
    }

    return { user, idToken: bearer };
  };

  const authenticateOwnerFirebaseWithToken = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<{ user: VerifiedFirebaseUser; idToken: string; verifiedVia: string[] } | null> => {
    const bearer = extractBearerToken(getHeaderSingle(req.headers, 'authorization'));
    if (!bearer) {
      res.status(401).json({
        ok: false,
        authorized: false,
        code: 'AUTH_REQUIRED',
        error: 'Connexion Google propriétaire requise pour accéder au portail d’administration.',
      });
      return null;
    }

    let user: VerifiedFirebaseUser;
    try {
      user = await options.verifyIdToken(bearer);
    } catch (err) {
      const classified = classifyVerifyTokenError(err);
      res.status(classified.status).json({
        ok: false,
        authorized: false,
        code: classified.code,
        error: classified.error,
      });
      return null;
    }

    const roleResolution = await resolveUserOwnerStatus(user, bearer);
    if (!roleResolution.authorized) {
      pushEvent({
        type: 'OWNER_ACCESS_DENIED',
        actorEmail: maskEmailForAudit(user.email),
        severity: 'critical',
        detail: `Tentative d'accès console Admin refusée (${
          !user.emailVerified
            ? 'email non vérifié'
            : roleResolution.role === 'employee'
              ? 'compte employé'
              : 'compte commerçant / non propriétaire'
        }).`,
      });
      res.status(403).json({
        ok: false,
        authorized: false,
        code: !user.emailVerified ? 'EMAIL_NOT_VERIFIED' : 'OWNER_ONLY_DENIED',
        role: roleResolution.role,
        error:
          'Accès strictement refusé : cette console est exclusivement réservée au propriétaire de BOUTIKA-GESTION.',
      });
      return null;
    }

    return { user, idToken: bearer, verifiedVia: roleResolution.verifiedVia };
  };

  const authenticateOwnerFirebase = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<VerifiedFirebaseUser | null> => {
    const authResult = await authenticateOwnerFirebaseWithToken(req, res);
    return authResult ? authResult.user : null;
  };

  const authenticateOwnerSession = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<{
    user: VerifiedFirebaseUser;
    idToken: string;
    sessionPayload: AdminSessionPayload;
    verifiedVia: string[];
  } | null> => {
    const authResult = await authenticateOwnerFirebaseWithToken(req, res);
    if (!authResult) return null;

    const adminHeader = getHeaderSingle(req.headers, 'x-admin-session');
    const sessionCheck = verifyAdminSessionToken(adminHeader, authResult.user);
    if (!sessionCheck.valid) {
      res.status(401).json({
        ok: false,
        code: sessionCheck.code,
        error: sessionCheck.reason,
      });
      return null;
    }

    return {
      user: authResult.user,
      idToken: authResult.idToken,
      sessionPayload: sessionCheck.payload,
      verifiedVia: authResult.verifiedVia,
    };
  };

  const getLockoutState = (
    key: string,
  ): { locked: boolean; retryAfterSeconds: number; lockedUntil: number } => {
    const bucket = failedBuckets.get(key);
    if (!bucket) return { locked: false, retryAfterSeconds: 0, lockedUntil: 0 };
    if (bucket.lockedUntil > now()) {
      return {
        locked: true,
        retryAfterSeconds: Math.ceil((bucket.lockedUntil - now()) / 1000),
        lockedUntil: bucket.lockedUntil,
      };
    }
    if (bucket.lockedUntil > 0 && bucket.lockedUntil <= now()) {
      failedBuckets.delete(key);
    }
    return { locked: false, retryAfterSeconds: 0, lockedUntil: 0 };
  };

  const recordFailure = (key: string, actorEmail: string) => {
    const prev = failedBuckets.get(key) ?? { count: 0, lockedUntil: 0 };
    const nextCount = prev.count + 1;
    if (nextCount >= maxFailedAttempts) {
      const lockedUntil = now() + lockoutMs;
      failedBuckets.set(key, { count: nextCount, lockedUntil });
      pushEvent({
        type: 'ADMIN_BRUTE_FORCE_LOCKED',
        actorEmail,
        severity: 'critical',
        detail: `Verrouillage sécurité déclenché après ${nextCount} codes Maître erronés (15 min).`,
      });
      return { locked: true, attemptsRemaining: 0, lockedUntil };
    }
    failedBuckets.set(key, { count: nextCount, lockedUntil: 0 });
    pushEvent({
      type: 'ADMIN_LOGIN_FAILED',
      actorEmail,
      severity: 'warning',
      detail: `Code Maître Admin incorrect (tentative ${nextCount}/${maxFailedAttempts}).`,
    });
    return {
      locked: false,
      attemptsRemaining: maxFailedAttempts - nextCount,
      lockedUntil: 0,
    };
  };

  const evaluateOwnerVerificationRequest = async (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ): Promise<void> => {
    const iamCapabilities = getIamCapabilities();
    const bearer = extractBearerToken(getHeaderSingle(req.headers, 'authorization'));
    const isDirectAdminProbe = getHeaderSingle(req.headers, 'x-admin-surface') === 'direct-url';

    if (!bearer) {
      res.status(401).json({
        ok: false,
        authorized: false,
        role: 'unauthenticated' as PlatformUserRole,
        code: 'AUTH_REQUIRED',
        error: 'Connexion Google requise pour vérifier le rôle serveur.',
        iamCapabilities,
      });
      return;
    }

    let user: VerifiedFirebaseUser;
    try {
      user = await options.verifyIdToken(bearer);
    } catch (err) {
      const classified = classifyVerifyTokenError(err);
      res.status(classified.status).json({
        ok: false,
        authorized: false,
        role: 'unauthenticated' as PlatformUserRole,
        code: classified.code,
        error: classified.error,
        iamCapabilities: getIamCapabilities(),
      });
      return;
    }

    const updatedCapabilities = getIamCapabilities();
    if (!user.uid || !user.emailVerified) {
      pushEvent({
        type: 'OWNER_ACCESS_DENIED',
        actorEmail: maskEmailForAudit(user.email),
        severity: 'critical',
        detail: `Vérification propriétaire refusée (e-mail non vérifié${
          isDirectAdminProbe ? ' via /admin' : ''
        }).`,
      });
      res.status(403).json({
        ok: false,
        authorized: false,
        role: (user.role === 'employee' ? 'employee' : 'merchant') as PlatformUserRole,
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Adresse e-mail Google non vérifiée. Vérifiez votre compte avant de continuer.',
        iamCapabilities: updatedCapabilities,
      });
      return;
    }

    const resolution = await resolveUserOwnerStatus(user, bearer);
    if (!resolution.authorized) {
      pushEvent({
        type: 'OWNER_ACCESS_DENIED',
        actorEmail: maskEmailForAudit(user.email),
        severity: 'critical',
        detail: `${
          isDirectAdminProbe ? 'Accès direct URL /admin' : 'Vérification propriétaire'
        } refusé pour le rôle ${resolution.role}.`,
      });
      res.status(403).json({
        ok: false,
        authorized: false,
        role: resolution.role,
        code: 'ADMIN_FORBIDDEN',
        error:
          'Accès strictement refusé : ce compte n’est pas autorisé à administrer la plateforme BOUTIKA-GESTION.',
        iamCapabilities: updatedCapabilities,
      });
      return;
    }

    if (!(await ensurePasscodeStorageLoaded())) {
      res.status(503).json({
        ok: false,
        code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE',
        error: 'Le stockage sécurisé du Code Maître est temporairement indisponible.',
      });
      return;
    }

    pruneExpiredActiveSession();

    res.status(200).json({
      ok: true,
      authorized: true,
      code: 'ADMIN_VERIFIED',
      message: 'Compte propriétaire vérifié côté serveur.',
      role: resolution.role,
      uid: user.uid,
      emailMasked: maskEmailForAudit(user.email),
      verifiedVia: resolution.verifiedVia,
      passcodeConfigured: isPasscodeConfigured(),
      sessionRequired: true,
      anotherSessionActive: isActiveSessionAlive(activeSession, now()),
      iamCapabilities: updatedCapabilities,
    });
  };

  return {
    verifyAdminSessionToken,
    authenticateSignedInUser,
    authenticateOwnerFirebase,
    authenticateOwnerFirebaseWithToken,
    authenticateOwnerSession,
    resolveUserOwnerStatus,
    pushSecurityEvent: pushEvent,
    getSecurityEvents: () => [...securityEvents],
    getIamCapabilities,

    handleVerifyOwner: evaluateOwnerVerificationRequest,
    handleRoleStatus: evaluateOwnerVerificationRequest,

    handleStatus: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const user = await authenticateOwnerFirebase(req, res);
      if (!user) return;
      if (!(await ensurePasscodeStorageLoaded())) {
        res.status(503).json({
          ok: false,
          code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE',
          error: 'Le stockage sécurisé du Code Maître est temporairement indisponible.',
        });
        return;
      }

      pruneExpiredActiveSession();
      const adminHeader = getHeaderSingle(req.headers, 'x-admin-session');
      const sessionCheck = adminHeader
        ? verifyAdminSessionToken(adminHeader, user, { touchActivity: false })
        : null;
      const lock = getLockoutState(user.uid);
      const currentSessionValid = Boolean(sessionCheck && sessionCheck.valid);

      res.json({
        ok: true,
        ownerAuthorized: true,
        ownerEmail,
        passcodeConfigured: isPasscodeConfigured(),
        passcodeSource: getDiagnostics().passcodeSource,
        sessionActive: currentSessionValid,
        anotherSessionActive:
          !currentSessionValid && isActiveSessionAlive(activeSession, now()),
        sessionExpiresAt: sessionCheck && sessionCheck.valid ? sessionCheck.payload.exp : null,
        lockedUntil: lock.locked ? lock.lockedUntil : null,
        retryAfterSeconds: lock.retryAfterSeconds,
        iamCapabilities: getIamCapabilities(),
      });
    },

    handleSetupPasscode: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      await withSessionLock(async () => {
        const user = await authenticateOwnerFirebase(req, res);
        if (!user) return;
        if (!(await ensurePasscodeStorageLoaded())) {
          res.status(503).json({
            ok: false,
            code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE',
            error: 'Le stockage sécurisé du Code Maître est temporairement indisponible.',
          });
          return;
        }

        if (hasEnvPasscode || readPersistedRecord() !== null) {
          res.status(409).json({
            ok: false,
            code: 'PASSCODE_ALREADY_SET',
            error:
              'Un Code Maître Admin est déjà configuré. Saisissez-le pour déverrouiller la console.',
          });
          return;
        }

        const body =
          typeof req.body === 'object' && req.body !== null
            ? (req.body as Record<string, unknown>)
            : {};
        const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
        if (passcode.length < ADMIN_PASSCODE_MIN_LENGTH || passcode.length > 128) {
          res.status(400).json({
            ok: false,
            code: 'WEAK_PASSCODE',
            error: `Le Code Maître Admin doit contenir au moins ${ADMIN_PASSCODE_MIN_LENGTH} caractères.`,
          });
          return;
        }

        pruneExpiredActiveSession();
        if (activeSession) {
          revokedJtis.add(activeSession.jti);
          activeSession = null;
        }

        try {
          await writePersistedRecord(passcode);
        } catch {
          res.status(503).json({ ok: false, code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE', error: 'Impossible de sauvegarder le Code Maître dans Firestore.' });
          return;
        }
        const session = signAdminSession(user);
        pushEvent({
          type: 'PASSCODE_CONFIGURED',
          actorEmail: maskEmailForAudit(user.email),
          severity: 'info',
          detail: 'Initialisation du Code Maître Admin (2ᵉ facteur) effectuée par le propriétaire.',
        });

        res.json({
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
          inactivityTimeoutMs,
          passcodeSource: getDiagnostics().passcodeSource,
        });
      });
    },

    handleVerify: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      await withSessionLock(async () => {
        const user = await authenticateOwnerFirebase(req, res);
        if (!user) return;
        if (!(await ensurePasscodeStorageLoaded())) {
          res.status(503).json({
            ok: false,
            code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE',
            error: 'Le stockage sécurisé du Code Maître est temporairement indisponible.',
          });
          return;
        }

        const lock = getLockoutState(user.uid);
        if (lock.locked) {
          res.setHeader('Retry-After', String(lock.retryAfterSeconds));
          res.status(429).json({
            ok: false,
            code: 'ADMIN_LOCKED_OUT',
            retryAfterSeconds: lock.retryAfterSeconds,
            lockedUntil: lock.lockedUntil,
            error: `Trop de tentatives erronées. Accès verrouillé pendant ${Math.ceil(
              lock.retryAfterSeconds / 60,
            )} minute(s).`,
          });
          return;
        }

        if (!isPasscodeConfigured()) {
          res.status(409).json({
            ok: false,
            code: 'PASSCODE_NOT_CONFIGURED',
            error: 'Aucun Code Maître Admin configuré. Créez votre code Maître d’abord.',
          });
          return;
        }

        const body =
          typeof req.body === 'object' && req.body !== null
            ? (req.body as Record<string, unknown>)
            : {};
        const passcode = typeof body.passcode === 'string' ? body.passcode.trim() : '';
        const takeoverActiveSession = body.takeoverActiveSession === true;

        if (!verifyMasterPasscode(passcode)) {
          const failInfo = recordFailure(user.uid, maskEmailForAudit(user.email));
          if (failInfo.locked) {
            res.status(429).json({
              ok: false,
              code: 'ADMIN_LOCKED_OUT',
              retryAfterSeconds: Math.ceil(lockoutMs / 1000),
              lockedUntil: failInfo.lockedUntil,
              error: 'Trop de codes erronés. Console Admin verrouillée pour 15 minutes.',
            });
            return;
          }
          res.status(403).json({
            ok: false,
            code: 'INVALID_MASTER_CODE',
            attemptsRemaining: failInfo.attemptsRemaining,
            error: `Code Maître Admin incorrect (${failInfo.attemptsRemaining} essai(s) restant(s) avant blocage).`,
          });
          return;
        }

        failedBuckets.delete(user.uid);
        pruneExpiredActiveSession();

        let replacedPreviousSession = false;
        if (activeSession && isActiveSessionAlive(activeSession, now())) {
          if (!takeoverActiveSession) {
            pushEvent({
              type: 'ADMIN_CONCURRENT_ATTEMPT',
              actorEmail: maskEmailForAudit(user.email),
              severity: 'warning',
              detail:
                'Tentative de seconde session Admin alors qu’une session propriétaire est déjà active.',
            });
            res.status(409).json({
              ok: false,
              code: 'ADMIN_SESSION_ALREADY_ACTIVE',
              activeSessionStartedAt: new Date(activeSession.iat).toISOString(),
              error:
                'Une session d’administration est déjà active pour ce compte. Confirmez la reprise exclusive pour fermer immédiatement l’ancienne session.',
            });
            return;
          }
          revokedJtis.add(activeSession.jti);
          activeSession = null;
          replacedPreviousSession = true;
          pushEvent({
            type: 'ADMIN_SESSION_REPLACED',
            actorEmail: maskEmailForAudit(user.email),
            severity: 'warning',
            detail: 'Reprise exclusive de session Admin : l’ancienne session a été révoquée.',
          });
        }

        const session = signAdminSession(user);
        pushEvent({
          type: 'ADMIN_LOGIN_SUCCESS',
          actorEmail: maskEmailForAudit(user.email),
          severity: 'info',
          detail: replacedPreviousSession
            ? 'Déverrouillage double-facteur réussi avec reprise exclusive de session.'
            : 'Déverrouillage double-facteur réussi (Google vérifié + Code Maître).',
        });

        res.json({
          ok: true,
          token: session.token,
          expiresAt: session.expiresAt,
          inactivityTimeoutMs,
          replacedPreviousSession,
        });
      });
    },

    handleChangePasscode: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      await withSessionLock(async () => {
        const user = await authenticateOwnerFirebase(req, res);
        if (!user) return;
        if (!(await ensurePasscodeStorageLoaded())) {
          res.status(503).json({
            ok: false,
            code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE',
            error: 'Le stockage sécurisé du Code Maître est temporairement indisponible.',
          });
          return;
        }

        const adminHeader = getHeaderSingle(req.headers, 'x-admin-session');
        const sessionCheck = verifyAdminSessionToken(adminHeader, user);
        if (!sessionCheck.valid) {
          res.status(401).json({
            ok: false,
            code: sessionCheck.code,
            error: sessionCheck.reason,
          });
          return;
        }

        if (hasEnvPasscode) {
          res.status(400).json({
            ok: false,
            code: 'ENV_PASSCODE_ACTIVE',
            error:
              'Le Code Maître est défini via la variable serveur ADMIN_MASTER_PASSCODE. Modifiez-la dans vos Secrets Cloud Run.',
          });
          return;
        }

        const body =
          typeof req.body === 'object' && req.body !== null
            ? (req.body as Record<string, unknown>)
            : {};
        const currentPasscode =
          typeof body.currentPasscode === 'string' ? body.currentPasscode.trim() : '';
        const newPasscode = typeof body.newPasscode === 'string' ? body.newPasscode.trim() : '';

        if (!verifyMasterPasscode(currentPasscode)) {
          pushEvent({
            type: 'ADMIN_LOGIN_FAILED',
            actorEmail: maskEmailForAudit(user.email),
            severity: 'warning',
            detail: 'Échec vérification du Code Maître actuel lors d’une demande de modification.',
          });
          res.status(403).json({
            ok: false,
            code: 'INVALID_MASTER_CODE',
            error: 'Code Maître actuel incorrect.',
          });
          return;
        }

        if (newPasscode.length < ADMIN_PASSCODE_MIN_LENGTH || newPasscode.length > 128) {
          res.status(400).json({
            ok: false,
            code: 'WEAK_PASSCODE',
            error: `Le nouveau Code Maître doit contenir au moins ${ADMIN_PASSCODE_MIN_LENGTH} caractères.`,
          });
          return;
        }

        try {
          await writePersistedRecord(newPasscode);
        } catch {
          res.status(503).json({ ok: false, code: 'ADMIN_SECURITY_STORAGE_UNAVAILABLE', error: 'Impossible de sauvegarder le nouveau Code Maître dans Firestore.' });
          return;
        }
        revokedJtis.add(sessionCheck.payload.jti);
        if (activeSession) {
          revokedJtis.add(activeSession.jti);
          activeSession = null;
        }

        pushEvent({
          type: 'PASSCODE_CHANGED',
          actorEmail: maskEmailForAudit(user.email),
          severity: 'info',
          detail: 'Code Maître Admin mis à jour ; session active révoquée pour réauthentification.',
        });

        res.json({
          ok: true,
          code: 'PASSCODE_CHANGED',
          sessionRevoked: true,
          message:
            'Code Maître Admin mis à jour. Votre session active a été révoquée par sécurité : veuillez vous réauthentifier.',
        });
      });
    },

    handleLogout: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      await withSessionLock(async () => {
        const user = await authenticateOwnerFirebase(req, res);
        if (!user) return;

        const adminHeader = getHeaderSingle(req.headers, 'x-admin-session');
        const sessionCheck = verifyAdminSessionToken(adminHeader, user, { touchActivity: false });
        if (sessionCheck.valid) {
          revokedJtis.add(sessionCheck.payload.jti);
          if (activeSession?.jti === sessionCheck.payload.jti) {
            activeSession = null;
          }
          pushEvent({
            type: 'ADMIN_LOGOUT',
            actorEmail: maskEmailForAudit(user.email),
            severity: 'info',
            detail: 'Console Admin verrouillée manuellement par le propriétaire.',
          });
        }
        res.json({ ok: true });
      });
    },

    handleSecurityEvents: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const user = await authenticateOwnerFirebase(req, res);
      if (!user) return;

      const adminHeader = getHeaderSingle(req.headers, 'x-admin-session');
      const sessionCheck = verifyAdminSessionToken(adminHeader, user);
      if (!sessionCheck.valid) {
        res.status(401).json({
          ok: false,
          code: sessionCheck.code,
          error: sessionCheck.reason,
        });
        return;
      }

      res.json({
        ok: true,
        events: securityEvents,
        passcodeSource: getDiagnostics().passcodeSource,
        sessionExpiresAt: sessionCheck.payload.exp,
        iamCapabilities: getIamCapabilities(),
      });
    },
  };
}
