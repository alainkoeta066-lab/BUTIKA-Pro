import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { createFirestoreAdminPasscodeStorage, createFirestoreApkRegistryStorage } from '../apkRegistryFirestoreStorage.ts';
import type { ApkAuditLogEntry, ApkShopRecord } from '../apkRegistryServer.ts';

type DocValue = Record<string, unknown>;
type Snapshot = {
  exists: boolean;
  id: string;
  data: () => DocValue | undefined;
  get: (field: string) => unknown;
};
type Ref = {
  collection: string;
  id: string;
  path: string;
  get: () => Promise<Snapshot>;
  set: (value: DocValue) => Promise<void>;
};

function createFakeFirestore(): Firestore {
  const docs = new Map<string, DocValue>();
  const snapshot = (ref: { collection: string; id: string; path: string }) => {
    const value = docs.get(ref.path);
    return {
      exists: Boolean(value),
      id: ref.id,
      data: () => value,
      get: (field: string) => value?.[field],
    };
  };
  const makeRef = (collection: string, id: string): Ref => {
    const base = { collection, id, path: `${collection}/${id}` };
    return {
      ...base,
      get: async () => snapshot(base),
      set: async (value: DocValue) => {
        docs.set(base.path, value);
      },
    };
  };
  const collection = (name: string) => ({
    doc: (id: string) => makeRef(name, id),
    get: async () => ({
      docs: [...docs.entries()]
        .filter(([key]) => key.startsWith(`${name}/`))
        .map(([key, value]) => ({
          id: key.slice(name.length + 1),
          data: () => value,
        })),
    }),
    orderBy: (field: string, direction: string) => ({
      limit: (limit: number) => ({
        get: async () => ({
          docs: [...docs.entries()]
            .filter(([key]) => key.startsWith(`${name}/`))
            .sort((a, b) => {
              const av = String(a[1][field] ?? '');
              const bv = String(b[1][field] ?? '');
              return direction === 'desc' ? bv.localeCompare(av) : av.localeCompare(bv);
            })
            .slice(0, limit)
            .map(([key, value]) => ({
              id: key.slice(name.length + 1),
              data: () => value,
            })),
        }),
      }),
    }),
  });

  const db = {
    collection,
    __seed: (path: string, value: DocValue) => docs.set(path, value),
    runTransaction: async (callback: (tx: {
      get: (ref: Ref) => Promise<ReturnType<typeof snapshot>>;
      set: (ref: Ref, value: DocValue) => void;
      create: (ref: Ref, value: DocValue) => void;
    }) => Promise<unknown>) => {
      const writes: Array<{ ref: Ref; value: DocValue; create: boolean }> = [];
      const tx = {
        get: async (ref: Ref) => snapshot(ref),
        set: (ref: Ref, value: DocValue) => writes.push({ ref, value, create: false }),
        create: (ref: Ref, value: DocValue) => writes.push({ ref, value, create: true }),
      };
      const result = await callback(tx);
      for (const write of writes) {
        if (write.create && docs.has(write.ref.path)) {
          throw new Error('ALREADY_EXISTS');
        }
      }
      for (const write of writes) docs.set(write.ref.path, write.value);
      return result;
    },
  };

  return db as unknown as Firestore;
}

function makeShop(revision = 0): ApkShopRecord {
  const now = new Date('2026-12-26T10:00:00.000Z').toISOString();
  return {
    boutiqueId: 'BTK-TEST-STORE',
    revision,
    shopName: 'Boutique test',
    ownerName: 'Propriétaire test',
    ownerPhoneMasked: '+226******33',
    ownerPhoneHash: 'owner-hash',
    city: 'Ouahigouya',
    category: 'Commerce général',
    accountMode: 'local',
    createdAt: now,
    firstSeenAt: now,
    lastSeenAt: now,
    status: 'en_attente',
    statusReason: '',
    statusUpdatedAt: now,
    statusUpdatedBy: 'system',
    subscriptionPlanId: 'essentiel',
    subscriptionStatus: 'En attente de paiement',
    subscriptionStartDate: now,
    subscriptionExpirationDate: now,
    subscriptionAuthoritative: true,
    pendingPaymentRequest: null,
    devices: [],
    commands: [],
  } as ApkShopRecord;
}

describe('Firestore APK registry storage', () => {
  it('persists each shop separately, checks revisions and stores audit logs atomically', async () => {
    const storage = createFirestoreApkRegistryStorage(createFakeFirestore());
    const shop = makeShop(0);
    const audit: ApkAuditLogEntry = {
      id: 'audit-1',
      createdAt: '2026-12-26T10:00:00.000Z',
      action: 'shop_registered',
      boutiqueId: shop.boutiqueId,
      actorUid: 'device:1',
      actorLabel: 'Nouvel appareil APK',
      reason: 'Inscription',
      details: 'Test',
    };

    await storage.saveShop(shop, [audit]);
    expect(shop.revision).toBe(1);
    expect((await storage.loadShop(shop.boutiqueId))?.revision).toBe(1);
    expect((await storage.listShops()).map((item) => item.boutiqueId)).toEqual([shop.boutiqueId]);
    expect((await storage.listAuditLogs(10)).map((item) => item.id)).toEqual(['audit-1']);

    await expect(storage.saveShop(makeShop(0))).rejects.toThrow('APK_REGISTRY_CONFLICT');

    const updated = makeShop(1);
    updated.shopName = 'Boutique mise à jour';
    await storage.saveShop(updated);
    expect(updated.revision).toBe(2);
    expect((await storage.loadShop(updated.boutiqueId))?.shopName).toBe('Boutique mise à jour');
  });

  it('stores only the salted master-passcode hash in the admin security document', async () => {
    const storage = createFirestoreAdminPasscodeStorage(createFakeFirestore());
    const record = {
      salt: '0123456789abcdef0123456789abcdef',
      hash: 'a'.repeat(128),
      updatedAt: '2026-12-26T10:00:00.000Z',
    };
    await storage.save(record);
    expect(await storage.load()).toEqual(record);
  });

  it('stores and reloads the salted master-passcode record in Firestore', async () => {
    const storage = createFirestoreAdminPasscodeStorage(createFakeFirestore());
    const record = {
      salt: '0123456789abcdef0123456789abcdef',
      hash: 'b'.repeat(128),
      updatedAt: '2026-12-26T10:00:00.000Z',
    };
    await storage.save(record);
    expect(await storage.load()).toEqual(record);
  });

  it('reads global and per-shop remote configuration and normalizes Firestore timestamps', async () => {
    const db = createFakeFirestore();
    const storage = createFirestoreApkRegistryStorage(db);
    const globalRef = db.collection('remoteConfig').doc('global');
    const overrideRef = db.collection('boutiqueOverrides').doc('BTK-TEST-STORE');
    const globalPath = globalRef.path;
    const overridePath = overrideRef.path;
    const seed = (db as unknown as { __seed: (path: string, value: DocValue) => void }).__seed;
    seed(globalPath, {
      configVersion: 7,
      updatedAt: { toDate: () => new Date('2026-12-26T10:00:00.000Z') },
    });
    seed(overridePath, {
      enabled: true,
      updatedAt: { toDate: () => new Date('2026-12-26T11:00:00.000Z') },
    });
    const loadGlobalRemoteConfig = storage.loadGlobalRemoteConfig;
    const loadBoutiqueRemoteOverride = storage.loadBoutiqueRemoteOverride;
    expect(loadGlobalRemoteConfig).toBeTypeOf('function');
    expect(loadBoutiqueRemoteOverride).toBeTypeOf('function');
    if (!loadGlobalRemoteConfig || !loadBoutiqueRemoteOverride) {
      throw new Error('Les lecteurs de configuration distante doivent être disponibles.');
    }
    const global = await loadGlobalRemoteConfig();
    const override = await loadBoutiqueRemoteOverride('BTK-TEST-STORE');
    expect(global?.updatedAt).toBe('2026-12-26T10:00:00.000Z');
    expect(global?.configVersion).toBe(7);
    expect(override?.updatedAt).toBe('2026-12-26T11:00:00.000Z');
    expect(override?.boutiqueId).toBe('BTK-TEST-STORE');
  });
});
