import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { User } from 'firebase/auth';

const onboardingMocks = vi.hoisted(() => {
  const batchSetMock = vi.fn();
  const batchCommitMock = vi.fn();
  const writeBatchMock = vi.fn(() => ({
    set: batchSetMock,
    commit: batchCommitMock,
  }));
  const docMock = vi.fn((_db: unknown, col: string, id?: string) => ({
    path: id ? `${col}/${id}` : col,
  }));
  const collectionMock = vi.fn((_db: unknown, col: string) => ({ col }));
  const queryMock = vi.fn((...args: unknown[]) => ({ args }));
  const whereMock = vi.fn((...args: unknown[]) => ({ where: args }));
  const getDocsFromServerMock = vi.fn();
  const getDocFromServerMock = vi.fn();
  const getDocsMock = vi.fn();
  const setDocMock = vi.fn();
  const enableNetworkMock = vi.fn(() => Promise.resolve());
  const serverTimestampMock = vi.fn(() => ({ __type: 'serverTimestamp' }));

  return {
    batchSetMock,
    batchCommitMock,
    writeBatchMock,
    docMock,
    collectionMock,
    queryMock,
    whereMock,
    getDocsFromServerMock,
    getDocFromServerMock,
    getDocsMock,
    setDocMock,
    enableNetworkMock,
    serverTimestampMock,
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => false,
    getPlatform: () => 'web',
  },
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {},
  browserPopupRedirectResolver: {},
  getRedirectResult: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  collection: onboardingMocks.collectionMock,
  deleteDoc: vi.fn(),
  doc: onboardingMocks.docMock,
  enableNetwork: onboardingMocks.enableNetworkMock,
  getDoc: vi.fn(),
  getDocFromServer: onboardingMocks.getDocFromServerMock,
  getDocs: onboardingMocks.getDocsMock,
  getDocsFromServer: onboardingMocks.getDocsFromServerMock,
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: onboardingMocks.queryMock,
  serverTimestamp: onboardingMocks.serverTimestampMock,
  setDoc: onboardingMocks.setDocMock,
  updateDoc: vi.fn(),
  where: onboardingMocks.whereMock,
  writeBatch: onboardingMocks.writeBatchMock,
}));

vi.mock('../../firebase', () => ({
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
  auth: {
    authStateReady: vi.fn(() => Promise.resolve()),
    currentUser: null,
    app: {
      options: {
        authDomain: 'strong-gearbox-c3bk6.firebaseapp.com',
        projectId: 'strong-gearbox-c3bk6',
      },
    },
  },
  db: { __mockDb: true },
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

vi.mock('../nativeGoogleAuth', () => ({
  signInWithNativeGoogle: vi.fn(),
  signOutNativeGoogle: vi.fn(),
}));

import { createCloudBoutique } from '../boutikaCloud';
import {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  PENDING_GOOGLE_AUTH_DRAFT_KEY,
} from '../../components/boutika/AuthAndBillingFlow';
import {
  createBoutikaApiApp,
  loadFirebaseAppletConfig,
  verifyFirebaseIdTokenWithSafeFallback,
} from '../../../server';

function createMemorySessionStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('Parcours multi-niveaux — Brouillon onboarding, Firestore createCloudBoutique & Serveur API', () => {
  beforeEach(() => {
    onboardingMocks.batchSetMock.mockReset();
    onboardingMocks.batchCommitMock.mockReset();
    onboardingMocks.batchCommitMock.mockResolvedValue(undefined);
    onboardingMocks.writeBatchMock.mockClear();
    onboardingMocks.docMock.mockClear();
    onboardingMocks.getDocsFromServerMock.mockReset();
    onboardingMocks.getDocsFromServerMock.mockResolvedValue({ docs: [] });
    onboardingMocks.getDocFromServerMock.mockImplementation(async (ref: { path?: string }) => {
      const write = [...onboardingMocks.batchSetMock.mock.calls].reverse().find(
        ([target]) => (target as { path?: string })?.path === ref.path,
      );
      const data = write?.[1];
      return { exists: () => Boolean(data), data: () => data };
    });
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/auth/verify-merchant')) {
        return Promise.resolve(new Response(JSON.stringify({
          ok: true,
          uid: 'uidNewMerchant01',
          email: 'nouveau.marchand@gmail.com',
          provider: 'google.com',
          emailVerified: true,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
      }
      return originalFetch(input, init);
    }));
    onboardingMocks.getDocsMock.mockReset();
    onboardingMocks.getDocsMock.mockResolvedValue({ docs: [] });
    onboardingMocks.setDocMock.mockReset();
    onboardingMocks.setDocMock.mockResolvedValue(undefined);
    onboardingMocks.enableNetworkMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Niveau 3A — gère le brouillon d’inscription Google (chargement, expiration 15 min, nettoyage)', () => {
    const storage = createMemorySessionStorage();
    vi.stubGlobal('window', { sessionStorage: storage });

    // 1. Brouillon valide restauré avec assainissement des valeurs (slug invalide -> decouverte)
    storage.setItem(
      PENDING_GOOGLE_AUTH_DRAFT_KEY,
      JSON.stringify({
        authMode: 'register',
        step: 'onboarding',
        planId: 'INVALID PLAN!',
        fullName: 'Awa Koné',
        googleEmailHint: 'awa@gmail.com',
        savedAt: Date.now(),
      }),
    );
    const loaded = loadPendingGoogleAuthDraft();
    expect(loaded).toMatchObject({
      authMode: 'register',
      step: 'onboarding',
      planId: 'decouverte',
      fullName: 'Awa Koné',
      googleEmailHint: 'awa@gmail.com',
    });

    // 1b. Slug de tarif personnalisé valide conservé
    storage.setItem(
      PENDING_GOOGLE_AUTH_DRAFT_KEY,
      JSON.stringify({
        authMode: 'register',
        step: 'billing',
        planId: 'grossiste-pro',
        savedAt: Date.now(),
      }),
    );
    expect(loadPendingGoogleAuthDraft()?.planId).toBe('grossiste-pro');

    // 2. Brouillon expiré (> 15 min) purgé automatiquement
    storage.setItem(
      PENDING_GOOGLE_AUTH_DRAFT_KEY,
      JSON.stringify({
        authMode: 'register',
        step: 'billing',
        planId: 'standard',
        savedAt: Date.now() - 20 * 60 * 1000,
      }),
    );
    expect(loadPendingGoogleAuthDraft()).toBeNull();
    expect(storage.getItem(PENDING_GOOGLE_AUTH_DRAFT_KEY)).toBeNull();

    // 3. Nettoyage explicite après annulation ou erreur
    storage.setItem(
      PENDING_GOOGLE_AUTH_DRAFT_KEY,
      JSON.stringify({ authMode: 'login', step: 'auth', planId: 'decouverte', savedAt: Date.now() }),
    );
    clearPendingGoogleAuthDraft();
    expect(storage.getItem(PENDING_GOOGLE_AUTH_DRAFT_KEY)).toBeNull();
  });

  it('Niveau 3B — crée la boutique Cloud d’un nouvel arrivant (essai gratuit 48h, plan payant, anti-doublon & reprise permission-denied)', async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue('fresh-firebase-jwt');
    const newUser = {
      uid: 'uidNewMerchant01',
      email: 'nouveau.marchand@gmail.com',
      displayName: 'Salif Ouédraogo',
      emailVerified: true,
      getIdToken: getIdTokenMock,
      getIdTokenResult: vi.fn().mockResolvedValue({
        token: 'fresh-firebase-jwt',
        signInProvider: 'google.com',
        claims: {},
      }),
    } as unknown as User;

    // 1. Création essai gratuit ('decouverte') -> statut 'En attente de paiement' + ESSAI_EN_ATTENTE (5 écritures batch cohérentes)
    const bId = await createCloudBoutique({
      user: newUser,
      boutiqueInput: {
        name: 'Boutique Wend-Panga',
        logoPreset: 'gold-loom',
        ownerName: 'Salif Ouédraogo',
        phone: '+226 70 11 22 33',
        city: 'Ouagadougou',
        address: 'Secteur 15',
        openingHours: '08h00 - 20h00',
        category: 'Alimentation',
        acceptedPayments: ['Espèces', 'Orange Money'],
        currency: 'F CFA',
      },
      plan: {
        id: 'decouverte',
        name: 'Essai Gratuit (2 jours)',
        priceFCFA: 0,
        durationDays: 2,
        tagline: 'Découverte',
        features: [],
        dashboardAccess: true,
        maxBoutiques: 1,
        maxProducts: 100,
        aiMonthlyQuota: 10,
        aiTier: 'light',
      },
      provider: 'Orange Money',
      startDate: '2026-12-14T10:00:00Z',
      expirationDate: '2026-12-20T10:00:00Z', // Doit être borné à 48h max
    });

    expect(bId).toMatch(/^btk-uidNewMe-/);
    expect(onboardingMocks.batchSetMock).toHaveBeenCalledTimes(5);
    const boutiqueWrite = onboardingMocks.batchSetMock.mock.calls[0][1];
    expect(boutiqueWrite).toMatchObject({
      boutiqueId: bId,
      ownerUid: 'uidNewMerchant01',
      ownerEmail: 'nouveau.marchand@gmail.com',
      planId: 'decouverte',
      subscriptionStatus: 'En attente de paiement',
      accessStatus: 'ESSAI_EN_ATTENTE',
      subscriptionStartDate: '2026-12-14T10:00:00Z',
      subscriptionExpirationDate: '2026-12-16T10:00:00Z',
    });
    expect(onboardingMocks.batchCommitMock).toHaveBeenCalledTimes(1);

    // 2. Plan payant ('standard') -> statut 'En attente de paiement' + reprise après permission-denied
    onboardingMocks.batchSetMock.mockClear();
    onboardingMocks.batchCommitMock.mockClear();
    onboardingMocks.batchCommitMock
      .mockRejectedValueOnce(
        Object.assign(new Error('Missing or insufficient permissions.'), {
          code: 'permission-denied',
        }),
      )
      .mockResolvedValueOnce(undefined);

    const paidId = await createCloudBoutique({
      user: newUser,
      boutiqueInput: {
        name: 'Mode Faso',
        logoPreset: 'emerald-crown',
        ownerName: 'Salif Ouédraogo',
        phone: '+226 70 11 22 33',
        city: 'Bobo-Dioulasso',
        address: '',
        openingHours: '08h00 - 20h00',
        category: 'Boutique & Mode',
        acceptedPayments: ['Orange Money'],
        currency: 'F CFA',
      },
      plan: {
        id: 'standard',
        name: 'Standard',
        priceFCFA: 2500,
        durationDays: 30,
        tagline: 'Standard',
        features: [],
        dashboardAccess: true,
        maxBoutiques: 1,
        maxProducts: 500,
        aiMonthlyQuota: 100,
        aiTier: 'standard',
      },
      provider: 'Moov Money',
      startDate: '2026-12-14T10:00:00Z',
      expirationDate: '2027-01-13T10:00:00Z',
      skipDuplicateCheck: true,
    });

    expect(paidId).toMatch(/^btk-uidNewMe-/);
    expect(getIdTokenMock).toHaveBeenCalledWith(true);
    expect(onboardingMocks.batchCommitMock).toHaveBeenCalledTimes(2);
    expect(onboardingMocks.batchSetMock.mock.calls[0][1]).toMatchObject({
      planId: 'standard',
      subscriptionStatus: 'En attente de paiement',
    });

    // 3. Anti-doublon : si le compte Google possède déjà une boutique, réutilise son ID sans recréer
    onboardingMocks.batchCommitMock.mockClear();
    onboardingMocks.getDocsFromServerMock.mockResolvedValueOnce({
      docs: [
        {
          id: 'btk-existing-shop',
          data: () => ({
            boutiqueId: 'btk-existing-shop',
            salesCount: 3,
            productsCount: 5,
            subscriptionStatus: 'Actif',
          }),
        },
      ],
    });
    const reusedId = await createCloudBoutique({
      user: newUser,
      boutiqueInput: {
        name: 'Autre Nom',
        logoPreset: 'gold-loom',
        ownerName: 'Salif',
        phone: '+226 70 00 00 00',
        city: 'Ouagadougou',
        address: '',
        openingHours: '08h00 - 20h00',
        category: 'Commerce général',
        acceptedPayments: ['Espèces'],
        currency: 'F CFA',
      },
      plan: {
        id: 'decouverte',
        name: 'Essai Gratuit (2 jours)',
        priceFCFA: 0,
        durationDays: 2,
        tagline: 'Découverte',
        features: [],
        dashboardAccess: true,
        maxBoutiques: 1,
        maxProducts: 100,
        aiMonthlyQuota: 10,
        aiTier: 'light',
      },
      provider: 'Orange Money',
      startDate: '2026-12-14T10:00:00Z',
      expirationDate: '2026-12-16T10:00:00Z',
    });
    expect(reusedId).toBe('btk-existing-shop');
    expect(onboardingMocks.batchCommitMock).not.toHaveBeenCalled();
  });

  it('Niveau 4 — vérifie la configuration Firebase serveur, verifyIdToken et les routes HTTP /api/health + CORS', async () => {
    const cfg = loadFirebaseAppletConfig();
    expect(cfg).toEqual({
      projectId: 'strong-gearbox-c3bk6',
      firestoreDatabaseId: 'ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d',
    });

    // 1. Tolère une sonde de révocation indisponible (IAM absent) après validation RSA réussie
    const verifyIdTokenMock = vi
      .fn()
      .mockResolvedValueOnce({
        uid: 'u-server-1',
        email: 'commercant@gmail.com',
        email_verified: true,
      })
      .mockRejectedValueOnce(
        Object.assign(new Error('Cloud IAM metadata unavailable'), {
          code: 'auth/insufficient-permission',
        }),
      );
    let revocationOperational = true;
    const verified = await verifyFirebaseIdTokenWithSafeFallback(
      { verifyIdToken: verifyIdTokenMock },
      'valid-jwt',
      {
        onRevocationStatus: (ok) => {
          revocationOperational = ok;
        },
      },
    );
    expect(verified).toMatchObject({
      uid: 'u-server-1',
      email: 'commercant@gmail.com',
      emailVerified: true,
    });
    expect(revocationOperational).toBe(false);

    // 2. Rejette strictement un jeton révoqué
    const revokedMock = vi
      .fn()
      .mockResolvedValueOnce({ uid: 'u-revoked', email_verified: true })
      .mockRejectedValueOnce(
        Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' }),
      );
    await expect(
      verifyFirebaseIdTokenWithSafeFallback({ verifyIdToken: revokedMock }, 'revoked-jwt'),
    ).rejects.toMatchObject({ code: 'TOKEN_REVOKED' });

    // 3. Test HTTP réel sur le serveur Express /api/health et CORS
    const { app } = createBoutikaApiApp({ disableFirestoreRest: true });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const healthRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://strong-gearbox-c3bk6.firebaseapp.com' },
      });
      // Firestore Admin est volontairement désactivé dans ce test :
      // le endpoint doit donc annoncer un état dégradé (503), pas "online".
      expect(healthRes.status).toBe(503);
      expect(healthRes.headers.get('access-control-allow-origin')).toBe(
        'https://strong-gearbox-c3bk6.firebaseapp.com',
      );
      const healthBody = (await healthRes.json()) as Record<string, unknown>;
      expect(healthBody).toMatchObject({
        ok: false,
        firebaseConfigLoaded: true,
        status: 'degraded',
        apkRegistryStoreMode: 'file',
        phonePinStoreMode: 'file',
        adminSecurityStoreMode: 'file',
      });

      const blockedRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil-phishing.example.com' },
      });
      expect(blockedRes.status).toBe(403);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });
});
