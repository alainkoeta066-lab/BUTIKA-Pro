import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  type SnapshotCall = {
    ref: { path?: string; col?: string; args?: unknown[] };
    onNext: (snap: unknown) => void;
    onError: (err: unknown) => void;
    unsub: ReturnType<typeof vi.fn>;
  };

  const calls: SnapshotCall[] = [];
  const docMock = vi.fn((_db: unknown, col: string, id?: string) => ({ path: id ? `${col}/${id}` : col }));
  const isFirestoreServiceAvailableMock = vi.fn(() => true);
  const firestoreReadyListeners = new Set<() => void>();
  const onFirestoreServiceAvailableMock = vi.fn((listener: () => void) => {
    firestoreReadyListeners.add(listener);
    return () => firestoreReadyListeners.delete(listener);
  });
  const handleFirestoreErrorMock = vi.fn((err: unknown) => {
    throw err;
  });

  const onSnapshotMock = vi.fn(
    (
      ref: { path?: string; col?: string; args?: unknown[] },
      onNext: (snap: unknown) => void,
      onError: (err: unknown) => void,
    ) => {
      const unsub = vi.fn();
      calls.push({ ref, onNext, onError, unsub });
      return unsub;
    },
  );

  return {
    calls,
    docMock,
    isFirestoreServiceAvailableMock,
    firestoreReadyListeners,
    onFirestoreServiceAvailableMock,
    handleFirestoreErrorMock,
    onSnapshotMock,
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
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db: unknown, col: string) => ({ col })),
  deleteDoc: vi.fn(),
  doc: mocks.docMock,
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  getDocsFromServer: vi.fn(),
  limit: vi.fn((n: number) => ({ limit: n })),
  onSnapshot: mocks.onSnapshotMock,
  orderBy: vi.fn((...args: unknown[]) => ({ orderBy: args })),
  query: vi.fn((...args: unknown[]) => ({ args })),
  serverTimestamp: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: vi.fn((...args: unknown[]) => ({ where: args })),
  writeBatch: vi.fn(),
}));

vi.mock('../../firebase', () => ({
  SUPER_ADMIN_EMAIL: 'alainkoeta066@gmail.com',
  auth: { currentUser: null },
  db: { __mockDb: true },
  isFirestoreServiceAvailable: mocks.isFirestoreServiceAvailableMock,
  onFirestoreServiceAvailable: mocks.onFirestoreServiceAvailableMock,
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: mocks.handleFirestoreErrorMock,
}));

import {
  formatAuthErrorFr,
  subscribeAdminCloudData,
  subscribeMerchantCloudData,
  subscribePublicPaymentConfig,
} from '../boutikaCloud';

describe('Récupération Firestore — Target ID already exists', () => {
  it('reprend automatiquement un abonnement après le rétablissement de Firestore', () => {
    mocks.isFirestoreServiceAvailableMock.mockReturnValue(false);
    const onUpdate = vi.fn();
    const stop = subscribePublicPaymentConfig(onUpdate);

    expect(onUpdate).toHaveBeenCalledWith(null);
    expect(mocks.docMock).not.toHaveBeenCalled();
    expect(mocks.firestoreReadyListeners.size).toBe(1);

    mocks.isFirestoreServiceAvailableMock.mockReturnValue(true);
    for (const listener of [...mocks.firestoreReadyListeners]) listener();

    expect(mocks.docMock).toHaveBeenCalledWith(expect.anything(), 'paymentSettings', 'public');
    expect(mocks.onSnapshotMock).toHaveBeenCalledTimes(1);

    stop();
    expect(mocks.firestoreReadyListeners.size).toBe(0);
  });

  it('bloque les listeners métier et admin avant doc() si Firestore est indisponible', () => {
    mocks.isFirestoreServiceAvailableMock.mockReturnValue(false);

    const merchantUpdate = vi.fn();
    const adminUpdate = vi.fn();
    const stopMerchant = subscribeMerchantCloudData('owner-test', merchantUpdate);
    const stopAdmin = subscribeAdminCloudData(adminUpdate);

    expect(mocks.docMock).not.toHaveBeenCalled();
    expect(mocks.onSnapshotMock).not.toHaveBeenCalled();
    expect(merchantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ loading: false, error: expect.stringMatching(/Firestore n’est pas initialisé/i) }),
    );
    expect(adminUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ loading: false, error: expect.stringMatching(/Firestore n’est pas initialisé/i) }),
    );

    stopMerchant();
    stopAdmin();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.calls.length = 0;
    mocks.docMock.mockClear();
    mocks.isFirestoreServiceAvailableMock.mockReturnValue(true);
    mocks.firestoreReadyListeners.clear();
    mocks.onFirestoreServiceAvailableMock.mockClear();
    mocks.onSnapshotMock.mockClear();
    mocks.handleFirestoreErrorMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('traduit Target ID already exists en message de reconnexion et non en doublon', () => {
    const msg = formatAuthErrorFr(new Error('Target ID already exists: 1010'));
    expect(msg).toMatch(/Synchronisation Cloud interrompue/i);
    expect(msg).not.toMatch(/enregistrement identique/i);
  });

  it('coalesce les erreurs simultanées Target ID sur boutiques + 8 sous-collections sans spammer handleFirestoreError', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const updates: Array<{ loading: boolean; error?: string | null }> = [];
    const unsub = subscribeMerchantCloudData('EddsoxelH7WJIczqch4gcJnUygF2', (state) => {
      updates.push({ loading: state.loading, error: state.error });
    });

    // Premier snapshot serveur sur boutiques -> attache les 8 sous-collections (9 listeners au total)
    expect(mocks.calls).toHaveLength(1);
    mocks.calls[0].onNext({
      empty: false,
      metadata: { fromCache: false },
      docs: [
        {
          id: 'btk-Eddsoxel-alain',
          data: () => ({
            boutiqueId: 'btk-Eddsoxel-alain',
            ownerUid: 'EddsoxelH7WJIczqch4gcJnUygF2',
            name: 'Ma Boutique',
          }),
        },
      ],
    });
    expect(mocks.calls).toHaveLength(9);

    const firstWave = [...mocks.calls];
    // Simule l'erreur simultanée sur boutiques et toutes les sous-collections
    firstWave.forEach((entry, idx) => {
      entry.onError(new Error(`Target ID already exists: ${1010 + idx * 2}`));
    });

    expect(mocks.handleFirestoreErrorMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    // Tous les écouteurs de la vague 1 ont été libérés
    for (const entry of firstWave) {
      expect(entry.unsub).toHaveBeenCalledTimes(1);
    }

    // Après le backoff (800ms), un seul nouvel écouteur boutiques est réattaché
    vi.advanceTimersByTime(800);
    expect(mocks.calls).toHaveLength(10);

    // Une erreur permission-denied réelle reste bien transmise à handleFirestoreError
    mocks.calls[9].onError(
      Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      }),
    );
    expect(mocks.handleFirestoreErrorMock).toHaveBeenCalledTimes(1);

    unsub();
    warnSpy.mockRestore();
  });

  it('arrête la reconnexion automatique après 3 tentatives et affiche une erreur claire', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const updates: Array<{ loading: boolean; error?: string | null }> = [];
    const unsub = subscribeAdminCloudData((state) => {
      updates.push({ loading: state.loading, error: state.error });
    });

    // 4 listeners initiaux
    expect(mocks.calls).toHaveLength(4);

    // 1re collision -> réattachement après 800ms
    mocks.calls[0].onError(new Error('Target ID already exists: 2010'));
    vi.advanceTimersByTime(800);
    expect(mocks.calls).toHaveLength(8);

    // 2e collision -> réattachement après 1800ms
    mocks.calls[4].onError(new Error('Target ID already exists: 2012'));
    vi.advanceTimersByTime(1800);
    expect(mocks.calls).toHaveLength(12);

    // 3e collision -> réattachement après 3200ms
    mocks.calls[8].onError(new Error('Target ID already exists: 2014'));
    vi.advanceTimersByTime(3200);
    expect(mocks.calls).toHaveLength(16);

    // 4e collision -> abandon propre + message explicite à l'utilisateur
    mocks.calls[12].onError(new Error('Target ID already exists: 2016'));
    expect(mocks.handleFirestoreErrorMock).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(3);
    const last = updates[updates.length - 1];
    expect(last.loading).toBe(false);
    expect(last.error).toMatch(/Rechargez la page/i);

    unsub();
    warnSpy.mockRestore();
  });
});
