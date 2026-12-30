import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Firestore } from 'firebase-admin/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockFirebaseAuth = vi.hoisted(() => ({
  authStateReady: async () => undefined,
  currentUser: null as {
    uid: string;
    email: string;
    getIdToken: () => Promise<string>;
  } | null,
}));

vi.mock('../../firebase', () => ({
  auth: mockFirebaseAuth,
  db: {},
}));

import {
  createBoutikaApiApp,
  resolveStrictProductionMode,
  resolveUseViteDevServer,
} from '../../../server';
import { migrateLocalStoresToFirestore, probeFirestoreAdminAccess } from '../firestoreMigration';
import { createMerchantPhoneKey } from '../merchantPhonePinServer';

type DocValue = Record<string, unknown>;

function createStatefulFakeFirestore(initialDocs: Record<string, DocValue> = {}) {
  const docs = new Map<string, DocValue>(
    Object.entries(initialDocs).map(([k, v]) => [k, structuredClone(v)]),
  );

  const snapshot = (collection: string, id: string, docPath: string) => {
    const value = docs.get(docPath);
    return {
      exists: Boolean(value),
      id,
      ref: { path: docPath, collection, id },
      data: () => (value ? structuredClone(value) : undefined),
      get: (field: string) => (value ? structuredClone(value[field]) : undefined),
    };
  };

  const makeRef = (collection: string, id: string) => {
    const docPath = `${collection}/${id}`;
    return {
      collection,
      id,
      path: docPath,
      get: async () => snapshot(collection, id, docPath),
      set: async (value: DocValue, opts?: { merge?: boolean }) => {
        if (opts?.merge && docs.has(docPath)) {
          docs.set(docPath, { ...(docs.get(docPath) || {}), ...structuredClone(value) });
        } else {
          docs.set(docPath, structuredClone(value));
        }
      },
    };
  };

  const makeCollection = (name: string) => ({
    doc: (id: string) => makeRef(name, id),
    get: async () => ({
      docs: [...docs.entries()]
        .filter(([key]) => key.startsWith(`${name}/`))
        .map(([key, value]) => ({
          id: key.slice(name.length + 1),
          data: () => structuredClone(value),
        })),
    }),
    limit: (n: number) => ({
      get: async () => ({
        docs: [...docs.entries()]
          .filter(([key]) => key.startsWith(`${name}/`))
          .slice(0, n)
          .map(([key, value]) => ({
            id: key.slice(name.length + 1),
            data: () => structuredClone(value),
          })),
      }),
    }),
    orderBy: (field: string, direction: string) => ({
      limit: (n: number) => ({
        get: async () => ({
          docs: [...docs.entries()]
            .filter(([key]) => key.startsWith(`${name}/`))
            .sort((a, b) => {
              const av = String(a[1][field] ?? '');
              const bv = String(b[1][field] ?? '');
              return direction === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
            })
            .slice(0, n)
            .map(([key, value]) => ({
              id: key.slice(name.length + 1),
              data: () => structuredClone(value),
            })),
        }),
      }),
    }),
  });

  const db = {
    collection: makeCollection,
    docs,
    runTransaction: async <T>(
      callback: (tx: {
        get: (ref: { collection: string; id: string; path: string }) => Promise<ReturnType<typeof snapshot>>;
        set: (ref: { path: string }, value: DocValue, opts?: { merge?: boolean }) => void;
        create: (ref: { path: string }, value: DocValue) => void;
      }) => Promise<T>,
    ): Promise<T> => {
      const writes: Array<{ path: string; value: DocValue; create: boolean; merge?: boolean }> = [];
      const tx = {
        get: async (ref: { collection: string; id: string; path: string }) =>
          snapshot(ref.collection, ref.id, ref.path),
        set: (ref: { path: string }, value: DocValue, opts?: { merge?: boolean }) =>
          writes.push({ path: ref.path, value: structuredClone(value), create: false, merge: opts?.merge }),
        create: (ref: { path: string }, value: DocValue) =>
          writes.push({ path: ref.path, value: structuredClone(value), create: true }),
      };
      const result = await callback(tx);
      for (const write of writes) {
        if (write.create && docs.has(write.path)) {
          throw new Error('ALREADY_EXISTS');
        }
      }
      for (const write of writes) {
        if (write.merge && docs.has(write.path)) {
          docs.set(write.path, { ...(docs.get(write.path) || {}), ...write.value });
        } else {
          docs.set(write.path, write.value);
        }
      }
      return result;
    },
  };

  return { db: db as unknown as Firestore, docs };
}

function createPermissionDeniedFirestore(): Firestore {
  const err = new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.') as Error & {
    code?: number;
  };
  err.code = 7;
  return {
    collection: () => ({
      doc: () => ({
        get: async () => {
          throw err;
        },
      }),
    }),
  } as unknown as Firestore;
}

const activeServers: http.Server[] = [];
const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boutika-fs-mig-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    activeServers.splice(0, activeServers.length).map(
      (srv) => new Promise<void>((resolve) => srv.close(() => resolve())),
    ),
  );
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('BOUTIKA-GESTION — Firestore Admin, Migration Idempotente & Santé Backend', () => {
  it('signale status=degraded (HTTP 503) et firestoreInitReason=PERMISSION_DENIED si Firestore Admin manque de droits IAM', async () => {
    const dir = createTempDir();
    const deniedDb = createPermissionDeniedFirestore();
    const probe = await probeFirestoreAdminAccess(deniedDb);
    expect(probe).toEqual({ ok: false, reason: 'PERMISSION_DENIED' });

    const { app, ready } = createBoutikaApiApp({
      disableFirestoreRest: true,
      firestoreDb: deniedDb,
      apkRegistryOptions: {
        tokenSecret: 'test-registry-secret-minimum-32-chars-ok',
      },
      adminSecurityOptions: {
        stateFilePath: path.join(dir, 'admin-sec.json'),
      },
    });
    expect(await ready).toBe('skipped');

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    activeServers.push(server);
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(503);
    const health = (await healthRes.json()) as Record<string, unknown>;
    expect(health).toMatchObject({
      ok: false,
      success: false,
      status: 'degraded',
      firebaseProjectId: 'strong-gearbox-c3bk6',
      firestoreDatabaseId: 'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d',
      firebaseAdminInitialized: true,
      firestoreAdminInitialized: false,
      firestoreInitReason: 'PERMISSION_DENIED',
      storeMode: 'file',
      apkRegistryStoreMode: 'file',
      phonePinStoreMode: 'file',
      adminSecurityStoreMode: 'file',
      platformConfigPublic: 'skipped',
      apkRegistryConfigured: false,
    });
  });

  it('refuse le démarrage en NODE_ENV=production si Firestore Admin est inaccessible (fail-closed Cloud Run)', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAdminSecret = process.env.ADMIN_SESSION_SECRET;
    const prevApkSecret = process.env.APK_REGISTRY_TOKEN_SECRET;
    const prevPepper = process.env.MERCHANT_PIN_PEPPER;
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_SESSION_SECRET = 'prod-admin-session-secret-minimum-32-chars';
    process.env.APK_REGISTRY_TOKEN_SECRET = 'prod-apk-registry-secret-minimum-32-chars';
    process.env.MERCHANT_PIN_PEPPER = 'prod-merchant-pin-pepper-minimum-32-chars';

    try {
      const { ready } = createBoutikaApiApp({
        disableFirestoreRest: true,
        firestoreDb: createPermissionDeniedFirestore(),
      });
      await expect(ready).rejects.toThrow(/roles\/datastore\.user|PERMISSION_DENIED/i);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevAdminSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
      else process.env.ADMIN_SESSION_SECRET = prevAdminSecret;
      if (prevApkSecret === undefined) delete process.env.APK_REGISTRY_TOKEN_SECRET;
      else process.env.APK_REGISTRY_TOKEN_SECRET = prevApkSecret;
      if (prevPepper === undefined) delete process.env.MERCHANT_PIN_PEPPER;
      else process.env.MERCHANT_PIN_PEPPER = prevPepper;
    }
  });

  it('migre sans perte et de façon idempotente les fichiers JSON locaux vers Firestore avec validation lecture/écriture', async () => {
    const dir = createTempDir();
    const apkFile = path.join(dir, '.boutika-apk-registry.json');
    const pinFile = path.join(dir, '.boutika-phone-pin-store.json');
    const adminFile = path.join(dir, '.boutika-admin-security.json');

    const pepper = 'test-pepper-minimum-32-bytes-secret-key';
    const phoneKey = createMerchantPhoneKey('+22670112233', pepper);
    const pinSalt = crypto.randomBytes(32).toString('hex');
    const pinHash = crypto.scryptSync(`123456:${pepper}`, pinSalt, 64).toString('hex');

    const passcodeSalt = crypto.randomBytes(16).toString('hex');
    const passcodeHash = crypto.scryptSync('MasterPass#2026', passcodeSalt, 64).toString('hex');

    fs.writeFileSync(
      apkFile,
      JSON.stringify({
        version: 1,
        tokenSecret: 'LOCAL_SECRET_MUST_NEVER_BE_WRITTEN_TO_FIRESTORE',
        shops: {
          'BTK-MIG-01': {
            boutiqueId: 'BTK-MIG-01',
            revision: 0,
            shopName: 'Alimentation Bobo',
            ownerName: 'Issa Traoré',
            ownerPhoneMasked: '+226•••33',
            ownerPhoneHash: 'hash1',
            ownerUid: 'uid-mig-01',
            city: 'Bobo-Dioulasso',
            category: 'Alimentation',
            accountMode: 'firebase',
            createdAt: '2026-12-20T09:00:00.000Z',
            firstSeenAt: '2026-12-20T09:00:00.000Z',
            lastSeenAt: '2026-12-20T10:00:00.000Z',
            status: 'en_attente',
            statusReason: '',
            statusUpdatedAt: '2026-12-20T09:00:00.000Z',
            statusUpdatedBy: 'system',
            subscriptionPlanId: 'standard',
            subscriptionStatus: 'En attente de paiement',
            subscriptionStartDate: '2026-12-20T09:00:00.000Z',
            subscriptionExpirationDate: '2026-12-20T09:00:00.000Z',
            subscriptionAuthoritative: true,
            pendingPaymentRequest: null,
            devices: [
              {
                deviceId: 'DEV-MIG-1',
                platform: 'android',
                appVersion: '1.1.4',
                userAgentSummary: 'Android 9',
                firstSeenAt: '2026-12-20T09:00:00.000Z',
                lastSeenAt: '2026-12-20T10:00:00.000Z',
                revoked: false,
                revokedReason: '',
                tokenHash: 'tokhash1',
              },
            ],
            commands: [],
          },
          'BTK-EXISTING-FS': {
            boutiqueId: 'BTK-EXISTING-FS',
            revision: 1,
            shopName: 'Ancien nom local',
            ownerName: 'Ouedraogo',
            ownerPhoneMasked: '+226•••44',
            ownerPhoneHash: 'hash2',
            ownerUid: 'uid-fs-02',
            city: 'Ouagadougou',
            category: 'Commerce',
            accountMode: 'firebase',
            createdAt: '2026-12-18T08:00:00.000Z',
            firstSeenAt: '2026-12-18T08:00:00.000Z',
            lastSeenAt: '2026-12-19T08:00:00.000Z',
            status: 'en_attente',
            statusReason: '',
            statusUpdatedAt: '2026-12-18T08:00:00.000Z',
            statusUpdatedBy: 'system',
            subscriptionPlanId: 'decouverte',
            subscriptionStatus: 'En attente de paiement',
            subscriptionStartDate: '2026-12-18T08:00:00.000Z',
            subscriptionExpirationDate: '2026-12-18T08:00:00.000Z',
            subscriptionAuthoritative: true,
            pendingPaymentRequest: null,
            devices: [
              {
                deviceId: 'DEV-OLD-LOCAL',
                platform: 'android',
                appVersion: '1.1.3',
                userAgentSummary: 'Android 10',
                firstSeenAt: '2026-12-18T08:00:00.000Z',
                lastSeenAt: '2026-12-19T08:00:00.000Z',
                revoked: false,
                revokedReason: '',
                tokenHash: 'tok-old',
              },
            ],
            commands: [],
          },
        },
        auditLogs: [
          {
            id: 'AUD-MIG-1',
            action: 'shop_registered',
            boutiqueId: 'BTK-MIG-01',
            actorUid: 'uid-mig-01',
            actorLabel: 'Commerçant vérifié Google',
            reason: 'Première synchro',
            details: 'Alimentation Bobo',
            createdAt: '2026-12-20T09:00:00.000Z',
          },
        ],
      }),
      'utf8',
    );

    fs.writeFileSync(
      pinFile,
      JSON.stringify({
        credentials: {
          [phoneKey]: {
            uid: 'uid-phone-mig',
            salt: pinSalt,
            pinHash,
            createdAtMs: 1700000000000,
            updatedAtMs: 1700000000000,
          },
        },
      }),
      'utf8',
    );

    fs.writeFileSync(
      adminFile,
      JSON.stringify({
        salt: passcodeSalt,
        hash: passcodeHash,
        updatedAt: '2026-12-20T09:00:00.000Z',
      }),
      'utf8',
    );

    const { db, docs } = createStatefulFakeFirestore({
      'apkRegistryShops/BTK-EXISTING-FS': {
        boutiqueId: 'BTK-EXISTING-FS',
        revision: 4,
        shopName: 'Boutique Firestore Validée',
        ownerName: 'Ouedraogo',
        ownerPhoneMasked: '+226•••44',
        ownerPhoneHash: 'hash2',
        ownerUid: 'uid-fs-02',
        city: 'Ouagadougou',
        category: 'Commerce',
        accountMode: 'firebase',
        createdAt: '2026-12-19T08:00:00.000Z',
        firstSeenAt: '2026-12-19T08:00:00.000Z',
        lastSeenAt: '2026-12-26T08:00:00.000Z',
        status: 'actif',
        statusReason: 'Validée Admin',
        statusUpdatedAt: '2026-12-26T08:00:00.000Z',
        statusUpdatedBy: 'admin',
        subscriptionPlanId: 'pro',
        subscriptionStatus: 'Actif',
        subscriptionStartDate: '2026-12-26T08:00:00.000Z',
        subscriptionExpirationDate: '2027-01-26T08:00:00.000Z',
        subscriptionAuthoritative: true,
        pendingPaymentRequest: null,
        devices: [
          {
            deviceId: 'DEV-FS-NEWER',
            platform: 'android',
            appVersion: '1.1.4',
            userAgentSummary: 'Android 13',
            firstSeenAt: '2026-12-26T08:00:00.000Z',
            lastSeenAt: '2026-12-26T08:00:00.000Z',
            revoked: false,
            revokedReason: '',
            tokenHash: 'tok-fs',
          },
        ],
        commands: [],
      },
    });

    const first = await migrateLocalStoresToFirestore({
      db,
      apkRegistryPath: apkFile,
      phonePinPath: pinFile,
      adminSecurityPath: adminFile,
    });

    expect(first).toMatchObject({
      status: 'verified',
      apkShopsMigrated: 1,
      apkShopsMerged: 1,
      apkShopsAlreadyPresent: 0,
      apkLogsMigrated: 1,
      phonePinsMigrated: 1,
      adminPasscodeMigrated: true,
      verifiedReads: true,
      verifiedWrites: true,
      errors: [],
    });

    // Vérifie que la boutique Firestore existante conserve son statut actif et fusionne seulement l'appareil manquant
    const mergedShop = docs.get('apkRegistryShops/BTK-EXISTING-FS') as {
      status: string;
      shopName: string;
      subscriptionPlanId: string;
      devices: Array<{ deviceId: string }>;
      revision: number;
    };
    expect(mergedShop.status).toBe('actif');
    expect(mergedShop.shopName).toBe('Boutique Firestore Validée');
    expect(mergedShop.subscriptionPlanId).toBe('pro');
    expect(mergedShop.revision).toBe(5);
    expect(mergedShop.devices.map((d) => d.deviceId)).toEqual(['DEV-FS-NEWER', 'DEV-OLD-LOCAL']);

    // Vérifie que tokenSecret local n'a jamais été exporté dans Firestore
    expect(JSON.stringify([...docs.entries()])).not.toContain('LOCAL_SECRET_MUST_NEVER_BE_WRITTEN_TO_FIRESTORE');

    // Vérifie que les fichiers locaux sont conservés (non destructif)
    expect(fs.existsSync(apkFile)).toBe(true);
    expect(fs.existsSync(pinFile)).toBe(true);
    expect(fs.existsSync(adminFile)).toBe(true);

    // Deuxième passe strictement idempotente
    const second = await migrateLocalStoresToFirestore({
      db,
      apkRegistryPath: apkFile,
      phonePinPath: pinFile,
      adminSecurityPath: adminFile,
    });
    expect(second).toMatchObject({
      status: 'nothing_to_migrate',
      apkShopsMigrated: 0,
      apkShopsMerged: 0,
      apkShopsAlreadyPresent: 2,
      apkLogsMigrated: 0,
      apkLogsAlreadyPresent: 1,
      phonePinsMigrated: 0,
      phonePinsAlreadyPresent: 1,
      adminPasscodeMigrated: false,
      adminPasscodeAlreadyPresent: true,
      verifiedReads: true,
      verifiedWrites: true,
      errors: [],
    });
  });

  it('retourne status=online (HTTP 200), exécute platformConfig/public, persiste boutique + PIN + Admin dans Firestore et protège /api/admin/*', async () => {
    const { db, docs } = createStatefulFakeFirestore();
    const prevApkSecret = process.env.APK_REGISTRY_TOKEN_SECRET;
    const prevAdminSecret = process.env.ADMIN_SESSION_SECRET;
    const prevPepper = process.env.MERCHANT_PIN_PEPPER;
    process.env.APK_REGISTRY_TOKEN_SECRET = 'test-apk-registry-secret-32-chars-minimum';
    process.env.ADMIN_SESSION_SECRET = 'test-admin-session-secret-32-chars-minimum';
    process.env.MERCHANT_PIN_PEPPER = 'test-merchant-pin-pepper-32-chars-minimum';

    try {
      const { app, ready } = createBoutikaApiApp({
        disableFirestoreRest: true,
        firestoreDb: db,
        verifyIdToken: async (token) => {
          if (token === 'owner-google-jwt') {
            return {
              uid: 'uid-owner-alain',
              email: 'alainkoeta066@gmail.com',
              emailVerified: true,
              signInProvider: 'google.com',
            };
          }
          if (token === 'merchant-google-jwt') {
            return {
              uid: 'uid-merchant-007',
              email: 'boutique.ouaga@example.bf',
              emailVerified: true,
              signInProvider: 'google.com',
              role: 'merchant',
            };
          }
          throw new Error('Invalid token');
        },
        createMerchantPhonePinCustomToken: async (uid, claims) => `custom-${uid}-${String(claims.authMethod)}`,
        assertMerchantPhonePinUserActive: async () => true,
      });

      const bootstrapOutcome = await ready;
      expect(bootstrapOutcome).toBe('created_from_defaults');

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      activeServers.push(server);
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

      // 1. /api/health doit être 200 online avec tous les modes sur firestore
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      const healthJson = (await healthRes.json()) as Record<string, unknown>;
      expect(healthJson).toMatchObject({
        ok: true,
        success: true,
        status: 'online',
        firebaseConfigLoaded: true,
        firebaseProjectId: 'strong-gearbox-c3bk6',
        firestoreDatabaseId: 'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d',
        firebaseAdminInitialized: true,
        firestoreAdminInitialized: true,
        firestoreInitReason: null,
        storeMode: 'firestore',
        apkRegistryStoreMode: 'firestore',
        phonePinStoreMode: 'firestore',
        adminSecurityStoreMode: 'firestore',
        platformConfigPublic: 'created_from_defaults',
        apkRegistryConfigured: true,
      });

      // 2. platformConfig/public existe bien dans Firestore sans exposer de secrets
      const publicDoc = docs.get('platformConfig/public');
      expect(publicDoc).toBeDefined();
      expect(Array.isArray(publicDoc?.plans)).toBe(true);
      expect(publicDoc).not.toHaveProperty('platformSettings');

      // 3. /api/apk/register persiste la boutique dans apkRegistryShops + audit dans Firestore
      const regRes = await fetch(`${baseUrl}/api/apk/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Firebase-ID-Token': 'merchant-google-jwt',
        },
        body: JSON.stringify({
          boutiqueId: 'BTK-FS-LIVE-01',
          deviceId: 'DEV-ANDROID-LIVE-01',
          shopName: 'Pharmacie Centrale Test',
          ownerName: 'Mariam Kaboré',
          ownerPhone: '+22670556677',
          city: 'Ouagadougou',
          category: 'Santé',
          platform: 'android',
          appVersion: '1.1.4',
        }),
      });
      expect(regRes.status).toBe(201);
      const regJson = (await regRes.json()) as {
        ok: boolean;
        deviceToken: string;
        sync: { boutiqueId: string; publicPlatformConfig?: { plans?: unknown[] } | null };
      };
      expect(regJson.ok).toBe(true);
      expect(regJson.deviceToken.length).toBeGreaterThanOrEqual(20);
      expect(regJson.sync.boutiqueId).toBe('BTK-FS-LIVE-01');
      expect(Array.isArray(regJson.sync.publicPlatformConfig?.plans)).toBe(true);
      expect(docs.has('apkRegistryShops/BTK-FS-LIVE-01')).toBe(true);

      // 4. Contrôle Admin : un commerçant ne peut PAS accéder à /api/admin/* (403)
      const merchantAdminRes = await fetch(`${baseUrl}/api/admin/apk/shops`, {
        headers: { Authorization: 'Bearer merchant-google-jwt' },
      });
      expect(merchantAdminRes.status).toBe(403);

      // 5. Propriétaire configure le Code Maître dans Firestore -> passcodeSource === 'firestore'
      const setupPassRes = await fetch(`${baseUrl}/api/admin/auth/setup-passcode`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer owner-google-jwt',
        },
        body: JSON.stringify({ passcode: 'OwnerFirestore#2026' }),
      });
      expect(setupPassRes.status).toBe(200);
      const setupPassJson = (await setupPassRes.json()) as {
        ok: boolean;
        token: string;
        passcodeSource: string;
      };
      expect(setupPassJson.ok).toBe(true);
      expect(setupPassJson.passcodeSource).toBe('firestore');
      expect(docs.has('adminSecurity/masterPasscode')).toBe(true);
      expect(JSON.stringify(docs.get('adminSecurity/masterPasscode'))).not.toContain('OwnerFirestore#2026');

      // 6. Propriétaire lit la boutique enregistrée via la Console Admin
      const adminListRes = await fetch(`${baseUrl}/api/admin/apk/shops`, {
        headers: {
          Authorization: 'Bearer owner-google-jwt',
          'X-Admin-Session': setupPassJson.token,
        },
      });
      expect(adminListRes.status).toBe(200);
      const adminListJson = (await adminListRes.json()) as {
        ok: boolean;
        shops: Array<{ boutiqueId: string; shopName: string }>;
      };
      expect(adminListJson.ok).toBe(true);
      expect(adminListJson.shops.some((s) => s.boutiqueId === 'BTK-FS-LIVE-01')).toBe(true);
    } finally {
      if (prevApkSecret === undefined) delete process.env.APK_REGISTRY_TOKEN_SECRET;
      else process.env.APK_REGISTRY_TOKEN_SECRET = prevApkSecret;
      if (prevAdminSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
      else process.env.ADMIN_SESSION_SECRET = prevAdminSecret;
      if (prevPepper === undefined) delete process.env.MERCHANT_PIN_PEPPER;
      else process.env.MERCHANT_PIN_PEPPER = prevPepper;
    }
  });

  it('resolveUseViteDevServer sert dist/ pour npm start (Cloud Run sans NODE_ENV=production) et garde Vite pour dev/tsx', () => {
    expect(
      resolveUseViteDevServer({
        nodeEnv: '',
        lifecycleEvent: 'start',
        argv: ['/usr/local/bin/node', '/app/server.ts'],
        execArgv: [],
        distIndexExists: true,
      }),
    ).toBe(false);

    expect(
      resolveUseViteDevServer({
        nodeEnv: 'production',
        lifecycleEvent: 'start',
        argv: ['/usr/local/bin/node', '/app/server.ts'],
        execArgv: [],
        distIndexExists: false,
      }),
    ).toBe(false);

    expect(
      resolveUseViteDevServer({
        nodeEnv: 'development',
        lifecycleEvent: 'dev',
        argv: ['/usr/local/bin/node', '/app/server.ts'],
        execArgv: ['--import', 'file:///app/node_modules/tsx/dist/loader.mjs'],
        distIndexExists: true,
      }),
    ).toBe(true);

    expect(
      resolveUseViteDevServer({
        nodeEnv: '',
        lifecycleEvent: 'npx',
        argv: ['/usr/local/bin/node', '/app/server.ts'],
        execArgv: ['--import', 'file:///app/node_modules/tsx/dist/loader.mjs'],
        distIndexExists: true,
      }),
    ).toBe(true);

    expect(
      resolveUseViteDevServer({
        nodeEnv: '',
        lifecycleEvent: 'start',
        argv: ['/usr/local/bin/node', '/app/server.ts'],
        execArgv: [],
        distIndexExists: false,
      }),
    ).toBe(true);
  });

  it('resolveStrictProductionMode active le mode fail-closed uniquement avec secrets Cloud Run dédiés hors conteneur géré AI Studio', () => {
    expect(
      resolveStrictProductionMode({
        NODE_ENV: 'production',
      } as NodeJS.ProcessEnv),
    ).toBe(false);

    expect(
      resolveStrictProductionMode({
        NODE_ENV: 'production',
        K_SERVICE: 'ais-pre-4pmzjhi5qrex6cbgffbzet',
        APP_URL: 'https://ais-pre-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app',
        ADMIN_SESSION_SECRET: 'some-secret-32-characters-minimum-length',
        APK_REGISTRY_TOKEN_SECRET: 'some-secret-32-characters-minimum-length',
        MERCHANT_PIN_PEPPER: 'some-secret-32-characters-minimum-length',
      } as NodeJS.ProcessEnv),
    ).toBe(false);

    expect(
      resolveStrictProductionMode({
        NODE_ENV: 'production',
        K_SERVICE: 'boutika-api',
        APP_URL: 'https://boutika-api.example.com',
        ADMIN_SESSION_SECRET: 'prod-admin-session-secret-minimum-32-chars',
        APK_REGISTRY_TOKEN_SECRET: 'prod-apk-registry-secret-minimum-32-chars',
        MERCHANT_PIN_PEPPER: 'prod-merchant-pin-pepper-minimum-32-chars',
      } as NodeJS.ProcessEnv),
    ).toBe(true);
  });

  it('démarre sans crash en NODE_ENV=production sans secrets Cloud Run (mode hébergé tolérant AI Studio)', async () => {
    const dir = createTempDir();
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAdminSecret = process.env.ADMIN_SESSION_SECRET;
    const prevApkSecret = process.env.APK_REGISTRY_TOKEN_SECRET;
    const prevPepper = process.env.MERCHANT_PIN_PEPPER;
    process.env.NODE_ENV = 'production';
    delete process.env.ADMIN_SESSION_SECRET;
    delete process.env.APK_REGISTRY_TOKEN_SECRET;
    delete process.env.MERCHANT_PIN_PEPPER;

    try {
      const { app, ready } = createBoutikaApiApp({
        disableFirestoreRest: true,
        firestoreDb: createPermissionDeniedFirestore(),
        adminSecurityOptions: {
          stateFilePath: path.join(dir, 'admin-sec.json'),
        },
        apkRegistryOptions: {
          stateFilePath: path.join(dir, 'apk-reg.json'),
        },
      });
      await expect(ready).resolves.toBe('skipped');
      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      activeServers.push(server);
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const cfgRes = await fetch(`${baseUrl}/api/public/platform-config`);
      expect(cfgRes.status).toBe(200);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevAdminSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
      else process.env.ADMIN_SESSION_SECRET = prevAdminSecret;
      if (prevApkSecret === undefined) delete process.env.APK_REGISTRY_TOKEN_SECRET;
      else process.env.APK_REGISTRY_TOKEN_SECRET = prevApkSecret;
      if (prevPepper === undefined) delete process.env.MERCHANT_PIN_PEPPER;
      else process.env.MERCHANT_PIN_PEPPER = prevPepper;
    }
  });
});
