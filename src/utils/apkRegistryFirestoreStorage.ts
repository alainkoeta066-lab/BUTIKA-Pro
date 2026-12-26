import type { Firestore } from 'firebase-admin/firestore';
import type {
  ApkAuditLogEntry,
  ApkRegistryStorage,
  ApkShopRecord,
} from './apkRegistryServer.ts';
import type { BoutiqueRemoteOverride, GlobalRemoteConfig } from '../types/boutika.ts';

/**
 * Durable multi-instance store for APK shop enrollment.
 * One Firestore document per shop avoids the 1 MiB limit of a single registry document.
 * Shop writes use a revision check inside a transaction so concurrent Cloud Run instances
 * cannot silently overwrite each other's device/command changes.
 */
export function createFirestoreApkRegistryStorage(db: Firestore): ApkRegistryStorage {
  const shops = db.collection('apkRegistryShops');
  const auditLogs = db.collection('apkRegistryAuditLogs');

  return {
    async loadShop(boutiqueId: string): Promise<ApkShopRecord | null> {
      const snap = await shops.doc(boutiqueId).get();
      return snap.exists ? (snap.data() as ApkShopRecord) : null;
    },

    async listShops(): Promise<ApkShopRecord[]> {
      const snap = await shops.get();
      return snap.docs.map((doc) => doc.data() as ApkShopRecord);
    },

    async saveShop(shop: ApkShopRecord, newAuditLogs: ApkAuditLogEntry[] = []): Promise<void> {
      const ref = shops.doc(shop.boutiqueId);
      let savedRevision = 0;

      await db.runTransaction(async (tx) => {
        const current = await tx.get(ref);
        const currentRevision = current.exists
          ? Number(current.get('revision') || 0)
          : 0;
        const expectedRevision = Number(shop.revision || 0);

        if (currentRevision !== expectedRevision) {
          const conflict = new Error('APK_REGISTRY_CONFLICT');
          (conflict as Error & { code?: string }).code = 'APK_REGISTRY_CONFLICT';
          throw conflict;
        }

        savedRevision = currentRevision + 1;
        const nextShop = { ...shop, revision: savedRevision };
        if (current.exists) tx.set(ref, nextShop);
        else tx.create(ref, nextShop);

        for (const entry of newAuditLogs) {
          tx.create(auditLogs.doc(entry.id), entry);
        }
      });

      shop.revision = savedRevision;
    },

    async listAuditLogs(limit: number): Promise<ApkAuditLogEntry[]> {
      const safeLimit = Math.min(500, Math.max(1, Math.floor(limit)));
      const snap = await auditLogs.orderBy('createdAt', 'desc').limit(safeLimit).get();
      return snap.docs.map((doc) => doc.data() as ApkAuditLogEntry);
    },

    async loadGlobalRemoteConfig(): Promise<GlobalRemoteConfig | null> {
      const snap = await db.collection('remoteConfig').doc('global').get();
      return snap.exists ? (snap.data() as GlobalRemoteConfig) : null;
    },

    async loadBoutiqueRemoteOverride(boutiqueId: string): Promise<BoutiqueRemoteOverride | null> {
      const snap = await db.collection('boutiqueOverrides').doc(boutiqueId).get();
      return snap.exists ? (snap.data() as BoutiqueRemoteOverride) : null;
    },
  };
}
