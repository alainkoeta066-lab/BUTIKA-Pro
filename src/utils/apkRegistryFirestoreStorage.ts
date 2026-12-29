import type { Firestore } from 'firebase-admin/firestore';
import type {
  ApkAuditLogEntry,
  ApkPublicPlatformConfig,
  ApkRegistryStorage,
  ApkShopRecord,
} from './apkRegistryServer.ts';
import type {
  BoutiqueRemoteOverride,
  GlobalRemoteConfig,
  PublicPaymentConfig,
  SubscriptionPlan,
} from '../types/boutika.ts';
import type { AdminPasscodeStorage, PersistedPasscodeRecord } from './adminSecurityServer.ts';
import { INITIAL_PLANS } from '../data/initialPlans.ts';
import { isValidPlansList, upgradeLegacyStandardPlans } from './publicTariffs.ts';

/**
 * Durable multi-instance store for APK shop enrollment.
 * One Firestore document per shop avoids the 1 MiB limit of a single registry document.
 * Shop writes use a revision check inside a transaction so concurrent Cloud Run instances
 * cannot silently overwrite each other's device/command changes.
 */
function timestampToIso(value: unknown): string {
  if (typeof value === 'string' && Number.isFinite(Date.parse(value))) return value;
  if (value && typeof value === 'object' && 'toDate' in value) {
    const toDate = (value as { toDate?: () => Date }).toDate;
    if (typeof toDate === 'function') {
      const date = toDate();
      if (date instanceof Date && Number.isFinite(date.getTime())) return date.toISOString();
    }
  }
  return new Date(0).toISOString();
}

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
      if (!snap.exists) return null;
      const data = snap.data() as Record<string, unknown>;
      return {
        ...data,
        id: 'global',
        updatedAt: timestampToIso(data.updatedAt),
      } as GlobalRemoteConfig;
    },

    async loadBoutiqueRemoteOverride(boutiqueId: string): Promise<BoutiqueRemoteOverride | null> {
      const snap = await db.collection('boutiqueOverrides').doc(boutiqueId).get();
      if (!snap.exists) return null;
      const data = snap.data() as Record<string, unknown>;
      return {
        ...data,
        boutiqueId: typeof data.boutiqueId === 'string' ? data.boutiqueId : boutiqueId,
        updatedAt: timestampToIso(data.updatedAt),
      } as BoutiqueRemoteOverride;
    },

    async loadPublicPlatformConfig(): Promise<ApkPublicPlatformConfig | null> {
      const snap = await db.collection('platformConfig').doc('public').get();
      if (!snap.exists) return null;
      const data = snap.data() as Record<string, unknown>;
      const rawPlans = Array.isArray(data.plans) ? (data.plans as SubscriptionPlan[]) : [];
      const plans = isValidPlansList(rawPlans)
        ? upgradeLegacyStandardPlans(rawPlans, INITIAL_PLANS).plans
        : INITIAL_PLANS;
      return {
        plans,
        latestAppVersion:
          typeof data.latestAppVersion === 'string' ? data.latestAppVersion.trim() : '',
        apkDownloadUrl:
          typeof data.apkDownloadUrl === 'string' ? data.apkDownloadUrl.trim() : '',
        releaseNotes:
          typeof data.releaseNotes === 'string' ? data.releaseNotes.trim() : '',
        paymentOperators:
          typeof data.paymentOperators === 'object' && data.paymentOperators !== null
            ? (data.paymentOperators as PublicPaymentConfig)
            : null,
        updatedAt: timestampToIso(data.updatedAt),
      };
    },
  };
}

/** Stores only the salted scrypt hash; the master passcode itself is never written to Firestore. */
export function createFirestoreAdminPasscodeStorage(db: Firestore): AdminPasscodeStorage {
  const ref = db.collection('adminSecurity').doc('masterPasscode');
  return {
    async load(): Promise<PersistedPasscodeRecord | null> {
      const snap = await ref.get();
      if (!snap.exists) return null;
      const data = snap.data() as Record<string, unknown>;
      if (
        typeof data.salt !== 'string' ||
        data.salt.length < 16 ||
        typeof data.hash !== 'string' ||
        data.hash.length < 64
      ) {
        return null;
      }
      return {
        salt: data.salt,
        hash: data.hash,
        updatedAt: timestampToIso(data.updatedAt),
      };
    },
    async save(record: PersistedPasscodeRecord): Promise<void> {
      await ref.set(record);
    },
  };
}
