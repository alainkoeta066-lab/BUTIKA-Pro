import type { PersistedIsolatedShop } from '../services/localShopDatabase';
import type {
  AccountMode,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  LocalMerchantAccount,
  StockMovement,
} from '../types/boutika';
import { APP_VERSION, compareSemver } from './appVersion';
import type { FullEncryptedShopBundle } from './encryptedBackup';
import { sha256HexSync } from './ownerSecurity';
import { detectPlatformRuntime, type PlatformRuntimeKind } from './platformRuntime';
import { createDefaultShopLockConfig } from './shopLock';

export const DIRECT_TRANSFER_PROTOCOL = 'boutika-direct-v1' as const;
export const DIRECT_TRANSFER_FORMAT = 'boutika-direct-transfer' as const;
export const DIRECT_TRANSFER_VERSION = 2 as const;
export const MIN_COMPATIBLE_TRANSFER_FORMAT_VERSION = 2 as const;
export const MAX_COMPATIBLE_TRANSFER_FORMAT_VERSION = 2 as const;

export const PAIRING_SESSION_TTL_MS = 5 * 60 * 1000;
export const MAX_PAIRING_AUTH_ATTEMPTS = 3;
export const DEFAULT_TRANSFER_CHUNK_SIZE_BYTES = 24 * 1024;
export const MAX_TRANSFER_CHUNKS = 20_000;
const ALLOWED_ENDPOINT_TRANSPORTS = new Set([
  'wifi_p2p',
  'wifi_lan',
  'bluetooth_rfcomm',
  'local_channel',
]);

export interface ShopTransferCounts {
  products: number;
  movements: number;
  sales: number;
  orders: number;
  clients: number;
  expenses: number;
  memories: number;
  conversations: number;
  usageLogs: number;
}

export interface BoutikaDirectTransferEnvelope {
  format: typeof DIRECT_TRANSFER_FORMAT;
  formatVersion: number;
  minCompatibleFormatVersion: number;
  appVersion: string;
  protocol: typeof DIRECT_TRANSFER_PROTOCOL;
  createdAt: string;
  sourcePlatform: PlatformRuntimeKind;
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  city: string;
  phone: string;
  originalAccountMode: AccountMode;
  counts: ShopTransferCounts;
  snapshotBytes: number;
  snapshotSha256Hex: string;
  bundle: FullEncryptedShopBundle;
}

export interface TransferEndpointHint {
  transport: 'wifi_p2p' | 'wifi_lan' | 'bluetooth_rfcomm' | 'local_channel';
  label: string;
  host?: string;
  port?: number;
  serviceName?: string;
  deviceAddress?: string;
}

export interface TransferQrDiscoveryPayload {
  v: 1;
  protocol: typeof DIRECT_TRANSFER_PROTOCOL;
  sessionId: string;
  senderDeviceId: string;
  senderDeviceName: string;
  senderPubB64: string;
  senderNonce: string;
  boutiquePreviewName: string;
  snapshotBytes: number;
  expiresAtMs: number;
  endpoints: TransferEndpointHint[];
}

export interface EncryptedTransferChunk {
  sessionId: string;
  chunkIndex: number;
  totalChunks: number;
  ivB64: string;
  ciphertextB64: string;
  chunkSha256Hex: string;
}

export interface TransferCompatibilityResult {
  compatible: boolean;
  warning: string | null;
  error: string | null;
}

export interface StorageSpaceCheckResult {
  ok: boolean;
  availableBytes: number | null;
  requiredBytes: number;
  message: string;
}

export interface TransferIntegrityReport {
  ok: boolean;
  checksumVerified: boolean;
  countsVerified: boolean;
  relationalIntegrityVerified: boolean;
  counts: ShopTransferCounts;
  warnings: string[];
  errors: string[];
}

function cloneSafe<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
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

function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('Générateur aléatoire sécurisé indisponible sur cet appareil.');
  }
  crypto.getRandomValues(buf);
  return buf;
}

function sanitizeSafeImageUrl(url: string | undefined): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return '';
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeRecordsForShop<T extends { boutiqueId?: string }>(
  items: T[] | undefined,
  boutiqueId: string,
): T[] {
  if (!Array.isArray(items)) return [];
  return cloneSafe(items)
    .filter((item) => !item.boutiqueId || item.boutiqueId === boutiqueId)
    .map((item) => ({ ...item, boutiqueId }));
}

export function createCoherentShopSnapshot(params: {
  shop: PersistedIsolatedShop;
  localAccount?: LocalMerchantAccount | null;
  sourcePlatform?: PlatformRuntimeKind;
  nowIso?: string;
}): BoutikaDirectTransferEnvelope {
  const { shop, localAccount } = params;
  const boutiqueId = shop.boutiqueId || shop.boutique.id;
  if (!boutiqueId || boutiqueId === 'BTK-VIERGE') {
    throw new Error('Impossible de préparer un transfert pour une boutique vierge.');
  }

  const nowIso = params.nowIso || new Date().toISOString();
  const originalMode: AccountMode =
    shop.boutique.accountMode ?? shop.accountMode ?? (localAccount ? 'local' : 'google');

  const products = sanitizeRecordsForShop<BoutikaProduct>(shop.products, boutiqueId);
  const movements = sanitizeRecordsForShop<StockMovement>(shop.movements, boutiqueId);
  const sales = sanitizeRecordsForShop<BoutikaSale>(shop.sales, boutiqueId);
  const orders = sanitizeRecordsForShop<BoutikaOrder>(shop.orders, boutiqueId);
  const clients = sanitizeRecordsForShop<BoutikaClient>(shop.clients, boutiqueId);
  const expenses = sanitizeRecordsForShop<BoutikaExpense>(shop.expenses, boutiqueId);
  const memories = sanitizeRecordsForShop<BoutiqueMemoryEntry>(shop.memories, boutiqueId);
  const conversations = sanitizeRecordsForShop(shop.conversations ?? [], boutiqueId);
  const usageLogs = sanitizeRecordsForShop(shop.usageLogs ?? [], boutiqueId);

  // Ne jamais inclure de secret d'authentification (hash PIN, sel, tokens Firebase, ownerUid privé)
  const sanitizedOwnerProfile = {
    ...cloneSafe(shop.ownerProfile),
    passwordHash: null,
    passwordSalt: null,
  };

  const sanitizedBoutique = {
    ...cloneSafe(shop.boutique),
    id: boutiqueId,
    ownerUid: undefined,
    ownerAccountId: undefined,
    accountMode: originalMode,
  };

  const bundle: FullEncryptedShopBundle = {
    boutique: sanitizedBoutique,
    subscription: cloneSafe(shop.subscription),
    subscriptionPayments: cloneSafe(shop.subscriptionPayments ?? []),
    ownerProfile: sanitizedOwnerProfile,
    products,
    movements,
    sales,
    orders,
    clients,
    expenses,
    memories,
    conversations,
    usageLogs,
    digestSettings: cloneSafe(shop.digestSettings),
    digestLogs: cloneSafe(shop.digestLogs ?? []),
    unsupportedQuestions: cloneSafe(shop.unsupportedQuestions ?? []),
    accountMeta: localAccount
      ? {
          phoneDisplay: localAccount.phoneDisplay,
          phoneE164: localAccount.phoneE164,
          countryDialCode: localAccount.countryDialCode,
          ownerName: localAccount.ownerName,
          boutiqueName: localAccount.boutiqueName,
          city: localAccount.city,
          createdAt: localAccount.createdAt,
          accountMode: originalMode,
        }
      : {
          phoneDisplay: shop.boutique.phone || shop.ownerProfile.whatsappPhone || '',
          phoneE164: '',
          countryDialCode: '+226',
          ownerName: shop.boutique.ownerName || shop.ownerProfile.fullName || 'Commerçant',
          boutiqueName: shop.boutique.name,
          city: shop.boutique.city,
          createdAt: shop.boutique.createdAt || nowIso,
          accountMode: originalMode,
        },
    exportedAt: nowIso,
  };

  const canonicalBundleJson = JSON.stringify(bundle);
  const snapshotBytes = utf8ByteLength(canonicalBundleJson);
  const snapshotSha256Hex = sha256HexSync(canonicalBundleJson);

  const counts: ShopTransferCounts = {
    products: products.length,
    movements: movements.length,
    sales: sales.length,
    orders: orders.length,
    clients: clients.length,
    expenses: expenses.length,
    memories: memories.length,
    conversations: conversations.length,
    usageLogs: usageLogs.length,
  };

  return {
    format: DIRECT_TRANSFER_FORMAT,
    formatVersion: DIRECT_TRANSFER_VERSION,
    minCompatibleFormatVersion: MIN_COMPATIBLE_TRANSFER_FORMAT_VERSION,
    appVersion: APP_VERSION,
    protocol: DIRECT_TRANSFER_PROTOCOL,
    createdAt: nowIso,
    sourcePlatform: params.sourcePlatform ?? detectPlatformRuntime(),
    boutiqueId,
    boutiqueName: sanitizedBoutique.name,
    ownerName: sanitizedBoutique.ownerName || sanitizedOwnerProfile.fullName || 'Commerçant',
    city: sanitizedBoutique.city,
    phone: sanitizedBoutique.phone || sanitizedOwnerProfile.whatsappPhone || '',
    originalAccountMode: originalMode,
    counts,
    snapshotBytes,
    snapshotSha256Hex,
    bundle,
  };
}

export function evaluateTransferCompatibility(
  envelope: Pick<
    BoutikaDirectTransferEnvelope,
    'format' | 'formatVersion' | 'minCompatibleFormatVersion' | 'appVersion' | 'protocol'
  >,
  receiverAppVersion: string = APP_VERSION,
): TransferCompatibilityResult {
  if (envelope.format !== DIRECT_TRANSFER_FORMAT || envelope.protocol !== DIRECT_TRANSFER_PROTOCOL) {
    return {
      compatible: false,
      warning: null,
      error: 'Format de transfert non reconnu par BOUTIKA-GESTION.',
    };
  }

  if (
    typeof envelope.formatVersion !== 'number' ||
    envelope.formatVersion < MIN_COMPATIBLE_TRANSFER_FORMAT_VERSION ||
    envelope.minCompatibleFormatVersion > MAX_COMPATIBLE_TRANSFER_FORMAT_VERSION
  ) {
    return {
      compatible: false,
      warning: null,
      error: `Version de transfert incompatible (source v${envelope.appVersion}, format v${envelope.formatVersion}). Mettez à jour BOUTIKA-GESTION sur les deux appareils ou utilisez un fichier .boutika.`,
    };
  }

  if (envelope.formatVersion > MAX_COMPATIBLE_TRANSFER_FORMAT_VERSION) {
    return {
      compatible: false,
      warning: null,
      error: `Cette boutique provient d’une version plus récente de BOUTIKA-GESTION (v${envelope.appVersion}). Mettez à jour ce nouvel appareil avant de recevoir la boutique.`,
    };
  }

  const versionCmp = compareSemver(envelope.appVersion, receiverAppVersion);
  if (versionCmp > 0) {
    return {
      compatible: true,
      warning: `L’ancien téléphone utilise une version plus récente (v${envelope.appVersion} vs v${receiverAppVersion}), mais le format des données reste compatible.`,
      error: null,
    };
  }

  return { compatible: true, warning: null, error: null };
}

export function computeRequiredStorageBytesForTransfer(snapshotBytes: number): number {
  return Math.max(128 * 1024, Math.ceil(snapshotBytes * 2.5));
}

export function formatBytesCompactFr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 Ko';
  if (bytes < 1024) return `${Math.round(bytes)} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function checkAvailableStorageForTransfer(params: {
  snapshotBytes: number;
  availableBytes: number | null;
}): StorageSpaceCheckResult {
  const safeSnapshotBytes =
    typeof params.snapshotBytes === 'number' && Number.isFinite(params.snapshotBytes) && params.snapshotBytes >= 0
      ? params.snapshotBytes
      : 0;
  const requiredBytes = computeRequiredStorageBytesForTransfer(safeSnapshotBytes);
  if (params.availableBytes === null || !Number.isFinite(params.availableBytes)) {
    return {
      ok: true,
      availableBytes: null,
      requiredBytes,
      message: 'Espace disque estimé suffisant pour la réception.',
    };
  }
  if (params.availableBytes < requiredBytes) {
    return {
      ok: false,
      availableBytes: params.availableBytes,
      requiredBytes,
      message: `Espace de stockage insuffisant sur ce téléphone (${formatBytesCompactFr(params.availableBytes)} disponible, au moins ${formatBytesCompactFr(requiredBytes)} requis). Libérez de l’espace puis réessayez.`,
    };
  }
  return {
    ok: true,
    availableBytes: params.availableBytes,
    requiredBytes,
    message: `Espace disponible suffisant (${formatBytesCompactFr(params.availableBytes)}).`,
  };
}

export function verifyTransferredShopIntegrity(
  envelope: BoutikaDirectTransferEnvelope,
): TransferIntegrityReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!envelope || typeof envelope !== 'object' || !envelope.bundle) {
    return {
      ok: false,
      checksumVerified: false,
      countsVerified: false,
      relationalIntegrityVerified: false,
      counts: {
        products: 0,
        movements: 0,
        sales: 0,
        orders: 0,
        clients: 0,
        expenses: 0,
        memories: 0,
        conversations: 0,
        usageLogs: 0,
      },
      warnings: [],
      errors: ['Paquet de données transféré vide ou illisible.'],
    };
  }

  const b = envelope.bundle;
  const canonicalBundleJson = JSON.stringify(b);
  const actualSha = sha256HexSync(canonicalBundleJson);
  const checksumVerified = constantTimeEqual(actualSha, envelope.snapshotSha256Hex);
  if (!checksumVerified) {
    errors.push('Contrôle d’intégrité cryptographique (SHA-256) échoué : données altérées.');
  }

  const actualCounts: ShopTransferCounts = {
    products: Array.isArray(b.products) ? b.products.length : 0,
    movements: Array.isArray(b.movements) ? b.movements.length : 0,
    sales: Array.isArray(b.sales) ? b.sales.length : 0,
    orders: Array.isArray(b.orders) ? b.orders.length : 0,
    clients: Array.isArray(b.clients) ? b.clients.length : 0,
    expenses: Array.isArray(b.expenses) ? b.expenses.length : 0,
    memories: Array.isArray(b.memories) ? b.memories.length : 0,
    conversations: Array.isArray(b.conversations) ? b.conversations.length : 0,
    usageLogs: Array.isArray(b.usageLogs) ? b.usageLogs.length : 0,
  };

  const countsVerified =
    actualCounts.products === envelope.counts.products &&
    actualCounts.movements === envelope.counts.movements &&
    actualCounts.sales === envelope.counts.sales &&
    actualCounts.orders === envelope.counts.orders &&
    actualCounts.clients === envelope.counts.clients &&
    actualCounts.expenses === envelope.counts.expenses &&
    actualCounts.memories === envelope.counts.memories;

  if (!countsVerified) {
    errors.push('Le nombre d’enregistrements reçus ne correspond pas au manifeste du téléphone source.');
  }

  let relationalIntegrityVerified = true;
  if (!b.boutique?.id?.trim() || !b.boutique?.name?.trim()) {
    relationalIntegrityVerified = false;
    errors.push('Identifiant ou nom de boutique manquant dans les données reçues.');
  }

  const expectedId = envelope.boutiqueId;
  const checkCollectionBoutiqueId = (label: string, list: Array<{ boutiqueId?: string }>) => {
    for (const item of list) {
      if (item.boutiqueId !== expectedId) {
        relationalIntegrityVerified = false;
        errors.push(`Fuite ou incohérence d’identifiant boutique dans ${label}.`);
        break;
      }
    }
  };

  checkCollectionBoutiqueId('produits', b.products ?? []);
  checkCollectionBoutiqueId('mouvements de stock', b.movements ?? []);
  checkCollectionBoutiqueId('ventes', b.sales ?? []);
  checkCollectionBoutiqueId('commandes', b.orders ?? []);
  checkCollectionBoutiqueId('clients', b.clients ?? []);
  checkCollectionBoutiqueId('dépenses', b.expenses ?? []);
  checkCollectionBoutiqueId('mémoire boutique', b.memories ?? []);

  const productIds = new Set((b.products ?? []).map((p) => p.id));
  for (const prod of b.products ?? []) {
    if (
      !prod ||
      typeof prod.id !== 'string' ||
      !prod.id.trim() ||
      typeof prod.name !== 'string' ||
      !prod.name.trim() ||
      !Number.isFinite(prod.sellingPrice)
    ) {
      relationalIntegrityVerified = false;
      errors.push('Article invalide ou incomplet détecté dans le catalogue.');
      break;
    }
  }
  for (const sale of b.sales ?? []) {
    if (!Number.isFinite(sale.total) || !Array.isArray(sale.items)) {
      relationalIntegrityVerified = false;
      errors.push(`Vente corrompue détectée (${sale.id}).`);
      break;
    }
  }
  for (const exp of b.expenses ?? []) {
    if (!exp || typeof exp.id !== 'string' || !Number.isFinite(exp.amount)) {
      relationalIntegrityVerified = false;
      errors.push('Dépense invalide ou corrompue détectée.');
      break;
    }
  }
  let orphanMovementCount = 0;
  for (const mv of b.movements ?? []) {
    if (mv.productId && !productIds.has(mv.productId)) {
      orphanMovementCount += 1;
    }
  }
  if (orphanMovementCount > 0) {
    warnings.push(
      `${orphanMovementCount} mouvement(s) historique(s) portent sur d’anciens produits archivés.`,
    );
  }

  return {
    ok: errors.length === 0 && checksumVerified && countsVerified && relationalIntegrityVerified,
    checksumVerified,
    countsVerified,
    relationalIntegrityVerified,
    counts: actualCounts,
    warnings,
    errors,
  };
}

export function envelopeToRestoredShopRecord(params: {
  envelope: BoutikaDirectTransferEnvelope;
  keepOriginalBoutiqueId?: boolean;
  targetAccountId?: string | null;
}): {
  shop: PersistedIsolatedShop;
  requiresGoogleReconnectOption: boolean;
} {
  const { envelope } = params;
  const bundle = cloneSafe(envelope.bundle);
  const nowIso = new Date().toISOString();
  const targetBoutiqueId = params.keepOriginalBoutiqueId !== false ? envelope.boutiqueId : bundle.boutique.id;

  const shop: PersistedIsolatedShop = {
    boutiqueId: targetBoutiqueId,
    accountId: params.targetAccountId ?? null,
    accountMode: 'local',
    boutique: {
      ...bundle.boutique,
      id: targetBoutiqueId,
      ownerUid: undefined,
      ownerAccountId: params.targetAccountId ?? undefined,
      accountMode: 'local',
    },
    subscription: bundle.subscription,
    subscriptionPayments: bundle.subscriptionPayments ?? [],
    ownerProfile: {
      ...bundle.ownerProfile,
      passwordHash: null,
      passwordSalt: null,
    },
    products: bundle.products.map((p) => ({
      ...p,
      boutiqueId: targetBoutiqueId,
      imageUrl: sanitizeSafeImageUrl(p.imageUrl),
    })),
    movements: bundle.movements.map((m) => ({ ...m, boutiqueId: targetBoutiqueId })),
    sales: bundle.sales.map((s) => ({ ...s, boutiqueId: targetBoutiqueId })),
    orders: bundle.orders.map((o) => ({ ...o, boutiqueId: targetBoutiqueId })),
    clients: bundle.clients.map((c) => ({ ...c, boutiqueId: targetBoutiqueId })),
    expenses: bundle.expenses.map((e) => ({ ...e, boutiqueId: targetBoutiqueId })),
    memories: bundle.memories.map((m) => ({ ...m, boutiqueId: targetBoutiqueId })),
    conversations: (bundle.conversations ?? []).map((c) => ({ ...c, boutiqueId: targetBoutiqueId })),
    usageLogs: (bundle.usageLogs ?? []).map((u) => ({ ...u, boutiqueId: targetBoutiqueId })),
    digestSettings: bundle.digestSettings,
    digestLogs: bundle.digestLogs ?? [],
    unsupportedQuestions: bundle.unsupportedQuestions ?? [],
    shopLock: createDefaultShopLockConfig(),
    lastBackupAt: envelope.createdAt || nowIso,
    updatedAt: nowIso,
  };

  return {
    shop,
    requiresGoogleReconnectOption: envelope.originalAccountMode === 'google',
  };
}

export function generateTemporaryPairingCode(): string {
  const bytes = randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += String(bytes[i] % 10);
  }
  return code;
}

export function formatPairingCodeDisplay(code: string): string {
  const clean = code.replace(/\s+/g, '');
  if (clean.length === 6) {
    return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  }
  return clean;
}

export function generateTransferSessionId(): string {
  return `XFER-${bytesToHex(randomBytes(6)).toUpperCase()}`;
}

export function generateEphemeralDeviceId(): string {
  return `DEV-${bytesToHex(randomBytes(5)).toUpperCase()}`;
}

export interface EphemeralKeyMaterial {
  mode: 'ecdh-p256' | 'nonce-mix-v1';
  publicB64: string;
  ecdhKeyPair?: CryptoKeyPair;
  secretFallbackHex?: string;
}

export async function generateEphemeralKeyMaterial(): Promise<EphemeralKeyMaterial> {
  if (
    typeof crypto !== 'undefined' &&
    crypto.subtle &&
    typeof crypto.subtle.generateKey === 'function' &&
    typeof crypto.subtle.exportKey === 'function'
  ) {
    try {
      const keyPair = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits'],
      );
      const spki = await crypto.subtle.exportKey('spki', keyPair.publicKey);
      return {
        mode: 'ecdh-p256',
        publicB64: uint8ToBase64(new Uint8Array(spki)),
        ecdhKeyPair: keyPair,
      };
    } catch {
      // Fallback ci-dessous si ECDH P-256 indisponible
    }
  }
  const secretFallbackHex = bytesToHex(randomBytes(32));
  const pubToken = sha256HexSync(`boutika-xfer-pub:${secretFallbackHex}`);
  return {
    mode: 'nonce-mix-v1',
    publicB64: uint8ToBase64(new TextEncoder().encode(pubToken)),
    secretFallbackHex,
  };
}

export interface DerivedTransferSessionKeys {
  authKeyHex: string;
  aesKeyBytes: Uint8Array;
  sasCode: string;
}

export async function deriveSessionKeysForPairing(params: {
  sessionId: string;
  pairingCode: string;
  senderNonce: string;
  receiverNonce: string;
  senderDeviceId: string;
  receiverDeviceId: string;
  myMaterial: EphemeralKeyMaterial;
  peerPubB64: string;
  senderPubB64: string;
  receiverPubB64: string;
}): Promise<DerivedTransferSessionKeys> {
  const cleanCode = params.pairingCode.replace(/\s+/g, '').trim();
  let sharedSecretHex = '';

  if (
    params.myMaterial.mode === 'ecdh-p256' &&
    params.myMaterial.ecdhKeyPair &&
    typeof crypto !== 'undefined' &&
    crypto.subtle
  ) {
    try {
      const peerSpki = base64ToUint8(params.peerPubB64);
      const peerPubKey = await crypto.subtle.importKey(
        'spki',
        toArrayBuffer(peerSpki),
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        [],
      );
      const bits = await crypto.subtle.deriveBits(
        { name: 'ECDH', public: peerPubKey },
        params.myMaterial.ecdhKeyPair.privateKey,
        256,
      );
      sharedSecretHex = bytesToHex(new Uint8Array(bits));
    } catch {
      sharedSecretHex = '';
    }
  }

  const transcript = [
    DIRECT_TRANSFER_PROTOCOL,
    params.sessionId,
    cleanCode,
    params.senderNonce,
    params.receiverNonce,
    params.senderDeviceId,
    params.receiverDeviceId,
    params.senderPubB64,
    params.receiverPubB64,
    sharedSecretHex,
  ].join('|');

  const rootHex = sha256HexSync(`ROOT:${transcript}`);
  const authKeyHex = sha256HexSync(`AUTH:${rootHex}:${cleanCode}`);
  const encKeyHex = sha256HexSync(`ENC:${rootHex}:${params.sessionId}`);
  const sasRaw = sha256HexSync(`SAS:${rootHex}:${params.senderNonce}:${params.receiverNonce}`);

  const aesKeyBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    aesKeyBytes[i] = parseInt(encKeyHex.slice(i * 2, i * 2 + 2), 16);
  }

  const sasCode = sasRaw.slice(0, 4).toUpperCase();
  return { authKeyHex, aesKeyBytes, sasCode };
}

export function computePeerAuthProof(params: {
  role: 'sender' | 'receiver';
  authKeyHex: string;
  sessionId: string;
  senderNonce: string;
  receiverNonce: string;
  senderDeviceId: string;
  receiverDeviceId: string;
}): string {
  return sha256HexSync(
    `${params.role.toUpperCase()}-PROOF|${params.authKeyHex}|${params.sessionId}|${params.senderNonce}|${params.receiverNonce}|${params.senderDeviceId}|${params.receiverDeviceId}`,
  );
}

export function verifyPeerAuthProof(params: {
  providedProof: string;
  expectedRole: 'sender' | 'receiver';
  authKeyHex: string;
  sessionId: string;
  senderNonce: string;
  receiverNonce: string;
  senderDeviceId: string;
  receiverDeviceId: string;
}): boolean {
  const expected = computePeerAuthProof({
    role: params.expectedRole,
    authKeyHex: params.authKeyHex,
    sessionId: params.sessionId,
    senderNonce: params.senderNonce,
    receiverNonce: params.receiverNonce,
    senderDeviceId: params.senderDeviceId,
    receiverDeviceId: params.receiverDeviceId,
  });
  return constantTimeEqual(params.providedProof, expected);
}

export function buildQrDiscoveryPayload(params: {
  sessionId: string;
  senderDeviceId: string;
  senderDeviceName: string;
  senderPubB64: string;
  senderNonce: string;
  boutiquePreviewName: string;
  snapshotBytes: number;
  expiresAtMs: number;
  endpoints: TransferEndpointHint[];
}): { payload: TransferQrDiscoveryPayload; qrString: string } {
  const payload: TransferQrDiscoveryPayload = {
    v: 1,
    protocol: DIRECT_TRANSFER_PROTOCOL,
    sessionId: params.sessionId,
    senderDeviceId: params.senderDeviceId,
    senderDeviceName: params.senderDeviceName,
    senderPubB64: params.senderPubB64,
    senderNonce: params.senderNonce,
    boutiquePreviewName: params.boutiquePreviewName,
    snapshotBytes: params.snapshotBytes,
    expiresAtMs: params.expiresAtMs,
    endpoints: params.endpoints,
  };
  return {
    payload,
    qrString: JSON.stringify(payload),
  };
}

export function parseQrDiscoveryPayload(
  raw: string,
): { ok: true; payload: TransferQrDiscoveryPayload } | { ok: false; error: string } {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'Code QR ou contenu de connexion vide.' };
  }
  try {
    const parsed = JSON.parse(trimmed) as Partial<TransferQrDiscoveryPayload>;
    if (
      parsed.v !== 1 ||
      parsed.protocol !== DIRECT_TRANSFER_PROTOCOL ||
      typeof parsed.sessionId !== 'string' ||
      !parsed.sessionId.trim() ||
      typeof parsed.senderDeviceId !== 'string' ||
      !parsed.senderDeviceId.trim() ||
      typeof parsed.senderPubB64 !== 'string' ||
      !parsed.senderPubB64.trim() ||
      typeof parsed.senderNonce !== 'string' ||
      !parsed.senderNonce.trim() ||
      typeof parsed.expiresAtMs !== 'number' ||
      !Number.isFinite(parsed.expiresAtMs)
    ) {
      return {
        ok: false,
        error: 'Ce QR code n’est pas un code de transfert BOUTIKA-GESTION valide.',
      };
    }

    const sanitizedEndpoints: TransferEndpointHint[] = Array.isArray(parsed.endpoints)
      ? parsed.endpoints
          .filter((ep): ep is TransferEndpointHint => {
            if (!ep || typeof ep !== 'object') return false;
            if (!ALLOWED_ENDPOINT_TRANSPORTS.has(ep.transport)) return false;
            if (
              ep.port !== undefined &&
              (!Number.isInteger(ep.port) || ep.port < 1 || ep.port > 65535)
            ) {
              return false;
            }
            if (ep.host !== undefined && (typeof ep.host !== 'string' || !ep.host.trim())) {
              return false;
            }
            return true;
          })
          .map((ep) => ({
            transport: ep.transport,
            label: typeof ep.label === 'string' && ep.label.trim() ? ep.label.trim() : ep.transport,
            host: typeof ep.host === 'string' ? ep.host.trim() : undefined,
            port: typeof ep.port === 'number' ? ep.port : undefined,
            serviceName: typeof ep.serviceName === 'string' ? ep.serviceName.trim() : undefined,
            deviceAddress:
              typeof ep.deviceAddress === 'string' ? ep.deviceAddress.trim() : undefined,
          }))
      : [];

    return {
      ok: true,
      payload: {
        v: 1,
        protocol: DIRECT_TRANSFER_PROTOCOL,
        sessionId: parsed.sessionId.trim(),
        senderDeviceId: parsed.senderDeviceId.trim(),
        senderDeviceName:
          typeof parsed.senderDeviceName === 'string' && parsed.senderDeviceName.trim()
            ? parsed.senderDeviceName.trim()
            : 'Téléphone BOUTIKA',
        senderPubB64: parsed.senderPubB64.trim(),
        senderNonce: parsed.senderNonce.trim(),
        boutiquePreviewName:
          typeof parsed.boutiquePreviewName === 'string' && parsed.boutiquePreviewName.trim()
            ? parsed.boutiquePreviewName.trim()
            : 'Boutique BOUTIKA',
        snapshotBytes:
          typeof parsed.snapshotBytes === 'number' &&
          Number.isFinite(parsed.snapshotBytes) &&
          parsed.snapshotBytes >= 0
            ? parsed.snapshotBytes
            : 0,
        expiresAtMs: parsed.expiresAtMs,
        endpoints: sanitizedEndpoints,
      },
    };
  } catch {
    return {
      ok: false,
      error: 'QR code illisible. Scannez à nouveau le QR affiché sur l’ancien téléphone.',
    };
  }
}

async function importAesGcmKey(aesKeyBytes: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Web Crypto AES-256-GCM indisponible pour chiffrer le transfert.');
  }
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(aesKeyBytes),
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function encryptTransferEnvelopeToChunks(params: {
  envelope: BoutikaDirectTransferEnvelope;
  sessionId: string;
  aesKeyBytes: Uint8Array;
  chunkSizeBytes?: number;
}): Promise<EncryptedTransferChunk[]> {
  const rawBytes = new TextEncoder().encode(JSON.stringify(params.envelope));
  const chunkSize = Math.max(4 * 1024, params.chunkSizeBytes ?? DEFAULT_TRANSFER_CHUNK_SIZE_BYTES);
  const totalChunks = Math.max(1, Math.ceil(rawBytes.length / chunkSize));
  const aesKey = await importAesGcmKey(params.aesKeyBytes, ['encrypt']);

  const chunks: EncryptedTransferChunk[] = [];
  for (let i = 0; i < totalChunks; i += 1) {
    const start = i * chunkSize;
    const end = Math.min(rawBytes.length, start + chunkSize);
    const slice = rawBytes.subarray(start, end);
    const iv = randomBytes(12);
    const aad = new TextEncoder().encode(`${params.sessionId}|${i}|${totalChunks}`);
    const encrypted = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
      },
      aesKey,
      toArrayBuffer(slice),
    );
    const ciphertextB64 = uint8ToBase64(new Uint8Array(encrypted));
    const ivB64 = uint8ToBase64(iv);
    chunks.push({
      sessionId: params.sessionId,
      chunkIndex: i,
      totalChunks,
      ivB64,
      ciphertextB64,
      chunkSha256Hex: sha256HexSync(`${params.sessionId}|${i}|${totalChunks}|${ivB64}|${ciphertextB64}`),
    });
  }
  return chunks;
}

export async function decryptAndAssembleChunks(params: {
  chunks: EncryptedTransferChunk[];
  sessionId: string;
  aesKeyBytes: Uint8Array;
}): Promise<
  | { ok: true; envelope: BoutikaDirectTransferEnvelope; integrity: TransferIntegrityReport }
  | { ok: false; error: string; integrity?: TransferIntegrityReport }
> {
  if (!params.chunks || params.chunks.length === 0) {
    return { ok: false, error: 'Aucun bloc de données reçu.' };
  }

  const totalChunks = params.chunks[0].totalChunks;
  if (
    !Number.isInteger(totalChunks) ||
    totalChunks <= 0 ||
    totalChunks > MAX_TRANSFER_CHUNKS
  ) {
    return {
      ok: false,
      error: 'Nombre total de blocs invalide ou hors limite.',
    };
  }
  if (params.chunks.length !== totalChunks) {
    return {
      ok: false,
      error: `Transfert incomplet (${params.chunks.length}/${totalChunks} blocs reçus). Reprenez le transfert.`,
    };
  }

  const ordered = [...params.chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const aesKey = await importAesGcmKey(params.aesKeyBytes, ['decrypt']);
  const plainParts: Uint8Array[] = [];
  let totalPlainLength = 0;

  for (let i = 0; i < totalChunks; i += 1) {
    const chunk = ordered[i];
    if (
      chunk.sessionId !== params.sessionId ||
      chunk.chunkIndex !== i ||
      chunk.totalChunks !== totalChunks
    ) {
      return {
        ok: false,
        error: `Bloc de données hors séquence ou invalide (bloc ${i + 1}).`,
      };
    }

    const expectedChunkSha = sha256HexSync(
      `${chunk.sessionId}|${chunk.chunkIndex}|${chunk.totalChunks}|${chunk.ivB64}|${chunk.ciphertextB64}`,
    );
    if (!constantTimeEqual(expectedChunkSha, chunk.chunkSha256Hex)) {
      return {
        ok: false,
        error: `Bloc ${i + 1} corrompu pendant le transfert.`,
      };
    }

    try {
      const iv = base64ToUint8(chunk.ivB64);
      const cipher = base64ToUint8(chunk.ciphertextB64);
      const aad = new TextEncoder().encode(`${params.sessionId}|${i}|${totalChunks}`);
      const plainBuf = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(iv),
          additionalData: toArrayBuffer(aad),
        },
        aesKey,
        toArrayBuffer(cipher),
      );
      const bytes = new Uint8Array(plainBuf);
      plainParts.push(bytes);
      totalPlainLength += bytes.length;
    } catch {
      return {
        ok: false,
        error: `Échec du déchiffrement authentifié au bloc ${i + 1} : clé de session invalide ou données altérées.`,
      };
    }
  }

  const combined = new Uint8Array(totalPlainLength);
  let offset = 0;
  for (const part of plainParts) {
    combined.set(part, offset);
    offset += part.length;
  }

  let parsedEnvelope: BoutikaDirectTransferEnvelope;
  try {
    const jsonText = new TextDecoder().decode(combined);
    parsedEnvelope = JSON.parse(jsonText) as BoutikaDirectTransferEnvelope;
  } catch {
    return {
      ok: false,
      error: 'Données déchiffrées impossibles à décoder.',
    };
  }

  const compat = evaluateTransferCompatibility(parsedEnvelope);
  if (!compat.compatible) {
    return { ok: false, error: compat.error || 'Version de transfert incompatible.' };
  }

  const integrity = verifyTransferredShopIntegrity(parsedEnvelope);
  if (!integrity.ok) {
    return {
      ok: false,
      error: integrity.errors[0] || 'Vérification d’intégrité après transfert échouée.',
      integrity,
    };
  }

  return { ok: true, envelope: parsedEnvelope, integrity };
}

export class ResumableChunkAssembler {
  private readonly sessionId: string;
  private expectedTotalChunks: number | null = null;
  private readonly received = new Map<number, EncryptedTransferChunk>();

  constructor(sessionId: string, initialChunks: EncryptedTransferChunk[] = []) {
    this.sessionId = sessionId;
    for (const c of initialChunks) {
      this.acceptChunk(c);
    }
  }

  acceptChunk(chunk: EncryptedTransferChunk): { accepted: boolean; reason?: string } {
    if (chunk.sessionId !== this.sessionId) {
      return { accepted: false, reason: 'Identifiant de session différent.' };
    }
    if (
      !Number.isInteger(chunk.totalChunks) ||
      !Number.isInteger(chunk.chunkIndex) ||
      chunk.totalChunks <= 0 ||
      chunk.totalChunks > MAX_TRANSFER_CHUNKS ||
      chunk.chunkIndex < 0 ||
      chunk.chunkIndex >= chunk.totalChunks
    ) {
      return { accepted: false, reason: 'Index ou volume de blocs invalide.' };
    }
    if (this.expectedTotalChunks !== null && this.expectedTotalChunks !== chunk.totalChunks) {
      return { accepted: false, reason: 'Nombre total de blocs incohérent.' };
    }
    const expectedSha = sha256HexSync(
      `${chunk.sessionId}|${chunk.chunkIndex}|${chunk.totalChunks}|${chunk.ivB64}|${chunk.ciphertextB64}`,
    );
    if (!constantTimeEqual(expectedSha, chunk.chunkSha256Hex)) {
      return { accepted: false, reason: 'Somme de contrôle du bloc invalide.' };
    }
    this.expectedTotalChunks = chunk.totalChunks;
    this.received.set(chunk.chunkIndex, chunk);
    return { accepted: true };
  }

  getReceivedCount(): number {
    return this.received.size;
  }

  getTotalChunks(): number {
    return this.expectedTotalChunks ?? 0;
  }

  getMissingChunkIndices(): number[] {
    if (this.expectedTotalChunks === null) return [];
    const missing: number[] = [];
    for (let i = 0; i < this.expectedTotalChunks; i += 1) {
      if (!this.received.has(i)) missing.push(i);
    }
    return missing;
  }

  isComplete(): boolean {
    return (
      this.expectedTotalChunks !== null &&
      this.expectedTotalChunks > 0 &&
      this.received.size === this.expectedTotalChunks
    );
  }

  getOrderedChunks(): EncryptedTransferChunk[] {
    return Array.from(this.received.values()).sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  reset(): void {
    this.expectedTotalChunks = null;
    this.received.clear();
  }
}
