import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const cloudMocks = vi.hoisted(() => {
  const batchSetMock = vi.fn();
  const batchCommitMock = vi.fn().mockResolvedValue(undefined);
  const signInWithPopupMock = vi.fn();
  const getDocsFromServerMock = vi.fn().mockResolvedValue({ empty: true, docs: [] });

  return {
    batchSetMock,
    batchCommitMock,
    signInWithPopupMock,
    getDocsFromServerMock,
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => false,
    getPlatform: () => 'web',
  },
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Documents: 'DOCUMENTS' },
  Filesystem: {
    writeFile: vi.fn(),
    getUri: vi.fn(),
  },
}));

vi.mock('@capacitor/share', () => ({
  Share: { share: vi.fn() },
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {
    setCustomParameters = vi.fn();
  },
  browserPopupRedirectResolver: { type: 'mock-resolver' },
  getRedirectResult: vi.fn().mockResolvedValue(null),
  reauthenticateWithPopup: vi.fn(),
  signInWithPopup: cloudMocks.signInWithPopupMock,
  signInWithRedirect: vi.fn(),
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, col: string) => ({ col })),
  deleteDoc: vi.fn(),
  doc: vi.fn((_db: unknown, col: string, id?: string) => ({
    path: id ? `${col}/${id}` : col,
  })),
  enableNetwork: vi.fn().mockResolvedValue(undefined),
  getDoc: vi.fn(),
  getDocs: vi.fn().mockResolvedValue({ empty: true, docs: [] }),
  getDocsFromServer: cloudMocks.getDocsFromServerMock,
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn((...args: unknown[]) => ({ args })),
  serverTimestamp: vi.fn(() => ({ __type: 'serverTimestamp' })),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: vi.fn((...args: unknown[]) => ({ where: args })),
  writeBatch: vi.fn(() => ({
    set: cloudMocks.batchSetMock,
    commit: cloudMocks.batchCommitMock,
  })),
}));

vi.mock('../../firebase', () => ({
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
  auth: {
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: null,
    app: {
      options: {
        authDomain: 'strong-gearbox-c3bk6.firebaseapp.com',
        projectId: 'strong-gearbox-c3bk6',
      },
    },
  },
  db: {},
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: vi.fn((err: unknown) => {
    throw err;
  }),
}));

import { createBoutikaApiApp } from '../../../server';
import { INITIAL_PLANS } from '../../data/boutikaSeed';
import type {
  AiConversationThread,
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  StockMovement,
} from '../../types/boutika';
import { computeBilan } from '../../utils/bilan';
import { safeSave } from '../../utils/safeStorage';
import {
  bundleToIsolatedShopRecord,
  decryptEncryptedShopBackup,
  encryptShopBackupBundle,
  inspectBackupFileContent,
  type FullEncryptedShopBundle,
} from '../../utils/encryptedBackup';
import { generateContextualAssistantReply } from '../aiMemoryArchitecture';
import {
  createCloudBoutique,
  resetGoogleAuthStateForTests,
  signInWithGoogleCloud,
} from '../boutikaCloud';
import {
  createLocalPhoneAccount,
  loginLocalPhoneAccount,
  MAX_PIN_LOGIN_ATTEMPTS,
  PIN_LOCKOUT_DURATION_MS,
  registerOrAttachLocalAccountForRestoredShop,
  restoreActiveLocalSessionState,
  signOutLocalAccountSession,
  verifyActiveLocalAccountPin,
} from '../localMerchantAuth';
import {
  createMemoryLocalDbDriver,
  getActiveLocalSession,
  getLocalShopDbDriver,
  isLocalShopStorageUsingMemoryFallback,
  loadIsolatedShop,
  migrateLegacyLocalShopIfNeeded,
  saveIsolatedShop,
  setLocalShopDbDriver,
  type LocalShopDbDriver,
  type PersistedIsolatedShop,
} from '../localShopDatabase';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeRichShopBundle(shop: PersistedIsolatedShop): FullEncryptedShopBundle {
  return {
    boutique: shop.boutique,
    subscription: shop.subscription,
    subscriptionPayments: shop.subscriptionPayments,
    ownerProfile: shop.ownerProfile,
    products: shop.products,
    movements: shop.movements,
    sales: shop.sales,
    orders: shop.orders,
    clients: shop.clients,
    expenses: shop.expenses,
    memories: shop.memories,
    conversations: shop.conversations,
    usageLogs: shop.usageLogs,
    digestSettings: shop.digestSettings,
    digestLogs: shop.digestLogs,
    unsupportedQuestions: shop.unsupportedQuestions,
    exportedAt: '2026-06-15T18:30:00.000Z',
  };
}

describe('BOUTIKA-GESTION — 14 scénarios comptes téléphone, stockage local isolé et sauvegarde chiffrée', () => {
  it('signale le repli mémoire volatil lorsque IndexedDB est indisponible', async () => {
    vi.stubGlobal('indexedDB', undefined);
    setLocalShopDbDriver(null);

    expect(isLocalShopStorageUsingMemoryFallback()).toBe(false);
    await getLocalShopDbDriver().listShops();
    expect(isLocalShopStorageUsingMemoryFallback()).toBe(true);
  });

  it('bascule vers la mémoire si une transaction IndexedDB est annulée', async () => {
    const fakeTransaction: any = {
      objectStore: () => ({
        getAll: () => {
          const request: any = {};
          queueMicrotask(() => {
            request.result = [];
            request.onsuccess?.(new Event('success'));
            fakeTransaction.onerror?.(new Event('error'));
            fakeTransaction.onabort?.(new Event('abort'));
          });
          return request;
        },
      }),
    };
    const fakeDatabase: any = {
      objectStoreNames: { contains: () => true },
      transaction: vi.fn(() => fakeTransaction),
    };
    vi.stubGlobal('indexedDB', {
      open: vi.fn(() => {
        const request: any = {};
        queueMicrotask(() => {
          request.result = fakeDatabase;
          request.onsuccess?.(new Event('success'));
        });
        return request;
      }),
    });
    setLocalShopDbDriver(null);

    await getLocalShopDbDriver().listShops();

    expect(isLocalShopStorageUsingMemoryFallback()).toBe(true);
  });

  let driver: LocalShopDbDriver;
  let mockLocalStorage: Storage;
  const activeServers: http.Server[] = [];

  beforeEach(() => {
    driver = createMemoryLocalDbDriver();
    setLocalShopDbDriver(driver);
    mockLocalStorage = createMemoryStorage();
    vi.stubGlobal('window', {
      localStorage: mockLocalStorage,
      location: {
        origin: 'https://boutika.bf',
        hostname: 'boutika.bf',
        protocol: 'https:',
        pathname: '/',
        search: '',
        hash: '',
      },
    });
    vi.stubGlobal('localStorage', mockLocalStorage);
    resetGoogleAuthStateForTests();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    setLocalShopDbDriver(null);
    await Promise.all(
      activeServers.splice(0, activeServers.length).map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
  });

  it('Scénario 1 : Connexion Google commerçant active avec email hint', async () => {
    const googleUser = {
      uid: 'uid-pc-merchant-01',
      email: 'aminata.cloud@gmail.com',
      emailVerified: true,
      displayName: 'Aminata Sawadogo',
      getIdToken: vi.fn().mockResolvedValue('mock-id-token'),
      photoURL: null,
    } as unknown as User;
    cloudMocks.signInWithPopupMock.mockResolvedValueOnce({ user: googleUser });

    const user = await signInWithGoogleCloud('aminata.cloud@gmail.com');
    expect(user.email).toBe('aminata.cloud@gmail.com');
    expect(cloudMocks.signInWithPopupMock).toHaveBeenCalledTimes(1);

    const boutiqueId = await createCloudBoutique({
      user,
      boutiqueInput: {
        name: 'Boutique Cloud Faso',
        logoPreset: 'gold-loom',
        ownerName: 'Aminata Sawadogo',
        phone: '+226 70 11 22 33',
        city: 'Ouagadougou',
        address: 'ZACA',
        openingHours: '08h00 - 20h00',
        category: 'Commerce général',
        acceptedPayments: ['Espèces', 'Orange Money'],
        currency: 'F CFA',
      },
      plan: INITIAL_PLANS[0],
      provider: 'Orange Money',
      startDate: '2026-06-15T08:00:00.000Z',
      expirationDate: '2026-06-17T08:00:00.000Z',
      skipDuplicateCheck: false,
    });

    expect(boutiqueId).toBeTruthy();
    expect(cloudMocks.batchCommitMock).toHaveBeenCalledTimes(1);
    const writtenShop = cloudMocks.batchSetMock.mock.calls.find((call) =>
      String(call[0]?.path).startsWith('boutiques/'),
    )?.[1] as { ownerUid?: string; ownerEmail?: string; boutiqueId?: string } | undefined;
    expect(writtenShop?.ownerUid).toBe('uid-pc-merchant-01');
    expect(writtenShop?.ownerEmail).toBe('aminata.cloud@gmail.com');
    expect(writtenShop?.boutiqueId).toBe(boutiqueId);
  });

  it('Scénario 2 : Création d’un compte téléphone (+226) + PIN et d’une boutique locale sans compte Google ni fausse vérification SMS', async () => {
    const res = await createLocalPhoneAccount(
      {
        phoneRaw: '70 22 33 44',
        countryDialCode: '+226',
        pin: '2580',
        pinConfirm: '2580',
        ownerName: 'Issaka Traoré',
        boutiqueName: 'Alimentation Koulouba',
        city: 'Ouagadougou',
        planId: 'decouverte',
        plan: INITIAL_PLANS[0],
      },
      driver,
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.account.phoneE164).toBe('+22670223344');
    expect(res.account.phoneDisplay).toBe('+226 70 22 33 44');
    expect(res.account.accountMode).toBe('local');
    expect(res.account.phoneVerified).toBe(false);
    expect(res.account.smsVerificationStatus).toBe('unverified');
    expect(res.account.pinHash).not.toContain('2580');
    expect(res.account.pinSalt.length).toBeGreaterThanOrEqual(16);

    expect(res.shop.boutique.accountMode).toBe('local');
    expect(res.shop.boutique.ownerAccountId).toBe(res.account.accountId);
    expect(res.shop.products).toEqual([]);
    expect(res.shop.sales).toEqual([]);
    expect(res.shop.clients).toEqual([]);
    expect(res.shop.expenses).toEqual([]);

    const activeSession = await getActiveLocalSession(driver);
    expect(activeSession?.activeAccountId).toBe(res.account.accountId);
    expect(activeSession?.activeBoutiqueId).toBe(res.shop.boutiqueId);
  });

  it('Scénario 3 : Connexion avec numéro + PIN existants et blocage temporaire après 5 tentatives erronées', async () => {
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '76 44 55 66',
        countryDialCode: '+226',
        pin: '4826',
        pinConfirm: '4826',
        ownerName: 'Fatimata Ouédraogo',
        boutiqueName: 'Chez Fatim',
        city: 'Bobo-Dioulasso',
        planId: 'decouverte',
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await signOutLocalAccountSession(driver);

    const t0 = 1_780_000_000_000;
    for (let i = 1; i < MAX_PIN_LOGIN_ATTEMPTS; i += 1) {
      const bad = await loginLocalPhoneAccount(
        {
          phoneRaw: '76 44 55 66',
          countryDialCode: '+226',
          pin: '0001',
          nowMs: t0 + i * 1000,
        },
        driver,
      );
      expect(bad.ok).toBe(false);
      if (!bad.ok) {
        expect(bad.remainingAttempts).toBe(MAX_PIN_LOGIN_ATTEMPTS - i);
      }
    }

    const fifthBad = await loginLocalPhoneAccount(
      {
        phoneRaw: '76 44 55 66',
        countryDialCode: '+226',
        pin: '0001',
        nowMs: t0 + 10_000,
      },
      driver,
    );
    expect(fifthBad.ok).toBe(false);
    if (!fifthBad.ok) {
      // Blocage progressif : 5e échec = 1 minute (60 000 ms)
      expect(fifthBad.lockedUntilMs).toBe(t0 + 10_000 + 60_000);
    }

    // Même avec le bon PIN pendant la fenêtre de blocage, la connexion est refusée
    const blockedGoodPin = await loginLocalPhoneAccount(
      {
        phoneRaw: '76 44 55 66',
        countryDialCode: '+226',
        pin: '4826',
        nowMs: t0 + 30_000,
      },
      driver,
    );
    expect(blockedGoodPin.ok).toBe(false);

    // Après expiration du délai de blocage, la connexion réussit et remet le compteur à zéro
    const unlockedLogin = await loginLocalPhoneAccount(
      {
        phoneRaw: '76 44 55 66',
        countryDialCode: '+226',
        pin: '4826',
        nowMs: t0 + 10_000 + PIN_LOCKOUT_DURATION_MS + 1000,
      },
      driver,
    );
    expect(unlockedLogin.ok).toBe(true);
    if (unlockedLogin.ok) {
      expect(unlockedLogin.account.failedLoginAttempts).toBe(0);
      expect(unlockedLogin.account.lockedUntilMs).toBeNull();
    }

    // Vérification PIN hors ligne dans ShopLockScreen pour compte local
    const lockPinOk = await verifyActiveLocalAccountPin(created.account.accountId, '4826', driver);
    expect(lockPinOk.ok).toBe(true);

    // Numéro absent sur cet appareil -> message sans aucune mention Google
    const missingAccount = await loginLocalPhoneAccount(
      { phoneRaw: '70 00 99 88', countryDialCode: '+226', pin: '1234' },
      driver,
    );
    expect(missingAccount.ok).toBe(false);
    if (!missingAccount.ok) {
      expect(missingAccount.error).toBe(
        'Aucune boutique locale trouvée avec ce numéro sur cet appareil. Créez un compte commerçant ou restaurez une sauvegarde chiffrée (.boutika).',
      );
    }
  });

  it('Scénario 4 : Redémarrage de l’application et migration d’anciennes données locales v1', async () => {
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '71 88 99 00',
        countryDialCode: '+226',
        pin: '9357',
        pinConfirm: '9357',
        ownerName: 'Boureima Zongo',
        boutiqueName: 'Quincaillerie Zongo',
        city: 'Koudougou',
        planId: 'decouverte',
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const prod: BoutikaProduct = {
      id: 'PRD-001',
      boutiqueId: created.shop.boutiqueId,
      name: 'Ciment CPJ 45',
      description: 'Sac 50 kg',
      imageUrl: '',
      category: 'Construction',
      costPrice: 4500,
      sellingPrice: 5200,
      quantity: 20,
      alertThreshold: 5,
      createdAt: '2026-06-15',
    };
    const updatedShop: PersistedIsolatedShop = {
      ...created.shop,
      products: [prod],
    };
    await saveIsolatedShop(updatedShop, driver);

    // Simulation d'un redémarrage complet avec restauration de session
    const restored = await restoreActiveLocalSessionState(driver);
    expect(restored).not.toBeNull();
    expect(restored?.account?.phoneE164).toBe('+22671889900');
    expect(restored?.shop.products).toHaveLength(1);
    expect(restored?.shop.products[0].name).toBe('Ciment CPJ 45');

    // Test supplémentaire : migration transparente depuis l'ancien localStorage v1 (format safeStorage)
    const migrationDriver = createMemoryLocalDbDriver();
    safeSave('boutika-local-state-v1', {
      boutique: {
        id: 'BTK-OLD-99',
        subdomainSlug: 'ancien',
        name: 'Boutique Ancienne',
        logoPreset: 'gold-loom',
        ownerName: 'Salif Kaboré',
        phone: '+226 70 00 11 22',
        city: 'Ouagadougou',
        address: 'Gounghin',
        openingHours: '08h-20h',
        category: 'Commerce',
        acceptedPayments: ['Espèces'],
        currency: 'F CFA',
      },
      products: [
        {
          id: 'P1',
          boutiqueId: 'BTK-OLD-99',
          name: 'Riz 25kg',
          description: '',
          imageUrl: '',
          category: 'Alimentation',
          costPrice: 11000,
          sellingPrice: 12500,
          quantity: 4,
          alertThreshold: 2,
          createdAt: '2026-05-01',
        },
      ],
      sales: [],
      expenses: [],
      movements: [],
      orders: [],
      clients: [],
      memories: [],
      digestSettings: {
        enabled: false,
        time: '19:00',
        recipientPhone: '',
        appendMonthEnd: true,
        appendYearEnd: true,
        lastTriggeredDate: null,
      },
      digestLogs: [],
    });
    const migrated = await migrateLegacyLocalShopIfNeeded(migrationDriver);
    expect(migrated).not.toBeNull();
    expect(migrated?.boutiqueId).toBe('BTK-OLD-99');
    expect(migrated?.products[0].name).toBe('Riz 25kg');
  });

  it('Scénario 5 : Fonctionnement complet hors ligne / mode avion (ventes, produits, stock, dépenses, crédits, bilans, assistant local sans Firebase)', async () => {
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '78 55 44 33',
        countryDialCode: '+226',
        pin: '7410',
        pinConfirm: '7410',
        ownerName: 'Mariam Compaoré',
        boutiqueName: 'Dépôt Compaoré',
        city: 'Ouagadougou',
        planId: 'decouverte',
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const boutiqueId = created.shop.boutiqueId;
    const products: BoutikaProduct[] = [
      {
        id: 'PRD-RIZ',
        boutiqueId,
        name: 'Sac de riz 25 kg',
        description: 'Parfumé',
        imageUrl: '',
        category: 'Alimentation',
        costPrice: 11000,
        sellingPrice: 13000,
        quantity: 2,
        alertThreshold: 3,
        createdAt: '2026-06-15',
      },
    ];
    const sales: BoutikaSale[] = [
      {
        id: 'VNT-01',
        boutiqueId,
        items: [
          {
            productId: 'PRD-RIZ',
            productName: 'Sac de riz 25 kg',
            quantity: 2,
            unitPrice: 13000,
            unitCost: 11000,
            lineTotal: 26000,
          },
        ],
        subtotal: 26000,
        discount: 0,
        total: 26000,
        paymentMethod: 'Espèces',
        paidAmount: 26000,
        creditRemaining: 0,
        clientName: 'Client comptoir',
        status: 'Validée',
        createdAt: '2026-06-15 10:15',
      },
    ];
    const expenses: BoutikaExpense[] = [
      {
        id: 'DEP-01',
        boutiqueId,
        label: 'Transport tricycles',
        category: 'Transport',
        amount: 1500,
        date: '2026-06-15',
      },
    ];
    const clients: BoutikaClient[] = [
      {
        id: 'CLI-01',
        boutiqueId,
        name: 'Adama Ilboudo',
        phone: '+226 70 90 80 70',
        city: 'Ouagadougou',
        totalSpent: 15000,
        ordersCount: 1,
        creditBalance: 5000,
        lastVisit: '2026-06-15',
      },
    ];

    const dayBilan = computeBilan(
      { kind: 'day', date: '2026-06-15' },
      { sales, expenses, products },
    );
    expect(dayBilan.revenue).toBe(26000);
    expect(dayBilan.grossMargin).toBe(4000);
    expect(dayBilan.expenses).toBe(1500);
    expect(dayBilan.netProfit).toBe(2500);

    const monthBilan = computeBilan(
      { kind: 'month', year: 2026, month: 6 },
      { sales, expenses, products },
    );
    expect(monthBilan.revenue).toBe(26000);
    expect(monthBilan.netProfit).toBe(2500);

    // L'assistant métier local répond déterministement hors ligne (0 appel réseau / Gemini)
    const replyDay = generateContextualAssistantReply({
      rawQuery: 'Bilan du jour',
      boutique: created.shop.boutique,
      products,
      sales,
      orders: [],
      clients,
      expenses,
      movements: [],
      suppliers: [],
      memories: [],
      todayOverride: '2026-06-15',
    });
    expect(replyDay.executionMode).toBe('structured_function');
    expect(replyDay.text).toContain('26');
    expect(replyDay.isUnsupported).not.toBe(true);

    // Question hors outils locaux -> marquée pour escalade Gemini (bloquée hors ligne dans UI)
    const openQuestion = generateContextualAssistantReply({
      rawQuery: 'Écris un slogan publicitaire poétique pour ma boutique sur Facebook',
      boutique: created.shop.boutique,
      products,
      sales,
      orders: [],
      clients,
      expenses,
      movements: [],
      suppliers: [],
      memories: [],
      todayOverride: '2026-06-15',
    });
    expect(openQuestion.isUnsupported).toBe(true);
  });

  it('Scénario 6 & 7 : Exportation d’une sauvegarde chiffrée (.boutika) et restauration intégrale sur un autre appareil vide', async () => {
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '70 91 82 73',
        countryDialCode: '+226',
        pin: '3141',
        pinConfirm: '3141',
        ownerName: 'Ousmane Diallo',
        boutiqueName: 'Boutique Wemtenga',
        city: 'Ouagadougou',
        planId: 'decouverte',
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const bId = created.shop.boutiqueId;
    const movements: StockMovement[] = [
      {
        id: 'MVT-1',
        boutiqueId: bId,
        productId: 'PRD-1',
        productName: 'Pagne Wax Hollandais',
        type: 'Entrée',
        quantityDelta: 12,
        reason: 'Stock initial',
        createdAt: '2026-06-15 08:00',
      },
    ];
    const products: BoutikaProduct[] = [
      {
        id: 'PRD-1',
        boutiqueId: bId,
        name: 'Pagne Wax Hollandais',
        description: '6 yards',
        imageUrl: '',
        category: 'Tissus',
        costPrice: 14000,
        sellingPrice: 18500,
        quantity: 10,
        alertThreshold: 3,
        createdAt: '2026-06-15',
      },
    ];
    const sales: BoutikaSale[] = [
      {
        id: 'VNT-10',
        boutiqueId: bId,
        items: [
          {
            productId: 'PRD-1',
            productName: 'Pagne Wax Hollandais',
            quantity: 2,
            unitPrice: 18500,
            unitCost: 14000,
            lineTotal: 37000,
          },
        ],
        subtotal: 37000,
        discount: 0,
        total: 37000,
        paymentMethod: 'Orange Money',
        paidAmount: 37000,
        creditRemaining: 0,
        clientName: 'Bintou Barry',
        status: 'Validée',
        createdAt: '2026-06-15 11:00',
      },
    ];
    const orders: BoutikaOrder[] = [
      {
        id: 'CMD-10',
        boutiqueId: bId,
        clientName: 'Saliata',
        clientPhone: '+226 70 12 12 12',
        items: [
          {
            productId: 'PRD-1',
            productName: 'Pagne Wax Hollandais',
            quantity: 1,
            unitPrice: 18500,
            lineTotal: 18500,
          },
        ],
        total: 18500,
        paymentMethod: 'Moov Money',
        status: 'En attente',
        createdAt: '2026-06-15 14:00',
      },
    ];
    const clients: BoutikaClient[] = [
      {
        id: 'CLI-10',
        boutiqueId: bId,
        name: 'Bintou Barry',
        phone: '+226 75 00 11 22',
        city: 'Ouagadougou',
        totalSpent: 37000,
        ordersCount: 1,
        creditBalance: 2500,
        lastVisit: '2026-06-15',
      },
    ];
    const expenses: BoutikaExpense[] = [
      {
        id: 'DEP-10',
        boutiqueId: bId,
        label: 'Loyer boutique',
        category: 'Loyer',
        amount: 45000,
        date: '2026-06-01',
      },
    ];
    const memories: BoutiqueMemoryEntry[] = [
      {
        id: 'MEM-10',
        boutiqueId: bId,
        category: 'preferences',
        title: 'Livraison gratuite dès 50 000 F CFA',
        content: 'Offrir la livraison à Ouagadougou dès 50 000 F CFA d’achat.',
        sourceLabel: 'Commerçant',
        confidence: 'Confirmé par le commerçant',
        createdAt: '2026-06-15',
        updatedAt: '2026-06-15',
      },
    ];
    const conversations: AiConversationThread[] = created.shop.conversations;
    const usageLogs: AiUsageLogEntry[] = [
      {
        id: 'USG-1',
        boutiqueId: bId,
        date: '2026-06-15 12:00',
        queryLabel: 'Bilan du jour',
        mode: 'Fonction structurée (0 crédit IA)',
        creditsUsed: 0,
      },
    ];

    const richShop: PersistedIsolatedShop = {
      ...created.shop,
      products,
      movements,
      sales,
      orders,
      clients,
      expenses,
      memories,
      conversations,
      usageLogs,
    };

    const backupPassword = 'MonMotDePasseBoutika!2026';
    const { serialized, envelope, filename } = await encryptShopBackupBundle(
      makeRichShopBundle(richShop),
      backupPassword,
    );

    // Vérification Scénario 6 : chiffré, format .boutika, aucune fuite en clair
    expect(filename).toMatch(/^boutika-sauvegarde-boutique-wemtenga-\d{4}-\d{2}-\d{2}\.boutika$/);
    expect(envelope.algorithm).toBe('PBKDF2-SHA256+AES-256-GCM');
    expect(envelope.iterations).toBeGreaterThanOrEqual(100_000);
    expect(serialized).not.toContain('Boutique Wemtenga');
    expect(serialized).not.toContain('Pagne Wax Hollandais');
    expect(serialized).not.toContain('Bintou Barry');
    expect(serialized).not.toContain(backupPassword);

    // Scénario 7 : nouvel appareil complètement vide (nouveau driver + localStorage vierge)
    const newDeviceDriver = createMemoryLocalDbDriver();
    const decrypted = await decryptEncryptedShopBackup(serialized, backupPassword);
    expect(decrypted.ok).toBe(true);
    if (!decrypted.ok) return;

    expect(decrypted.preview.boutiqueName).toBe('Boutique Wemtenga');
    expect(decrypted.preview.productsCount).toBe(1);
    expect(decrypted.preview.salesCount).toBe(1);

    const shopOnNewDevice = bundleToIsolatedShopRecord({ bundle: decrypted.bundle });
    const attached = await registerOrAttachLocalAccountForRestoredShop(
      {
        shop: shopOnNewDevice,
        phoneRaw: '70 91 82 73',
        countryDialCode: '+226',
        pin: '6543',
        pinConfirm: '6543',
      },
      newDeviceDriver,
    );
    expect(attached.ok).toBe(true);
    if (!attached.ok) return;

    const loaded = await loadIsolatedShop(attached.shop.boutiqueId, newDeviceDriver);
    expect(loaded).not.toBeNull();
    expect(loaded?.boutique.name).toBe('Boutique Wemtenga');
    expect(loaded?.products[0].name).toBe('Pagne Wax Hollandais');
    expect(loaded?.sales[0].total).toBe(37000);
    expect(loaded?.clients[0].creditBalance).toBe(2500);
    expect(loaded?.expenses[0].amount).toBe(45000);
    expect(loaded?.orders[0].id).toBe('CMD-10');
    expect(loaded?.movements[0].quantityDelta).toBe(12);
    expect(loaded?.memories[0].title).toContain('Livraison gratuite');
    expect(loaded?.conversations).toHaveLength(1);
    expect(loaded?.usageLogs).toHaveLength(1);
  });

  it('Scénario 8 : Rejet strict d’un fichier de sauvegarde altéré ou corrompu', async () => {
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '70 33 44 55',
        countryDialCode: '+226',
        pin: '2468',
        pinConfirm: '2468',
        ownerName: 'Seydou Ouattara',
        boutiqueName: 'Boutique Bobo',
        city: 'Bobo-Dioulasso',
        planId: 'decouverte',
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const { serialized } = await encryptShopBackupBundle(
      makeRichShopBundle(created.shop),
      'PassSecret99',
    );

    // 8a. Altération de l'en-tête JSON (exportedAt modifié sans recalculer le MAC)
    const tamperedHeader = JSON.parse(serialized) as Record<string, unknown>;
    tamperedHeader.exportedAt = '2099-01-01T00:00:00.000Z';
    expect(inspectBackupFileContent(JSON.stringify(tamperedHeader)).kind).toBe('invalid');
    const decryptTamperedHeader = await decryptEncryptedShopBackup(
      JSON.stringify(tamperedHeader),
      'PassSecret99',
    );
    expect(decryptTamperedHeader.ok).toBe(false);

    // 8b. Altération du texte chiffré (même avec MAC de l'enveloppe intact, AES-GCM auth tag rejette)
    const parsed = JSON.parse(serialized) as { ciphertextB64: string };
    const flipped = parsed.ciphertextB64.slice(0, -4) + 'AAAA';
    const corruptedCiphertextJson = serialized.replace(parsed.ciphertextB64, flipped);
    const decryptCorrupted = await decryptEncryptedShopBackup(
      corruptedCiphertextJson,
      'PassSecret99',
    );
    expect(decryptCorrupted.ok).toBe(false);

    // 8c. Fichier tronqué / non JSON
    const truncated = await decryptEncryptedShopBackup(serialized.slice(0, 60), 'PassSecret99');
    expect(truncated.ok).toBe(false);
    if (!truncated.ok) {
      expect(truncated.reason).toBe('invalid_file');
    }
  });

  it('Scénario 9 : Rejet avec mauvais mot de passe sans écraser les données existantes', async () => {
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '72 10 20 30',
        countryDialCode: '+226',
        pin: '8520',
        pinConfirm: '8520',
        ownerName: 'Rasmata Sana',
        boutiqueName: 'Sana Mode',
        city: 'Ouagadougou',
        planId: 'decouverte',
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const existingShop: PersistedIsolatedShop = {
      ...created.shop,
      products: [
        {
          id: 'PRD-EXIST',
          boutiqueId: created.shop.boutiqueId,
          name: 'Produit Existant Précieux',
          description: '',
          imageUrl: '',
          category: 'Mode',
          costPrice: 5000,
          sellingPrice: 8000,
          quantity: 15,
          alertThreshold: 3,
          createdAt: '2026-06-15',
        },
      ],
    };
    await saveIsolatedShop(existingShop, driver);

    const { serialized } = await encryptShopBackupBundle(
      makeRichShopBundle(created.shop),
      'BonMotDePasse123',
    );

    const wrongAttempt = await decryptEncryptedShopBackup(serialized, 'MauvaisMotDePasse');
    expect(wrongAttempt.ok).toBe(false);
    if (!wrongAttempt.ok) {
      expect(wrongAttempt.reason).toBe('wrong_password_or_corrupted');
    }

    // Les données existantes de la boutique en cours restent 100% intactes
    const stillThere = await loadIsolatedShop(created.shop.boutiqueId, driver);
    expect(stillThere?.products).toHaveLength(1);
    expect(stillThere?.products[0].name).toBe('Produit Existant Précieux');
  });

  it('Scénario 10 : Deux comptes téléphone distincts sur le même appareil avec isolation stricte entre boutique A et boutique B', async () => {
    const accA = await createLocalPhoneAccount(
      {
        phoneRaw: '70 11 11 11',
        countryDialCode: '+226',
        pin: '1357',
        pinConfirm: '1357',
        ownerName: 'Commerçant A',
        boutiqueName: 'Boutique A',
        city: 'Ouagadougou',
        planId: 'decouverte',
      },
      driver,
    );
    expect(accA.ok).toBe(true);
    if (!accA.ok) return;

    await saveIsolatedShop(
      {
        ...accA.shop,
        products: [
          {
            id: 'PRD-A',
            boutiqueId: accA.shop.boutiqueId,
            name: 'Article exclusif A',
            description: '',
            imageUrl: '',
            category: 'Divers',
            costPrice: 1000,
            sellingPrice: 1500,
            quantity: 9,
            alertThreshold: 2,
            createdAt: '2026-06-15',
          },
        ],
      },
      driver,
    );

    await signOutLocalAccountSession(driver);

    const accB = await createLocalPhoneAccount(
      {
        phoneRaw: '70 22 22 22',
        countryDialCode: '+226',
        pin: '2460',
        pinConfirm: '2460',
        ownerName: 'Commerçant B',
        boutiqueName: 'Boutique B',
        city: 'Bobo-Dioulasso',
        planId: 'decouverte',
      },
      driver,
    );
    expect(accB.ok).toBe(true);
    if (!accB.ok) return;

    expect(accB.shop.boutiqueId).not.toBe(accA.shop.boutiqueId);
    expect(accB.shop.products).toHaveLength(0);

    await saveIsolatedShop(
      {
        ...accB.shop,
        products: [
          {
            id: 'PRD-B',
            boutiqueId: accB.shop.boutiqueId,
            name: 'Article exclusif B',
            description: '',
            imageUrl: '',
            category: 'Boissons',
            costPrice: 500,
            sellingPrice: 800,
            quantity: 30,
            alertThreshold: 5,
            createdAt: '2026-06-15',
          },
        ],
      },
      driver,
    );

    // Vérification croisée après reconnexion sur A puis B
    const loginA = await loginLocalPhoneAccount(
      { phoneRaw: '70 11 11 11', countryDialCode: '+226', pin: '1357' },
      driver,
    );
    expect(loginA.ok).toBe(true);
    if (loginA.ok) {
      expect(loginA.shop.boutique.name).toBe('Boutique A');
      expect(loginA.shop.products.map((p) => p.name)).toEqual(['Article exclusif A']);
    }

    const loginB = await loginLocalPhoneAccount(
      { phoneRaw: '70 22 22 22', countryDialCode: '+226', pin: '2460' },
      driver,
    );
    expect(loginB.ok).toBe(true);
    if (loginB.ok) {
      expect(loginB.shop.boutique.name).toBe('Boutique B');
      expect(loginB.shop.products.map((p) => p.name)).toEqual(['Article exclusif B']);
    }
  });

  it('Scénario 11 : Déconnexion locale ferme la session mais conserve toutes les données de la boutique', async () => {
    const acc = await createLocalPhoneAccount(
      {
        phoneRaw: '74 56 78 90',
        countryDialCode: '+226',
        pin: '5791',
        pinConfirm: '5791',
        ownerName: 'Pauline Bamogo',
        boutiqueName: 'Épicerie Bamogo',
        city: 'Ouahigouya',
        planId: 'decouverte',
      },
      driver,
    );
    expect(acc.ok).toBe(true);
    if (!acc.ok) return;

    await saveIsolatedShop(
      {
        ...acc.shop,
        sales: [
          {
            id: 'VNT-KEEP',
            boutiqueId: acc.shop.boutiqueId,
            items: [
              {
                productId: 'P1',
                productName: 'Huile 5L',
                quantity: 1,
                unitPrice: 6500,
                unitCost: 5500,
                lineTotal: 6500,
              },
            ],
            subtotal: 6500,
            discount: 0,
            total: 6500,
            paymentMethod: 'Espèces',
            paidAmount: 6500,
            creditRemaining: 0,
            clientName: 'Client comptoir',
            status: 'Validée',
            createdAt: '2026-06-15 16:40',
          },
        ],
      },
      driver,
    );

    await signOutLocalAccountSession(driver);

    const afterLogoutSession = await getActiveLocalSession(driver);
    expect(afterLogoutSession).toBeNull();

    // Les données de la boutique restent sur l'appareil et réapparaissent à la reconnexion téléphone+PIN
    const shopOnDisk = await loadIsolatedShop(acc.shop.boutiqueId, driver);
    expect(shopOnDisk?.sales).toHaveLength(1);
    expect(shopOnDisk?.sales[0].id).toBe('VNT-KEEP');

    const relogin = await loginLocalPhoneAccount(
      { phoneRaw: '74 56 78 90', countryDialCode: '+226', pin: '5791' },
      driver,
    );
    expect(relogin.ok).toBe(true);
    if (relogin.ok) {
      expect(relogin.shop.sales).toHaveLength(1);
      expect(relogin.shop.sales[0].total).toBe(6500);
    }
  });

  it('Scénario 12 : Compte local téléphone strictement refusé sur /admin et /api/admin/*', async () => {
    const acc = await createLocalPhoneAccount(
      {
        phoneRaw: '70 99 88 77',
        countryDialCode: '+226',
        pin: '6420',
        pinConfirm: '6420',
        ownerName: 'Commerçant Local',
        boutiqueName: 'Boutique Locale',
        city: 'Ouagadougou',
        planId: 'decouverte',
      },
      driver,
    );
    expect(acc.ok).toBe(true);

    const { app } = createBoutikaApiApp({
      verifyIdToken: async () => {
        throw new Error('Unauthenticated');
      },
      adminSecurityOptions: {
        ownerUid: 'uid-owner-001',
        sessionSecret: 'secret-test-for-admin-routes-only-123',
        now: () => Date.now(),
      },
    });

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    activeServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Sans jeton Firebase Owner (cas d'un compte local téléphone), toute route Admin renvoie 401/403
    const roleRes = await fetch(`${baseUrl}/api/admin/verify-admin-role`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(roleRes.status).toBe(401);
    const roleBody = (await roleRes.json()) as { authorized: boolean; role: string };
    expect(roleBody.authorized).toBe(false);
    expect(roleBody.role).toBe('unauthenticated');

    const unlockRes = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ passcode: 'AdminTestPass2026!' }),
    });
    expect(unlockRes.status).toBe(401);

    const statusRes = await fetch(`${baseUrl}/api/admin/shops/BTK-1/status`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nextStatus: 'Suspendu', reason: 'test', confirmed: true }),
    });
    expect(statusRes.status).toBe(401);
  });
});
