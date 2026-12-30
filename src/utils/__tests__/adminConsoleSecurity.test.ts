import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAdminSecurityManager, DEFAULT_NO_IAM_CAPABILITIES } from '../adminSecurityServer';
import {
  createAdminPlatformService,
  createFirestoreRestAdapter,
  sanitizeTextForAdminLog,
  stripCustomerPiiFromPayload,
  type AdminFirestoreAdapter,
} from '../adminPlatformServer';
import type { HttpResponseLike } from '../assistantSecurity';

function createMockRes(): HttpResponseLike & { body: Record<string, unknown> } {
  return {
    statusCode: 200,
    headers: {},
    body: {},
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    json(payload: unknown) {
      this.body = (payload && typeof payload === 'object' ? payload : { payload }) as Record<
        string,
        unknown
      >;
    },
  };
}

const tempFiles: string[] = [];

function createTempStateFile(): string {
  const filePath = path.join(
    os.tmpdir(),
    `boutika-admin-console-sec-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  );
  tempFiles.push(filePath);
  return filePath;
}

afterEach(() => {
  for (const f of tempFiles.splice(0, tempFiles.length)) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
});

function createInMemoryAdapter(seedShops: Record<string, Record<string, unknown>> = {}): {
  adapter: AdminFirestoreAdapter;
  patchedCalls: Array<{ collectionPath: string; docId: string; mask: string[]; data: Record<string, unknown> }>;
  upsertedCalls: Array<{ collectionPath: string; docId: string; data: Record<string, unknown> }>;
} {
  const store = new Map<string, Record<string, unknown>>();
  for (const [id, data] of Object.entries(seedShops)) {
    store.set(`boutiques/${id}`, data);
  }
  const patchedCalls: Array<{
    collectionPath: string;
    docId: string;
    mask: string[];
    data: Record<string, unknown>;
  }> = [];
  const upsertedCalls: Array<{
    collectionPath: string;
    docId: string;
    data: Record<string, unknown>;
  }> = [];

  const adapter: AdminFirestoreAdapter = {
    mode: 'caller-id-token-rest',
    async getDocument(collectionPath, docId) {
      const found = store.get(`${collectionPath}/${docId}`);
      if (!found) return { ok: false, status: 404, error: 'HTTP 404' };
      return { ok: true, status: 200, data: found };
    },
    async listDocuments(collectionPath) {
      const prefix = `${collectionPath}/`;
      const items: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const [key, data] of store.entries()) {
        if (key.startsWith(prefix)) {
          items.push({ id: key.slice(prefix.length), data });
        }
      }
      return { ok: true, status: 200, data: items };
    },
    async upsertDocument(collectionPath, docId, data) {
      store.set(`${collectionPath}/${docId}`, data);
      upsertedCalls.push({ collectionPath, docId, data });
      return { ok: true, status: 200 };
    },
    async patchDocument(collectionPath, docId, data, updateMaskPaths, _idToken, serverTimestampFields) {
      const prev = store.get(`${collectionPath}/${docId}`) ?? {};
      store.set(`${collectionPath}/${docId}`, { ...prev, ...data });
      patchedCalls.push({
        collectionPath,
        docId,
        mask: updateMaskPaths,
        data: serverTimestampFields ? { ...data, __serverTimestampFields: serverTimestampFields } : data,
      });
      return { ok: true, status: 200 };
    },
  };

  return { adapter, patchedCalls, upsertedCalls };
}

function buildTestHarness(options?: {
  now?: () => number;
  ownerUid?: string;
  seedShops?: Record<string, Record<string, unknown>>;
}) {
  const tokens: Record<
    string,
    { uid: string; email: string; emailVerified: boolean; role?: string; platformOwner?: boolean }
  > = {
    'owner-token': {
      uid: 'uid-owner-001',
      email: 'alainkoeta066@gmail.com',
      emailVerified: true,
    },
    'owner-unverified-token': {
      uid: 'uid-owner-001',
      email: 'alainkoeta066@gmail.com',
      emailVerified: false,
    },
    'merchant-token': {
      uid: 'uid-merchant-a',
      email: 'boutique.ouaga@gmail.com',
      emailVerified: true,
      role: 'merchant',
    },
    'merchant-b-token': {
      uid: 'uid-merchant-b',
      email: 'autre.boutique@gmail.com',
      emailVerified: true,
      role: 'merchant',
    },
    'employee-token': {
      uid: 'uid-employee-1',
      email: 'caissier.ouaga@gmail.com',
      emailVerified: true,
      role: 'employee',
    },
    'spoofed-employee-token': {
      uid: 'uid-employee-2',
      email: 'alainkoeta066@gmail.com',
      emailVerified: true,
      role: 'employee',
    },
  };

  const { adapter, patchedCalls, upsertedCalls } = createInMemoryAdapter(
    options?.seedShops ?? {
      'btk-shop-a': { id: 'btk-shop-a', name: 'Boutique Faso A', ownerUid: 'uid-merchant-a', subscriptionStatus: 'Actif' },
      'btk-shop-b': { id: 'btk-shop-b', name: 'Boutique Bobo B', ownerUid: 'uid-merchant-b', subscriptionStatus: 'Actif' },
    },
  );

  let platformServiceRef: ReturnType<typeof createAdminPlatformService> | null = null;

  const securityManager = createAdminSecurityManager({
    verifyIdToken: async (token) => {
      const user = tokens[token];
      if (!user) throw new Error('Invalid Firebase ID Token');
      return user as unknown as Awaited<ReturnType<Parameters<typeof createAdminSecurityManager>[0]['verifyIdToken']>>;
    },
    ownerEmail: 'alainkoeta066@gmail.com',
    ownerUid: options?.ownerUid,
    envPasscode: 'AdminBoutika#2026',
    sessionSecret: 'unit-test-hmac-secret-boutika',
    stateFilePath: createTempStateFile(),
    now: options?.now,
    onSecurityEvent: (evt) => platformServiceRef?.recordSecurityMirror(evt),
  });

  const platformService = createAdminPlatformService({
    authenticateSignedInUser: securityManager.authenticateSignedInUser,
    authenticateOwnerSession: securityManager.authenticateOwnerSession,
    resolveUserOwnerStatus: securityManager.resolveUserOwnerStatus,
    getSecurityEvents: securityManager.getSecurityEvents,
    firestoreAdapter: adapter,
    now: options?.now,
  });
  platformServiceRef = platformService;

  return { securityManager, platformService, patchedCalls, upsertedCalls };
}

describe('BOUTIKA-GESTION — Suite des 12 tests de sécurité de la Console Admin Privée', () => {
  it('Test 1 : refuse un visiteur non authentifié ou avec jeton Firebase invalide (401)', async () => {
    const { securityManager, platformService } = buildTestHarness();

    const noAuthRes = createMockRes();
    await securityManager.handleRoleStatus({ headers: {}, body: {} }, noAuthRes);
    expect(noAuthRes.statusCode).toBe(401);
    expect(noAuthRes.body.authorized).toBe(false);
    expect(noAuthRes.body.role).toBe('unauthenticated');

    const badJwtRes = createMockRes();
    await platformService.handleGetPlatformEvents(
      { headers: { authorization: 'Bearer forged-token' }, body: {} },
      badJwtRes,
    );
    expect(badJwtRes.statusCode).toBe(401);
    expect(badJwtRes.body.code).toBe('INVALID_TOKEN');
  });

  it('Test 2 : bloque un commerçant même en accès direct /admin et journalise la tentative', async () => {
    const { securityManager, platformService } = buildTestHarness();

    // 1. Le serveur retourne 403 + authorized: false + role: 'merchant' (jamais HTTP 200 sur refus)
    const roleRes = createMockRes();
    await securityManager.handleRoleStatus(
      {
        headers: {
          authorization: 'Bearer merchant-token',
          'x-admin-surface': 'direct-url',
        },
        body: {},
      },
      roleRes,
    );
    expect(roleRes.statusCode).toBe(403);
    expect(roleRes.body.ok).toBe(false);
    expect(roleRes.body.authorized).toBe(false);
    expect(roleRes.body.role).toBe('merchant');

    // 2. Toutes les routes admin protégées refusent ce commerçant en 403
    const statusRes = createMockRes();
    await securityManager.handleStatus(
      { headers: { authorization: 'Bearer merchant-token' }, body: {} },
      statusRes,
    );
    expect(statusRes.statusCode).toBe(403);
    expect(statusRes.body.code).toBe('OWNER_ONLY_DENIED');

    const auditRes = createMockRes();
    await platformService.handleGetAuditLogs(
      { headers: { authorization: 'Bearer merchant-token' }, body: {} },
      auditRes,
    );
    expect(auditRes.statusCode).toBe(403);
    expect(auditRes.body.code).toBe('OWNER_ONLY_DENIED');

    // 3. L'événement critique de tentative refusée est enregistré
    const events = securityManager.getSecurityEvents();
    expect(events.some((e) => e.type === 'OWNER_ACCESS_DENIED')).toBe(true);
  });

  it('Test 3 : bloque un compte employé en accès direct /admin et bloque toute usurpation par claim employee', async () => {
    const { securityManager, platformService } = buildTestHarness();

    const empRoleRes = createMockRes();
    await securityManager.handleRoleStatus(
      { headers: { authorization: 'Bearer employee-token', 'x-admin-surface': 'direct-url' }, body: {} },
      empRoleRes,
    );
    expect(empRoleRes.statusCode).toBe(403);
    expect(empRoleRes.body.ok).toBe(false);
    expect(empRoleRes.body.authorized).toBe(false);
    expect(empRoleRes.body.role).toBe('employee');

    const empStatusRes = createMockRes();
    await securityManager.handleStatus(
      { headers: { authorization: 'Bearer employee-token' }, body: {} },
      empStatusRes,
    );
    expect(empStatusRes.statusCode).toBe(403);
    expect(empStatusRes.body.code).toBe('OWNER_ONLY_DENIED');

    // Même si l'employé portait l'email propriétaire dans un scénario d'usurpation, le claim role='employee' bloque en 403
    const spoofRes = createMockRes();
    await platformService.handleChangeShopStatus(
      {
        headers: { authorization: 'Bearer spoofed-employee-token' },
        params: { boutiqueId: 'btk-shop-a' },
        body: { nextStatus: 'Suspendu', confirmed: true, reason: 'Tentative usurpation' },
      },
      spoofRes,
    );
    expect(spoofRes.statusCode).toBe(403);
    expect(spoofRes.body.code).toBe('OWNER_ONLY_DENIED');
  });

  it('Test 4 : refuse emailVerified=false et tout UID différent lorsque ADMIN_OWNER_UID est configuré', async () => {
    const { securityManager } = buildTestHarness({ ownerUid: 'uid-autre-strict' });

    const unverifiedRoleRes = createMockRes();
    await securityManager.handleRoleStatus(
      { headers: { authorization: 'Bearer owner-unverified-token' }, body: {} },
      unverifiedRoleRes,
    );
    expect(unverifiedRoleRes.statusCode).toBe(403);
    expect(unverifiedRoleRes.body.ok).toBe(false);
    expect(unverifiedRoleRes.body.authorized).toBe(false);

    const unverifiedStatusRes = createMockRes();
    await securityManager.handleStatus(
      { headers: { authorization: 'Bearer owner-unverified-token' }, body: {} },
      unverifiedStatusRes,
    );
    expect(unverifiedStatusRes.statusCode).toBe(403);
    expect(unverifiedStatusRes.body.code).toBe('EMAIL_NOT_VERIFIED');

    const uidMismatchRoleRes = createMockRes();
    await securityManager.handleRoleStatus(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      uidMismatchRoleRes,
    );
    expect(uidMismatchRoleRes.statusCode).toBe(403);
    expect(uidMismatchRoleRes.body.ok).toBe(false);
    expect(uidMismatchRoleRes.body.authorized).toBe(false);

    const uidMismatchStatusRes = createMockRes();
    await securityManager.handleStatus(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      uidMismatchStatusRes,
    );
    expect(uidMismatchStatusRes.statusCode).toBe(403);
    expect(uidMismatchStatusRes.body.code).toBe('OWNER_ONLY_DENIED');
  });

  it('Test 5 : interdit toute auto-élévation de privilège client/API et garantit l’absence de lien Admin public', async () => {
    const { platformService } = buildTestHarness();

    // Un commerçant ne peut pas émettre un événement système privilégié (ex: admin_console_accessed)
    const privEventRes = createMockRes();
    await platformService.handlePostPlatformEvent(
      {
        headers: { authorization: 'Bearer merchant-token' },
        body: {
          boutiqueId: 'btk-shop-a',
          boutiqueName: 'Boutique Faso A',
          type: 'admin_console_accessed',
          message: 'Auto-promotion simulée',
        },
      },
      privEventRes,
    );
    expect(privEventRes.statusCode).toBe(403);
    expect(privEventRes.body.code).toBe('EVENT_FORBIDDEN');

    // Vérification statique de l'isolation UI (zéro lien admin sur landing/auth/header, zéro check frontend email)
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const landingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/boutika/PublicLanding.tsx'), 'utf8');
    const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/boutika/AuthAndBillingFlow.tsx'), 'utf8');
    const merchantShellSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/boutika/MerchantShell.tsx'), 'utf8');

    expect(appSrc).not.toContain('isSuperAdminEmail(');
    expect(appSrc).not.toContain('AdminAccessDeniedView');
    expect(appSrc).not.toContain('AdminConsoleView');
    expect(landingSrc).not.toContain('onOpenAdmin');
    expect(landingSrc).not.toContain('Portail Admin');
    expect(landingSrc).not.toMatch(/title=["'][^"']*(console|admin)/i);
    expect(landingSrc).not.toMatch(/aria-label=["'][^"']*(console|admin)/i);
    expect(landingSrc).toContain('cursor-default');
    expect(authSrc).not.toContain('onOpenAdmin');
    expect(authSrc).not.toContain('Console Admin');
    expect(merchantShellSrc).not.toContain('Admin ·');
  });

  it('Test 6 : exige X-Admin-Session HMAC valide, bloque les jetons expirés (30 min) ou révoqués après verrouillage', async () => {
    let clock = 1_750_000_000_000;
    const { securityManager, platformService } = buildTestHarness({ now: () => clock });

    // Sans X-Admin-Session, refusé en 401
    const noSessionRes = createMockRes();
    await platformService.handleGetAuditLogs(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      noSessionRes,
    );
    expect(noSessionRes.statusCode).toBe(401);
    expect(noSessionRes.body.code).toBe('ADMIN_SESSION_REQUIRED');

    // Déverrouillage 2FA valide
    const verifyRes = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'AdminBoutika#2026' } },
      verifyRes,
    );
    expect(verifyRes.statusCode).toBe(200);
    const token = String(verifyRes.body.token);

    // Signature altérée refusée
    const tamperedRes = createMockRes();
    await platformService.handleGetAuditLogs(
      {
        headers: {
          authorization: 'Bearer owner-token',
          'x-admin-session': `${token.slice(0, -3)}xxx`,
        },
        body: {},
      },
      tamperedRes,
    );
    expect(tamperedRes.statusCode).toBe(401);

    // Expirée après 31 minutes
    clock += 31 * 60 * 1000;
    const expiredRes = createMockRes();
    await platformService.handleGetAuditLogs(
      {
        headers: {
          authorization: 'Bearer owner-token',
          'x-admin-session': token,
        },
        body: {},
      },
      expiredRes,
    );
    expect(expiredRes.statusCode).toBe(401);

    // Nouveau jeton puis logout -> révoqué
    const verifyRes2 = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'AdminBoutika#2026' } },
      verifyRes2,
    );
    const token2 = String(verifyRes2.body.token);
    await securityManager.handleLogout(
      { headers: { authorization: 'Bearer owner-token', 'x-admin-session': token2 }, body: {} },
      createMockRes(),
    );
    const afterLogoutRes = createMockRes();
    await platformService.handleGetAuditLogs(
      { headers: { authorization: 'Bearer owner-token', 'x-admin-session': token2 }, body: {} },
      afterLogoutRes,
    );
    expect(afterLogoutRes.statusCode).toBe(401);
  });

  it('Test 7 : déclare honnêtement le mode sans modification IAM et ses limites exactes', async () => {
    const { securityManager } = buildTestHarness();
    const res = createMockRes();
    await securityManager.handleRoleStatus(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      res,
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.authorized).toBe(true);
    expect(res.body.role).toBe('platform_owner');
    const caps = res.body.iamCapabilities as typeof DEFAULT_NO_IAM_CAPABILITIES;
    expect(caps.mode).toBe('no-iam-idtoken-only');
    expect(caps.idTokenVerificationEnabled).toBe(true);
    expect(caps.revocationCheckEnabled).toBe(false);
    expect(caps.customClaimsWriteEnabled).toBe(false);
    expect(caps.adminFirestoreSdkEnabled).toBe(false);
    expect(caps.limitations.length).toBeGreaterThanOrEqual(3);
  });

  it('Test 8 : suspension/réactivation exige confirmation + motif >= 5 caractères et préserve les données marchandes', async () => {
    const { securityManager, platformService, patchedCalls } = buildTestHarness();
    const verifyRes = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'AdminBoutika#2026' } },
      verifyRes,
    );
    const sessionToken = String(verifyRes.body.token);

    // Sans confirmation explicite -> 400
    const noConfirmRes = createMockRes();
    await platformService.handleChangeShopStatus(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        params: { boutiqueId: 'btk-shop-a' },
        body: { nextStatus: 'Suspendu', confirmed: false, reason: 'Motif valide long' },
      },
      noConfirmRes,
    );
    expect(noConfirmRes.statusCode).toBe(400);
    expect(noConfirmRes.body.code).toBe('CONFIRMATION_REQUIRED');

    // Sans motif valide -> 400
    const shortReasonRes = createMockRes();
    await platformService.handleChangeShopStatus(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        params: { boutiqueId: 'btk-shop-a' },
        body: { nextStatus: 'Suspendu', confirmed: true, reason: 'abc' },
      },
      shortReasonRes,
    );
    expect(shortReasonRes.statusCode).toBe(400);
    expect(shortReasonRes.body.code).toBe('REASON_REQUIRED');

    // Requête valide -> patch uniquement subscriptionStatus + updatedAt, conserve les données
    const okRes = createMockRes();
    await platformService.handleChangeShopStatus(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        params: { boutiqueId: 'btk-shop-a' },
        body: {
          nextStatus: 'Suspendu',
          confirmed: true,
          reason: 'Doublon de référence Mobile Money détecté',
        },
      },
      okRes,
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.dataPreserved).toBe(true);
    expect(patchedCalls).toHaveLength(1);
    expect(patchedCalls[0].mask).toEqual(['subscriptionStatus', 'accessStatus']);
    expect(patchedCalls[0].data.__serverTimestampFields).toEqual(['updatedAt']);
  });

  it('Test 9 : applique l’isolation inter-boutiques sur les événements plateforme', async () => {
    const { platformService } = buildTestHarness();

    // Commerçant A tente d'écrire un événement sur la boutique du Commerçant B -> 403
    const crossShopRes = createMockRes();
    await platformService.handlePostPlatformEvent(
      {
        headers: { authorization: 'Bearer merchant-token' },
        body: {
          boutiqueId: 'btk-shop-b',
          boutiqueName: 'Boutique Bobo B',
          type: 'sync_error',
          message: 'Tentative écriture inter-boutique',
        },
      },
      crossShopRes,
    );
    expect(crossShopRes.statusCode).toBe(403);
    expect(crossShopRes.body.code).toBe('BOUTIQUE_ISOLATION_DENIED');

    // Commerçant A sur sa propre boutique -> 200
    const ownShopRes = createMockRes();
    await platformService.handlePostPlatformEvent(
      {
        headers: { authorization: 'Bearer merchant-token' },
        body: {
          boutiqueId: 'btk-shop-a',
          boutiqueName: 'Boutique Faso A',
          type: 'sync_error',
          severity: 'warning',
          message: 'Erreur réseau temporaire',
        },
      },
      ownShopRes,
    );
    expect(ownShopRes.statusCode).toBe(200);
  });

  it('Test 10 : enregistre le journal d’audit Admin et les alertes avec immuabilité dans firestore.rules', async () => {
    const { securityManager, platformService } = buildTestHarness();
    const verifyRes = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'AdminBoutika#2026' } },
      verifyRes,
    );
    const sessionToken = String(verifyRes.body.token);

    const openAuditRes = createMockRes();
    await platformService.handlePostAuditLog(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        body: {
          action: 'admin_shop_inspected',
          targetBoutiqueId: 'btk-shop-a',
          detail: 'Inspection opérationnelle effectuée',
        },
      },
      openAuditRes,
    );
    expect(openAuditRes.statusCode).toBe(200);

    const alertDecisionRes = createMockRes();
    await platformService.handleAlertDecision(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        body: {
          alertId: 'btk-shop-a_SUB_EXP',
          boutiqueId: 'btk-shop-a',
          boutiqueName: 'Boutique Faso A',
          code: 'SUB_EXP',
          severity: 'high',
          title: 'Abonnement expiré',
          status: 'en_examen',
          internalNote: 'Vérification en cours avec le gérant',
        },
      },
      alertDecisionRes,
    );
    expect(alertDecisionRes.statusCode).toBe(200);

    const logsRes = createMockRes();
    await platformService.handleGetAuditLogs(
      { headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken }, body: {} },
      logsRes,
    );
    const logs = logsRes.body.logs as Array<{ action: string; actorEmailMasked: string }>;
    expect(logs.some((l) => l.action === 'admin_shop_inspected')).toBe(true);
    expect(logs.some((l) => l.action === 'admin_alert_updated')).toBe(true);
    expect(logs[0].actorEmailMasked).not.toContain('alainkoeta066@gmail.com');

    // Vérification statique immuabilité dans firestore.rules
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rulesSrc).toContain('match /adminAuditLogs/{logId}');
    expect(rulesSrc).toContain('match /platformEvents/{eventId}');
    expect(rulesSrc).toContain('allow update, delete: if false;');
  });

  it('Test 11 : exclut toute donnée personnelle client (PII) des journaux, règles Firestore et vues Admin', () => {
    const sanitized = sanitizeTextForAdminLog(
      'Client Aminata Ouedraogo +226 70 11 22 33 email aminata@example.com token=secret123',
    );
    expect(sanitized).not.toContain('70 11 22 33');
    expect(sanitized).not.toContain('aminata@example.com');
    expect(sanitized).not.toContain('secret123');

    const stripped = stripCustomerPiiFromPayload({
      boutiqueId: 'btk-shop-a',
      clientName: 'Moussa Kaboré',
      clientPhone: '+22670112233',
      clients: [{ name: 'Test' }],
      orders: [{ clientName: 'Test' }],
      secret: 'abc',
      message: 'Stock faible sur sac de riz',
    });
    expect(stripped.clientName).toBeUndefined();
    expect(stripped.clientPhone).toBeUndefined();
    expect(stripped.clients).toBeUndefined();
    expect(stripped.orders).toBeUndefined();
    expect(stripped.secret).toBeUndefined();
    expect(stripped.message).toBe('Stock faible sur sac de riz');

    // Vérifie que firestore.rules n'expose plus orders ni clients à isAdmin()
    const rulesSrc = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const ordersMatch = rulesSrc.match(/match \/orders\/\{orderId\}[\s\S]*?(?=match \/)/);
    const clientsMatch = rulesSrc.match(/match \/clients\/\{clientId\}[\s\S]*?(?=match \/)/);
    expect(ordersMatch?.[0]).toBeTruthy();
    expect(ordersMatch?.[0]).not.toContain('isAdmin()');
    expect(clientsMatch?.[0]).toBeTruthy();
    expect(clientsMatch?.[0]).not.toContain('isAdmin()');

    // Vérifie qu'AdminConsoleView et boutikaCloud ne requêtent ni n'affichent de PII clients/commandes
    const adminViewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/boutika/AdminConsoleView.tsx'),
      'utf8',
    );
    expect(adminViewSrc).not.toContain('orders_clients');
    expect(adminViewSrc).not.toContain('detail.clients');
    expect(adminViewSrc).not.toContain('detail.orders');
  });

  it('Test 12 : verrouille après 5 tentatives erronées de Code Maître (protection anti brute-force)', async () => {
    let clock = 1_750_100_000_000;
    const { securityManager } = buildTestHarness({ now: () => clock });

    for (let i = 0; i < 4; i++) {
      const failRes = createMockRes();
      await securityManager.handleVerify(
        { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'WrongPass99' } },
        failRes,
      );
      expect(failRes.statusCode).toBe(403);
    }

    const lockedRes = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'WrongPass99' } },
      lockedRes,
    );
    expect(lockedRes.statusCode).toBe(429);
    expect(lockedRes.body.code).toBe('ADMIN_LOCKED_OUT');

    // Même le bon code reste bloqué pendant 15 minutes
    const stillLockedRes = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'AdminBoutika#2026' } },
      stillLockedRes,
    );
    expect(stillLockedRes.statusCode).toBe(429);
  });

  it('Test 13 : autorise alainkoeta066@gmail.com même si ownerEmail env est vide et permet la configuration initiale du Code Maître', async () => {
    const manager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-owner-001',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
      }),
      ownerEmail: '   ',
      sessionSecret: 'unit-test-hmac-secret-boutika',
      stateFilePath: createTempStateFile(),
    });

    const roleRes = createMockRes();
    await manager.handleRoleStatus(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      roleRes,
    );
    expect(roleRes.statusCode).toBe(200);
    expect(roleRes.body.authorized).toBe(true);
    expect(roleRes.body.role).toBe('platform_owner');

    const statusBefore = createMockRes();
    await manager.handleStatus(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      statusBefore,
    );
    expect(statusBefore.statusCode).toBe(200);
    expect(statusBefore.body.passcodeConfigured).toBe(false);

    const setupRes = createMockRes();
    await manager.handleSetupPasscode(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'MonCodeAdmin2026' } },
      setupRes,
    );
    expect(setupRes.statusCode).toBe(200);
    expect(typeof setupRes.body.token).toBe('string');

    const statusAfter = createMockRes();
    await manager.handleStatus(
      { headers: { authorization: 'Bearer owner-token' }, body: {} },
      statusAfter,
    );
    expect(statusAfter.statusCode).toBe(200);
    expect(statusAfter.body.passcodeConfigured).toBe(true);
  });

  it('Test 14 : autorise le propriétaire vérifié cumulant role=merchant sans claim platformOwner, mais bloque tout autre merchant, employee (même platformOwner=true), email non vérifié et UID non conforme', async () => {
    const dualTokens: Record<
      string,
      { uid: string; email: string; emailVerified: boolean; role?: string; platformOwner?: boolean }
    > = {
      'owner-merchant': {
        uid: 'uid-owner-001',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
        role: 'merchant',
      },
      'owner-merchant-unverified': {
        uid: 'uid-owner-001',
        email: 'alainkoeta066@gmail.com',
        emailVerified: false,
        role: 'merchant',
      },
      'other-merchant': {
        uid: 'uid-merchant-99',
        email: 'autre.commercant@boutique.bf',
        emailVerified: true,
        role: 'merchant',
      },
      'employee-with-platform-claim': {
        uid: 'uid-emp-99',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
        role: 'employee',
        platformOwner: true,
      },
    };

    const manager = createAdminSecurityManager({
      verifyIdToken: async (token) => {
        const u = dualTokens[token];
        if (!u) throw new Error('Invalid token');
        return u as unknown as Awaited<
          ReturnType<Parameters<typeof createAdminSecurityManager>[0]['verifyIdToken']>
        >;
      },
      ownerEmail: 'alainkoeta066@gmail.com',
      sessionSecret: 'dual-role-test-secret',
      stateFilePath: createTempStateFile(),
    });

    // 1. Propriétaire vérifié avec role='merchant' -> 200 platform_owner + setup/verify Code Maître
    const ownerRoleRes = createMockRes();
    await manager.handleRoleStatus(
      { headers: { authorization: 'Bearer owner-merchant' }, body: {} },
      ownerRoleRes,
    );
    expect(ownerRoleRes.statusCode).toBe(200);
    expect(ownerRoleRes.body.authorized).toBe(true);
    expect(ownerRoleRes.body.role).toBe('platform_owner');

    const ownerStatusRes = createMockRes();
    await manager.handleStatus(
      { headers: { authorization: 'Bearer owner-merchant' }, body: {} },
      ownerStatusRes,
    );
    expect(ownerStatusRes.statusCode).toBe(200);

    const setupRes = createMockRes();
    await manager.handleSetupPasscode(
      { headers: { authorization: 'Bearer owner-merchant' }, body: { passcode: 'DualRole#2026' } },
      setupRes,
    );
    expect(setupRes.statusCode).toBe(200);
    expect(typeof setupRes.body.token).toBe('string');

    // 2. Autre commerçant vérifié -> 403
    const otherRes = createMockRes();
    await manager.handleRoleStatus(
      { headers: { authorization: 'Bearer other-merchant' }, body: {} },
      otherRes,
    );
    expect(otherRes.statusCode).toBe(403);
    expect(otherRes.body.authorized).toBe(false);

    // 3. Employé même avec email propriétaire ET platformOwner=true -> 403
    const empRes = createMockRes();
    await manager.handleRoleStatus(
      { headers: { authorization: 'Bearer employee-with-platform-claim' }, body: {} },
      empRes,
    );
    expect(empRes.statusCode).toBe(403);
    expect(empRes.body.authorized).toBe(false);

    // 4. Propriétaire role='merchant' avec emailVerified=false -> 403 EMAIL_NOT_VERIFIED
    const unverifiedRes = createMockRes();
    await manager.handleStatus(
      { headers: { authorization: 'Bearer owner-merchant-unverified' }, body: {} },
      unverifiedRes,
    );
    expect(unverifiedRes.statusCode).toBe(403);
    expect(unverifiedRes.body.code).toBe('EMAIL_NOT_VERIFIED');

    // 5. ADMIN_OWNER_UID différent bloque même le propriétaire role='merchant'
    const strictUidManager = createAdminSecurityManager({
      verifyIdToken: async (token) => {
        const u = dualTokens[token];
        if (!u) throw new Error('Invalid token');
        return u as unknown as Awaited<
          ReturnType<Parameters<typeof createAdminSecurityManager>[0]['verifyIdToken']>
        >;
      },
      ownerEmail: 'alainkoeta066@gmail.com',
      ownerUid: 'uid-strict-expected',
      sessionSecret: 'dual-role-uid-secret',
      stateFilePath: createTempStateFile(),
    });
    const uidMismatchRes = createMockRes();
    await strictUidManager.handleRoleStatus(
      { headers: { authorization: 'Bearer owner-merchant' }, body: {} },
      uidMismatchRes,
    );
    expect(uidMismatchRes.statusCode).toBe(403);
    expect(uidMismatchRes.body.authorized).toBe(false);

    // 6. Un autre e-mail Google est refusé même avec claim platformOwner=true ET document Firestore admins/{uid}
    const secondAdminManager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-second-admin',
        email: 'autre.admin@gmail.com',
        emailVerified: true,
        role: 'platform_owner',
        platformOwner: true,
      }),
      checkFirestoreAdminDoc: async () => true,
      ownerEmail: 'alainkoeta066@gmail.com',
      sessionSecret: 'single-owner-test-secret',
      stateFilePath: createTempStateFile(),
    });
    const secondAdminRes = createMockRes();
    await secondAdminManager.handleRoleStatus(
      { headers: { authorization: 'Bearer second-admin' }, body: {} },
      secondAdminRes,
    );
    expect(secondAdminRes.statusCode).toBe(403);
    expect(secondAdminRes.body.authorized).toBe(false);
  });

  it('Test 15 : patchDocument utilise Firestore :commit avec REQUEST_TIME pour updatedAt', async () => {
    const calls: Array<{ url: string; method: string; body: string }> = [];
    const adapter = createFirestoreRestAdapter({
      projectId: 'proj-test',
      firestoreDatabaseId: 'db-test',
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(input),
          method: init?.method ?? 'GET',
          body: String(init?.body ?? ''),
        });
        return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
      }) as typeof fetch,
    });

    const res = await adapter.patchDocument(
      'boutiques',
      'btk-shop-a',
      { subscriptionStatus: 'Suspendu', updatedAt: new Date('2026-01-01T00:00:00Z') },
      ['subscriptionStatus', 'updatedAt'],
      'owner-id-token',
      ['updatedAt'],
    );
    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      'https://firestore.googleapis.com/v1/projects/proj-test/databases/db-test/documents:commit',
    );
    expect(calls[0].method).toBe('POST');
    const parsed = JSON.parse(calls[0].body) as {
      writes: Array<{
        update: { name: string; fields: Record<string, unknown> };
        updateMask: { fieldPaths: string[] };
        updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
        currentDocument: { exists: boolean };
      }>;
    };
    const write = parsed.writes[0];
    expect(write.update.name).toBe(
      'projects/proj-test/databases/db-test/documents/boutiques/btk-shop-a',
    );
    expect(write.update.fields).toEqual({
      subscriptionStatus: { stringValue: 'Suspendu' },
    });
    expect(write.updateMask.fieldPaths).toEqual(['subscriptionStatus']);
    expect(write.updateTransforms).toEqual([
      { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
    ]);
    expect(write.currentDocument).toEqual({ exists: true });
  });

  it('Test 16 : handleChangeShopStatus passe updatedAt en REQUEST_TIME et les notes/alertes remontent les erreurs Firestore', async () => {
    const serverTimestampArgs: Array<string[] | undefined> = [];
    const failingAdapter: AdminFirestoreAdapter = {
      mode: 'caller-id-token-rest',
      async getDocument(collectionPath, docId) {
        if (collectionPath === 'boutiques' && docId === 'btk-shop-a') {
          return {
            ok: true,
            status: 200,
            data: { name: 'Boutique Faso A', ownerUid: 'uid-merchant-a' },
          };
        }
        return { ok: false, status: 404, error: 'HTTP 404' };
      },
      async listDocuments() {
        return { ok: true, status: 200, data: [] };
      },
      async upsertDocument() {
        return { ok: false, status: 403, error: 'HTTP 403' };
      },
      async patchDocument(_collectionPath, _docId, _data, _mask, _token, serverTimestampFields) {
        serverTimestampArgs.push(serverTimestampFields);
        return { ok: true, status: 200 };
      },
    };

    const securityManager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-owner-001',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
      }),
      ownerEmail: 'alainkoeta066@gmail.com',
      envPasscode: 'AdminBoutika#2026',
      sessionSecret: 'admin-error-propagation-secret',
      stateFilePath: createTempStateFile(),
    });
    const platformService = createAdminPlatformService({
      authenticateSignedInUser: securityManager.authenticateSignedInUser,
      authenticateOwnerSession: securityManager.authenticateOwnerSession,
      resolveUserOwnerStatus: securityManager.resolveUserOwnerStatus,
      getSecurityEvents: securityManager.getSecurityEvents,
      firestoreAdapter: failingAdapter,
    });

    const verifyRes = createMockRes();
    await securityManager.handleVerify(
      { headers: { authorization: 'Bearer owner-token' }, body: { passcode: 'AdminBoutika#2026' } },
      verifyRes,
    );
    const sessionToken = String(verifyRes.body.token);

    const statusRes = createMockRes();
    await platformService.handleChangeShopStatus(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        params: { boutiqueId: 'btk-shop-a' },
        body: { nextStatus: 'Suspendu', confirmed: true, reason: 'Vérification conformité' },
      },
      statusRes,
    );
    expect(statusRes.statusCode).toBe(200);
    expect(serverTimestampArgs).toEqual([['updatedAt']]);

    const noteRes = createMockRes();
    await platformService.handleSaveShopNote(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        params: { boutiqueId: 'btk-shop-a' },
        body: { internalNote: 'Note de suivi importante' },
      },
      noteRes,
    );
    expect(noteRes.statusCode).toBe(403);
    expect(noteRes.body.ok).toBe(false);
    expect(noteRes.body.code).toBe('FIRESTORE_UPDATE_FAILED');

    const alertRes = createMockRes();
    await platformService.handleAlertDecision(
      {
        headers: { authorization: 'Bearer owner-token', 'x-admin-session': sessionToken },
        body: {
          alertId: 'btk-shop-a_SUB_EXP',
          boutiqueId: 'btk-shop-a',
          status: 'en_examen',
          internalNote: 'Analyse en cours',
        },
      },
      alertRes,
    );
    expect(alertRes.statusCode).toBe(403);
    expect(alertRes.body.ok).toBe(false);
    expect(alertRes.body.code).toBe('FIRESTORE_UPDATE_FAILED');
  });
});
