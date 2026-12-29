import fs from 'node:fs';
import type { Firestore } from 'firebase-admin/firestore';
import type { ApkAuditLogEntry, ApkShopRecord } from './apkRegistryServer.ts';
import type {
  MerchantPhonePinAttempt,
  MerchantPhonePinCredential,
} from './merchantPhonePinServer.ts';
import type { PersistedPasscodeRecord } from './adminSecurityServer.ts';

export type FirestoreProbeFailureReason =
  | 'PERMISSION_DENIED'
  | 'DATABASE_NOT_FOUND'
  | 'MISSING_CREDENTIALS'
  | 'UNAVAILABLE';

export type FirestoreProbeResult =
  | { ok: true }
  | { ok: false; reason: FirestoreProbeFailureReason };

export interface FirestoreMigrationSummary {
  status: 'verified' | 'nothing_to_migrate' | 'partial_error';
  apkShopsMigrated: number;
  apkShopsMerged: number;
  apkShopsAlreadyPresent: number;
  apkLogsMigrated: number;
  apkLogsAlreadyPresent: number;
  phonePinsMigrated: number;
  phonePinsAlreadyPresent: number;
  phonePinConflicts: number;
  adminPasscodeMigrated: boolean;
  adminPasscodeAlreadyPresent: boolean;
  verifiedReads: boolean;
  verifiedWrites: boolean;
  errors: string[];
}

export function classifyFirestoreAdminError(err: unknown): FirestoreProbeFailureReason {
  const rawCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code?: unknown }).code
      : undefined;
  const codeStr = typeof rawCode === 'string' ? rawCode.toLowerCase() : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (
    rawCode === 7 ||
    codeStr === 'permission-denied' ||
    /permission[_ ]denied|missing or insufficient permissions|caller does not have permission/i.test(
      msg,
    )
  ) {
    return 'PERMISSION_DENIED';
  }
  if (
    rawCode === 5 ||
    codeStr === 'not-found' ||
    /database .* does not exist|not[_ ]found/i.test(msg)
  ) {
    return 'DATABASE_NOT_FOUND';
  }
  if (
    rawCode === 16 ||
    codeStr === 'unauthenticated' ||
    /could not load the default credentials|default credentials|invalid_grant|metadata|unauthenticated|credential/i.test(
      msg,
    )
  ) {
    return 'MISSING_CREDENTIALS';
  }
  return 'UNAVAILABLE';
}

export async function probeFirestoreAdminAccess(
  db: Firestore,
  options?: { timeoutMs?: number },
): Promise<FirestoreProbeResult> {
  const timeoutMs = Math.max(500, Math.min(15_000, options?.timeoutMs ?? 5_000));
  let timer: ReturnType<typeof setTimeout> | null = null;

  try {
    await Promise.race([
      db.collection('platformConfig').doc('public').get(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('FIRESTORE_PROBE_TIMEOUT'));
        }, timeoutMs);
      }),
    ]);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: classifyFirestoreAdminError(err) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function readJsonFileSafe<T>(filePath?: string): T | null {
  const cleanPath = filePath?.trim();
  if (!cleanPath) return null;
  try {
    if (!fs.existsSync(cleanPath)) return null;
    const raw = fs.readFileSync(cleanPath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

interface RawApkRegistryFile {
  shops?: Record<string, ApkShopRecord>;
  auditLogs?: ApkAuditLogEntry[];
}

interface RawPhonePinFile {
  credentials?: Record<string, MerchantPhonePinCredential>;
  attempts?: Record<string, MerchantPhonePinAttempt>;
}

/**
 * Migration idempotente et non destructive des anciens stockages JSON locaux vers Firestore Admin.
 * - N'écrase jamais des données Firestore plus récentes ou déjà existantes.
 * - Fusionne uniquement les appareils manquants sur une boutique déjà présente dans Firestore.
 * - Relit les enregistrements écrits pour valider lecture et écriture Firestore.
 * - Ne supprime jamais les fichiers locaux existants afin de garantir zéro perte de données.
 */
export async function migrateLocalStoresToFirestore(params: {
  db: Firestore;
  apkRegistryPath?: string;
  phonePinPath?: string;
  adminSecurityPath?: string;
}): Promise<FirestoreMigrationSummary> {
  const { db } = params;
  const summary: FirestoreMigrationSummary = {
    status: 'nothing_to_migrate',
    apkShopsMigrated: 0,
    apkShopsMerged: 0,
    apkShopsAlreadyPresent: 0,
    apkLogsMigrated: 0,
    apkLogsAlreadyPresent: 0,
    phonePinsMigrated: 0,
    phonePinsAlreadyPresent: 0,
    phonePinConflicts: 0,
    adminPasscodeMigrated: false,
    adminPasscodeAlreadyPresent: false,
    verifiedReads: false,
    verifiedWrites: true,
    errors: [],
  };

  const migratedShopIds: string[] = [];
  const migratedPhoneKeys: string[] = [];

  // 1. Registre APK (.boutika-apk-registry.json -> apkRegistryShops + apkRegistryAuditLogs)
  const apkFile = readJsonFileSafe<RawApkRegistryFile>(params.apkRegistryPath);
  if (apkFile && typeof apkFile === 'object') {
    const shopsEntries =
      apkFile.shops && typeof apkFile.shops === 'object' ? Object.entries(apkFile.shops) : [];
    for (const [keyId, localShop] of shopsEntries) {
      if (!localShop || typeof localShop !== 'object') continue;
      const boutiqueId =
        typeof localShop.boutiqueId === 'string' && localShop.boutiqueId.trim()
          ? localShop.boutiqueId.trim()
          : keyId;
      if (!/^[a-zA-Z0-9_\-]{3,128}$/.test(boutiqueId)) continue;

      const shopRef = db.collection('apkRegistryShops').doc(boutiqueId);
      try {
        const outcome = await db.runTransaction<'migrated' | 'merged' | 'exists'>(async (tx) => {
          const snap = await tx.get(shopRef);
          if (!snap.exists) {
            const initialRevision = Math.max(1, Number(localShop.revision || 0) || 1);
            tx.create(shopRef, {
              ...localShop,
              boutiqueId,
              revision: initialRevision,
            });
            return 'migrated';
          }

          const existing = snap.data() as ApkShopRecord;
          const existingDevices = Array.isArray(existing.devices) ? existing.devices : [];
          const existingDeviceIds = new Set(existingDevices.map((d) => d.deviceId));
          const missingDevices = (Array.isArray(localShop.devices) ? localShop.devices : []).filter(
            (d) => d && typeof d.deviceId === 'string' && !existingDeviceIds.has(d.deviceId),
          );
          const earlierFirstSeen =
            typeof localShop.firstSeenAt === 'string' &&
            typeof existing.firstSeenAt === 'string' &&
            Date.parse(localShop.firstSeenAt) < Date.parse(existing.firstSeenAt)
              ? localShop.firstSeenAt
              : existing.firstSeenAt;

          if (missingDevices.length > 0 || earlierFirstSeen !== existing.firstSeenAt) {
            const nextRevision = Number(existing.revision || 0) + 1;
            tx.set(shopRef, {
              ...existing,
              firstSeenAt: earlierFirstSeen,
              devices: [...existingDevices, ...missingDevices].slice(0, 15),
              revision: nextRevision,
            });
            return 'merged';
          }
          return 'exists';
        });

        if (outcome === 'migrated') {
          summary.apkShopsMigrated += 1;
          migratedShopIds.push(boutiqueId);
        } else if (outcome === 'merged') {
          summary.apkShopsMerged += 1;
          migratedShopIds.push(boutiqueId);
        } else {
          summary.apkShopsAlreadyPresent += 1;
        }
      } catch (err) {
        summary.verifiedWrites = false;
        summary.errors.push(
          `apk_shop_${boutiqueId}:${classifyFirestoreAdminError(err)}`,
        );
      }
    }

    const auditEntries = Array.isArray(apkFile.auditLogs) ? apkFile.auditLogs : [];
    for (const log of auditEntries) {
      if (!log || typeof log !== 'object' || typeof log.id !== 'string' || !log.id.trim()) {
        continue;
      }
      const logId = log.id.trim();
      const logRef = db.collection('apkRegistryAuditLogs').doc(logId);
      try {
        const created = await db.runTransaction<boolean>(async (tx) => {
          const snap = await tx.get(logRef);
          if (snap.exists) return false;
          tx.create(logRef, log);
          return true;
        });
        if (created) summary.apkLogsMigrated += 1;
        else summary.apkLogsAlreadyPresent += 1;
      } catch (err) {
        summary.verifiedWrites = false;
        summary.errors.push(`apk_audit_${logId}:${classifyFirestoreAdminError(err)}`);
      }
    }
  }

  // 2. Identifiants Téléphone + PIN (.boutika-phone-pin-store.json)
  const phonePinFile = readJsonFileSafe<RawPhonePinFile>(params.phonePinPath);
  if (phonePinFile && typeof phonePinFile === 'object') {
    const credEntries =
      phonePinFile.credentials && typeof phonePinFile.credentials === 'object'
        ? Object.entries(phonePinFile.credentials)
        : [];
    for (const [phoneKey, cred] of credEntries) {
      if (
        !phoneKey ||
        !cred ||
        typeof cred.uid !== 'string' ||
        typeof cred.salt !== 'string' ||
        typeof cred.pinHash !== 'string'
      ) {
        continue;
      }
      const credRef = db.collection('merchantPhonePinCredentials').doc(phoneKey);
      try {
        const outcome = await db.runTransaction<'migrated' | 'exists' | 'conflict'>(async (tx) => {
          const snap = await tx.get(credRef);
          if (!snap.exists) {
            tx.set(credRef, cred, { merge: false });
            return 'migrated';
          }
          const existing = snap.data() as Partial<MerchantPhonePinCredential> | undefined;
          if (existing?.uid && existing.uid !== cred.uid) {
            return 'conflict';
          }
          if (Number(cred.updatedAtMs || 0) > Number(existing?.updatedAtMs || 0)) {
            tx.set(credRef, cred, { merge: false });
            return 'migrated';
          }
          return 'exists';
        });
        if (outcome === 'migrated') {
          summary.phonePinsMigrated += 1;
          migratedPhoneKeys.push(phoneKey);
        } else if (outcome === 'conflict') {
          summary.phonePinConflicts += 1;
        } else {
          summary.phonePinsAlreadyPresent += 1;
        }
      } catch (err) {
        summary.verifiedWrites = false;
        summary.errors.push(`phone_pin_${phoneKey.slice(0, 8)}:${classifyFirestoreAdminError(err)}`);
      }
    }

    const attemptEntries =
      phonePinFile.attempts && typeof phonePinFile.attempts === 'object'
        ? Object.entries(phonePinFile.attempts)
        : [];
    for (const [phoneKey, localAttempt] of attemptEntries) {
      if (!phoneKey || !localAttempt || typeof localAttempt !== 'object') continue;
      const attemptRef = db.collection('merchantPhonePinAttempts').doc(phoneKey);
      try {
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(attemptRef);
          const existing = snap.exists
            ? (snap.data() as Partial<MerchantPhonePinAttempt> | undefined)
            : undefined;
          const lockedUntilMs = Math.max(
            Number(existing?.lockedUntilMs || 0),
            Number(localAttempt.lockedUntilMs || 0),
          );
          const failedAttempts = Math.max(
            Number(existing?.failedAttempts || 0),
            Number(localAttempt.failedAttempts || 0),
          );
          if (
            !snap.exists ||
            lockedUntilMs > Number(existing?.lockedUntilMs || 0) ||
            failedAttempts > Number(existing?.failedAttempts || 0)
          ) {
            tx.set(
              attemptRef,
              { failedAttempts, lockedUntilMs, updatedAtMs: Date.now() },
              { merge: true },
            );
          }
        });
      } catch (err) {
        summary.errors.push(
          `phone_pin_attempt_${phoneKey.slice(0, 8)}:${classifyFirestoreAdminError(err)}`,
        );
      }
    }
  }

  // 3. Hash salé du Code Maître Admin (.boutika-admin-security.json -> adminSecurity/masterPasscode)
  const adminSecFile = readJsonFileSafe<Partial<PersistedPasscodeRecord>>(params.adminSecurityPath);
  if (
    adminSecFile &&
    typeof adminSecFile.salt === 'string' &&
    adminSecFile.salt.length >= 16 &&
    typeof adminSecFile.hash === 'string' &&
    adminSecFile.hash.length >= 64
  ) {
    const passcodeRef = db.collection('adminSecurity').doc('masterPasscode');
    try {
      const migrated = await db.runTransaction<boolean>(async (tx) => {
        const snap = await tx.get(passcodeRef);
        if (snap.exists) return false;
        tx.create(passcodeRef, {
          salt: adminSecFile.salt,
          hash: adminSecFile.hash,
          updatedAt:
            typeof adminSecFile.updatedAt === 'string' && adminSecFile.updatedAt
              ? adminSecFile.updatedAt
              : new Date().toISOString(),
        });
        return true;
      });
      if (migrated) summary.adminPasscodeMigrated = true;
      else summary.adminPasscodeAlreadyPresent = true;
    } catch (err) {
      summary.verifiedWrites = false;
      summary.errors.push(`admin_passcode:${classifyFirestoreAdminError(err)}`);
    }
  }

  // 4. Validation de relecture réelle dans Firestore après migration
  try {
    await Promise.all([
      db.collection('platformConfig').doc('public').get(),
      db.collection('adminSecurity').doc('masterPasscode').get(),
      db.collection('apkRegistryShops').get(),
    ]);
    for (const shopId of migratedShopIds) {
      const snap = await db.collection('apkRegistryShops').doc(shopId).get();
      if (!snap.exists) {
        summary.verifiedWrites = false;
        summary.errors.push(`verify_shop_missing:${shopId}`);
      }
    }
    for (const phoneKey of migratedPhoneKeys) {
      const snap = await db.collection('merchantPhonePinCredentials').doc(phoneKey).get();
      if (!snap.exists) {
        summary.verifiedWrites = false;
        summary.errors.push(`verify_phone_pin_missing:${phoneKey.slice(0, 8)}`);
      }
    }
    if (summary.adminPasscodeMigrated) {
      const snap = await db.collection('adminSecurity').doc('masterPasscode').get();
      if (!snap.exists) {
        summary.verifiedWrites = false;
        summary.errors.push('verify_admin_passcode_missing');
      }
    }
    summary.verifiedReads = true;
  } catch (err) {
    summary.verifiedReads = false;
    summary.errors.push(`verify_reads:${classifyFirestoreAdminError(err)}`);
  }

  const hadWork =
    summary.apkShopsMigrated > 0 ||
    summary.apkShopsMerged > 0 ||
    summary.apkLogsMigrated > 0 ||
    summary.phonePinsMigrated > 0 ||
    summary.adminPasscodeMigrated;

  if (summary.errors.length > 0 || !summary.verifiedReads || !summary.verifiedWrites) {
    summary.status = 'partial_error';
  } else if (hadWork) {
    summary.status = 'verified';
  } else {
    summary.status = 'nothing_to_migrate';
  }

  return summary;
}
