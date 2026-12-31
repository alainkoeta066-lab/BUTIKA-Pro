import { Capacitor } from '@capacitor/core';
import { type FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Persistence,
} from 'firebase/auth';
import {
  doc,
  type Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const SUPER_ADMIN_EMAIL = 'alainkoeta066@gmail.com';

let firestoreInitError: string | null = null;
let authInitError: string | null = null;
let authServiceReady = false;

function hasValidFirebaseConfig(): boolean {
  const projectId = typeof firebaseConfig?.projectId === 'string' ? firebaseConfig.projectId.trim() : '';
  const apiKey = typeof firebaseConfig?.apiKey === 'string' ? firebaseConfig.apiKey.trim() : '';
  return Boolean(projectId && apiKey && !apiKey.includes(':'));
}

function isValidFirebaseApp(candidate: unknown): candidate is FirebaseApp {
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      'options' in candidate &&
      (candidate as { options?: unknown }).options &&
      typeof (candidate as { options?: unknown }).options === 'object',
  );
}

function isValidAuthInstance(candidate: unknown, expectedApp: FirebaseApp): candidate is Auth {
  return Boolean(
    candidate &&
      typeof candidate === 'object' &&
      'app' in candidate &&
      (candidate as { app?: unknown }).app === expectedApp &&
      'config' in candidate &&
      typeof (candidate as { config?: unknown }).config === 'object',
  );
}

function createFirebaseApp(): FirebaseApp {
  if (!hasValidFirebaseConfig()) {
    const reason = 'Configuration Firebase absente ou invalide (projectId / apiKey).';
    firestoreInitError = reason;
    authInitError = reason;
    throw new Error(reason);
  }

  try {
    const existing = typeof getApps === 'function' ? getApps() : [];
    const matchingApp = existing.find(
      (candidate) =>
        isValidFirebaseApp(candidate) &&
        candidate.options.projectId === firebaseConfig.projectId &&
        candidate.options.apiKey === firebaseConfig.apiKey,
    );
    if (matchingApp && isValidFirebaseApp(matchingApp)) return matchingApp;
    return initializeApp(firebaseConfig);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    firestoreInitError = reason;
    authInitError = reason;
    console.error('[firebase] Initialisation de l’application Firebase impossible :', reason);
    throw new Error(`FirebaseApp indisponible : ${reason}`);
  }
}

const app = createFirebaseApp();

export function isFirestoreServiceAvailable(): boolean {
  if (firestoreInitError !== null) return false;
  try {
    // This SDK-level check rejects plain objects, stale service instances and
    // Firestore objects created by an incompatible SDK copy before any caller uses doc().
    doc(db, '__boutika_runtime_check__', '__probe__');
    return true;
  } catch (err) {
    firestoreInitError = err instanceof Error ? err.message : String(err);
    return false;
  }
}

export function getFirestoreInitError(): string | null {
  return firestoreInitError;
}

export function isAuthServiceAvailable(): boolean {
  return authServiceReady;
}

export function getAuthInitError(): string | null {
  return authInitError;
}

function canUseIndexedDb(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function canUseBroadcastChannel(): boolean {
  try {
    return typeof BroadcastChannel === 'function';
  } catch {
    return false;
  }
}

function canUseWebStorage(kind: 'localStorage' | 'sessionStorage'): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const storage = window[kind];
    if (!storage || typeof storage.setItem !== 'function') return false;
    const probeKey = '__btk_storage_probe__';
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

function assertFirestoreInstance(candidate: unknown, databaseId: string): Firestore {
  try {
    doc(candidate as Firestore, '__boutika_runtime_check__', '__probe__');
    return candidate as Firestore;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Instance Firestore invalide pour la base "${databaseId}" : ${detail}`);
  }
}

function createFirestoreInstance(): Firestore {
  if (!isValidFirebaseApp(app)) {
    const reason = 'FirebaseApp invalide : initialisation Firestore refusée.';
    firestoreInitError = reason;
    throw new Error(reason);
  }

  const configuredDatabaseId =
    typeof firebaseConfig.firestoreDatabaseId === 'string'
      ? firebaseConfig.firestoreDatabaseId.trim()
      : '';
  const databaseId = configuredDatabaseId || '(default)';
  const hasIdb = canUseIndexedDb();
  const hasBc = canUseBroadcastChannel();
  const isBrowser =
    typeof window !== 'undefined' && typeof document !== 'undefined';
  const transportSettings = isBrowser
    ? {
        experimentalAutoDetectLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 20 },
      }
    : {};

  if (hasIdb && hasBc) {
    try {
      return assertFirestoreInstance(initializeFirestore(
        app,
        {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
          ...transportSettings,
        },
        databaseId,
      ), databaseId);
    } catch {
      // Repli vers la persistance mono-onglet, notamment pour les anciennes WebView Android.
    }
  }

  if (hasIdb) {
    try {
      return assertFirestoreInstance(initializeFirestore(
        app,
        {
          localCache: persistentLocalCache({}),
          ...transportSettings,
        },
        databaseId,
      ), databaseId);
    } catch {
      // Repli vers le cache mémoire.
    }
  }

  try {
    return assertFirestoreInstance(initializeFirestore(
      app,
      {
        ...transportSettings,
      },
      databaseId,
    ), databaseId);
  } catch (initializationError) {
    try {
      // Récupère exclusivement la base demandée : jamais de bascule implicite vers (default).
      return assertFirestoreInstance(getFirestore(app, databaseId), databaseId);
    } catch (fallbackError) {
      firestoreInitError =
        fallbackError instanceof Error
          ? fallbackError.message
          : initializationError instanceof Error
            ? initializationError.message
            : String(fallbackError);
      console.error('[firebase] Firestore indisponible :', firestoreInitError);
      throw new Error(
        'Firestore indisponible pour la base "' + databaseId + '" : ' + firestoreInitError,
      );
    }
  }
}

function buildRuntimeAuthPersistences(isNative: boolean): Persistence[] {
  const candidates: Persistence[] = [];
  const hasLocal = canUseWebStorage('localStorage');
  const hasIdb = canUseIndexedDb();
  const hasSession = canUseWebStorage('sessionStorage');

  if (isNative) {
    if (hasLocal) candidates.push(browserLocalPersistence);
    if (hasIdb) candidates.push(indexedDBLocalPersistence);
    if (hasSession) candidates.push(browserSessionPersistence);
  } else {
    if (hasIdb) candidates.push(indexedDBLocalPersistence);
    if (hasLocal) candidates.push(browserLocalPersistence);
    if (hasSession) candidates.push(browserSessionPersistence);
  }

  if (candidates.length === 0) {
    candidates.push(inMemoryPersistence);
  }
  return candidates;
}

function createAuthInstance(): Auth | null {
  authServiceReady = false;
  if (!isValidFirebaseApp(app)) {
    authInitError = authInitError || 'Application Firebase non initialisée.';
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn(
        '[firebase] Service Auth ignoré car l’application Firebase n’est pas valide :',
        authInitError,
      );
    }
    return null;
  }

  const isNonBrowser =
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof navigator === 'undefined';

  if (isNonBrowser) {
    try {
      const candidate = getAuth(app);
      if (isValidAuthInstance(candidate, app)) {
        authInitError = null;
        authServiceReady = true;
        return candidate;
      }
      authInitError = 'Instance Firebase Auth invalide (liaison FirebaseApp/config manquante).';
    } catch (err) {
      authInitError = err instanceof Error ? err.message : String(err);
    }
    return null;
  }

  let isNative = false;
  try {
    isNative = typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    isNative = false;
  }

  const persistence = buildRuntimeAuthPersistences(isNative);
  const attempts: Array<() => Auth> = [
    () =>
      initializeAuth(
        app,
        isNative
          ? { persistence }
          : {
              persistence,
              popupRedirectResolver: browserPopupRedirectResolver,
            },
      ),
    () => getAuth(app),
    () => initializeAuth(app, { persistence: [inMemoryPersistence] }),
  ];

  let lastError: string | null = null;
  for (const attempt of attempts) {
    try {
      const candidate = attempt();
      if (isValidAuthInstance(candidate, app)) {
        authInitError = null;
        authServiceReady = true;
        return candidate;
      }
      lastError = 'Instance Firebase Auth invalide (liaison FirebaseApp/config manquante).';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  authInitError = lastError || 'Impossible d’initialiser Firebase Auth.';
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(
      '[firebase] Service Auth indisponible dans cet environnement, bascule en mode local :',
      authInitError,
    );
  }
  return null;
}

export const db = createFirestoreInstance();
export const auth: Auth | null = createAuthInstance();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function isFirestoreConfigInvalid(): Promise<boolean> {
  const projectId = (firebaseConfig.projectId || '').trim();
  const apiKey = (firebaseConfig.apiKey || '').trim();
  const databaseId = (firebaseConfig.firestoreDatabaseId || '(default)').trim();

  if (!projectId || !apiKey || projectId === 'remixed-project-id') {
    return true;
  }

  if (typeof fetch !== 'function') {
    return false;
  }

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/test/connection`;
      const res = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (res.status === 200 || res.status === 401 || res.status === 403) {
        return false;
      }
      if (res.status === 400) {
        return true;
      }
      if (res.status === 404) {
        const body = await res.text().catch(() => '');
        return !/document\b.*not found/i.test(body);
      }
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    // Erreur réseau / mode hors-ligne réel : ne pas signaler une erreur de configuration Firebase
    return false;
  }
}

export async function testConnection(): Promise<void> {
  if (!isFirestoreServiceAvailable() || !isValidFirebaseApp(app)) {
    return;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  const probe = async (): Promise<void> => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };
  try {
    await probe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }
      try {
        await probe();
      } catch (retryError) {
        if (
          retryError instanceof Error &&
          retryError.message.includes('the client is offline')
        ) {
          const invalid = await isFirestoreConfigInvalid();
          if (invalid) {
            console.error('Please check your Firebase configuration.');
          }
        }
      }
    }
  }
}
