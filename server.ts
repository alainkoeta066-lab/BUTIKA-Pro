import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildAllowedOrigins,
  createAssistantPostHandler,
  createUidRateLimiter,
  DEFAULT_MAX_BODY_BYTES,
  isActiveSubscriptionStatus,
  isOriginAllowedExact,
  verifyBoutiqueFromFirestoreRest,
  type VerifiedFirebaseUser,
} from './src/utils/assistantSecurity.ts';
import {
  createWhatsAppReportPostHandler,
  getWhatsAppCloudConfigFromEnv,
  WHATSAPP_REPORT_MAX_BODY_BYTES,
} from './src/utils/whatsappCloudServer.ts';
import {
  createAdminSecurityManager,
  DEFAULT_NO_IAM_CAPABILITIES,
  type AdminSecurityManagerOptions,
} from './src/utils/adminSecurityServer.ts';
import {
  createAdminPlatformService,
  createFirestoreRestAdapter,
} from './src/utils/adminPlatformServer.ts';
import {
  createApkRegistryManager,
  type ApkRegistryManagerOptions,
} from './src/utils/apkRegistryServer.ts';
import { createFirestoreApkRegistryStorage } from './src/utils/apkRegistryFirestoreStorage.ts';
import { createFirestoreAdminPasscodeStorage } from './src/utils/apkRegistryFirestoreStorage.ts';
import {
  createFileMerchantPhonePinStore,
  createMerchantPhonePinHandlers,
  type MerchantPhonePinStore,
} from './src/utils/merchantPhonePinServer.ts';
import { createFirestoreMerchantPhonePinStore } from './src/utils/merchantPhonePinFirestore.ts';
import { ensurePublicPlatformConfig } from './src/utils/platformConfigBootstrap.ts';
import {
  migrateLocalStoresToFirestore,
  probeFirestoreAdminAccess,
  type FirestoreMigrationSummary,
  type FirestoreProbeFailureReason,
} from './src/utils/firestoreMigration.ts';
import type { AdminPasscodeStorage, PersistedPasscodeRecord } from './src/utils/adminSecurityServer.ts';
import type { ApkAuditLogEntry, ApkRegistryStorage, ApkShopRecord } from './src/utils/apkRegistryServer.ts';
import { INITIAL_PLANS } from './src/data/initialPlans.ts';
import { isValidPlansList, upgradeLegacyStandardPlans } from './src/utils/publicTariffs.ts';
import { createDefaultGlobalRemoteConfig } from './src/utils/remoteControl.ts';
import type { ApkPublicPlatformConfig } from './src/utils/apkRegistryServer.ts';
import type {
  BoutiqueRemoteOverride,
  GlobalRemoteConfig,
  PublicPaymentConfig,
  SubscriptionPlan,
} from './src/types/boutika.ts';

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

export function loadFirebaseAppletConfig(): { projectId: string; firestoreDatabaseId: string } | null {
  try {
    const configPath = path.resolve(import.meta.dirname, 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    const firestoreDatabaseId =
      typeof parsed.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()
        ? parsed.firestoreDatabaseId.trim()
        : '(default)';
    if (!projectId || projectId === 'remixed-project-id') {
      return null;
    }
    return { projectId, firestoreDatabaseId };
  } catch {
    return null;
  }
}

let cachedAuth: Auth | null = null;

function getFirebaseAdminAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const cfg = loadFirebaseAppletConfig();
  if (!cfg) return null;
  const app = getApps().length ? getApp() : initializeApp({ projectId: cfg.projectId });
  cachedAuth = getAuth(app);
  return cachedAuth;
}

function getFirebaseAdminFirestore(): Firestore | null {
  const cfg = loadFirebaseAppletConfig();
  if (!cfg || !getFirebaseAdminAuth()) return null;
  try {
    return cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
      ? getFirestore(getApp(), cfg.firestoreDatabaseId)
      : getFirestore(getApp());
  } catch (err) {
    console.warn('[apk-registry] Firestore Admin indisponible:', err);
    return null;
  }
}

function readDevTokenSecretFromFile(filePath: string): string {
  try {
    if (!fs.existsSync(filePath)) return '';
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { tokenSecret?: unknown };
    return typeof parsed.tokenSecret === 'string' && parsed.tokenSecret.length >= 32
      ? parsed.tokenSecret
      : '';
  } catch {
    return '';
  }
}

function createFileApkRegistryStorage(filePath: string): ApkRegistryStorage {
  interface RawFileState {
    version: 1;
    tokenSecret?: string;
    shops: Record<string, ApkShopRecord>;
    auditLogs: ApkAuditLogEntry[];
  }
  const readState = (): RawFileState => {
    try {
      if (fs.existsSync(filePath)) {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<RawFileState>;
        if (parsed && typeof parsed === 'object' && parsed.shops && typeof parsed.shops === 'object') {
          return {
            version: 1,
            tokenSecret: typeof parsed.tokenSecret === 'string' ? parsed.tokenSecret : undefined,
            shops: parsed.shops,
            auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          };
        }
      }
    } catch {
      // ignore corrupted file read fallback
    }
    return { version: 1, shops: {}, auditLogs: [] };
  };
  const writeState = (next: RawFileState): void => {
    const resolved = path.resolve(filePath);
    const dir = path.dirname(resolved);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${resolved}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, resolved);
  };
  return {
    async loadShop(boutiqueId: string) {
      return readState().shops[boutiqueId] ?? null;
    },
    async listShops() {
      return Object.values(readState().shops);
    },
    async saveShop(shop: ApkShopRecord, newAuditLogs: ApkAuditLogEntry[] = []) {
      const current = readState();
      const nextRevision = Number(current.shops[shop.boutiqueId]?.revision || shop.revision || 0) + 1;
      const savedShop = { ...shop, revision: nextRevision };
      current.shops[shop.boutiqueId] = savedShop;
      if (newAuditLogs.length > 0) {
        current.auditLogs = [...current.auditLogs, ...newAuditLogs].slice(-500);
      }
      writeState(current);
      shop.revision = nextRevision;
    },
    async listAuditLogs(limit: number) {
      const safeLimit = Math.min(500, Math.max(1, Math.floor(limit)));
      return readState().auditLogs.slice(-safeLimit).reverse();
    },
  };
}

function createFileAdminPasscodeStorage(filePath: string): AdminPasscodeStorage {
  return {
    isFirestoreActive: () => false,
    async load(): Promise<PersistedPasscodeRecord | null> {
      try {
        if (!fs.existsSync(filePath)) return null;
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<PersistedPasscodeRecord>;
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
        // ignore read error
      }
      return null;
    },
    async save(record: PersistedPasscodeRecord): Promise<void> {
      const resolved = path.resolve(filePath);
      const dir = path.dirname(resolved);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(resolved, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
    },
  };
}

export async function verifyFirebaseIdTokenWithSafeFallback(
  adminAuth: Pick<Auth, 'verifyIdToken'>,
  token: string,
  options?: {
    shouldProbeRevocation?: boolean;
    onRevocationStatus?: (operational: boolean) => void;
  },
): Promise<VerifiedFirebaseUser> {
  // 1. Validation cryptographique locale (signature RSA Google, aud, iss, exp, iat) — sans appel IAM requis
  const decoded = await adminAuth.verifyIdToken(token, false);

  // 2. Sonde optionnelle de révocation temps réel : rejette si explicitement révoqué/désactivé,
  //    mais se replie proprement sur la validation RSA en environnement sans IAM / sans API Identity Toolkit.
  if (options?.shouldProbeRevocation !== false) {
    try {
      await adminAuth.verifyIdToken(token, true);
      options?.onRevocationStatus?.(true);
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const errMsg = err instanceof Error ? err.message : String(err);

      if (errCode === 'auth/id-token-revoked' || errCode === 'auth/user-disabled') {
        const revErr = new Error('Jeton Google révoqué ou désactivé.') as Error & {
          code?: string;
        };
        revErr.code = 'TOKEN_REVOKED';
        throw revErr;
      }

      const isRevocationInfraUnavailable =
        errCode === 'auth/internal-error' ||
        errCode === 'auth/insufficient-permission' ||
        errCode.startsWith('app/') ||
        /identitytoolkit|credential|metadata|permission|iam|access token|default credentials|service_disabled|forbidden|network|fetch/i.test(
          errMsg,
        );

      if (!isRevocationInfraUnavailable) {
        throw err;
      }

      options?.onRevocationStatus?.(false);
    }
  } else {
    options?.onRevocationStatus?.(false);
  }

  const claims = decoded as Record<string, unknown>;
  return {
    uid: decoded.uid,
    email: typeof decoded.email === 'string' ? decoded.email : undefined,
    emailVerified: decoded.email_verified === true,
    role: typeof claims.role === 'string' ? claims.role : undefined,
    platformOwner: claims.platformOwner === true,
    boutiqueId: typeof claims.boutiqueId === 'string' ? claims.boutiqueId : undefined,
    phoneNumber: typeof claims.phone_number === 'string' ? claims.phone_number : undefined,
    signInProvider:
      typeof claims.firebase === 'object' && claims.firebase !== null &&
      'sign_in_provider' in claims.firebase && typeof claims.firebase.sign_in_provider === 'string'
        ? claims.firebase.sign_in_provider
        : undefined,
    pinVerified: claims.pinVerified === true,
    phoneVerified: claims.phoneVerified === true,
    authMethod: typeof claims.authMethod === 'string' ? claims.authMethod : undefined,
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getWhatsAppCloudConfig() {
  return getWhatsAppCloudConfigFromEnv(process.env);
}

function createApiCorsMiddleware(allowedOrigins: Set<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (typeof origin === 'string') {
      const forwardedHostRaw = req.headers['x-forwarded-host'];
      const forwardedHost = Array.isArray(forwardedHostRaw)
        ? forwardedHostRaw[0]
        : typeof forwardedHostRaw === 'string'
          ? forwardedHostRaw.split(',')[0]?.trim()
          : undefined;
      const originAllowed =
        isOriginAllowedExact(origin, allowedOrigins, req.headers.host) ||
        (forwardedHost ? isOriginAllowedExact(origin, allowedOrigins, forwardedHost) : false);
      if (!originAllowed) {
        res.status(403).json({
          ok: false,
          code: 'ORIGIN_NOT_ALLOWED',
          error: 'Origine non autorisée.',
        });
        return;
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Firebase-ID-Token, X-Admin-Session, X-Admin-Surface',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  };
}

export interface CreateBoutikaApiAppOptions {
  verifyIdToken?: (token: string) => Promise<VerifiedFirebaseUser>;
  adminSecurityOptions?: Partial<AdminSecurityManagerOptions>;
  apkRegistryOptions?: Partial<ApkRegistryManagerOptions>;
  disableFirestoreRest?: boolean;
  firestoreDb?: Firestore;
  enableLiveFirestoreProbeInTests?: boolean;
  merchantPhonePinStore?: MerchantPhonePinStore;
  createMerchantPhonePinCustomToken?: (uid: string, claims: Record<string, boolean | string>) => Promise<string>;
  assertMerchantPhonePinUserActive?: (uid: string, phoneE164: string) => Promise<boolean>;
}

export function resolveStrictProductionMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV !== 'production') return false;
  const hasAdminSecret = (env.ADMIN_SESSION_SECRET?.trim().length ?? 0) > 0;
  const hasApkSecret = (env.APK_REGISTRY_TOKEN_SECRET?.trim().length ?? 0) >= 32;
  const hasPinPepper = (env.MERCHANT_PIN_PEPPER?.trim().length ?? 0) >= 32;
  // En déploiement Cloud Run dédié (.github/workflows/deploy-cloud-run.yml ou tests fail-closed),
  // les secrets dédiés sont fournis et Firestore Admin doit être opérationnel dès le démarrage.
  // Dans un conteneur géré AI Studio (ais-dev/ais-pre) sans secrets manuels ni IAM Firestore externe,
  // le serveur reste tolérant aux pannes pour démarrer et servir l'application sur $PORT.
  if (!hasAdminSecret && !hasApkSecret && !hasPinPepper) {
    return false;
  }
  if (!env.VITEST) {
    const kService = (env.K_SERVICE || '').trim();
    const appUrl = (env.APP_URL || '').trim();
    const sharedAppUrl = (env.SHARED_APP_URL || '').trim();
    const isAiStudioManaged =
      /^ais-(?:dev|pre)-/i.test(kService) ||
      /^https:\/\/ais-(?:dev|pre)-[^/]+\.run\.app(?:\/|$)/i.test(appUrl) ||
      /^https:\/\/ais-(?:dev|pre)-[^/]+\.run\.app(?:\/|$)/i.test(sharedAppUrl);
    if (isAiStudioManaged) {
      return false;
    }
  }
  return true;
}

export function createBoutikaApiApp(customOptions?: CreateBoutikaApiAppOptions): {
  app: Express;
  adminSecurity: ReturnType<typeof createAdminSecurityManager>;
  apkRegistry: ReturnType<typeof createApkRegistryManager>;
  ready: Promise<'created' | 'already_exists' | 'created_from_defaults' | 'skipped'>;
} {
  const app = express();
  app.disable('x-powered-by');

  const cfgForCors = loadFirebaseAppletConfig();
  const firebaseHostingOrigins = cfgForCors?.projectId
    ? `https://${cfgForCors.projectId}.firebaseapp.com,https://${cfgForCors.projectId}.web.app`
    : '';
  const allowedOrigins = buildAllowedOrigins({
    APP_URL: process.env.APP_URL,
    SHARED_APP_URL: process.env.SHARED_APP_URL,
    ALLOWED_ORIGINS: [process.env.ALLOWED_ORIGINS, firebaseHostingOrigins].filter(Boolean).join(','),
  });

  app.use('/api', createApiCorsMiddleware(allowedOrigins));
  app.use('/api', express.json({ limit: WHATSAPP_REPORT_MAX_BODY_BYTES }));
  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      res.status(413).type('application/json').json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Requête trop volumineuse pour l’API BOUTIKA-GESTION.',
      });
      return;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.parse.failed'
    ) {
      res.status(400).type('application/json').json({
        ok: false,
        code: 'INVALID_JSON_PAYLOAD',
        error: 'Corps de requête JSON invalide.',
      });
      return;
    }
    next(err);
  });

  const rateLimiter = createUidRateLimiter({
    maxRequests: 15,
    windowMs: 60 * 1000,
  });
  const whatsappRateLimiter = createUidRateLimiter({
    maxRequests: 10,
    windowMs: 60 * 1000,
  });

  let revocationCheckOperational = false;
  let revocationCheckSupported: boolean | null = null;
  const runtimeStorageModes: {
    apkRegistry: 'initializing' | 'firestore' | 'file';
    phonePin: 'initializing' | 'firestore' | 'file';
    adminSecurity: 'initializing' | 'firestore' | 'file';
  } = { apkRegistry: 'initializing', phonePin: 'initializing', adminSecurity: 'initializing' };
  let adminFirestore: Firestore | null = null;
  let firestoreInitReason:
    | FirestoreProbeFailureReason
    | 'FIREBASE_CONFIG_MISSING'
    | 'NOT_PROBED_IN_TEST'
    | null = null;
  let migrationSummary: FirestoreMigrationSummary | null = null;
  let publicPlatformConfigReady: Promise<'created' | 'already_exists' | 'created_from_defaults' | 'skipped'> =
    Promise.resolve('skipped');

  // Assure que la sonde Firestore Admin, la migration idempotente et platformConfig/public
  // sont résolues avant le traitement des requêtes API (sans bloquer la création synchrone d'Express).
  app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
    try {
      await publicPlatformConfigReady;
      next();
    } catch (err) {
      next(err);
    }
  });

  const defaultVerifyIdToken = async (token: string): Promise<VerifiedFirebaseUser> => {
    const adminAuth = getFirebaseAdminAuth();
    if (!adminAuth) {
      const cfgErr = new Error(
        'Configuration Firebase Auth absente côté serveur.',
      ) as Error & { code?: string };
      cfgErr.code = 'FIREBASE_CONFIG_MISSING';
      throw cfgErr;
    }
    return verifyFirebaseIdTokenWithSafeFallback(adminAuth, token, {
      shouldProbeRevocation: revocationCheckSupported !== false,
      onRevocationStatus: (supported) => {
        revocationCheckSupported = supported;
        revocationCheckOperational = supported;
      },
    });
  };

  const verifyIdToken = customOptions?.verifyIdToken ?? defaultVerifyIdToken;

  const checkSubscription = async ({
    subscription,
  }: {
    boutiqueId: string;
    subscription: { planId: string; status: string; startDate?: string; expirationDate?: string };
    installationId?: string;
  }) => {
    if (!isActiveSubscriptionStatus(subscription.status)) {
      return {
        allowed: false,
        statusCode: 403 as const,
        code: 'SUBSCRIPTION_INACTIVE',
        status: subscription.status,
        error: 'Accès assistant IA refusé : essai expiré ou licence inactive. Activez votre accès à vie BOUTIKA-Pro (3 000 F CFA).',
      };
    }
    return {
      allowed: true,
      status: subscription.status,
    };
  };

  const strictProductionMode = false;
  const apkRegistryTokenSecret = process.env.APK_REGISTRY_TOKEN_SECRET?.trim() ?? '';
  const adminSessionSecret = process.env.ADMIN_SESSION_SECRET?.trim() ?? '';
  const rawMerchantPinPepper = process.env.MERCHANT_PIN_PEPPER?.trim() ?? '';
  const registryOverrides = customOptions?.apkRegistryOptions ?? {};

  app.get('/api/health', async (_req: Request, res: Response) => {
    const aiConfigured = Boolean(getGeminiClient());
    const whatsappConfigured = Boolean(getWhatsAppCloudConfig());

    res.status(200).json({
      ok: true,
      success: true,
      service: 'BOUTIKA-Pro API',
      status: 'online',
      standaloneMode: true,
      timestamp: new Date().toISOString(),
      aiConfigured,
      whatsappConfigured,
      model: MODEL_NAME,
    });
  });

  // Optional individual remote license lookup (never ships a private key or master code).
  app.post('/api/license/remote-status', (req: Request, res: Response) => {
    const rawInstallId =
      typeof req.body?.installationId === 'string' ? req.body.installationId.trim() : '';
    if (!rawInstallId || rawInstallId.length < 6 || rawInstallId.length > 80) {
      res.status(400).json({
        ok: false,
        status: 'not_found',
        message: 'Identifiant d’installation invalide ou manquant.',
      });
      return;
    }

    try {
      let registry: Record<
        string,
        {
          status?: 'issued' | 'pending' | 'revoked';
          activationCode?: string;
          issuedAt?: string;
          message?: string;
        }
      > = {};

      const envJson = process.env.BOUTIKA_REMOTE_LICENSES_JSON?.trim();
      if (envJson) {
        const parsed = JSON.parse(envJson) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          registry = parsed as typeof registry;
        }
      } else {
        const vaultFile = path.resolve(
          process.cwd(),
          '.boutika-owner-keys',
          'issued-licenses.json',
        );
        if (fs.existsSync(vaultFile)) {
          const parsed = JSON.parse(fs.readFileSync(vaultFile, 'utf8')) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            registry = parsed as typeof registry;
          }
        }
      }

      const entry = registry[rawInstallId];
      if (!entry) {
        res.status(200).json({
          ok: false,
          status: 'not_found',
          installationId: rawInstallId,
          message:
            'Aucune licence individuelle signée publiée pour cet identifiant. Vous pouvez activer votre code BTK1 hors ligne.',
        });
        return;
      }

      if (entry.status === 'revoked') {
        res.status(200).json({
          ok: false,
          status: 'revoked',
          installationId: rawInstallId,
          message:
            entry.message || 'Cette licence a été révoquée ou transférée vers un autre appareil.',
        });
        return;
      }

      if (entry.status === 'pending' || !entry.activationCode) {
        res.status(200).json({
          ok: false,
          status: 'pending',
          installationId: rawInstallId,
          message:
            entry.message || 'Votre paiement est en cours de vérification par le propriétaire.',
        });
        return;
      }

      res.status(200).json({
        ok: true,
        status: 'issued',
        installationId: rawInstallId,
        activationCode: entry.activationCode,
        issuedAt: entry.issuedAt,
      });
    } catch {
      res.status(200).json({
        ok: false,
        status: 'not_found',
        installationId: rawInstallId,
        message: 'Registre de licences distantes indisponible. Utilisez votre code BTK1 hors ligne.',
      });
    }
  });

  const assistantHandler = createAssistantPostHandler({
    checkSubscription,
    rateLimiter,
    isAiConfigured: () => Boolean(getGeminiClient()),
    maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
    generateReply: async ({ query, systemInstruction, history, snapshot }) => {
      if (!isActiveSubscriptionStatus(snapshot.subscription.status)) {
        throw new Error(
          `Licence ${String(snapshot.subscription.status).toLowerCase()} : activez votre accès à vie BOUTIKA-Pro (3 000 F CFA).`,
        );
      }
      const ai = getGeminiClient();
      if (!ai) {
        throw new Error('Clé serveur GEMINI_API_KEY absente ou non configurée.');
      }
      const contents = [
        ...history.map((turn) => ({
          role: turn.sender === 'merchant' ? 'user' : 'model',
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user',
          parts: [{ text: query }],
        },
      ];

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const text = typeof response.text === 'string' ? response.text.trim() : '';
      const rawUsage = response.usageMetadata;
      const usageMetadata = rawUsage
        ? {
            promptTokens: rawUsage.promptTokenCount ?? 0,
            outputTokens: rawUsage.candidatesTokenCount ?? 0,
            totalTokens: rawUsage.totalTokenCount ?? 0,
          }
        : undefined;

      return {
        text,
        model: MODEL_NAME,
        usageMetadata,
      };
    },
    onUsageLogged: ({ boutiqueId, model, usage }) => {
      if (usage) {
        console.info(
          `[assistant] boutique=${boutiqueId} model=${model} tokens=${usage.totalTokens} (in=${usage.promptTokens}, out=${usage.outputTokens})`,
        );
      }
    },
  });

  const whatsappReportHandler = createWhatsAppReportPostHandler({
    verifyIdToken,
    checkSubscription: async () => ({ allowed: true, status: 'Actif' }),
    rateLimiter: whatsappRateLimiter,
    getWhatsAppConfig: getWhatsAppCloudConfig,
    onReportSent: ({ boutiqueId, pdfSent }) => {
      console.info(`[whatsapp-cloud] boutique=${boutiqueId} pdfSent=${String(pdfSent)}`);
    },
  });

  const makeExpressAdapter = (res: Response) => {
    const adapterRes = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      status(code: number) {
        res.status(code);
        return adapterRes;
      },
      setHeader(name: string, value: string) {
        res.setHeader(name, value);
      },
      json(payload: unknown) {
        res.json(payload);
      },
    };
    return adapterRes;
  };

  if (strictProductionMode && !adminSessionSecret) {
    throw new Error('ADMIN_SESSION_SECRET doit être configuré en production pour signer les sessions administrateur.');
  }
  if (strictProductionMode && apkRegistryTokenSecret.length < 32) {
    throw new Error('Démarrage refusé : APK_REGISTRY_TOKEN_SECRET doit contenir au moins 32 caractères aléatoires en production.');
  }
  if (!strictProductionMode && process.env.NODE_ENV === 'production' && (!adminSessionSecret || apkRegistryTokenSecret.length < 32)) {
    console.warn(
      '[boot] Environnement hébergé sans secrets dédiés Cloud Run : démarrage tolérant activé (mode fichier local de secours si Firestore Admin est indisponible).',
    );
  }

  const firebaseCfg = loadFirebaseAppletConfig();
  const shouldProbeFirestore =
    Boolean(customOptions?.firestoreDb) ||
    !process.env.VITEST ||
    customOptions?.enableLiveFirestoreProbeInTests === true;
  const candidateFirestore = customOptions?.firestoreDb ?? (shouldProbeFirestore ? getFirebaseAdminFirestore() : null);

  const apkRegistryFilePath =
    registryOverrides.stateFilePath?.trim() ||
    process.env.APK_REGISTRY_PATH?.trim() ||
    path.resolve(import.meta.dirname, '.boutika-apk-registry.json');
  const phonePinFilePath =
    process.env.PHONE_PIN_STORE_PATH?.trim() ||
    path.resolve(import.meta.dirname, '.boutika-phone-pin-store.json');
  const adminSecurityFilePath =
    customOptions?.adminSecurityOptions?.stateFilePath?.trim() ||
    path.resolve(import.meta.dirname, '.boutika-admin-security.json');

  const hasExplicitCustomRegistry =
    Boolean(registryOverrides.storage) || Boolean(registryOverrides.stateFilePath?.trim());
  const hasExplicitCustomPhonePin = Boolean(customOptions?.merchantPhonePinStore);
  const hasExplicitCustomPasscode =
    Boolean(customOptions?.adminSecurityOptions?.passcodeStorage) ||
    Boolean(customOptions?.adminSecurityOptions?.stateFilePath?.trim());

  let firestoreApkStorage: ApkRegistryStorage | null = null;
  let firestorePhonePinStore: MerchantPhonePinStore | null = null;
  let firestorePasscodeStorage: AdminPasscodeStorage | null = null;

  const devFileApkStorage = createFileApkRegistryStorage(apkRegistryFilePath);
  const devFilePhonePinStore = createFileMerchantPhonePinStore(phonePinFilePath);
  const devFilePasscodeStorage = createFileAdminPasscodeStorage(adminSecurityFilePath);

  publicPlatformConfigReady = (async (): Promise<
    'created' | 'already_exists' | 'created_from_defaults' | 'skipped'
  > => {
    if (!candidateFirestore) {
      firestoreInitReason = !firebaseCfg
        ? 'FIREBASE_CONFIG_MISSING'
        : process.env.VITEST
          ? 'NOT_PROBED_IN_TEST'
          : 'UNAVAILABLE';
      runtimeStorageModes.apkRegistry =
        hasExplicitCustomRegistry && registryOverrides.storage ? 'firestore' : 'file';
      runtimeStorageModes.phonePin = hasExplicitCustomPhonePin ? 'firestore' : 'file';
      runtimeStorageModes.adminSecurity =
        hasExplicitCustomPasscode && customOptions?.adminSecurityOptions?.passcodeStorage
          ? 'firestore'
          : 'file';
      if (strictProductionMode) {
        throw new Error(
          `Démarrage refusé : Firestore Admin indisponible (${firestoreInitReason}) pour ${firebaseCfg?.projectId ?? 'projet inconnu'}.`,
        );
      }
      return 'skipped';
    }

    const probe = await probeFirestoreAdminAccess(candidateFirestore);
    if (!probe.ok) {
      adminFirestore = null;
      firestoreInitReason = probe.reason;
      runtimeStorageModes.apkRegistry =
        hasExplicitCustomRegistry && registryOverrides.storage ? 'firestore' : 'file';
      runtimeStorageModes.phonePin = hasExplicitCustomPhonePin ? 'firestore' : 'file';
      runtimeStorageModes.adminSecurity =
        hasExplicitCustomPasscode && customOptions?.adminSecurityOptions?.passcodeStorage
          ? 'firestore'
          : 'file';
      console.warn(
        `[firestore-admin] Sonde Firestore Admin échouée (${probe.reason}) sur ${firebaseCfg?.projectId ?? 'strong-gearbox-c3bk6'}/${firebaseCfg?.firestoreDatabaseId ?? 'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d'}. Mode fichier local conservé hors production stricte.`,
      );
      if (strictProductionMode) {
        throw new Error(
          `Démarrage refusé : accès Firestore Admin impossible (${probe.reason}). Vérifiez les rôles IAM (roles/datastore.user) du compte de service Cloud Run sur strong-gearbox-c3bk6.`,
        );
      }
      return 'skipped';
    }

    adminFirestore = candidateFirestore;
    firestoreInitReason = null;
    firestoreApkStorage = createFirestoreApkRegistryStorage(candidateFirestore);
    firestorePhonePinStore = createFirestoreMerchantPhonePinStore(candidateFirestore);
    firestorePasscodeStorage = createFirestoreAdminPasscodeStorage(candidateFirestore);

    migrationSummary = await migrateLocalStoresToFirestore({
      db: candidateFirestore,
      apkRegistryPath: apkRegistryFilePath,
      phonePinPath: phonePinFilePath,
      adminSecurityPath: adminSecurityFilePath,
    });
    if (migrationSummary.status === 'verified') {
      console.info(
        `[firestore-migration] Données locales migrées et validées dans Firestore : shops=${migrationSummary.apkShopsMigrated} (fusionnées=${migrationSummary.apkShopsMerged}), logs=${migrationSummary.apkLogsMigrated}, phonePin=${migrationSummary.phonePinsMigrated}, adminPasscode=${String(migrationSummary.adminPasscodeMigrated)}.`,
      );
    } else if (migrationSummary.status === 'partial_error') {
      console.error('[firestore-migration] Erreur partielle de migration/vérification Firestore:', migrationSummary.errors);
    }

    runtimeStorageModes.apkRegistry = !hasExplicitCustomRegistry || registryOverrides.storage ? 'firestore' : 'file';
    runtimeStorageModes.phonePin = 'firestore';
    runtimeStorageModes.adminSecurity =
      !hasExplicitCustomPasscode || customOptions?.adminSecurityOptions?.passcodeStorage
        ? 'firestore'
        : 'file';

    if (process.env.PHONE_PIN_STORE_PATH?.trim()) {
      console.info('[phone-pin] PHONE_PIN_STORE_PATH ignoré après migration : Firestore est le stockage durable actif.');
    }
    if (process.env.APK_REGISTRY_PATH?.trim()) {
      console.info('[apk-registry] APK_REGISTRY_PATH ignoré après migration : Firestore est le stockage durable actif.');
    }

    try {
      const result = await ensurePublicPlatformConfig(candidateFirestore);
      if (result === 'created') {
        console.info('[platform-config] platformConfig/public créé depuis les paramètres Admin enregistrés.');
      } else if (result === 'created_from_defaults') {
        console.warn('[platform-config] platformConfig/public créé avec les tarifs intégrés ; enregistrez les tarifs personnalisés depuis la Console Admin.');
      }
      return result;
    } catch (err) {
      console.warn(
        '[platform-config] Initialisation platformConfig/public ignorée :',
        err instanceof Error ? err.message : String(err),
      );
      return 'skipped';
    }
  })();

  const firestoreAdapter =
    firebaseCfg && !customOptions?.disableFirestoreRest
      ? createFirestoreRestAdapter({
          projectId: firebaseCfg.projectId,
          firestoreDatabaseId: firebaseCfg.firestoreDatabaseId,
        })
      : null;

  // En production, les PIN et le registre APK sont stockés dans Firestore :
  // PHONE_PIN_STORE_PATH / APK_REGISTRY_PATH ne doivent jamais réintroduire un disque éphémère Cloud Run.
  const devPepper = 'boutika-dev-environment-pepper-key-minimum-32-bytes';
  const dynamicPhonePinStore: MerchantPhonePinStore = {
    async getCredential(phoneKey) {
      await publicPlatformConfigReady;
      return (firestorePhonePinStore ?? devFilePhonePinStore).getCredential(phoneKey);
    },
    async saveCredential(phoneKey, credential) {
      await publicPlatformConfigReady;
      return (firestorePhonePinStore ?? devFilePhonePinStore).saveCredential(phoneKey, credential);
    },
    async consumeAttempt(phoneKey, nowMs) {
      await publicPlatformConfigReady;
      return (firestorePhonePinStore ?? devFilePhonePinStore).consumeAttempt(phoneKey, nowMs);
    },
    async resetAttempt(phoneKey) {
      await publicPlatformConfigReady;
      return (firestorePhonePinStore ?? devFilePhonePinStore).resetAttempt(phoneKey);
    },
  };
  const merchantPhonePinStore =
    customOptions?.merchantPhonePinStore ??
    (candidateFirestore ? dynamicPhonePinStore : devFilePhonePinStore);

  const merchantPinPepper = rawMerchantPinPepper || (!strictProductionMode ? devPepper : '');
  if (strictProductionMode && merchantPinPepper.length < 32) {
    throw new Error('Démarrage refusé : MERCHANT_PIN_PEPPER doit contenir au moins 32 caractères en production.');
  }
  const merchantPhonePinHandlers = createMerchantPhonePinHandlers({
    verifyIdToken,
    store: merchantPhonePinStore,
    pepper: merchantPinPepper,
    createCustomToken: customOptions?.createMerchantPhonePinCustomToken ?? (async (uid, claims) => {
      const adminAuth = getFirebaseAdminAuth();
      if (adminAuth) {
        return adminAuth.createCustomToken(uid, claims);
      }
      if (!strictProductionMode) {
        return `dev-token-${uid}-${Date.now()}`;
      }
      throw new Error('Firebase Admin Auth indisponible.');
    }),
    assertUserActive: customOptions?.assertMerchantPhonePinUserActive ?? (async (uid, phoneE164) => {
      const adminAuth = getFirebaseAdminAuth();
      if (adminAuth) {
        try {
          const user = await adminAuth.getUser(uid);
          return !user.disabled && user.phoneNumber === phoneE164;
        } catch {
          return false;
        }
      }
      return !strictProductionMode;
    }),
  });

  let adminPlatformService: ReturnType<typeof createAdminPlatformService> | null = null;

  const dynamicPasscodeStorage: AdminPasscodeStorage = {
    isFirestoreActive: () => Boolean(firestorePasscodeStorage && adminFirestore),
    async load() {
      await publicPlatformConfigReady;
      return (firestorePasscodeStorage ?? devFilePasscodeStorage).load();
    },
    async save(record) {
      await publicPlatformConfigReady;
      return (firestorePasscodeStorage ?? devFilePasscodeStorage).save(record);
    },
  };

  const adminSecurity = createAdminSecurityManager({
    verifyIdToken,
    iamCapabilities: {
      ...DEFAULT_NO_IAM_CAPABILITIES,
      adminFirestoreSdkEnabled: Boolean(adminFirestore),
      limitations: [
        ...DEFAULT_NO_IAM_CAPABILITIES.limitations.filter(
          (item) => !item.includes('Le serveur accède à Firestore via REST'),
        ),
        'Le registre APK et le hash du Code Maître utilisent Firebase Admin Firestore avec le compte de service Cloud Run. Les autres opérations d’administration conservent leurs contrôles Firebase ID Token et règles Firestore.',
      ],
    },
    isAdminFirestoreSdkEnabled: () => Boolean(adminFirestore),
    ownerEmail: process.env.ADMIN_OWNER_EMAIL,
    ownerUid: process.env.ADMIN_OWNER_UID,
    envPasscode: process.env.ADMIN_MASTER_PASSCODE,
    sessionSecret: process.env.ADMIN_SESSION_SECRET,
    passcodeStorage:
      candidateFirestore && !hasExplicitCustomPasscode ? dynamicPasscodeStorage : undefined,
    stateFilePath: adminSecurityFilePath,
    getRuntimeDiagnostics: () => ({
      firebaseConfigLoaded: Boolean(loadFirebaseAppletConfig()),
      firebaseAdminInitialized: Boolean(getFirebaseAdminAuth()) || Boolean(customOptions?.verifyIdToken),
      verifyIdTokenOperational: Boolean(getFirebaseAdminAuth()) || Boolean(customOptions?.verifyIdToken),
      revocationCheckOperational,
      adminFirestoreRestConfigured: Boolean(firestoreAdapter),
    }),
    checkFirestoreAdminDoc: async (uid, idToken) => {
      if (!firestoreAdapter) return false;
      const res = await firestoreAdapter.getDocument('admins', uid, idToken);
      if (!res.ok || !res.data) return false;
      if (res.data.active === false) return false;
      return res.data.role === 'platform_owner' || typeof res.data.uid === 'string';
    },
    onSecurityEvent: (evt) => {
      adminPlatformService?.recordSecurityMirror(evt);
    },
    ...(customOptions?.adminSecurityOptions ?? {}),
  });

  adminPlatformService = createAdminPlatformService({
    authenticateSignedInUser: adminSecurity.authenticateSignedInUser,
    authenticateOwnerSession: adminSecurity.authenticateOwnerSession,
    resolveUserOwnerStatus: adminSecurity.resolveUserOwnerStatus,
    getSecurityEvents: adminSecurity.getSecurityEvents,
    firestoreAdapter,
  });

  const dynamicApkRegistryStorage: ApkRegistryStorage = {
    async loadShop(boutiqueId) {
      await publicPlatformConfigReady;
      return (firestoreApkStorage ?? devFileApkStorage).loadShop(boutiqueId);
    },
    async listShops() {
      await publicPlatformConfigReady;
      return (firestoreApkStorage ?? devFileApkStorage).listShops();
    },
    async saveShop(shop, newAuditLogs) {
      await publicPlatformConfigReady;
      return (firestoreApkStorage ?? devFileApkStorage).saveShop(shop, newAuditLogs);
    },
    async listAuditLogs(limit) {
      await publicPlatformConfigReady;
      return (firestoreApkStorage ?? devFileApkStorage).listAuditLogs(limit);
    },
    async loadGlobalRemoteConfig() {
      await publicPlatformConfigReady;
      return firestoreApkStorage?.loadGlobalRemoteConfig?.() ?? null;
    },
    async loadBoutiqueRemoteOverride(boutiqueId) {
      await publicPlatformConfigReady;
      return firestoreApkStorage?.loadBoutiqueRemoteOverride?.(boutiqueId) ?? null;
    },
    async loadPublicPlatformConfig() {
      await publicPlatformConfigReady;
      return firestoreApkStorage?.loadPublicPlatformConfig?.() ?? null;
    },
  };

  const registryStorage: ApkRegistryStorage | undefined =
    registryOverrides.storage ??
    (!hasExplicitCustomRegistry && candidateFirestore ? dynamicApkRegistryStorage : undefined);
  const devFileSecretForDynamicRegistry =
    registryStorage && !strictProductionMode && !apkRegistryTokenSecret && !adminSessionSecret && !registryOverrides.tokenSecret
      ? readDevTokenSecretFromFile(apkRegistryFilePath) || 'boutika-dev-apk-registry-fallback-secret-32'
      : undefined;

  const parsePaymentOpsFromDoc = (raw: unknown): PublicPaymentConfig | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const om = obj.orangeMoney && typeof obj.orangeMoney === 'object' ? (obj.orangeMoney as Record<string, unknown>) : null;
    const mm = obj.moovMoney && typeof obj.moovMoney === 'object' ? (obj.moovMoney as Record<string, unknown>) : null;
    if (!om || !mm) return null;
    return {
      orangeMoney: {
        number: typeof om.number === 'string' ? om.number.trim().slice(0, 32) : '',
        beneficiaryName: typeof om.beneficiaryName === 'string' ? om.beneficiaryName.trim().slice(0, 120) : '',
        active: Boolean(om.active),
      },
      moovMoney: {
        number: typeof mm.number === 'string' ? mm.number.trim().slice(0, 32) : '',
        beneficiaryName: typeof mm.beneficiaryName === 'string' ? mm.beneficiaryName.trim().slice(0, 120) : '',
        active: Boolean(mm.active),
      },
      paymentSystemActive: Boolean(obj.paymentSystemActive ?? obj.paymentSystemEnabled),
      instructions: typeof obj.instructions === 'string' ? obj.instructions.trim().slice(0, 500) : '',
    };
  };

  const toIsoStringSafe = (value: unknown, fallback = ''): string => {
    if (typeof value === 'string' && value.trim()) return value;
    if (value && typeof value === 'object' && 'toDate' in value) {
      const toDate = (value as { toDate?: () => Date }).toDate;
      if (typeof toDate === 'function') {
        try {
          return toDate().toISOString();
        } catch {
          return fallback;
        }
      }
    }
    return fallback;
  };

  const loadPublicDocData = async (
    collectionPath: string,
    docId: string,
  ): Promise<Record<string, unknown> | null> => {
    if (adminFirestore) {
      try {
        const snap = await adminFirestore.collection(collectionPath).doc(docId).get();
        if (snap.exists) {
          return (snap.data() as Record<string, unknown>) ?? null;
        }
      } catch {
        // Fallback REST public si Firestore Admin échoue
      }
    }
    if (firestoreAdapter) {
      const rest = await firestoreAdapter.getDocument(collectionPath, docId);
      if (rest.ok && rest.data) {
        return rest.data;
      }
    }
    return null;
  };

  const loadGlobalRemoteConfigSnapshot = async (): Promise<GlobalRemoteConfig | null> => {
    if (registryStorage?.loadGlobalRemoteConfig) {
      try {
        const fromStorage = await registryStorage.loadGlobalRemoteConfig();
        if (fromStorage) return fromStorage;
      } catch {
        // Fallback REST public
      }
    }
    const raw = await loadPublicDocData('remoteConfig', 'global');
    if (!raw) return null;
    const defaults = createDefaultGlobalRemoteConfig();
    return {
      ...defaults,
      ...raw,
      id: 'global',
      updatedAt: toIsoStringSafe(raw.updatedAt, defaults.updatedAt),
    } as GlobalRemoteConfig;
  };

  const loadBoutiqueRemoteOverrideSnapshot = async (
    boutiqueId: string,
  ): Promise<BoutiqueRemoteOverride | null> => {
    if (registryStorage?.loadBoutiqueRemoteOverride) {
      return registryStorage.loadBoutiqueRemoteOverride(boutiqueId);
    }
    return null;
  };

  const loadPublicPlatformSnapshot = async (): Promise<{
    plans: SubscriptionPlan[];
    release: { latestAppVersion: string; apkDownloadUrl: string; releaseNotes?: string } | null;
    paymentOperators: PublicPaymentConfig | null;
    remoteConfig: GlobalRemoteConfig | null;
    apkConfig: ApkPublicPlatformConfig;
  }> => {
    let publicData: Record<string, unknown> | null = null;
    let releaseData: Record<string, unknown> | null = null;
    let paymentData: Record<string, unknown> | null = null;
    let remoteConfig: GlobalRemoteConfig | null = null;

    if (registryStorage?.loadPublicPlatformConfig) {
      try {
        const storageCfg = await registryStorage.loadPublicPlatformConfig();
        if (storageCfg) {
          const safePlans = isValidPlansList(storageCfg.plans)
            ? upgradeLegacyStandardPlans(storageCfg.plans, INITIAL_PLANS).plans
            : INITIAL_PLANS;
          remoteConfig = await loadGlobalRemoteConfigSnapshot();
          const paymentOps = storageCfg.paymentOperators ?? parsePaymentOpsFromDoc(await loadPublicDocData('paymentSettings', 'public'));
          const latestVer = storageCfg.latestAppVersion?.trim() || '';
          const apkUrl = storageCfg.apkDownloadUrl?.trim() || '';
          const notes = storageCfg.releaseNotes?.trim() || '';
          return {
            plans: safePlans,
            release: latestVer
              ? {
                  latestAppVersion: latestVer,
                  apkDownloadUrl: apkUrl,
                  ...(notes ? { releaseNotes: notes } : {}),
                }
              : null,
            paymentOperators: paymentOps ?? null,
            remoteConfig,
            apkConfig: {
              plans: safePlans,
              latestAppVersion: latestVer,
              apkDownloadUrl: apkUrl,
              releaseNotes: notes,
              paymentOperators: paymentOps ?? null,
              updatedAt: storageCfg.updatedAt,
            },
          };
        }
      } catch {
        // Fallback REST public
      }
    }

    [publicData, releaseData, paymentData, remoteConfig] = await Promise.all([
      loadPublicDocData('platformConfig', 'public'),
      loadPublicDocData('appReleases', 'latest'),
      loadPublicDocData('paymentSettings', 'public'),
      loadGlobalRemoteConfigSnapshot(),
    ]);

    const rawPlans = Array.isArray(publicData?.plans) ? (publicData.plans as SubscriptionPlan[]) : [];
    const safePlans = isValidPlansList(rawPlans)
      ? upgradeLegacyStandardPlans(rawPlans, INITIAL_PLANS).plans
      : INITIAL_PLANS;

    const latestVer =
      (typeof publicData?.latestAppVersion === 'string' && publicData.latestAppVersion.trim()) ||
      (typeof releaseData?.latestAppVersion === 'string' && releaseData.latestAppVersion.trim()) ||
      '';
    const apkUrl =
      (typeof publicData?.apkDownloadUrl === 'string' && publicData.apkDownloadUrl.trim()) ||
      (typeof releaseData?.apkDownloadUrl === 'string' && releaseData.apkDownloadUrl.trim()) ||
      '';
    const notes =
      (typeof publicData?.releaseNotes === 'string' && publicData.releaseNotes.trim()) ||
      (typeof releaseData?.releaseNotes === 'string' && releaseData.releaseNotes.trim()) ||
      '';

    const paymentOperators =
      parsePaymentOpsFromDoc(publicData?.paymentOperators) ?? parsePaymentOpsFromDoc(paymentData);

    const apkConfig: ApkPublicPlatformConfig = {
      plans: safePlans,
      latestAppVersion: latestVer,
      apkDownloadUrl: apkUrl,
      releaseNotes: notes,
      paymentOperators,
      updatedAt: toIsoStringSafe(publicData?.updatedAt),
    };

    return {
      plans: safePlans,
      release: latestVer
        ? {
            latestAppVersion: latestVer,
            apkDownloadUrl: apkUrl,
            ...(notes ? { releaseNotes: notes } : {}),
          }
        : null,
      paymentOperators,
      remoteConfig,
      apkConfig,
    };
  };

  const apkRegistry = createApkRegistryManager({
    ...registryOverrides,
    storage: registryStorage,
    loadGlobalRemoteConfig:
      registryOverrides.loadGlobalRemoteConfig ?? loadGlobalRemoteConfigSnapshot,
    loadBoutiqueRemoteOverride:
      registryOverrides.loadBoutiqueRemoteOverride ?? loadBoutiqueRemoteOverrideSnapshot,
    loadPublicPlatformConfig:
      registryOverrides.loadPublicPlatformConfig ??
      (async () => (await loadPublicPlatformSnapshot()).apkConfig),
    stateFilePath: registryStorage
      ? ''
      : apkRegistryFilePath,
    tokenSecret:
      registryOverrides.tokenSecret ||
      apkRegistryTokenSecret ||
      devFileSecretForDynamicRegistry ||
      undefined,
    authenticateOwnerSession: async (req, res) => {
      const ctx = await adminSecurity.authenticateOwnerSession(req, res);
      if (!ctx) return null;
      return { user: ctx.user, session: ctx.sessionPayload };
    },
    authenticateMerchant: async (req, res) => {
      const raw = req.headers['x-firebase-id-token'] ?? req.headers['X-Firebase-ID-Token'];
      const token = Array.isArray(raw) ? raw[0] : raw;
      if (typeof token !== 'string' || !token.trim()) {
        res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'Authentification Firebase requise pour cette opération.' });
        return null;
      }
      try {
        return await verifyIdToken(token.trim());
      } catch {
        res.status(401).json({ ok: false, code: 'INVALID_FIREBASE_TOKEN', error: 'Session Firebase invalide ou expirée. Reconnectez-vous.' });
        return null;
      }
    },
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    await assistantHandler(
      {
        headers: req.headers,
        body: req.body,
      },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/whatsapp/send-report', async (req: Request, res: Response) => {
    await whatsappReportHandler(
      {
        headers: req.headers,
        body: req.body,
      },
      makeExpressAdapter(res),
    );
  });

  // Route POST canonique et dédiée de vérification du compte propriétaire
  app.post('/api/admin/auth/verify-owner', async (req: Request, res: Response) => {
    await adminSecurity.handleVerifyOwner(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  // Route explicite /api/admin/verify-admin-role enregistrée avant tout fallback index.html/SPA
  app.post('/api/admin/verify-admin-role', async (req: Request, res: Response) => {
    await adminSecurity.handleVerifyOwner(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/verify-admin-role', async (req: Request, res: Response) => {
    await adminSecurity.handleVerifyOwner(
      { headers: req.headers, body: {} },
      makeExpressAdapter(res),
    );
  });

  // Compatibilité contrôlée GET/POST role-status (retourne toujours 401/403 si refusé, jamais 200)
  app.get('/api/admin/auth/role-status', async (req: Request, res: Response) => {
    await adminSecurity.handleRoleStatus({ headers: req.headers, body: {} }, makeExpressAdapter(res));
  });

  app.post('/api/admin/auth/role-status', async (req: Request, res: Response) => {
    await adminSecurity.handleRoleStatus(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/auth/status', async (req: Request, res: Response) => {
    await adminSecurity.handleStatus({ headers: req.headers, body: {} }, makeExpressAdapter(res));
  });

  app.post('/api/admin/auth/setup-passcode', async (req: Request, res: Response) => {
    await adminSecurity.handleSetupPasscode(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/auth/verify', async (req: Request, res: Response) => {
    await adminSecurity.handleVerify(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/auth/change-passcode', async (req: Request, res: Response) => {
    await adminSecurity.handleChangePasscode(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/auth/logout', async (req: Request, res: Response) => {
    await adminSecurity.handleLogout(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/security-events', async (req: Request, res: Response) => {
    await adminSecurity.handleSecurityEvents(
      { headers: req.headers, body: {} },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/platform-events', async (req: Request, res: Response) => {
    await adminPlatformService!.handlePostPlatformEvent(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/platform-events', async (req: Request, res: Response) => {
    await adminPlatformService!.handleGetPlatformEvents(
      { headers: req.headers, body: {}, query: req.query as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/audit-logs', async (req: Request, res: Response) => {
    await adminPlatformService!.handleGetAuditLogs(
      { headers: req.headers, body: {} },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/audit-logs', async (req: Request, res: Response) => {
    await adminPlatformService!.handlePostAuditLog(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/shops/:boutiqueId/status', async (req: Request, res: Response) => {
    await adminPlatformService!.handleChangeShopStatus(
      { headers: req.headers, body: req.body, params: req.params as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/shops/:boutiqueId/notes', async (req: Request, res: Response) => {
    await adminPlatformService!.handleSaveShopNote(
      { headers: req.headers, body: req.body, params: req.params as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/alerts', async (req: Request, res: Response) => {
    await adminPlatformService!.handleGetAlerts(
      { headers: req.headers, body: {} },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/alerts/decision', async (req: Request, res: Response) => {
    await adminPlatformService!.handleAlertDecision(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  // Registre central des boutiques APK locales (synchronisation téléphone + PIN)
  app.post('/api/apk/register', async (req: Request, res: Response) => {
    await apkRegistry.handleRegister(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/apk/heartbeat', async (req: Request, res: Response) => {
    await apkRegistry.handleHeartbeat(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/apk/subscription-request', async (req: Request, res: Response) => {
    await apkRegistry.handleSubscriptionRequest(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/apk/commands/ack', async (req: Request, res: Response) => {
    await apkRegistry.handleCommandAck(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/apk/shops', async (req: Request, res: Response) => {
    await apkRegistry.handleAdminListShops(
      { headers: req.headers, body: {}, query: req.query as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/apk/shops/:boutiqueId', async (req: Request, res: Response) => {
    await apkRegistry.handleAdminGetShopDetail(
      { headers: req.headers, body: {}, params: req.params as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/apk/shops/:boutiqueId/status', async (req: Request, res: Response) => {
    await apkRegistry.handleAdminChangeShopStatus(
      { headers: req.headers, body: req.body, params: req.params as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/admin/apk/shops/:boutiqueId/subscription', async (req: Request, res: Response) => {
    await apkRegistry.handleAdminValidateSubscription(
      { headers: req.headers, body: req.body, params: req.params as Record<string, unknown> },
      makeExpressAdapter(res),
    );
  });

  app.post(
    '/api/admin/apk/shops/:boutiqueId/devices/:deviceId/revoke',
    async (req: Request, res: Response) => {
      await apkRegistry.handleAdminToggleDeviceRevoke(
        { headers: req.headers, body: req.body, params: req.params as Record<string, unknown> },
        makeExpressAdapter(res),
      );
    },
  );

  app.post('/api/admin/apk/commands', async (req: Request, res: Response) => {
    await apkRegistry.handleAdminQueueCommand(
      { headers: req.headers, body: req.body },
      makeExpressAdapter(res),
    );
  });

  app.get('/api/admin/apk/audit-logs', async (req: Request, res: Response) => {
    await apkRegistry.handleAdminGetAuditLogs(
      { headers: req.headers, body: {} },
      makeExpressAdapter(res),
    );
  });

  app.post('/api/auth/phone-pin/enroll', async (req: Request, res: Response) => {
    try {
      await merchantPhonePinHandlers.enroll({ headers: req.headers, body: req.body }, res);
    } catch (err) {
      console.error('[phone-pin] Enrollment indisponible:', err instanceof Error ? err.name : 'unknown');
      if (!res.headersSent) res.status(503).json({ ok: false, code: 'PHONE_PIN_UNAVAILABLE', error: 'Service de vérification momentanément indisponible.' });
    }
  });

  app.post('/api/auth/phone-pin/login', async (req: Request, res: Response) => {
    try {
      await merchantPhonePinHandlers.login({ headers: req.headers, body: req.body }, res);
    } catch (err) {
      console.error('[phone-pin] Connexion indisponible:', err instanceof Error ? err.name : 'unknown');
      if (!res.headersSent) res.status(503).json({ ok: false, code: 'PHONE_PIN_UNAVAILABLE', error: 'Service de vérification momentanément indisponible.' });
    }
  });

  const handleVerifySession = async (req: Request, res: Response): Promise<void> => {
    const rawHeader = req.headers['x-firebase-id-token'];
    const headerToken = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const idToken = (typeof headerToken === 'string' ? headerToken.trim() : '') || bearerToken;

    if (!idToken) {
      res.status(401).json({
        ok: false,
        code: 'MISSING_FIREBASE_TOKEN',
        error: 'Jeton d’authentification Firebase manquant.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const expectedUid = typeof body.expectedUid === 'string' ? body.expectedUid.trim() : '';
    const expectedEmail = typeof body.expectedEmail === 'string' ? body.expectedEmail.trim().toLowerCase() : '';
    const expectedProvider = typeof body.expectedProvider === 'string' ? body.expectedProvider.trim() : '';

    try {
      const verified = await verifyIdToken(idToken);
      const cleanEmail = typeof verified.email === 'string' ? verified.email.trim() : undefined;
      const isGoogleVerified =
        verified.signInProvider === 'google.com' &&
        verified.emailVerified === true &&
        Boolean(cleanEmail && cleanEmail.includes('@'));
      const isPasswordValid =
        verified.signInProvider === 'password' &&
        Boolean(cleanEmail && cleanEmail.includes('@'));
      const isPhonePinVerified = Boolean(
        (verified.phoneNumber || verified.phoneVerified === true) &&
          verified.pinVerified === true &&
          verified.authMethod === 'phone_pin',
      );

      if (!isGoogleVerified && !isPasswordValid && !isPhonePinVerified) {
        res.status(403).json({
          ok: false,
          code: 'VERIFIED_AUTH_METHOD_REQUIRED',
          error:
            'Utilisez un compte Google vérifié ou une adresse e-mail et mot de passe Firebase. La vérification par SMS sera bientôt disponible.',
        });
        return;
      }

      if (expectedUid && verified.uid !== expectedUid) {
        res.status(403).json({
          ok: false,
          code: 'UID_MISMATCH',
          error: 'L’UID Firebase vérifié ne correspond pas à la demande.',
        });
        return;
      }

      if (expectedProvider && verified.signInProvider !== expectedProvider) {
        res.status(403).json({
          ok: false,
          code: 'PROVIDER_MISMATCH',
          error: 'Le fournisseur d’authentification vérifié ne correspond pas à la méthode demandée.',
        });
        return;
      }

      if (expectedEmail && (!cleanEmail || cleanEmail.toLowerCase() !== expectedEmail)) {
        res.status(403).json({
          ok: false,
          code: 'EMAIL_MISMATCH',
          error: 'L’adresse e-mail vérifiée ne correspond pas à la demande.',
        });
        return;
      }

      res.status(200).set('Cache-Control', 'no-store').json({
        ok: true,
        uid: verified.uid,
        email: cleanEmail,
        emailVerified: verified.emailVerified === true,
        signInProvider: verified.signInProvider,
        authMethod: isGoogleVerified
          ? 'google'
          : isPasswordValid
            ? 'email'
            : 'phone_pin',
        doubleVerified: isGoogleVerified || isPhonePinVerified,
        serverNowIso: new Date().toISOString(),
      });
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'TOKEN_REVOKED') {
        res.status(401).json({
          ok: false,
          code: 'TOKEN_REVOKED',
          error: 'Votre session Firebase a été révoquée. Reconnectez-vous.',
        });
        return;
      }
      res.status(401).json({
        ok: false,
        code: 'INVALID_FIREBASE_TOKEN',
        error: 'Impossible de vérifier votre session Firebase auprès du serveur central.',
      });
    }
  };

  app.post('/api/auth/verify-session', handleVerifySession);
  app.post('/api/auth/verify-merchant', handleVerifySession);

  app.get('/api/billing/server-time', (_req: Request, res: Response) => {
    const serverNowMs = Date.now();
    res.status(200).set('Cache-Control', 'no-store').json({
      ok: true,
      serverNowMs,
      isoUtc: new Date(serverNowMs).toISOString(),
    });
  });

  app.get('/api/public/platform-config', async (_req: Request, res: Response) => {
    try {
      const snapshot = await loadPublicPlatformSnapshot();
      res.status(200).set('Cache-Control', 'no-store').json({
        ok: true,
        plans: snapshot.plans,
        release: snapshot.release,
        paymentOperators: snapshot.paymentOperators,
        remoteConfig: snapshot.remoteConfig,
        fetchedAtIso: new Date().toISOString(),
      });
    } catch (err) {
      console.warn('[public-platform-config] Lecture impossible:', err instanceof Error ? err.message : err);
      res.status(200).set('Cache-Control', 'no-store').json({
        ok: true,
        plans: INITIAL_PLANS,
        release: null,
        paymentOperators: null,
        remoteConfig: null,
        fetchedAtIso: new Date().toISOString(),
      });
    }
  });

  // Toute route /api/admin/* inconnue doit impérativement retourner JSON 404 (jamais index.html HTTP 200/404)
  app.use('/api/admin', function apiAdminNotFoundJson(req: Request, res: Response) {
    res.status(404).type('application/json').json({
      ok: false,
      authorized: false,
      code: 'ADMIN_API_ROUTE_NOT_FOUND',
      method: req.method,
      path: req.originalUrl,
      error: `Route d’administration introuvable côté serveur (${req.method} ${req.path}).`,
    });
  });

  // Toute autre route /api/* inconnue doit retourner JSON 404
  app.use('/api', function apiNotFoundJson(req: Request, res: Response) {
    res.status(404).type('application/json').json({
      ok: false,
      authorized: false,
      code: 'API_ROUTE_NOT_FOUND',
      method: req.method,
      path: req.originalUrl,
      error: `Route API introuvable côté serveur (${req.method} ${req.path}).`,
    });
  });

  app.use('/api', function apiJsonErrorHandler(
    err: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
  ) {
    console.error('[api-error]', err);
    if (res.headersSent) return;
    res.status(500).type('application/json').json({
      ok: false,
      authorized: false,
      code: 'SERVER_ERROR',
      error: 'Erreur interne du serveur lors de la vérification.',
    });
  });

  // Vérification spécifique : toute requête commençant par /api/ retourne impérativement un objet JSON,
  // jamais du HTML, même en 404, avant tout middleware Vite/static/index.html.
  app.use(function apiJsonOnlyGuard(req: Request, res: Response, next: NextFunction) {
    const reqPath = req.path || '';
    const rawUrl = req.originalUrl || req.url || '';
    if (
      reqPath === '/api' ||
      reqPath.startsWith('/api/') ||
      rawUrl === '/api' ||
      rawUrl.startsWith('/api/') ||
      rawUrl.startsWith('/api?')
    ) {
      res.status(404).type('application/json').json({
        ok: false,
        authorized: false,
        code: 'API_ROUTE_NOT_FOUND',
        method: req.method,
        path: rawUrl,
        error: `Route API introuvable côté serveur (${req.method} ${reqPath}).`,
      });
      return;
    }
    next();
  });

  return { app, adminSecurity, apkRegistry, ready: publicPlatformConfigReady };
}

export interface RegisteredApiRouteEntry {
  index: number;
  methods: string[];
  path: string;
}

export interface ApiRouteDiagnosticsReport {
  apiRoutes: RegisteredApiRouteEntry[];
  verifyAdminRoleRegistered: boolean;
  verifyAdminRoleIndex: number;
  verifyOwnerRegistered: boolean;
  apiJsonGuardIndex: number;
  fallbackIndex: number;
  verifyAdminRoleReachableBeforeFallback: boolean;
  apiJsonGuardBeforeFallback: boolean;
}

interface ExpressStackLayerLike {
  name?: string;
  path?: string;
  regexp?: RegExp;
  route?: {
    path?: string;
    methods?: Record<string, boolean>;
  };
}

export function inspectRegisteredApiRoutes(app: Express): ApiRouteDiagnosticsReport {
  const routerLike = (
    app as unknown as {
      _router?: { stack?: ExpressStackLayerLike[] };
      router?: { stack?: ExpressStackLayerLike[] };
    }
  )._router ??
    (
      app as unknown as {
        router?: { stack?: ExpressStackLayerLike[] };
      }
    ).router;

  const stack: ExpressStackLayerLike[] = Array.isArray(routerLike?.stack) ? routerLike.stack : [];
  const apiRoutes: RegisteredApiRouteEntry[] = [];
  let verifyAdminRoleIndex = -1;
  let verifyOwnerRegistered = false;
  let apiJsonGuardIndex = -1;
  let fallbackIndex = -1;

  stack.forEach((layer, index) => {
    if (layer.route && typeof layer.route.path === 'string') {
      const routePath = layer.route.path;
      const methods = Object.entries(layer.route.methods ?? {})
        .filter(([, enabled]) => Boolean(enabled))
        .map(([method]) => method.toUpperCase());

      if (routePath.startsWith('/api')) {
        apiRoutes.push({ index, methods, path: routePath });
        if (routePath === '/api/admin/verify-admin-role') {
          if (verifyAdminRoleIndex === -1) verifyAdminRoleIndex = index;
        }
        if (routePath === '/api/admin/auth/verify-owner') {
          verifyOwnerRegistered = true;
        }
      }

      if (routePath === '*' && fallbackIndex === -1) {
        fallbackIndex = index;
      }
      return;
    }

    if (layer.name === 'apiJsonOnlyGuard' && apiJsonGuardIndex === -1) {
      apiJsonGuardIndex = index;
    }

    if (
      (layer.name === 'viteMiddleware' ||
        layer.name === 'serveStatic' ||
        layer.name === 'viteConnectMiddleware') &&
      fallbackIndex === -1
    ) {
      fallbackIndex = index;
    }
  });

  const verifyAdminRoleRegistered = verifyAdminRoleIndex !== -1;
  const verifyAdminRoleReachableBeforeFallback =
    verifyAdminRoleRegistered && (fallbackIndex === -1 || verifyAdminRoleIndex < fallbackIndex);
  const apiJsonGuardBeforeFallback =
    apiJsonGuardIndex !== -1 && (fallbackIndex === -1 || apiJsonGuardIndex < fallbackIndex);

  return {
    apiRoutes,
    verifyAdminRoleRegistered,
    verifyAdminRoleIndex,
    verifyOwnerRegistered,
    apiJsonGuardIndex,
    fallbackIndex,
    verifyAdminRoleReachableBeforeFallback,
    apiJsonGuardBeforeFallback,
  };
}

export function logApiRouteDiagnostics(
  app: Express,
  stage: 'pre-fallback' | 'post-fallback',
): ApiRouteDiagnosticsReport {
  const report = inspectRegisteredApiRoutes(app);
  const formattedRoutes = report.apiRoutes.map(
    (entry) => `[#${entry.index}] ${entry.methods.join(',')} ${entry.path}`,
  );
  console.info(
    `[api-diagnostics:${stage}] Active API routes before index.html/SPA fallback (${formattedRoutes.length}):`,
    formattedRoutes,
  );
  if (report.verifyAdminRoleReachableBeforeFallback) {
    console.info(
      `[api-diagnostics:${stage}] VERIFIED: /api/admin/verify-admin-role is registered at stack #${report.verifyAdminRoleIndex} and reachable before index.html fallback (fallbackIndex=${report.fallbackIndex}).`,
    );
  } else {
    console.error(
      `[api-diagnostics:${stage}] ERROR: /api/admin/verify-admin-role missing or after fallback (index=${report.verifyAdminRoleIndex}, fallbackIndex=${report.fallbackIndex}).`,
    );
  }
  if (report.apiJsonGuardBeforeFallback) {
    console.info(
      `[api-diagnostics:${stage}] VERIFIED: /api/* JSON-only 404 guard (apiJsonOnlyGuard) active at stack #${report.apiJsonGuardIndex} before index.html fallback.`,
    );
  } else {
    console.error(
      `[api-diagnostics:${stage}] ERROR: /api/* JSON-only 404 guard missing or after fallback (guardIndex=${report.apiJsonGuardIndex}, fallbackIndex=${report.fallbackIndex}).`,
    );
  }
  return report;
}

export function resolveUseViteDevServer(options?: {
  nodeEnv?: string;
  lifecycleEvent?: string;
  argv?: string[];
  execArgv?: string[];
  distIndexExists?: boolean;
}): boolean {
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv === 'production') {
    return false;
  }
  const lifecycle = options?.lifecycleEvent ?? process.env.npm_lifecycle_event;
  const argv = options?.argv ?? process.argv;
  const execArgv = options?.execArgv ?? process.execArgv;
  const isExplicitDevCli =
    nodeEnv === 'development' ||
    lifecycle === 'dev' ||
    argv.some((arg) => arg.includes('tsx')) ||
    execArgv.some((arg) => arg.includes('tsx'));
  if (isExplicitDevCli) {
    return true;
  }
  const distIndexExists =
    options?.distIndexExists ??
    fs.existsSync(path.resolve(import.meta.dirname, 'dist', 'index.html'));
  return !distIndexExists;
}

export async function startServer(): Promise<void> {
  const runtime = createBoutikaApiApp();
  const strictProductionMode = resolveStrictProductionMode();
  if (strictProductionMode) {
    await runtime.ready;
  } else {
    void runtime.ready.catch((err) => {
      console.error('[boot] Erreur initialisation Firestore/plateforme en mode tolérant:', err);
    });
  }
  const { app } = runtime;
  const httpServer = http.createServer(app);
  httpServer.on('error', (err) => {
    console.error('[boot] Erreur serveur HTTP:', err);
    process.exitCode = 1;
  });

  // Diagnostic explicite des routes API actives AVANT tout fallback Vite / index.html
  logApiRouteDiagnostics(app, 'pre-fallback');

  const useViteDevServer = resolveUseViteDevServer();

  if (useViteDevServer) {
    const rawViteApiBase = (process.env.VITE_API_BASE_URL || '').trim();
    if (rawViteApiBase && !/^https?:\/\/[^/\s]+/i.test(rawViteApiBase)) {
      console.warn(
        '[api-config] WARNING: Ignoring invalid VITE_API_BASE_URL (must be an absolute http:// or https:// URL; falling back to same-origin /api/*). Check your Secrets/environment variables.',
      );
      process.env.VITE_API_BASE_URL = '';
    }
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    const indexPath = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (
        req.path === '/api' ||
        req.path.startsWith('/api/') ||
        req.originalUrl.startsWith('/api/')
      ) {
        res.status(404).type('application/json').json({
          ok: false,
          authorized: false,
          code: 'API_ROUTE_NOT_FOUND',
          method: req.method,
          path: req.originalUrl,
          error: 'Route API introuvable.',
        });
        return;
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build introuvable. Lancez npm run build.');
      }
    });
  }

  // Confirmation post-montage du fallback SPA que /api/admin/verify-admin-role et apiJsonOnlyGuard restent prioritaires
  logApiRouteDiagnostics(app, 'post-fallback');

  if (strictProductionMode && !process.env.ADMIN_MASTER_PASSCODE?.trim()) {
    console.info(
      '[admin-security] ADMIN_MASTER_PASSCODE absent : le hash du Code Maître est conservé dans Firestore Admin, pas dans un fichier local.',
    );
  }

  await new Promise<void>((resolve) => {
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`BOUTIKA-GESTION server listening on http://0.0.0.0:${PORT}`);
      resolve();
    });
  });
}

if (!process.env.VITEST) {
  startServer().catch((err) => {
    console.error('[boot] Échec fatal au démarrage du serveur:', err);
    process.exit(1);
  });
}
