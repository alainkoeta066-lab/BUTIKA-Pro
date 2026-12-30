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
  LifetimeLicenseRecord,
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
  lifetimeLicense?: LifetimeLicenseRecord | null;
  importedForeignLicense?: {
    sourceInstallationId: string;
    detectedAt: string;
    reason: string;
  } | null;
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

const FALLBACK_ACCOUNTS_KEY = 'boutika-idb-fallback-accounts-v2';
const FALLBACK_SHOPS_KEY = 'boutika-idb-fallback-shops-v2';
const FALLBACK_META_KEY = 'boutika-idb-fallback-meta-v2';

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

export function createPersistentFallbackDriver(): LocalShopDbDriver {
  const memoryAccounts = new Map<string, LocalMerchantAccount>();
  const memoryShops = new Map<string, PersistedIsolatedShop>();
  const memoryMeta = new Map<string, unknown>();
  let hydrated = false;

  const ensureHydrated = () => {
    if (hydrated) return;
    hydrated = true;

    const savedAccounts = safeLoad<Record<string, LocalMerchantAccount>>(
      FALLBACK_ACCOUNTS_KEY,
      (u): u is Record<string, LocalMerchantAccount> => typeof u === 'object' && u !== null && !Array.isArray(u),
    );
    if (savedAccounts) {
      for (const [k, v] of Object.entries(savedAccounts)) {
        if (v && typeof v === 'object' && typeof v.accountId === 'string') {
          memoryAccounts.set(k, v);
        }
      }
    }

    const savedShops = safeLoad<Record<string, PersistedIsolatedShop>>(
      FALLBACK_SHOPS_KEY,
      (u): u is Record<string, PersistedIsolatedShop> => typeof u === 'object' && u !== null && !Array.isArray(u),
    );
    if (savedShops) {
      for (const [k, v] of Object.entries(savedShops)) {
        if (v && typeof v === 'object' && typeof v.boutiqueId === 'string') {
          memoryShops.set(k, v);
        }
      }
    }

    const savedMeta = safeLoad<Record<string, unknown>>(
      FALLBACK_META_KEY,
      (u): u is Record<string, unknown> => typeof u === 'object' && u !== null && !Array.isArray(u),
    );
    if (savedMeta) {
      for (const [k, v] of Object.entries(savedMeta)) {
        memoryMeta.set(k, v);
      }
    }
  };

  const persistAccounts = () => {
    const obj: Record<string, LocalMerchantAccount> = {};
    for (const [k, v] of memoryAccounts.entries()) {
      obj[k] = v;
    }
    safeSave(FALLBACK_ACCOUNTS_KEY, obj);
  };

  const persistShops = () => {
    const obj: Record<string, PersistedIsolatedShop> = {};
    for (const [k, v] of memoryShops.entries()) {
      obj[k] = v;
    }
    safeSave(FALLBACK_SHOPS_KEY, obj);
  };

  const persistMeta = () => {
    const obj: Record<string, unknown> = {};
    for (const [k, v] of memoryMeta.entries()) {
      obj[k] = v;
    }
    safeSave(FALLBACK_META_KEY, obj);
  };

  return {
    async getAccount(accountId) {
      ensureHydrated();
      const hit = memoryAccounts.get(accountId);
      return hit ? cloneRecord(hit) : null;
    },
    async getAccountByPhone(phoneE164) {
      ensureHydrated();
      for (const acc of memoryAccounts.values()) {
        if (acc.phoneE164 === phoneE164) {
          return cloneRecord(acc);
        }
      }
      return null;
    },
    async listAccounts() {
      ensureHydrated();
      return Array.from(memoryAccounts.values()).map((a) => cloneRecord(a));
    },
    async putAccount(account) {
      ensureHydrated();
      memoryAccounts.set(account.accountId, cloneRecord(account));
      persistAccounts();
    },
    async getShop(boutiqueId) {
      ensureHydrated();
      const hit = memoryShops.get(boutiqueId);
      return hit ? cloneRecord(hit) : null;
    },
    async listShops() {
      ensureHydrated();
      return Array.from(memoryShops.values()).map((s) => cloneRecord(s));
    },
    async putShop(shop) {
      ensureHydrated();
      memoryShops.set(shop.boutiqueId, cloneRecord(shop));
      persistShops();
    },
    async deleteShop(boutiqueId) {
      ensureHydrated();
      memoryShops.delete(boutiqueId);
      persistShops();
    },
    async getMeta<T>(key: string) {
      ensureHydrated();
      if (!memoryMeta.has(key)) return null;
      return cloneRecord(memoryMeta.get(key) as T);
    },
    async putMeta(key, value) {
      ensureHydrated();
      memoryMeta.set(key, cloneRecord(value));
      persistMeta();
    },
    async deleteMeta(key) {
      ensureHydrated();
      memoryMeta.delete(key);
      persistMeta();
    },
  };
}

const IDB_OPEN_TIMEOUT_MS = 4000;

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      cb();
    };
    try {
      if (typeof indexedDB === 'undefined' || indexedDB === null) {
        finish(() => reject(new Error('IndexedDB unavailable')));
        return;
      }
      timer = setTimeout(() => {
        finish(() => reject(new Error('IndexedDB open timeout')));
      }, IDB_OPEN_TIMEOUT_MS);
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
      req.onsuccess = () => {
        const db = req.result;
        if (settled) {
          try {
            db.close();
          } catch {}
          return;
        }
        finish(() => resolve(db));
      };
      req.onerror = () => finish(() => reject(req.error ?? new Error('Failed to open IndexedDB')));
      req.onblocked = () => finish(() => reject(new Error('IndexedDB open blocked')));
    } catch (err) {
      finish(() => reject(err));
    }
  });
}

export function createIndexedDbDriver(fallback: LocalShopDbDriver): LocalShopDbDriver {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  let cachedDb: IDBDatabase | null = null;

  const resetDb = () => {
    try {
      cachedDb?.close();
    } catch {}
    cachedDb = null;
    dbPromise = null;
  };

  const getDb = async (): Promise<IDBDatabase | null> => {
    if (typeof indexedDB === 'undefined' || indexedDB === null) return null;
    if (cachedDb) return cachedDb;
    if (!dbPromise) {
      dbPromise = openIndexedDb()
        .then((db) => {
          cachedDb = db;
          db.onclose = () => resetDb();
          db.onversionchange = () => resetDb();
          return db;
        })
        .catch(() => {
          resetDb();
          return null;
        });
    }
    return dbPromise;
  };

  const withStore = async <T>(
    storeName: 'accounts' | 'shops' | 'meta',
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<{ usedIdb: true; value: T } | { usedIdb: false }> => {
    const db = await getDb();
    if (!db) return { usedIdb: false };
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result: T;
        const req = run(store);
        req.onsuccess = () => {
          result = req.result;
          if (mode === 'readonly') {
            resolve({ usedIdb: true, value: result });
          }
        };
        req.onerror = () => {
          resolve({ usedIdb: false });
        };
        if (mode === 'readwrite') {
          tx.oncomplete = () => {
            resolve({ usedIdb: true, value: result });
          };
          tx.onerror = () => {
            resetDb();
            resolve({ usedIdb: false });
          };
          tx.onabort = () => {
            resolve({ usedIdb: false });
          };
        }
      } catch {
        resetDb();
        resolve({ usedIdb: false });
      }
    });
  };

  return {
    async getAccount(accountId) {
      const res = await withStore<LocalMerchantAccount | undefined>('accounts', 'readonly', (s) =>
        s.get(accountId),
      );
      if (res.usedIdb && res.value) {
        return cloneRecord(res.value);
      }
      const fromFallback = await fallback.getAccount(accountId);
      if (fromFallback) {
        if (res.usedIdb) {
          void withStore('accounts', 'readwrite', (s) => s.put(cloneRecord(fromFallback)));
        }
        return fromFallback;
      }
      return null;
    },
    async getAccountByPhone(phoneE164) {
      const res = await withStore<LocalMerchantAccount[]>('accounts', 'readonly', (s) => s.getAll());
      if (res.usedIdb && res.value) {
        const match = res.value.find((a) => a.phoneE164 === phoneE164);
        if (match) return cloneRecord(match);
      }
      const fromFallback = await fallback.getAccountByPhone(phoneE164);
      if (fromFallback && res.usedIdb) {
        void withStore('accounts', 'readwrite', (s) => s.put(cloneRecord(fromFallback)));
      }
      return fromFallback;
    },
    async listAccounts() {
      const res = await withStore<LocalMerchantAccount[]>('accounts', 'readonly', (s) => s.getAll());
      if (res.usedIdb && res.value && res.value.length > 0) {
        return res.value.map((a) => cloneRecord(a));
      }
      const fromFallback = await fallback.listAccounts();
      if (fromFallback.length > 0) {
        if (res.usedIdb) {
          for (const acc of fromFallback) {
            void withStore('accounts', 'readwrite', (s) => s.put(cloneRecord(acc)));
          }
        }
        return fromFallback;
      }
      return res.usedIdb && res.value ? res.value.map((a) => cloneRecord(a)) : [];
    },
    async putAccount(account) {
      const clean = cloneRecord(account);
      await fallback.putAccount(clean);
      await withStore<IDBValidKey>('accounts', 'readwrite', (s) => s.put(clean));
    },
    async getShop(boutiqueId) {
      const res = await withStore<PersistedIsolatedShop | undefined>('shops', 'readonly', (s) =>
        s.get(boutiqueId),
      );
      if (res.usedIdb && res.value) {
        return cloneRecord(res.value);
      }
      const fromFallback = await fallback.getShop(boutiqueId);
      if (fromFallback) {
        if (res.usedIdb) {
          void withStore('shops', 'readwrite', (s) => s.put(cloneRecord(fromFallback)));
        }
        return fromFallback;
      }
      return null;
    },
    async listShops() {
      const res = await withStore<PersistedIsolatedShop[]>('shops', 'readonly', (s) => s.getAll());
      if (res.usedIdb && res.value && res.value.length > 0) {
        return res.value.map((shop) => cloneRecord(shop));
      }
      const fromFallback = await fallback.listShops();
      if (fromFallback.length > 0) {
        if (res.usedIdb) {
          for (const shop of fromFallback) {
            void withStore('shops', 'readwrite', (s) => s.put(cloneRecord(shop)));
          }
        }
        return fromFallback;
      }
      return res.usedIdb && res.value ? res.value.map((shop) => cloneRecord(shop)) : [];
    },
    async putShop(shop) {
      const clean = cloneRecord(shop);
      await fallback.putShop(clean);
      await withStore<IDBValidKey>('shops', 'readwrite', (s) => s.put(clean));
    },
    async deleteShop(boutiqueId) {
      await fallback.deleteShop(boutiqueId);
      await withStore<undefined>('shops', 'readwrite', (s) => s.delete(boutiqueId));
    },
    async getMeta<T>(key: string) {
      const res = await withStore<{ key: string; value: T } | undefined>('meta', 'readonly', (s) =>
        s.get(key),
      );
      if (res.usedIdb && res.value) {
        return cloneRecord(res.value.value);
      }
      return fallback.getMeta<T>(key);
    },
    async putMeta(key, value) {
      const clean = cloneRecord(value);
      await fallback.putMeta(key, clean);
      await withStore<IDBValidKey>('meta', 'readwrite', (s) =>
        s.put({ key, value: clean }),
      );
    },
    async deleteMeta(key) {
      await fallback.deleteMeta(key);
      await withStore<undefined>('meta', 'readwrite', (s) => s.delete(key));
    },
  };
}

const defaultFallback = createPersistentFallbackDriver();
let activeDriver: LocalShopDbDriver = createIndexedDbDriver(defaultFallback);

export function getLocalShopDbDriver(): LocalShopDbDriver {
  return activeDriver;
}

export function setLocalShopDbDriver(driver: LocalShopDbDriver | null): void {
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
