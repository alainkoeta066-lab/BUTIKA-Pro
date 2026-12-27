import {
  buildShopAssistantContext,
  validateAssistantPayload,
  type AssistantHistoryTurn,
} from './assistantContext.ts';
import type { ShopSnapshot } from '../services/shopTools/types.ts';
import type { SubscriptionStatus } from '../types/boutika.ts';

export const DEFAULT_MAX_BODY_BYTES = 512 * 1024;
export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 15;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60 * 1000;

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  role?: string;
  platformOwner?: boolean;
  boutiqueId?: string;
  phoneNumber?: string;
  signInProvider?: string;
  pinVerified?: boolean;
  phoneVerified?: boolean;
  authMethod?: string;
}

export interface SubscriptionCheckResult {
  allowed: boolean;
  status?: SubscriptionStatus | string;
  code?: string;
  statusCode?: 403 | 503;
  error?: string;
}

export interface TokenUsageSummary {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AssistantGenerationResult {
  text: string;
  model: string;
  usageMetadata?: TokenUsageSummary;
}

export interface UidRateLimiter {
  consume: (uid: string, nowMs?: number) => {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  };
}

export interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
}

export interface HttpResponseLike {
  statusCode: number;
  headers: Record<string, string>;
  status: (code: number) => HttpResponseLike;
  setHeader: (name: string, value: string) => void;
  json: (payload: unknown) => void;
}

export interface AssistantHandlerDependencies {
  verifyIdToken: (token: string) => Promise<VerifiedFirebaseUser>;
  checkSubscription?: (params: {
    uid: string;
    email?: string;
    boutiqueId: string;
    idToken: string;
    clientOwnerUid?: string;
  }) => Promise<SubscriptionCheckResult>;
  rateLimiter: UidRateLimiter;
  isAiConfigured: () => boolean;
  generateReply: (params: {
    query: string;
    systemInstruction: string;
    history: AssistantHistoryTurn[];
    snapshot: ShopSnapshot;
  }) => Promise<AssistantGenerationResult>;
  maxBodyBytes?: number;
  onUsageLogged?: (entry: {
    uid: string;
    boutiqueId: string;
    model: string;
    usage?: TokenUsageSummary;
  }) => void;
}

interface FirestoreField {
  stringValue?: string;
  timestampValue?: string;
}

interface FirestoreRestDocument {
  fields?: Record<string, FirestoreField | undefined>;
}

const SERVER_FREE_TRIAL_MAX_MS = 48 * 60 * 60 * 1000;

function parseFirestoreSubInstantMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  }
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) {
    const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(/\s+/, 'T');
    const withSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized)
      ? `${normalized}:00`
      : normalized;
    const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(withSeconds)
      ? withSeconds
      : `${withSeconds}Z`;
    const parsed = Date.parse(withZone);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function isFirestoreBoutiqueExpired(
  fields: Record<string, FirestoreField | undefined> | undefined,
  nowMs: number,
): boolean {
  if (!fields) return false;
  const planId = fields.planId?.stringValue?.trim() ?? '';
  const startRaw = fields.subscriptionStartDate?.stringValue?.trim() ?? '';
  const expRaw = fields.subscriptionExpirationDate?.stringValue?.trim() ?? '';
  const createdAtRaw = fields.createdAt?.timestampValue?.trim() ?? '';
  const createdAtMs = createdAtRaw ? Date.parse(createdAtRaw) : NaN;

  if (planId === 'decouverte') {
    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(startRaw)) {
      const startMs = parseFirestoreSubInstantMs(startRaw);
      const expMs = parseFirestoreSubInstantMs(expRaw);
      if (startMs !== null) {
        const cap = startMs + SERVER_FREE_TRIAL_MAX_MS;
        return nowMs >= (expMs !== null ? Math.min(expMs, cap) : cap);
      }
    }
    if (Number.isFinite(createdAtMs) && /^\d{4}-\d{2}-\d{2}$/.test(startRaw)) {
      return nowMs >= createdAtMs + SERVER_FREE_TRIAL_MAX_MS;
    }
    const startMs = parseFirestoreSubInstantMs(startRaw);
    const expMs = parseFirestoreSubInstantMs(expRaw);
    if (startMs !== null) {
      const cap = startMs + SERVER_FREE_TRIAL_MAX_MS;
      return nowMs >= (expMs !== null ? Math.min(expMs, cap) : cap);
    }
    return expMs !== null && nowMs >= expMs;
  }

  const expMs = parseFirestoreSubInstantMs(expRaw);
  return expMs !== null && nowMs >= expMs;
}

export async function verifyBoutiqueFromFirestoreRest(params: {
  projectId: string;
  firestoreDatabaseId?: string;
  boutiqueId: string;
  idToken: string;
  uid: string;
  email?: string;
  superAdminEmail?: string;
  fetchImpl?: typeof fetch;
}): Promise<SubscriptionCheckResult> {
  const fetcher = params.fetchImpl ?? fetch;
  const dbId =
    params.firestoreDatabaseId && params.firestoreDatabaseId.trim().length > 0
      ? params.firestoreDatabaseId.trim()
      : '(default)';
  const baseDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId,
  )}/databases/${encodeURIComponent(dbId)}/documents`;
  const boutiqueUrl = `${baseDocUrl}/boutiques/${encodeURIComponent(params.boutiqueId)}`;

  try {
    const response = await fetcher(boutiqueUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.idToken}`,
      },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) {
      return {
        allowed: false,
        code: 'BOUTIQUE_NOT_FOUND',
        status: 'Non trouvée',
        statusCode: 403,
        error:
          'Boutique introuvable dans le Cloud. Créez ou synchronisez votre boutique avec Google avant d’utiliser l’IA en ligne.',
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        allowed: false,
        code: 'BOUTIQUE_OWNERSHIP_DENIED',
        status: 'Accès refusé',
        statusCode: 403,
        error: 'Accès refusé : cette boutique n’appartient pas à votre compte Google authentifié.',
      };
    }

    if (!response.ok) {
      return {
        allowed: false,
        code: 'FIRESTORE_CHECK_ERROR',
        statusCode: 503,
        error: 'Impossible de vérifier votre boutique sur Firestore pour le moment. Réessayez dans un instant.',
      };
    }

    const doc = (await response.json()) as FirestoreRestDocument;
    const cloudOwnerUid = doc.fields?.ownerUid?.stringValue?.trim() ?? '';
    const cloudSubscriptionStatus = doc.fields?.subscriptionStatus?.stringValue?.trim() ?? '';
    const superAdminEmail = (params.superAdminEmail ?? 'alainkoeta066@gmail.com').toLowerCase();
    const isSuperAdmin =
      typeof params.email === 'string' && params.email.trim().toLowerCase() === superAdminEmail;

    if (cloudOwnerUid !== params.uid && !isSuperAdmin) {
      return {
        allowed: false,
        code: 'BOUTIQUE_OWNERSHIP_DENIED',
        status: 'Accès refusé',
        statusCode: 403,
        error: 'Accès refusé : seul le propriétaire authentifié de cette boutique peut interroger son assistant.',
      };
    }

    if (!isActiveSubscriptionStatus(cloudSubscriptionStatus)) {
      return {
        allowed: false,
        code: 'SUBSCRIPTION_INACTIVE',
        status: cloudSubscriptionStatus || 'Inactif',
        statusCode: 403,
        error: formatBlockedSubscriptionMessage(cloudSubscriptionStatus),
      };
    }

    if (isFirestoreBoutiqueExpired(doc.fields, Date.now())) {
      return {
        allowed: false,
        code: 'SUBSCRIPTION_INACTIVE',
        status: 'Expiré',
        statusCode: 403,
        error: formatBlockedSubscriptionMessage('Expiré'),
      };
    }

    return {
      allowed: true,
      status: cloudSubscriptionStatus,
    };
  } catch {
    return {
      allowed: false,
      code: 'FIRESTORE_CHECK_ERROR',
      statusCode: 503,
      error: 'Vérification Cloud temporairement indisponible. Les outils locaux restent utilisables hors ligne.',
    };
  }
}

function normalizeOriginString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === 'capacitor://localhost') return 'capacitor://localhost';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'capacitor:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function buildAllowedOrigins(env: {
  APP_URL?: string;
  SHARED_APP_URL?: string;
  ALLOWED_ORIGINS?: string;
}): Set<string> {
  const origins = new Set<string>([
    'capacitor://localhost',
    'https://localhost',
    'http://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);

  const candidates: string[] = [];
  if (typeof env.APP_URL === 'string') candidates.push(env.APP_URL);
  if (typeof env.SHARED_APP_URL === 'string') candidates.push(env.SHARED_APP_URL);
  if (typeof env.ALLOWED_ORIGINS === 'string') {
    candidates.push(...env.ALLOWED_ORIGINS.split(','));
  }

  for (const candidate of candidates) {
    const normalized = normalizeOriginString(candidate);
    if (normalized) {
      origins.add(normalized);
    }
  }

  return origins;
}

export function isOriginAllowedExact(
  origin: string | undefined,
  allowedOrigins: Set<string>,
  requestHost?: string | undefined,
): boolean {
  if (!origin) return false;
  const normalized = normalizeOriginString(origin);
  if (!normalized) return false;
  if (allowedOrigins.has(normalized)) return true;
  if (typeof requestHost === 'string' && requestHost.trim().length > 0) {
    const hostClean = requestHost.trim().toLowerCase();
    if (
      normalized.toLowerCase() === `https://${hostClean}` ||
      normalized.toLowerCase() === `http://${hostClean}`
    ) {
      return true;
    }
  }
  return false;
}

export function extractBearerToken(
  authorizationHeader: string | string[] | undefined,
): string | null {
  const header = Array.isArray(authorizationHeader)
    ? authorizationHeader[0]
    : authorizationHeader;
  if (typeof header !== 'string') return null;
  const trimmed = header.trim();
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export function isActiveSubscriptionStatus(status: unknown): boolean {
  return status === 'Actif';
}

export function formatBlockedSubscriptionMessage(status: unknown): string {
  if (status === 'Suspendu') {
    return 'Accès assistant IA refusé : votre boutique est actuellement suspendue. Contactez l’administration BOUTIKA-GESTION.';
  }
  if (status === 'Expiré') {
    return 'Accès assistant IA refusé : votre abonnement est expiré. Renouvelez votre formule pour réactiver l’IA en ligne.';
  }
  if (status === 'En attente de paiement') {
    return 'Accès assistant IA en attente : votre paiement est en cours de validation par l’administrateur.';
  }
  if (status === 'Annulé') {
    return 'Accès assistant IA refusé : cet abonnement a été annulé.';
  }
  return 'Accès assistant IA refusé : abonnement inactif.';
}

export function createUidRateLimiter(options?: {
  maxRequests?: number;
  windowMs?: number;
}): UidRateLimiter {
  const maxRequests = Math.max(1, options?.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS);
  const windowMs = Math.max(1000, options?.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS);
  const hitsByUid = new Map<string, number[]>();

  return {
    consume(uid: string, nowMs = Date.now()) {
      const existing = hitsByUid.get(uid) ?? [];
      const cutoff = nowMs - windowMs;
      const recent = existing.filter((ts) => ts > cutoff);

      if (recent.length >= maxRequests) {
        const oldest = recent[0];
        const retryMs = Math.max(1000, oldest + windowMs - nowMs);
        hitsByUid.set(uid, recent);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.ceil(retryMs / 1000),
        };
      }

      recent.push(nowMs);
      hitsByUid.set(uid, recent);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - recent.length),
        retryAfterSeconds: 0,
      };
    },
  };
}

export function buildShopSystemInstruction(snapshot: ShopSnapshot): string {
  const shopContext = buildShopAssistantContext(snapshot);
  return [
    `Tu es BOUTIKA-GESTION, l'assistant commercial personnel de la boutique "${snapshot.boutique.name}" (ID ${snapshot.boutique.id}).`,
    `Tu es connecté aux indicateurs commerciaux temps réel de CETTE boutique uniquement (catalogue, stock, ventes, crédits clients, commandes, dépenses, fournisseurs, mémoire métier, abonnement). Les noms et téléphones personnels des clients, propriétaires et fournisseurs sont pseudonymisés (Client #1, Fournisseur #1) pour protéger leur vie privée.`,
    `RÈGLES STRICTES :`,
    `1. Réponds en français clair, direct et utile pour un commerçant (phrases courtes, listes structurées, montants en F CFA, 220 mots maximum sauf demande détaillée).`,
    `2. N'invente JAMAIS un chiffre, un produit, un client, une dette ou une vente qui ne figure pas dans le contexte ci-dessous. Si une information manque ou vaut 0, dis-le clairement.`,
    `3. Isolation absolue : tu ne connais et ne mentionnes jamais d'autres boutiques.`,
    `4. Donne des recommandations concrètes et actionnables quand la question porte sur l'analyse, la stratégie commerciale, le réapprovisionnement ou le recouvrement des crédits clients.`,
    ``,
    shopContext,
  ].join('\n');
}

export function createAssistantPostHandler(deps: AssistantHandlerDependencies) {
  const maxBodyBytes = deps.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

  return async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization ?? req.headers.Authorization);
    if (!token) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error:
          'Connexion Google requise pour utiliser l’assistant IA en ligne. L’assistant hors ligne reste disponible gratuitement sur votre appareil.',
      });
      return;
    }

    let verifiedUser: VerifiedFirebaseUser;
    try {
      verifiedUser = await deps.verifyIdToken(token);
    } catch {
      res.status(401).json({
        ok: false,
        code: 'INVALID_TOKEN',
        error: 'Session Google expirée ou invalide. Reconnectez-vous avec Google pour continuer.',
      });
      return;
    }

    if (!verifiedUser.uid || !verifiedUser.emailVerified) {
      res.status(401).json({
        ok: false,
        code: 'UNVERIFIED_ACCOUNT',
        error: 'Un compte Google vérifié est requis pour accéder à l’assistant IA en ligne.',
      });
      return;
    }

    let serializedSize = 0;
    try {
      serializedSize = Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8');
    } catch {
      res.status(400).json({ ok: false, error: 'Corps de requête JSON invalide.' });
      return;
    }

    if (serializedSize > maxBodyBytes) {
      res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Requête trop volumineuse pour l’assistant IA en ligne.',
      });
      return;
    }

    const validated = validateAssistantPayload(req.body);
    if (validated.ok === false) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const { query, snapshot, history } = validated.value;
    const clientOwnerUid =
      typeof snapshot.boutique.ownerUid === 'string'
        ? snapshot.boutique.ownerUid.trim()
        : undefined;

    if (clientOwnerUid && clientOwnerUid !== verifiedUser.uid && !deps.checkSubscription) {
      res.status(403).json({
        ok: false,
        code: 'BOUTIQUE_OWNERSHIP_DENIED',
        error: 'Accès refusé : cette boutique n’appartient pas à votre compte Google authentifié.',
      });
      return;
    }

    const rate = deps.rateLimiter.consume(verifiedUser.uid);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Trop de requêtes envoyées en peu de temps. Patientez ${rate.retryAfterSeconds} seconde(s) avant de réessayer.`,
      });
      return;
    }

    let effectiveSnapshot = snapshot;
    if (deps.checkSubscription) {
      const subResult = await deps.checkSubscription({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        boutiqueId: snapshot.boutique.id,
        idToken: token,
        clientOwnerUid,
      });
      if (!subResult.allowed) {
        res.status(subResult.statusCode ?? 403).json({
          ok: false,
          code: subResult.code ?? 'SUBSCRIPTION_INACTIVE',
          error: subResult.error || formatBlockedSubscriptionMessage(subResult.status),
        });
        return;
      }
      if (subResult.status) {
        effectiveSnapshot = {
          ...snapshot,
          subscription: {
            ...snapshot.subscription,
            status: subResult.status as SubscriptionStatus,
          },
        };
      }
    }

    if (!deps.isAiConfigured()) {
      res.status(503).json({
        ok: false,
        error:
          'Clé serveur GEMINI_API_KEY absente ou non configurée. Configurez GEMINI_API_KEY côté serveur pour activer l’IA en ligne.',
      });
      return;
    }

    const systemInstruction = buildShopSystemInstruction(effectiveSnapshot);

    try {
      const result = await deps.generateReply({
        query,
        systemInstruction,
        history,
        snapshot: effectiveSnapshot,
      });

      const text = result.text.trim();
      if (!text) {
        res.status(502).json({
          ok: false,
          error: 'Le modèle IA a renvoyé une réponse vide.',
        });
        return;
      }

      deps.onUsageLogged?.({
        uid: verifiedUser.uid,
        boutiqueId: snapshot.boutique.id,
        model: result.model,
        usage: result.usageMetadata,
      });

      res.json({
        ok: true,
        text,
        model: result.model,
        usageMetadata: result.usageMetadata,
        sources: [
          `IA en ligne · ${snapshot.boutique.name}`,
          `Produits (${snapshot.products.length})`,
          `Ventes (${snapshot.sales.length})`,
          `Clients (${snapshot.clients.length})`,
        ],
      });
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Erreur lors de la génération IA côté serveur.';
      res.status(502).json({
        ok: false,
        error: `Service IA temporairement indisponible : ${message}`,
      });
    }
  };
}
