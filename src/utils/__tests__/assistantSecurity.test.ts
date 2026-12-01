import { describe, expect, it, vi } from 'vitest';
import { INITIAL_BOUTIQUE, INITIAL_PLANS, INITIAL_SUBSCRIPTION } from '../../data/boutikaSeed';
import {
  buildAllowedOrigins,
  createAssistantPostHandler,
  createUidRateLimiter,
  extractBearerToken,
  isOriginAllowedExact,
  verifyBoutiqueFromFirestoreRest,
  type HttpResponseLike,
} from '../assistantSecurity';

function createMockResponse(): HttpResponseLike & { jsonBody: unknown } {
  const res: HttpResponseLike & { jsonBody: unknown } = {
    statusCode: 200,
    headers: {},
    jsonBody: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    json(payload: unknown) {
      this.jsonBody = payload;
    },
  };
  return res;
}

const VALID_BODY = {
  query: 'Donne-moi 3 priorités commerciales pour cette semaine.',
  history: [],
  snapshot: {
    today: '2026-11-30',
    boutique: INITIAL_BOUTIQUE,
    products: [],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    suppliers: [],
    memories: [],
    subscription: INITIAL_SUBSCRIPTION,
    plan: INITIAL_PLANS[1],
    payments: [],
    aiUsage: [],
    sessions: [],
  },
};

describe('assistantSecurity', () => {
  it('applique un filtrage CORS par égalité exacte et refuse les suffixes génériques', () => {
    const allowed = buildAllowedOrigins({
      APP_URL: 'https://boutika-app-123.europe-west2.run.app',
      ALLOWED_ORIGINS: 'https://boutika.bf',
    });

    expect(
      isOriginAllowedExact('https://boutika-app-123.europe-west2.run.app', allowed),
    ).toBe(true);
    expect(isOriginAllowedExact('https://boutika.bf', allowed)).toBe(true);
    expect(isOriginAllowedExact('https://evil-attacker.run.app', allowed)).toBe(false);
    expect(isOriginAllowedExact('https://evil-attacker.web.app', allowed)).toBe(false);
    expect(
      isOriginAllowedExact('https://boutika-app-123.europe-west2.run.app.evil.com', allowed),
    ).toBe(false);
  });

  it('extrait uniquement un jeton Bearer bien formé', () => {
    expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(extractBearerToken('bearer token-123')).toBe('token-123');
    expect(extractBearerToken('Basic abc')).toBeNull();
    expect(extractBearerToken('Bearer   ')).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
  });

  it('rejette en 401 si le jeton Authorization Bearer est absent ou invalide', async () => {
    const handler = createAssistantPostHandler({
      verifyIdToken: async () => {
        throw new Error('invalid');
      },
      rateLimiter: createUidRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      isAiConfigured: () => true,
      generateReply: vi.fn(),
    });

    const resMissing = createMockResponse();
    await handler({ headers: {}, body: VALID_BODY }, resMissing);
    expect(resMissing.statusCode).toBe(401);

    const resInvalid = createMockResponse();
    await handler(
      { headers: { authorization: 'Bearer bad-token' }, body: VALID_BODY },
      resInvalid,
    );
    expect(resInvalid.statusCode).toBe(401);
  });

  it('rejette en 401 si le compte Google n’est pas vérifié', async () => {
    const handler = createAssistantPostHandler({
      verifyIdToken: async () => ({
        uid: 'user-1',
        email: 'demo@example.com',
        emailVerified: false,
      }),
      rateLimiter: createUidRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      isAiConfigured: () => true,
      generateReply: vi.fn(),
    });

    const res = createMockResponse();
    await handler({ headers: { authorization: 'Bearer valid-unverified' }, body: VALID_BODY }, res);
    expect(res.statusCode).toBe(401);
  });

  it('rejette en 403 lorsque la boutique a un abonnement expiré, suspendu ou en attente', async () => {
    const handler = createAssistantPostHandler({
      verifyIdToken: async () => ({
        uid: 'user-1',
        email: 'commercant@gmail.com',
        emailVerified: true,
      }),
      checkSubscription: async () => ({
        allowed: false,
        status: 'Suspendu',
      }),
      rateLimiter: createUidRateLimiter({ maxRequests: 5, windowMs: 60_000 }),
      isAiConfigured: () => true,
      generateReply: vi.fn(),
    });

    const res = createMockResponse();
    await handler({ headers: { authorization: 'Bearer valid-token' }, body: VALID_BODY }, res);
    expect(res.statusCode).toBe(403);
    expect((res.jsonBody as { code?: string }).code).toBe('SUBSCRIPTION_INACTIVE');
  });

  it('rejette en 429 lorsque la limite de requêtes par UID est dépassée', async () => {
    const handler = createAssistantPostHandler({
      verifyIdToken: async () => ({
        uid: 'uid-burst',
        email: 'commercant@gmail.com',
        emailVerified: true,
      }),
      rateLimiter: createUidRateLimiter({ maxRequests: 2, windowMs: 60_000 }),
      isAiConfigured: () => true,
      generateReply: async () => ({ text: 'Réponse OK', model: 'gemini-4-hydrogen' }),
    });

    const r1 = createMockResponse();
    await handler({ headers: { authorization: 'Bearer ok' }, body: VALID_BODY }, r1);
    expect(r1.statusCode).toBe(200);

    const r2 = createMockResponse();
    await handler({ headers: { authorization: 'Bearer ok' }, body: VALID_BODY }, r2);
    expect(r2.statusCode).toBe(200);

    const r3 = createMockResponse();
    await handler({ headers: { authorization: 'Bearer ok' }, body: VALID_BODY }, r3);
    expect(r3.statusCode).toBe(429);
    expect(r3.headers['Retry-After']).toBeDefined();
  });

  it('rejette en 413 si la charge utile dépasse la taille maximale autorisée', async () => {
    const handler = createAssistantPostHandler({
      verifyIdToken: async () => ({
        uid: 'uid-big',
        email: 'commercant@gmail.com',
        emailVerified: true,
      }),
      rateLimiter: createUidRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      isAiConfigured: () => true,
      generateReply: vi.fn(),
      maxBodyBytes: 256,
    });

    const res = createMockResponse();
    await handler({ headers: { authorization: 'Bearer ok' }, body: VALID_BODY }, res);
    expect(res.statusCode).toBe(413);
  });

  it('retourne 200 avec les sources et le relevé de jetons pour une requête autorisée', async () => {
    const generateReply = vi.fn(async () => ({
      text: 'Concentrez-vous sur le réassort des pagnes wax.',
      model: 'gemini-4-hydrogen',
      usageMetadata: { promptTokens: 420, outputTokens: 85, totalTokens: 505 },
    }));

    const handler = createAssistantPostHandler({
      verifyIdToken: async () => ({
        uid: 'uid-ok',
        email: 'commercant@gmail.com',
        emailVerified: true,
      }),
      checkSubscription: async () => ({ allowed: true, status: 'Actif' }),
      rateLimiter: createUidRateLimiter({ maxRequests: 10, windowMs: 60_000 }),
      isAiConfigured: () => true,
      generateReply,
    });

    const res = createMockResponse();
    await handler({ headers: { authorization: 'Bearer ok' }, body: VALID_BODY }, res);
    expect(res.statusCode).toBe(200);
    const body = res.jsonBody as {
      ok: boolean;
      text: string;
      usageMetadata?: { totalTokens: number };
    };
    expect(body.ok).toBe(true);
    expect(body.text).toContain('pagnes wax');
    expect(body.usageMetadata?.totalTokens).toBe(505);
  });

  it('refuse en 403 si Firestore REST indique une boutique inexistante, étrangère ou inactive', async () => {
    const notFoundRes = await verifyBoutiqueFromFirestoreRest({
      projectId: 'strong-gearbox-c3bk6',
      firestoreDatabaseId: 'db-1',
      boutiqueId: 'btk-missing',
      idToken: 'tok',
      uid: 'uid-user',
      fetchImpl: async () => new Response('{}', { status: 404 }),
    });
    expect(notFoundRes.allowed).toBe(false);
    expect(notFoundRes.code).toBe('BOUTIQUE_NOT_FOUND');

    const foreignOwnerRes = await verifyBoutiqueFromFirestoreRest({
      projectId: 'strong-gearbox-c3bk6',
      firestoreDatabaseId: 'db-1',
      boutiqueId: 'btk-other',
      idToken: 'tok',
      uid: 'uid-attacker',
      email: 'attacker@gmail.com',
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes('/boutiques/')) {
          return new Response(
            JSON.stringify({
              fields: {
                ownerUid: { stringValue: 'uid-real-owner' },
                subscriptionStatus: { stringValue: 'Actif' },
              },
            }),
            { status: 200 },
          );
        }
        return new Response('{}', { status: 403 });
      },
    });
    expect(foreignOwnerRes.allowed).toBe(false);
    expect(foreignOwnerRes.code).toBe('BOUTIQUE_OWNERSHIP_DENIED');

    const inactiveSubRes = await verifyBoutiqueFromFirestoreRest({
      projectId: 'strong-gearbox-c3bk6',
      firestoreDatabaseId: 'db-1',
      boutiqueId: 'btk-expired',
      idToken: 'tok',
      uid: 'uid-owner',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            fields: {
              ownerUid: { stringValue: 'uid-owner' },
              subscriptionStatus: { stringValue: 'Expiré' },
            },
          }),
          { status: 200 },
        ),
    });
    expect(inactiveSubRes.allowed).toBe(false);
    expect(inactiveSubRes.code).toBe('SUBSCRIPTION_INACTIVE');

    const okOwnerRes = await verifyBoutiqueFromFirestoreRest({
      projectId: 'strong-gearbox-c3bk6',
      firestoreDatabaseId: 'db-1',
      boutiqueId: 'btk-owner',
      idToken: 'tok',
      uid: 'uid-owner',
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            fields: {
              ownerUid: { stringValue: 'uid-owner' },
              subscriptionStatus: { stringValue: 'Actif' },
            },
          }),
          { status: 200 },
        ),
    });
    expect(okOwnerRes.allowed).toBe(true);
    expect(okOwnerRes.status).toBe('Actif');
  });
});
