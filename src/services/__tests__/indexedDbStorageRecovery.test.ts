import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createIndexedDbDriver,
  createMemoryLocalDbDriver,
  createPersistentFallbackDriver,
  type PersistedIsolatedShop,
} from '../localShopDatabase';
import type { BoutiqueProfile, LocalMerchantAccount } from '../../types/boutika';

describe('Stockage IndexedDB & Pilote de secours persistant', () => {
  const store = new Map<string, string>();
  const mockLocalStorage: Storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };

  const mockAccount: LocalMerchantAccount = {
    accountId: 'acc-test-123',
    boutiqueId: 'BTK-TEST-1',
    phoneE164: '+22670001122',
    phoneNational: '70001122',
    countryDialCode: '+226',
    phoneDisplay: '+226 70 00 11 22',
    ownerName: 'Commerçant Test',
    boutiqueName: 'Boutique Test IDB',
    city: 'Ouagadougou',
    accountMode: 'local',
    phoneVerified: true,
    smsVerificationStatus: 'verified',
    pinHash: 'test-pin-hash',
    pinSalt: 'test-pin-salt',
    pinKdf: 'pbkdf2-sha256-v1',
    pinIterations: 10000,
    failedLoginAttempts: 0,
    lockedUntilMs: null,
    createdAt: '2026-12-29T10:00:00.000Z',
    updatedAt: '2026-12-29T10:00:00.000Z',
  };

  const mockBoutique: BoutiqueProfile = {
    id: 'BTK-TEST-1',
    name: 'Boutique Test IDB',
    category: 'Prêt-à-porter',
    city: 'Ouagadougou',
    address: 'Avenue Kwame N’Krumah',
    openingHours: '08h - 19h',
    phone: '+226 70 00 11 22',
    currency: 'F CFA',
    ownerName: 'Commerçant Test',
    subdomainSlug: 'boutique-test-idb',
    logoPreset: 'midnight-seal',
    acceptedPayments: ['Espèces', 'Orange Money'],
  };

  const mockShop: PersistedIsolatedShop = {
    boutiqueId: 'BTK-TEST-1',
    accountId: 'acc-test-123',
    accountMode: 'local',
    boutique: mockBoutique,
    subscription: {
      planId: 'standard',
      status: 'Actif',
      startDate: '2026-12-29T10:00:00.000Z',
      expirationDate: '2027-01-28T10:00:00.000Z',
      autoRenew: false,
    },
    subscriptionPayments: [],
    ownerProfile: {
      fullName: 'Commerçant Test',
      whatsappPhone: '+226 70 00 11 22',
      secondaryPhone: '',
      email: '',
      notes: '',
      passwordHash: null,
      passwordSalt: null,
      updatedAt: '2026-12-29',
    },
    products: [],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    memories: [],
    conversations: [],
    usageLogs: [],
    digestSettings: {
      enabled: false,
      time: '20:00',
      recipientPhone: '',
      appendMonthEnd: true,
      appendYearEnd: true,
      lastTriggeredDate: null,
    },
    digestLogs: [],
    unsupportedQuestions: [],
    shopLock: {
      enabled: false,
      askOnExit: false,
      locked: false,
      pinHash: null,
      pinSalt: null,
      updatedAt: '2026-12-29T10:00:00.000Z',
    },
    lastBackupAt: null,
    updatedAt: '2026-12-29T10:00:00.000Z',
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', mockLocalStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enregistre et restaure les comptes et boutiques dans le pilote persistant', async () => {
    const driver = createPersistentFallbackDriver();

    await driver.putAccount(mockAccount);
    await driver.putShop(mockShop);
    await driver.putMeta('test-key', { foo: 'bar' });

    const fetchedAccount = await driver.getAccount('acc-test-123');
    expect(fetchedAccount).not.toBeNull();
    expect(fetchedAccount?.phoneE164).toBe('+22670001122');

    const fetchedByPhone = await driver.getAccountByPhone('+22670001122');
    expect(fetchedByPhone?.accountId).toBe('acc-test-123');

    const fetchedShop = await driver.getShop('BTK-TEST-1');
    expect(fetchedShop?.boutique.name).toBe('Boutique Test IDB');

    const fetchedMeta = await driver.getMeta<{ foo: string }>('test-key');
    expect(fetchedMeta?.foo).toBe('bar');
  });

  it('survit à la réinitialisation mémoire grâce à safeStorage (localStorage)', async () => {
    const driver1 = createPersistentFallbackDriver();
    await driver1.putShop(mockShop);

    // Nouveau driver instancié comme lors d’un rafraîchissement de page
    const driver2 = createPersistentFallbackDriver();
    const restoredShop = await driver2.getShop('BTK-TEST-1');

    expect(restoredShop).not.toBeNull();
    expect(restoredShop?.boutiqueId).toBe('BTK-TEST-1');
    expect(restoredShop?.boutique.city).toBe('Ouagadougou');
  });

  it('le driver IDB bascule automatiquement sur le fallback et répare la base si IDB est indisponible', async () => {
    const fallback = createMemoryLocalDbDriver();
    await fallback.putAccount(mockAccount);
    await fallback.putShop(mockShop);

    const idbDriver = createIndexedDbDriver(fallback);

    const account = await idbDriver.getAccount('acc-test-123');
    expect(account?.phoneE164).toBe('+22670001122');

    const shop = await idbDriver.getShop('BTK-TEST-1');
    expect(shop?.boutique.name).toBe('Boutique Test IDB');

    const list = await idbDriver.listShops();
    expect(list.length).toBe(1);
    expect(list[0].boutiqueId).toBe('BTK-TEST-1');
  });
});
