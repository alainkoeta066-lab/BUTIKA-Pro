import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { slugifyBoutique } from '../data/boutikaSeed';
import type { PersistedIsolatedShop } from '../services/localShopDatabase';
import type {
  AccountMode,
  AiConversationThread,
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  DigestLogEntry,
  EncryptedShopBackupPreview,
  LifetimeLicenseRecord,
  OwnerProfileRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionRecord,
  UnsupportedQuestionEntry,
} from '../types/boutika';
import { parseShopBackup, type ShopBackupEnvelope } from './backup';
import type { DailyDigestSettings } from './digestSchedule';
import { sha256HexSync } from './ownerSecurity';
import { createDefaultShopLockConfig, type ShopLockConfig } from './shopLock';

export const ENCRYPTED_BACKUP_FORMAT = 'boutika-encrypted-backup' as const;
export const ENCRYPTED_BACKUP_VERSION = 2 as const;
export const ENCRYPTED_BACKUP_ITERATIONS = 120_000;
export const MIN_BACKUP_PASSWORD_LENGTH = 6;

export interface FullEncryptedShopBundle {
  boutique: BoutiqueProfile;
  subscription: SubscriptionRecord;
  subscriptionPayments: SubscriptionPayment[];
  ownerProfile: OwnerProfileRecord;
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  memories: BoutiqueMemoryEntry[];
  conversations: AiConversationThread[];
  usageLogs: AiUsageLogEntry[];
  digestSettings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  unsupportedQuestions: UnsupportedQuestionEntry[];
  installationId?: string;
  lifetimeLicense?: LifetimeLicenseRecord | null;
  accountMeta?: {
    phoneDisplay: string;
    phoneE164: string;
    countryDialCode: string;
    ownerName: string;
    boutiqueName: string;
    city: string;
    createdAt: string;
    accountMode: AccountMode;
  };
  exportedAt: string;
}

export interface EncryptedBoutikaBackupEnvelope {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: typeof ENCRYPTED_BACKUP_VERSION;
  algorithm: 'PBKDF2-SHA256+AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  exportedAt: string;
  payloadChecksumSha256Hex: string;
  envelopeChecksumSha256Hex: string;
  ciphertextB64: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

function assertSubtleCryptoAvailable(): SubtleCrypto {
  if (
    typeof crypto === 'undefined' ||
    !crypto.subtle ||
    typeof crypto.subtle.importKey !== 'function' ||
    typeof crypto.subtle.deriveKey !== 'function' ||
    typeof crypto.subtle.encrypt !== 'function' ||
    typeof crypto.subtle.decrypt !== 'function'
  ) {
    throw new Error(
      'Le chiffrement AES-256-GCM (Web Crypto API) est indisponible dans cet environnement.',
    );
  }
  return crypto.subtle;
}

function computeEnvelopeMacHex(fields: {
  format: string;
  version: number;
  algorithm: string;
  kdf: string;
  iterations: number;
  saltB64: string;
  ivB64: string;
  exportedAt: string;
  payloadChecksumSha256Hex: string;
  ciphertextB64: string;
}): string {
  const canonical = [
    fields.format,
    String(fields.version),
    fields.algorithm,
    fields.kdf,
    String(fields.iterations),
    fields.saltB64,
    fields.ivB64,
    fields.exportedAt,
    fields.payloadChecksumSha256Hex,
    fields.ciphertextB64,
  ].join('|');
  return sha256HexSync(canonical);
}

export function validateBackupPassword(password: string): { valid: boolean; reason: string | null } {
  if (typeof password !== 'string') {
    return { valid: false, reason: 'Mot de passe de sauvegarde invalide.' };
  }
  const trimmed = password.trim();
  if (trimmed.length < MIN_BACKUP_PASSWORD_LENGTH) {
    return {
      valid: false,
      reason: `Le mot de passe de sauvegarde doit contenir au moins ${MIN_BACKUP_PASSWORD_LENGTH} caractères.`,
    };
  }
  if (trimmed.length > 128) {
    return {
      valid: false,
      reason: 'Le mot de passe de sauvegarde ne doit pas dépasser 128 caractères.',
    };
  }
  return { valid: true, reason: null };
}

export function buildEncryptedBackupFilename(boutiqueName: string, dateKey: string): string {
  const slug = slugifyBoutique(boutiqueName || 'ma-boutique');
  const safeDate = String(dateKey || new Date().toISOString().slice(0, 10)).replace(
    /[^0-9A-Za-z_-]/g,
    '',
  );
  return `boutika-sauvegarde-${slug}-${safeDate}.boutika`;
}

async function deriveAesGcmKey(
  subtle: SubtleCrypto,
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function encryptShopBackupBundle(
  bundle: FullEncryptedShopBundle,
  password: string,
): Promise<{
  serialized: string;
  envelope: EncryptedBoutikaBackupEnvelope;
  filename: string;
}> {
  const passCheck = validateBackupPassword(password);
  if (!passCheck.valid) {
    throw new Error(passCheck.reason || 'Mot de passe de sauvegarde invalide.');
  }

  const subtle = assertSubtleCryptoAvailable();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  // Ne jamais inclure de hash/sel sensible d'ancien mot de passe propriétaire en clair inutile
  const sanitizedBundle: FullEncryptedShopBundle = {
    ...bundle,
    ownerProfile: {
      ...bundle.ownerProfile,
      passwordHash: null,
      passwordSalt: null,
    },
  };

  const plaintextJson = JSON.stringify(sanitizedBundle);
  const payloadChecksumSha256Hex = sha256HexSync(plaintextJson);

  const aesKey = await deriveAesGcmKey(
    subtle,
    password.trim(),
    salt,
    ENCRYPTED_BACKUP_ITERATIONS,
    ['encrypt'],
  );
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    new TextEncoder().encode(plaintextJson),
  );

  const saltB64 = uint8ToBase64(salt);
  const ivB64 = uint8ToBase64(iv);
  const ciphertextB64 = uint8ToBase64(new Uint8Array(encryptedBuf));
  const exportedAt = bundle.exportedAt || new Date().toISOString();

  const baseFields = {
    format: ENCRYPTED_BACKUP_FORMAT,
    version: ENCRYPTED_BACKUP_VERSION,
    algorithm: 'PBKDF2-SHA256+AES-256-GCM' as const,
    kdf: 'PBKDF2-SHA256' as const,
    iterations: ENCRYPTED_BACKUP_ITERATIONS,
    saltB64,
    ivB64,
    exportedAt,
    payloadChecksumSha256Hex,
    ciphertextB64,
  };

  const envelope: EncryptedBoutikaBackupEnvelope = {
    ...baseFields,
    envelopeChecksumSha256Hex: computeEnvelopeMacHex(baseFields),
  };

  const filename = buildEncryptedBackupFilename(
    bundle.boutique.name,
    exportedAt.slice(0, 10),
  );

  return {
    serialized: JSON.stringify(envelope, null, 2),
    envelope,
    filename,
  };
}

export type InspectBackupResult =
  | { kind: 'encrypted-v2'; envelope: EncryptedBoutikaBackupEnvelope }
  | { kind: 'legacy-json-v1'; backup: ShopBackupEnvelope }
  | { kind: 'invalid'; error: string };

function isPlainRecord(u: unknown): u is Record<string, unknown> {
  return typeof u === 'object' && u !== null && !Array.isArray(u);
}

export function inspectBackupFileContent(rawText: string): InspectBackupResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { kind: 'invalid', error: 'Le fichier sélectionné est vide.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      kind: 'invalid',
      error: 'Fichier illisible ou corrompu (format JSON/BOUTIKA invalide).',
    };
  }

  if (!isPlainRecord(parsed)) {
    return { kind: 'invalid', error: 'Structure de sauvegarde invalide.' };
  }

  if (parsed.format === ENCRYPTED_BACKUP_FORMAT) {
    if (parsed.version !== ENCRYPTED_BACKUP_VERSION) {
      return {
        kind: 'invalid',
        error: `Version de sauvegarde chiffrée non prise en charge (version ${String(parsed.version)}).`,
      };
    }
    if (
      parsed.algorithm !== 'PBKDF2-SHA256+AES-256-GCM' ||
      parsed.kdf !== 'PBKDF2-SHA256' ||
      typeof parsed.iterations !== 'number' ||
      parsed.iterations < 10_000 ||
      typeof parsed.saltB64 !== 'string' ||
      typeof parsed.ivB64 !== 'string' ||
      typeof parsed.exportedAt !== 'string' ||
      typeof parsed.payloadChecksumSha256Hex !== 'string' ||
      typeof parsed.envelopeChecksumSha256Hex !== 'string' ||
      typeof parsed.ciphertextB64 !== 'string'
    ) {
      return {
        kind: 'invalid',
        error: 'Fichier de sauvegarde chiffrée incomplet ou altéré.',
      };
    }

    const expectedEnvelopeMac = computeEnvelopeMacHex({
      format: parsed.format,
      version: parsed.version,
      algorithm: parsed.algorithm,
      kdf: parsed.kdf,
      iterations: parsed.iterations,
      saltB64: parsed.saltB64,
      ivB64: parsed.ivB64,
      exportedAt: parsed.exportedAt,
      payloadChecksumSha256Hex: parsed.payloadChecksumSha256Hex,
      ciphertextB64: parsed.ciphertextB64,
    });
    if (expectedEnvelopeMac !== parsed.envelopeChecksumSha256Hex) {
      return {
        kind: 'invalid',
        error:
          'Contrôle d’intégrité échoué : ce fichier de sauvegarde a été modifié ou corrompu.',
      };
    }

    return {
      kind: 'encrypted-v2',
      envelope: parsed as unknown as EncryptedBoutikaBackupEnvelope,
    };
  }

  if (parsed.version === 1) {
    const legacy = parseShopBackup(rawText);
    if (legacy.ok) {
      return { kind: 'legacy-json-v1', backup: legacy.backup };
    }
    return { kind: 'invalid', error: legacy.error };
  }

  return {
    kind: 'invalid',
    error: 'Format ou version de sauvegarde non reconnue par cette version de BOUTIKA.',
  };
}

function validateDecryptedBundle(u: unknown): u is FullEncryptedShopBundle {
  if (!isPlainRecord(u)) return false;
  if (!isPlainRecord(u.boutique)) return false;
  if (
    typeof u.boutique.id !== 'string' ||
    !u.boutique.id.trim() ||
    typeof u.boutique.name !== 'string' ||
    !u.boutique.name.trim()
  ) {
    return false;
  }
  return (
    Array.isArray(u.products) &&
    Array.isArray(u.movements) &&
    Array.isArray(u.sales) &&
    Array.isArray(u.orders) &&
    Array.isArray(u.clients) &&
    Array.isArray(u.expenses) &&
    Array.isArray(u.memories) &&
    isPlainRecord(u.subscription)
  );
}

export function buildBackupPreview(bundle: FullEncryptedShopBundle): EncryptedShopBackupPreview {
  return {
    version: 2,
    boutiqueId: bundle.boutique.id,
    boutiqueName: bundle.boutique.name,
    ownerName: bundle.boutique.ownerName || bundle.accountMeta?.ownerName || 'Commerçant',
    phone: bundle.boutique.phone || bundle.accountMeta?.phoneDisplay || '',
    city: bundle.boutique.city || bundle.accountMeta?.city || '',
    exportedAt: bundle.exportedAt,
    productsCount: bundle.products.length,
    salesCount: bundle.sales.length,
    clientsCount: bundle.clients.length,
    expensesCount: bundle.expenses.length,
    ordersCount: bundle.orders.length,
    accountMode: bundle.boutique.accountMode ?? bundle.accountMeta?.accountMode ?? 'local',
  };
}

export type DecryptBackupResult =
  | {
      ok: true;
      bundle: FullEncryptedShopBundle;
      preview: EncryptedShopBackupPreview;
    }
  | {
      ok: false;
      reason: 'invalid_file' | 'wrong_password_or_corrupted' | 'integrity_failed';
      error: string;
    };

export async function decryptEncryptedShopBackup(
  rawText: string,
  password: string,
): Promise<DecryptBackupResult> {
  const inspected = inspectBackupFileContent(rawText);
  if (inspected.kind === 'invalid') {
    return { ok: false, reason: 'invalid_file', error: inspected.error };
  }
  if (inspected.kind !== 'encrypted-v2') {
    return {
      ok: false,
      reason: 'invalid_file',
      error: 'Ce fichier est une ancienne sauvegarde JSON non chiffrée.',
    };
  }
  if (!password || !password.trim()) {
    return {
      ok: false,
      reason: 'wrong_password_or_corrupted',
      error: 'Veuillez saisir le mot de passe de sauvegarde pour déchiffrer ce fichier.',
    };
  }

  const subtle = assertSubtleCryptoAvailable();
  const { envelope } = inspected;

  let plaintextStr = '';
  try {
    const salt = base64ToUint8(envelope.saltB64);
    const iv = base64ToUint8(envelope.ivB64);
    const ciphertext = base64ToUint8(envelope.ciphertextB64);
    if (salt.length < 8 || iv.length !== 12 || ciphertext.length < 16) {
      return {
        ok: false,
        reason: 'integrity_failed',
        error: 'Fichier chiffré corrompu : paramètres cryptographiques invalides.',
      };
    }

    const aesKey = await deriveAesGcmKey(
      subtle,
      password.trim(),
      salt,
      envelope.iterations,
      ['decrypt'],
    );
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      aesKey,
      toArrayBuffer(ciphertext),
    );
    plaintextStr = new TextDecoder().decode(plainBuf);
  } catch {
    return {
      ok: false,
      reason: 'wrong_password_or_corrupted',
      error: 'Mot de passe incorrect ou fichier de sauvegarde altéré.',
    };
  }

  const actualPayloadHash = sha256HexSync(plaintextStr);
  if (actualPayloadHash !== envelope.payloadChecksumSha256Hex) {
    return {
      ok: false,
      reason: 'integrity_failed',
      error: 'Échec de la vérification d’intégrité des données déchiffrées.',
    };
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(plaintextStr);
  } catch {
    return {
      ok: false,
      reason: 'integrity_failed',
      error: 'Données déchiffrées illisibles.',
    };
  }

  if (!validateDecryptedBundle(parsedPayload)) {
    return {
      ok: false,
      reason: 'integrity_failed',
      error: 'Structure de boutique invalide dans le fichier déchiffré.',
    };
  }

  return {
    ok: true,
    bundle: parsedPayload,
    preview: buildBackupPreview(parsedPayload),
  };
}

export function bundleToIsolatedShopRecord(params: {
  bundle: FullEncryptedShopBundle;
  targetBoutiqueId?: string;
  targetAccountId?: string | null;
  shopLock?: ShopLockConfig;
  targetInstallationId?: string;
  currentInstallationLifetimeLicense?: LifetimeLicenseRecord | null;
}): PersistedIsolatedShop {
  const targetId = params.targetBoutiqueId || params.bundle.boutique.id;
  const nowIso = new Date().toISOString();

  const bundleHasLifetime =
    Boolean(params.bundle.lifetimeLicense) || params.bundle.subscription.planId === 'lifetime';
  const bundleInstallId =
    params.bundle.lifetimeLicense?.installationId || params.bundle.installationId || null;
  const targetInstallId = params.targetInstallationId || null;

  const isForeignLifetimeCopy =
    bundleHasLifetime &&
    Boolean(targetInstallId) &&
    (!bundleInstallId || bundleInstallId !== targetInstallId) &&
    params.currentInstallationLifetimeLicense?.installationId !== targetInstallId;

  const resolvedLifetimeLicense: LifetimeLicenseRecord | null = isForeignLifetimeCopy
    ? null
    : params.currentInstallationLifetimeLicense &&
        (!targetInstallId ||
          params.currentInstallationLifetimeLicense.installationId === targetInstallId)
      ? params.currentInstallationLifetimeLicense
      : params.bundle.lifetimeLicense ?? null;

  const resolvedSubscription: SubscriptionRecord = isForeignLifetimeCopy
    ? {
        planId: 'decouverte',
        status: 'Expiré',
        startDate: params.bundle.subscription.startDate || nowIso,
        expirationDate: nowIso,
        autoRenew: false,
      }
    : resolvedLifetimeLicense
      ? {
          planId: 'lifetime',
          status: 'Actif',
          startDate: resolvedLifetimeLicense.activatedAt || nowIso,
          expirationDate: '2099-12-31T23:59:59Z',
          autoRenew: false,
        }
      : params.bundle.subscription;

  const importedForeignLicense = isForeignLifetimeCopy
    ? {
        sourceInstallationId: bundleInstallId || 'AUTRE_APPAREIL',
        detectedAt: nowIso,
        reason: `Sauvegarde importée depuis une autre installation (${bundleInstallId || 'autre appareil'}). Vos données commerciales sont restaurées intégralement, mais l’accès à vie est strictement individuel : activez cette installation avec votre code personnel (ou demandez un transfert manuel au propriétaire).`,
      }
    : null;

  return {
    boutiqueId: targetId,
    accountId: params.targetAccountId ?? params.bundle.boutique.ownerAccountId ?? null,
    accountMode: 'local',
    boutique: {
      ...params.bundle.boutique,
      id: targetId,
      ownerAccountId: params.targetAccountId ?? params.bundle.boutique.ownerAccountId,
      accountMode: 'local',
    },
    subscription: resolvedSubscription,
    subscriptionPayments: params.bundle.subscriptionPayments ?? [],
    ownerProfile: params.bundle.ownerProfile,
    products: params.bundle.products.map((p) => ({ ...p, boutiqueId: targetId })),
    movements: params.bundle.movements.map((m) => ({ ...m, boutiqueId: targetId })),
    sales: params.bundle.sales.map((s) => ({ ...s, boutiqueId: targetId })),
    orders: params.bundle.orders.map((o) => ({ ...o, boutiqueId: targetId })),
    clients: params.bundle.clients.map((c) => ({ ...c, boutiqueId: targetId })),
    expenses: params.bundle.expenses.map((e) => ({ ...e, boutiqueId: targetId })),
    memories: params.bundle.memories.map((m) => ({ ...m, boutiqueId: targetId })),
    conversations: (params.bundle.conversations ?? []).map((c) => ({ ...c, boutiqueId: targetId })),
    usageLogs: (params.bundle.usageLogs ?? []).map((u) => ({ ...u, boutiqueId: targetId })),
    digestSettings: params.bundle.digestSettings,
    digestLogs: params.bundle.digestLogs ?? [],
    unsupportedQuestions: params.bundle.unsupportedQuestions ?? [],
    shopLock: params.shopLock ?? createDefaultShopLockConfig(),
    lifetimeLicense: resolvedLifetimeLicense,
    importedForeignLicense,
    lastBackupAt: params.bundle.exportedAt || nowIso,
    updatedAt: nowIso,
  };
}

export interface SaveEncryptedBackupOutcome {
  ok: boolean;
  cancelled?: boolean;
  storageMode: 'android_documents' | 'web_picker' | 'web_download' | 'error';
  filename: string;
  nativeUri?: string;
  message: string;
}

export async function saveEncryptedBackupToDevice(params: {
  filename: string;
  serializedContent: string;
}): Promise<SaveEncryptedBackupOutcome> {
  const { filename, serializedContent } = params;

  if (Capacitor.isNativePlatform()) {
    try {
      const writeRes = await Filesystem.writeFile({
        path: filename,
        data: serializedContent,
        directory: Directory.Documents,
        encoding: 'utf8' as never,
        recursive: true,
      });
      const uri =
        writeRes.uri ||
        (
          await Filesystem.getUri({
            path: filename,
            directory: Directory.Documents,
          })
        ).uri;
      return {
        ok: true,
        storageMode: 'android_documents',
        filename,
        nativeUri: uri,
        message: `Sauvegarde chiffrée enregistrée dans Documents (${filename}). Copiez-la aussi sur un autre support (clé USB, PC ou autre téléphone).`,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erreur stockage Android';
      return {
        ok: false,
        storageMode: 'error',
        filename,
        message: `Impossible d’écrire la sauvegarde dans Documents (${detail}). Utilisez le bouton « Partager / Envoyer » pour l’enregistrer ailleurs.`,
      };
    }
  }

  // Web : File System Access API si supporté (PC Chrome/Edge), sinon téléchargement classique
  try {
    const win = window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName: string;
        types?: Array<{ description: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{
          write: (data: string) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    };

    if (typeof win.showSaveFilePicker === 'function') {
      try {
        const handle = await win.showSaveFilePicker({
          suggestedName: filename,
          types: [
            {
              description: 'Sauvegarde chiffrée BOUTIKA',
              accept: { 'application/octet-stream': ['.boutika'] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(serializedContent);
        await writable.close();
        return {
          ok: true,
          storageMode: 'web_picker',
          filename,
          message: `Sauvegarde chiffrée enregistrée (« ${filename} »). Conservez ce fichier sur un autre support.`,
        };
      } catch (pickerErr) {
        if (pickerErr instanceof Error && pickerErr.name === 'AbortError') {
          return {
            ok: false,
            cancelled: true,
            storageMode: 'web_picker',
            filename,
            message: 'Enregistrement annulé.',
          };
        }
        // Si showSaveFilePicker échoue autrement (ex. iframe), basculer vers <a download>
      }
    }

    const blob = new Blob([serializedContent], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    return {
      ok: true,
      storageMode: 'web_download',
      filename,
      message: `Sauvegarde chiffrée téléchargée (« ${filename} »). Copiez ce fichier sur une clé USB, un ordinateur ou un autre téléphone.`,
    };
  } catch {
    return {
      ok: false,
      storageMode: 'error',
      filename,
      message: 'Impossible de télécharger le fichier de sauvegarde sur ce navigateur.',
    };
  }
}

export async function shareEncryptedBackupFile(params: {
  filename: string;
  serializedContent: string;
  nativeUri?: string;
}): Promise<{ ok: boolean; message: string }> {
  const { filename, serializedContent, nativeUri } = params;

  if (Capacitor.isNativePlatform()) {
    try {
      let targetUri = nativeUri;
      if (!targetUri) {
        const res = await saveEncryptedBackupToDevice({ filename, serializedContent });
        if (!res.ok || !res.nativeUri) {
          return { ok: false, message: res.message };
        }
        targetUri = res.nativeUri;
      }
      await Share.share({
        title: `Sauvegarde boutique BOUTIKA — ${filename}`,
        text: 'Fichier de sauvegarde chiffrée BOUTIKA (.boutika). Conservez-le en lieu sûr sur un autre support.',
        files: [targetUri],
        dialogTitle: 'Transférer ma sauvegarde chiffrée',
      });
      return {
        ok: true,
        message: 'Menu de partage ouvert pour transférer votre sauvegarde chiffrée sur un autre support.',
      };
    } catch (err) {
      if (err instanceof Error && (err.name === 'AbortError' || /cancel/i.test(err.message))) {
        return { ok: false, message: 'Partage annulé.' };
      }
      return {
        ok: false,
        message: 'Impossible d’ouvrir le menu de partage Android pour ce fichier.',
      };
    }
  }

  try {
    const file = new File([serializedContent], filename, { type: 'application/octet-stream' });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: `Sauvegarde boutique BOUTIKA — ${filename}`,
        text: 'Sauvegarde chiffrée BOUTIKA (.boutika).',
        files: [file],
      });
      return { ok: true, message: 'Fichier prêt à être transféré sur un autre support.' };
    }
  } catch {
    // Fallback téléchargement
  }

  const dl = await saveEncryptedBackupToDevice({ filename, serializedContent });
  return { ok: dl.ok, message: dl.message };
}
