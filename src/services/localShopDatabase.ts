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
  LocalMerchantAccount,
  LocalSessionRecord,
  OwnerProfileRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionRecord,
  UnsupportedQuestionEntry,
} from '../types/boutika';
import type { DailyDigestSettings } from '../utils/digestSchedule';
import { safeLoad, safeSave, safeRemove } from '../utils/safeStorage';
import { createDefaultShopLockConfig, type ShopLockConfig } from '../utils/shopLock';

export const LOCAL_SESSION_STORAGE_KEY = 'boutika-local-session-v2';
const LEGACY_STORAGE_KEYS = ['boutika-local-state-v1', 'boutika-demo-state-v1'] as const;
const LEGACY_LOCK_KEY = 'boutika-shop-lock-v1';
const DB_NAME = 'boutika-local-v2';
const DB_VERSION = 1;

export interface PersistedIsolatedShop {
  boutiqueId: string;
  accountId: string | null;
  accountMode: AccountMode;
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
  shopLock: ShopLockConfig;
  lastBackupAt: string | null;
  updatedAt: string;
}

export interface LocalShopDbDriver {
  getAccount(accountId: string): Promise<LocalMerchantAccount | null>;
  getAccountByPhone(phoneE164: string): Promise<LocalMerchantAccount | null>;
  listAccounts(): Promise<LocalMerchantAccount[]>;
  putAccount(account: LocalMerchantAccount): Promise<void>;
  getShop(boutiqueId: string): Promise<PersistedIsolatedShop | null>;
  listShops(): Promise<PersistedIsolatedShop[]>;
  putShop(shop: PersistedIsolatedShop): Promise<void>;
  deleteShop(boutiqueId: string): Promise<void>;
  getMeta<T>(key: string): Promise<T | null>;
  putMeta(key: string, value: unknown): Promise<void>;
  deleteMeta(key: string): Promise<void>;
}

function cloneRecord<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createMemoryLocalDbDriver(): LocalShopDbDriver {
  const accounts = new Map<string, LocalMerchantAccount>();
  const shops = new Map<string, PersistedIsolatedShop>();
  const meta = new Map<string, unknown>();

  return {
    async getAccount(accountId) {
      const hit = accounts.get(accountId);
      return hit ? cloneRecord(hit) : null;
    },
    async getAccountByPhone(phoneE164) {
      for (const acc of accounts.values()) {
        if (acc.phoneE164 === phoneE164) {
          return cloneRecord(acc);
        }
      }
      return null;
    },
    async listAccounts() {
      return Array.from(accounts.values()).map((a) => cloneRecord(a));
    },
    async putAccount(account) {
      accounts.set(account.accountId, cloneRecord(account));
    },
    async getShop(boutiqueId) {
      const hit = shops.get(boutiqueId);
      return hit ? cloneRecord(hit) : null;
    },
    async listShops() {
      return Array.from(shops.values()).map((s) => cloneRecord(s));
    },
    async putShop(shop) {
      shops.set(shop.boutiqueId, cloneRecord(shop));
    },
    async deleteShop(boutiqueId) {
      shops.delete(boutiqueId);
    },
    async getMeta<T>(key: string) {
      if (!meta.has(key)) return null;
      return cloneRecord(meta.get(key) as T);
    },
    async putMeta(key, value) {
      meta.set(key, cloneRecord(value));
    },
    async deleteMeta(key) {
      meta.delete(key);
    },
  };
}

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('accounts')) {
          db.createObjectStore('accounts', { keyPath: 'accountId' });
        }
        if (!db.objectStoreNames.contains('shops')) {
          db.createObjectStore('shops', { keyPath: 'boutiqueId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    } catch (err) {
      reject(err);
    }
  });
}

let activeLocalShopMemoryFallback = false;

function createIndexedDbDriver(fallback: LocalShopDbDriver): LocalShopDbDriver {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const markMemoryFallback = () => {
    activeLocalShopMemoryFallback = true;
  };

  const getDb = async (): Promise<IDBDatabase | null> => {
    if (typeof indexedDB === 'undefined') {
      markMemoryFallback();
      return null;
    }
    if (!dbPromise) {
      dbPromise = openIndexedDb();
    }
    try {
      return await dbPromise;
    } catch {
      dbPromise = null;
      markMemoryFallback();
      return null;
    }
  };

  const withStore = async <T>(
    storeName: 'accounts' | 'shops' | 'meta',
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<{ usedIdb: true; value: T } | { usedIdb: false }> => {
    const db = await getDb();
    if (!db) {
      markMemoryFallback();
      return { usedIdb: false };
    }
    return new Promise((resolve) => {
      let settled = false;
      let requestValue: T;
      let requestSucceeded = false;

      const useFallback = () => {
        if (settled) return;
        settled = true;
        markMemoryFallback();
        resolve({ usedIdb: false });
      };

      try {
        const tx = db.transaction(storeName, mode);
        tx.oncomplete = () => {
          if (settled) return;
          if (!requestSucceeded) {
            useFallback();
            return;
          }
          settled = true;
          resolve({ usedIdb: true, value: requestValue });
        };
        tx.onerror = () => markMemoryFallback();
        tx.onabort = useFallback;

        const req = run(tx.objectStore(storeName));
        req.onsuccess = () => {
          requestValue = req.result;
          requestSucceeded = true;
        };
        req.onerror = () => markMemoryFallback();
      } catch {
        useFallback();
      }
    });
  };

  return {
    async getAccount(accountId) {
      const res = await withStore<LocalMerchantAccount | undefined>('accounts', 'readonly', (s) =>
        s.get(accountId),
      );
      if (res.usedIdb) return res.value ? cloneRecord(res.value) : null;
      return fallback.getAccount(accountId);
    },
    async getAccountByPhone(phoneE164) {
      const res = await withStore<LocalMerchantAccount[]>('accounts', 'readonly', (s) => s.getAll());
      if (res.usedIdb) {
        const match = (res.value ?? []).find((a) => a.phoneE164 === phoneE164);
        return match ? cloneRecord(match) : null;
      }
      return fallback.getAccountByPhone(phoneE164);
    },
    async listAccounts() {
      const res = await withStore<LocalMerchantAccount[]>('accounts', 'readonly', (s) => s.getAll());
      if (res.usedIdb) return (res.value ?? []).map((a) => cloneRecord(a));
      return fallback.listAccounts();
    },
    async putAccount(account) {
      const clean = cloneRecord(account);
      const res = await withStore<IDBValidKey>('accounts', 'readwrite', (s) => s.put(clean));
      if (!res.usedIdb) await fallback.putAccount(clean);
    },
    async getShop(boutiqueId) {
      const res = await withStore<PersistedIsolatedShop | undefined>('shops', 'readonly', (s) =>
        s.get(boutiqueId),
      );
      if (res.usedIdb) return res.value ? cloneRecord(res.value) : null;
      return fallback.getShop(boutiqueId);
    },
    async listShops() {
      const res = await withStore<PersistedIsolatedShop[]>('shops', 'readonly', (s) => s.getAll());
      if (res.usedIdb) return (res.value ?? []).map((shop) => cloneRecord(shop));
      return fallback.listShops();
    },
    async putShop(shop) {
      const clean = cloneRecord(shop);
      const res = await withStore<IDBValidKey>('shops', 'readwrite', (s) => s.put(clean));
      if (!res.usedIdb) await fallback.putShop(clean);
    },
    async deleteShop(boutiqueId) {
      const res = await withStore<undefined>('shops', 'readwrite', (s) => s.delete(boutiqueId));
      if (!res.usedIdb) await fallback.deleteShop(boutiqueId);
    },
    async getMeta<T>(key: string) {
      const res = await withStore<{ key: string; value: T } | undefined>('meta', 'readonly', (s) =>
        s.get(key),
      );
      if (res.usedIdb) return res.value ? cloneRecord(res.value.value) : null;
      return fallback.getMeta<T>(key);
    },
    async putMeta(key, value) {
      const clean = cloneRecord(value);
      const res = await withStore<IDBValidKey>('meta', 'readwrite', (s) =>
        s.put({ key, value: clean }),
      );
      if (!res.usedIdb) await fallback.putMeta(key, clean);
    },
    async deleteMeta(key) {
      const res = await withStore<undefined>('meta', 'readwrite', (s) => s.delete(key));
      if (!res.usedIdb) await fallback.deleteMeta(key);
    },
  };
}

const defaultMemoryFallback = createMemoryLocalDbDriver();
let activeDriver: LocalShopDbDriver = createIndexedDbDriver(defaultMemoryFallback);

export function getLocalShopDbDriver(): LocalShopDbDriver {
  return activeDriver;
}

/** True after the active IndexedDB driver has had to use its volatile in-memory fallback. */
export function isLocalShopStorageUsingMemoryFallback(): boolean {
  return activeLocalShopMemoryFallback;
}

export function setLocalShopDbDriver(driver: LocalShopDbDriver | null): void {
  activeLocalShopMemoryFallback = false;
  activeDriver = driver ?? createIndexedDbDriver(createMemoryLocalDbDriver());
}

function isLocalSessionRecord(u: unknown): u is LocalSessionRecord {
  if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
  const r = u as Record<string, unknown>;
  return (
    typeof r.activeAccountId === 'string' &&
    r.activeAccountId.length > 0 &&
    typeof r.activeBoutiqueId === 'string' &&
    r.activeBoutiqueId.length > 0 &&
    typeof r.signedInAt === 'string'
  );
}

export function readSyncLocalSession(): LocalSessionRecord | null {
  return safeLoad(LOCAL_SESSION_STORAGE_KEY, isLocalSessionRecord);
}

export async function getActiveLocalSession(
  driver: LocalShopDbDriver = activeDriver,
): Promise<LocalSessionRecord | null> {
  const fromStorage = readSyncLocalSession();
  if (fromStorage) return fromStorage;
  const fromMeta = await driver.getMeta<LocalSessionRecord>('active-local-session');
  if (fromMeta && isLocalSessionRecord(fromMeta)) {
    safeSave(LOCAL_SESSION_STORAGE_KEY, fromMeta);
    return fromMeta;
  }
  return null;
}

export async function setActiveLocalSession(
  session: LocalSessionRecord,
  driver: LocalShopDbDriver = activeDriver,
): Promise<void> {
  safeSave(LOCAL_SESSION_STORAGE_KEY, session);
  await driver.putMeta('active-local-session', session);
}

export async function clearActiveLocalSession(
  driver: LocalShopDbDriver = activeDriver,
): Promise<void> {
  safeRemove(LOCAL_SESSION_STORAGE_KEY);
  await driver.deleteMeta('active-local-session');
}

export async function saveIsolatedShop(
  shop: PersistedIsolatedShop,
  driver: LocalShopDbDriver = activeDriver,
): Promise<void> {
  if (!shop.boutiqueId || shop.boutiqueId === 'BTK-VIERGE') return;
  await driver.putShop({
    ...shop,
    updatedAt: shop.updatedAt || new Date().toISOString(),
  });
}

export async function loadIsolatedShop(
  boutiqueId: string,
  driver: LocalShopDbDriver = activeDriver,
): Promise<PersistedIsolatedShop | null> {
  if (!boutiqueId || boutiqueId === 'BTK-VIERGE') return null;
  return driver.getShop(boutiqueId);
}

export async function listIsolatedShops(
  driver: LocalShopDbDriver = activeDriver,
): Promise<PersistedIsolatedShop[]> {
  return driver.listShops();
}

export async function updateShopBackupTimestamp(
  boutiqueId: string,
  exportedAtIso: string,
  driver: LocalShopDbDriver = activeDriver,
): Promise<void> {
  if (!boutiqueId || boutiqueId === 'BTK-VIERGE') return;
  const existing = await driver.getShop(boutiqueId);
  if (existing) {
    await driver.putShop({
      ...existing,
      lastBackupAt: exportedAtIso,
      updatedAt: new Date().toISOString(),
    });
  }
  await driver.putMeta(`last-backup:${boutiqueId}`, exportedAtIso);
}

export async function getShopLastBackupAt(
  boutiqueId: string,
  driver: LocalShopDbDriver = activeDriver,
): Promise<string | null> {
  if (!boutiqueId || boutiqueId === 'BTK-VIERGE') return null;
  const shop = await driver.getShop(boutiqueId);
  if (shop?.lastBackupAt) return shop.lastBackupAt;
  return driver.getMeta<string>(`last-backup:${boutiqueId}`);
}

export interface BackupReminderStatus {
  level: 'ok' | 'never' | 'overdue';
  daysSinceLastBackup: number | null;
  lastBackupAt: string | null;
  message: string;
}

export function evaluateBackupReminder(params: {
  lastBackupAt: string | null;
  productsCount: number;
  salesCount: number;
  nowMs?: number;
}): BackupReminderStatus {
  const now = params.nowMs ?? Date.now();
  const hasActivity = params.productsCount > 0 || params.salesCount > 0;

  if (!params.lastBackupAt) {
    return {
      level: hasActivity ? 'never' : 'ok',
      daysSinceLastBackup: null,
      lastBackupAt: null,
      message: hasActivity
        ? 'Aucune sauvegarde chiffrée enregistrée sur un autre support pour le moment.'
        : 'Pensez à créer une sauvegarde chiffrée dès que vous aurez saisi vos premiers produits.',
    };
  }

  const parsedMs = Date.parse(params.lastBackupAt);
  if (!Number.isFinite(parsedMs)) {
    return {
      level: 'never',
      daysSinceLastBackup: null,
      lastBackupAt: params.lastBackupAt,
      message: 'Sauvegarde à vérifier : créez une nouvelle copie chiffrée.',
    };
  }

  const days = Math.max(0, Math.floor((now - parsedMs) / 86_400_000));
  if (days >= 7) {
    return {
      level: 'overdue',
      daysSinceLastBackup: days,
      lastBackupAt: params.lastBackupAt,
      message: `Dernière sauvegarde il y a ${days} jours : exportez une copie récente sur un autre support.`,
    };
  }

  return {
    level: 'ok',
    daysSinceLastBackup: days,
    lastBackupAt: params.lastBackupAt,
    message:
      days === 0
        ? 'Sauvegarde chiffrée réalisée aujourd’hui.'
        : `Dernière sauvegarde chiffrée il y a ${days} jour(s).`,
  };
}

interface LegacyLocalPayload {
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  products: BoutikaProduct[];
  movements: StockMovement[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  memories: BoutiqueMemoryEntry[];
  digestSettings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  ownerProfile?: OwnerProfileRecord;
  boutique?: BoutiqueProfile;
  subscription?: SubscriptionRecord;
  subscriptionPayments?: SubscriptionPayment[];
  unsupportedQuestions?: UnsupportedQuestionEntry[];
}

export async function migrateLegacyLocalShopIfNeeded(
  driver: LocalShopDbDriver = activeDriver,
): Promise<PersistedIsolatedShop | null> {
  const alreadyMigrated = await driver.getMeta<boolean>('legacy-v1-migrated');
  if (alreadyMigrated) return null;

  for (const key of LEGACY_STORAGE_KEYS) {
    const legacy = safeLoad<LegacyLocalPayload>(key, (u): u is LegacyLocalPayload => {
      if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
      const r = u as Record<string, unknown>;
      return Array.isArray(r.sales) && Array.isArray(r.products);
    });
    if (!legacy || !legacy.boutique || legacy.boutique.id === 'BTK-VIERGE') {
      continue;
    }
    if (
      legacy.boutique.id === 'BTQ-BF-0042' ||
      legacy.boutique.id === 'btk-bf-elegance-001'
    ) {
      continue;
    }

    const existing = await driver.getShop(legacy.boutique.id);
    if (existing) {
      await driver.putMeta('legacy-v1-migrated', true);
      return existing;
    }

    const legacyLock =
      safeLoad<ShopLockConfig>(LEGACY_LOCK_KEY, (u): u is ShopLockConfig => {
        if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
        const r = u as Record<string, unknown>;
        return typeof r.enabled === 'boolean' && typeof r.locked === 'boolean';
      }) ?? createDefaultShopLockConfig();

    const migrated: PersistedIsolatedShop = {
      boutiqueId: legacy.boutique.id,
      accountId: legacy.boutique.ownerAccountId ?? null,
      accountMode: legacy.boutique.accountMode ?? 'local',
      boutique: {
        ...legacy.boutique,
        accountMode: legacy.boutique.accountMode ?? 'local',
      },
      subscription: legacy.subscription ?? {
        planId: 'decouverte',
        status: 'Actif',
        startDate: new Date().toISOString(),
        expirationDate: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        autoRenew: false,
      },
      subscriptionPayments: legacy.subscriptionPayments ?? [],
      ownerProfile: legacy.ownerProfile ?? {
        fullName: legacy.boutique.ownerName,
        whatsappPhone: legacy.boutique.phone,
        secondaryPhone: '',
        email: '',
        notes: '',
        passwordHash: null,
        passwordSalt: null,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
      products: legacy.products ?? [],
      movements: legacy.movements ?? [],
      sales: legacy.sales ?? [],
      orders: legacy.orders ?? [],
      clients: legacy.clients ?? [],
      expenses: legacy.expenses ?? [],
      memories: legacy.memories ?? [],
      conversations: [],
      usageLogs: [],
      digestSettings: legacy.digestSettings,
      digestLogs: legacy.digestLogs ?? [],
      unsupportedQuestions: legacy.unsupportedQuestions ?? [],
      shopLock: legacyLock,
      lastBackupAt: null,
      updatedAt: new Date().toISOString(),
    };

    await driver.putShop(migrated);
    await driver.putMeta('legacy-v1-migrated', true);
    return migrated;
  }

  await driver.putMeta('legacy-v1-migrated', true);
  return null;
}
