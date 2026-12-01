/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { auth, testConnection } from './firebase';
import {
  type AdminCloudState,
  approveCloudAdminPayment,
  cancelCloudSale,
  createCloudBoutique,
  createCloudClient,
  createCloudExpense,
  createCloudMemory,
  createCloudMovement,
  createCloudOrder,
  createCloudSale,
  deleteCloudMemory,
  deleteCloudProduct,
  formatAuthErrorFr,
  importLocalShopToCloud,
  isPendingPromiseAssertionError,
  isSuperAdminEmail,
  type MerchantCloudState,
  recordCloudCreditRepayment,
  recordCloudUnsupportedQuestion,
  rejectCloudAdminPayment,
  renewCloudSubscription,
  saveCloudPlatformConfig,
  signInWithGoogleCloud,
  signOutCloud,
  subscribeAdminCloudData,
  subscribeAppRelease,
  subscribeMerchantCloudData,
  toggleCloudMerchantStatus,
  updateCloudBoutiqueProfile,
  updateCloudMemory,
  updateCloudOrderStatus,
  upsertCloudProduct,
} from './services/boutikaCloud';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminConsoleView } from './components/boutika/AdminConsoleView';
import { AppUpdateModal } from './components/boutika/AppUpdateModal';
import { AuthAndBillingFlow } from './components/boutika/AuthAndBillingFlow';
import { ExitLockModal } from './components/boutika/ExitLockModal';
import { MerchantShell } from './components/boutika/MerchantShell';
import { PublicLanding } from './components/boutika/PublicLanding';
import { ShopLockScreen } from './components/boutika/ShopLockScreen';
import { useDailyDigestScheduler } from './hooks/useDailyDigestScheduler';
import {
  APP_VERSION,
  type AppReleaseInfo,
  DISMISSED_UPDATE_STORAGE_KEY,
  type DismissedUpdateRecord,
  isDismissedUpdateRecord,
  sanitizeUpdateUrl,
  shouldShowUpdateAlert,
} from './utils/appVersion';
import {
  type BlankShopInput,
  buildBackupFilename,
  createBlankShopState,
  type ParseBackupResult,
  parseShopBackup,
  serializeShopBackup,
} from './utils/backup';
import { computeBilan, DateKey } from './utils/bilan';
import {
  applyClientRepayment,
  applyClientSaleCreditDelta,
  calculateCreditSaleAmounts,
  reverseClientCreditOnSaleCancel,
} from './utils/credits';
import { DailyDigestSettings, digestPeriods, todayKey } from './utils/digestSchedule';
import { safeLoad, safeRemove, safeSave } from './utils/safeStorage';
import {
  createDefaultShopLockConfig,
  createShopLockConfig,
  isShopLockActive,
  isShopLockConfigValue,
  shouldPromptLockOnExit,
  type ShopLockConfig,
} from './utils/shopLock';
import {
  computeCumulativeExpirationDate,
  dispatchSubscriptionNotification,
  evaluateSubscriptionReminderState,
  isSubscriptionReminderPrefs,
  requestSystemNotificationPermission,
  SUBSCRIPTION_REMINDER_PREFS_KEY,
  syncReminderWithServiceWorker,
  type SubscriptionReminderPrefs,
} from './utils/subscriptionReminders';
import { clampTrialExpirationDate, evaluateTrialAccess } from './utils/trialLimits';
import { buildWhatsAppLink, formatBilanMessage } from './utils/whatsapp';
import {
  IMG_PAGNE_WAX,
  INITIAL_AI_PLATFORM_SETTINGS,
  INITIAL_PLANS,
} from './data/boutikaSeed';
import {
  AdminMerchantRecord,
  AiConversationThread,
  AiMessage,
  AiPendingAction,
  AiPlatformSettings,
  AiUsageLogEntry,
  AppSurface,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryCategory,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  DigestLogEntry,
  DigestLogStatus,
  MerchantSection,
  OwnerProfileRecord,
  PaymentMethodBF,
  PlanId,
  PlatformPaymentRecord,
  SaleLineItem,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  UnsupportedQuestionEntry,
} from './types/boutika';

const DEMO_STORAGE_KEY = 'boutika-demo-state-v1';
const ENTRY_PREF_KEY = 'boutika-entry-pref-v1';
const SHOP_LOCK_KEY = 'boutika-shop-lock-v1';

interface EntryPref {
  surface: 'merchant' | 'public';
  mode: 'cloud' | 'local';
  hasOnboardedLocal?: boolean;
}

interface PersistedDemoState {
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

function createDefaultBlankBoutique(): BoutiqueProfile {
  return {
    id: 'BTK-VIERGE',
    subdomainSlug: 'ma-boutique',
    name: '',
    logoPreset: 'gold-loom',
    ownerName: '',
    phone: '',
    city: '',
    address: '',
    openingHours: '',
    category: '',
    acceptedPayments: ['Espèces', 'Orange Money', 'Moov Money', 'Crédit client'],
    currency: 'F CFA',
  };
}

function createDefaultBlankSubscription(): SubscriptionRecord {
  const start = todayDate();
  return {
    planId: 'decouverte',
    status: 'Actif',
    startDate: start,
    expirationDate: clampTrialExpirationDate(start, addDaysIso(2)),
    autoRenew: false,
  };
}

function defaultOwnerProfile(): OwnerProfileRecord {
  return {
    fullName: '',
    whatsappPhone: '',
    secondaryPhone: '',
    email: '',
    notes: '',
    passwordHash: null,
    passwordSalt: null,
    updatedAt: todayDate(),
  };
}

function defaultDigestSettings(): DailyDigestSettings {
  return {
    enabled: false,
    time: '19:00',
    recipientPhone: '',
    appendMonthEnd: true,
    appendYearEnd: true,
    lastTriggeredDate: null,
  };
}

function isPlainObj(u: unknown): u is Record<string, unknown> {
  return typeof u === 'object' && u !== null && !Array.isArray(u);
}

function isEntryPrefValue(u: unknown): u is EntryPref {
  if (!isPlainObj(u)) return false;
  const validSurface = u.surface === 'merchant' || u.surface === 'public';
  const validMode = u.mode === 'cloud' || u.mode === 'local';
  const validFlag =
    u.hasOnboardedLocal === undefined || typeof u.hasOnboardedLocal === 'boolean';
  return validSurface && validMode && validFlag;
}

function isDigestSettingsValue(u: unknown): u is DailyDigestSettings {
  if (!isPlainObj(u)) return false;
  return (
    typeof u.enabled === 'boolean' &&
    typeof u.time === 'string' &&
    typeof u.recipientPhone === 'string' &&
    typeof u.appendMonthEnd === 'boolean' &&
    typeof u.appendYearEnd === 'boolean' &&
    (u.lastTriggeredDate === null || typeof u.lastTriggeredDate === 'string')
  );
}

function isOwnerProfileValue(u: unknown): u is OwnerProfileRecord {
  if (!isPlainObj(u)) return false;
  return (
    typeof u.fullName === 'string' &&
    typeof u.whatsappPhone === 'string' &&
    typeof u.secondaryPhone === 'string' &&
    typeof u.email === 'string' &&
    typeof u.notes === 'string' &&
    (u.passwordHash === null || typeof u.passwordHash === 'string') &&
    (u.passwordSalt === null || typeof u.passwordSalt === 'string') &&
    typeof u.updatedAt === 'string'
  );
}

function isPersistedDemoState(u: unknown): u is PersistedDemoState {
  if (!isPlainObj(u)) return false;
  if (
    isPlainObj(u.boutique) &&
    (u.boutique.id === 'BTQ-BF-0042' || u.boutique.id === 'btk-bf-elegance-001')
  ) {
    return false;
  }
  if (u.ownerProfile !== undefined && !isOwnerProfileValue(u.ownerProfile)) {
    return false;
  }
  if (u.unsupportedQuestions !== undefined && !Array.isArray(u.unsupportedQuestions)) {
    return false;
  }
  return (
    Array.isArray(u.sales) &&
    Array.isArray(u.expenses) &&
    Array.isArray(u.products) &&
    Array.isArray(u.movements) &&
    Array.isArray(u.orders) &&
    Array.isArray(u.clients) &&
    Array.isArray(u.memories) &&
    isDigestSettingsValue(u.digestSettings) &&
    Array.isArray(u.digestLogs)
  );
}

function nowTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function todayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(days: number): string {
  const now = new Date();
  const utc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + Math.max(1, days));
  const d = new Date(utc);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeBoutiqueMetrics(
  salesList: BoutikaSale[],
  productsList: BoutikaProduct[],
): { monthlyRevenueFCFA: number; productsCount: number; salesCount: number } {
  const monthPrefix = todayDate().slice(0, 7);
  const validSales = salesList.filter((s) => s.status === 'Validée');
  const monthlyRevenueFCFA = validSales
    .filter((s) => s.createdAt.startsWith(monthPrefix))
    .reduce((acc, s) => acc + s.total, 0);
  return {
    monthlyRevenueFCFA,
    productsCount: productsList.length,
    salesCount: validSales.length,
  };
}

function emptyMerchantCloudState(): MerchantCloudState {
  return {
    loading: false,
    boutique: null,
    subscription: null,
    subscriptionPayments: [],
    products: [],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    memories: [],
  };
}

function emptyAdminCloudState(): AdminCloudState {
  return {
    loading: false,
    merchants: [],
    platformPayments: [],
    unsupportedQuestions: [],
    plans: null,
    platformSettings: null,
  };
}

export default function App() {
  const initialEntryPref = useMemo(() => safeLoad(ENTRY_PREF_KEY, isEntryPrefValue), []);
  const [surface, setSurface] = useState<AppSurface>(() =>
    initialEntryPref?.surface === 'merchant' &&
    (initialEntryPref.mode === 'cloud' || initialEntryPref.hasOnboardedLocal === true)
      ? 'merchant'
      : 'public',
  );
  const [merchantSection, setMerchantSection] = useState<MerchantSection>(() => {
    if (typeof window !== 'undefined') {
      const requested = new URLSearchParams(window.location.search).get('section');
      if (requested === 'subscription') return 'subscription';
    }
    return 'dashboard';
  });
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [authPlanId, setAuthPlanId] = useState<PlanId>('decouverte');

  const [shopLock, setShopLock] = useState<ShopLockConfig>(
    () => safeLoad(SHOP_LOCK_KEY, isShopLockConfigValue) ?? createDefaultShopLockConfig(),
  );
  const [exitModalTarget, setExitModalTarget] = useState<'public' | 'apk_exit' | 'lock_only' | null>(
    null,
  );

  useEffect(() => {
    safeSave(SHOP_LOCK_KEY, shopLock);
  }, [shopLock]);

  const navStateRef = useRef({ surface, merchantSection });
  navStateRef.current = { surface, merchantSection };
  const shopLockRef = useRef(shopLock);
  shopLockRef.current = shopLock;
  const requestExitRef = useRef<(target: 'public' | 'apk_exit') => void>(() => {});

  const enterMerchantSurface = useCallback(
    (mode: 'cloud' | 'local', hasOnboardedLocal?: boolean) => {
      const prev = safeLoad(ENTRY_PREF_KEY, isEntryPrefValue);
      safeSave(ENTRY_PREF_KEY, {
        surface: 'merchant',
        mode,
        hasOnboardedLocal: hasOnboardedLocal ?? prev?.hasOnboardedLocal ?? false,
      });
      setSurface('merchant');
    },
    [],
  );

  const exitToPublicSurface = useCallback(() => {
    const prev = safeLoad(ENTRY_PREF_KEY, isEntryPrefValue);
    safeSave(ENTRY_PREF_KEY, {
      surface: 'public',
      mode: prev?.mode ?? 'local',
      hasOnboardedLocal: prev?.hasOnboardedLocal ?? false,
    });
    setSurface('public');
  }, []);

  // Configuration native Capacitor (barre d'état, écran de démarrage, bouton Retour Android)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void (async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: '#080E1E' });
        await StatusBar.setStyle({ style: Style.Dark });
      } catch {
        // Ignoré sur WebView non supporté
      }
      try {
        await SplashScreen.hide();
      } catch {
        // Ignoré si déjà masqué
      }
    })();

    const backPromise = CapacitorApp.addListener('backButton', () => {
      const current = navStateRef.current;
      if (current.surface === 'merchant') {
        if (isShopLockActive(shopLockRef.current)) {
          void CapacitorApp.exitApp();
          return;
        }
        if (current.merchantSection !== 'dashboard') {
          setMerchantSection('dashboard');
          return;
        }
        requestExitRef.current('apk_exit');
        return;
      }
      if (current.surface === 'auth' || current.surface === 'onboarding' || current.surface === 'admin') {
        setSurface('public');
        return;
      }
      void CapacitorApp.exitApp();
    });

    return () => {
      void backPromise.then((handle) => handle.remove());
    };
  }, []);

  // Connectivité réelle du navigateur + simulateur hors ligne Phase 1
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);

  useEffect(() => {
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const isOnline = browserOnline && !isSimulatedOffline;

  const initialDemo = useMemo(() => safeLoad(DEMO_STORAGE_KEY, isPersistedDemoState), []);

  // Real Mode State (blank slate until merchant fills Identity + Google Cloud onboarding)
  const [plans, setPlans] = useState<SubscriptionPlan[]>(INITIAL_PLANS);
  const [platformSettings, setPlatformSettings] = useState<AiPlatformSettings>(
    INITIAL_AI_PLATFORM_SETTINGS,
  );
  const [boutique, setBoutique] = useState<BoutiqueProfile>(
    () => initialDemo?.boutique ?? createDefaultBlankBoutique(),
  );
  const [subscription, setSubscription] = useState<SubscriptionRecord>(
    () => initialDemo?.subscription ?? createDefaultBlankSubscription(),
  );
  const [subscriptionPayments, setSubscriptionPayments] = useState<SubscriptionPayment[]>(
    () => initialDemo?.subscriptionPayments ?? [],
  );
  const [ownerProfile, setOwnerProfile] = useState<OwnerProfileRecord>(
    () => initialDemo?.ownerProfile ?? defaultOwnerProfile(),
  );

  const [products, setProducts] = useState<BoutikaProduct[]>(() => initialDemo?.products ?? []);
  const [movements, setMovements] = useState<StockMovement[]>(() => initialDemo?.movements ?? []);
  const [sales, setSales] = useState<BoutikaSale[]>(() => initialDemo?.sales ?? []);
  const [orders, setOrders] = useState<BoutikaOrder[]>(() => initialDemo?.orders ?? []);
  const [clients, setClients] = useState<BoutikaClient[]>(() => initialDemo?.clients ?? []);
  const [expenses, setExpenses] = useState<BoutikaExpense[]>(() => initialDemo?.expenses ?? []);
  const [suppliers] = useState<BoutiqueSupplier[]>([]);
  const [memories, setMemories] = useState<BoutiqueMemoryEntry[]>(
    () => initialDemo?.memories ?? [],
  );
  const [conversations, setConversations] = useState<AiConversationThread[]>([]);
  const [usageLogs, setUsageLogs] = useState<AiUsageLogEntry[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);

  const [digestSettings, setDigestSettings] = useState<DailyDigestSettings>(
    () => initialDemo?.digestSettings ?? defaultDigestSettings(),
  );
  const [digestLogs, setDigestLogs] = useState<DigestLogEntry[]>(
    () => initialDemo?.digestLogs ?? [],
  );
  const [digestReadyBanner, setDigestReadyBanner] = useState<{
    message: string;
    whatsappUrl: string | null;
  } | null>(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const [assistantPrefill, setAssistantPrefill] = useState<{ id: number; text: string } | null>(
    null,
  );

  const [merchants, setMerchants] = useState<AdminMerchantRecord[]>([]);
  const [platformPayments, setPlatformPayments] = useState<PlatformPaymentRecord[]>([]);
  const [unsupportedQuestions, setUnsupportedQuestions] = useState<UnsupportedQuestionEntry[]>(
    () => initialDemo?.unsupportedQuestions ?? [],
  );

  // Firebase Auth + Firestore Cloud State (étape vraie base connectée vers Console Admin)
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudAuthBusy, setCloudAuthBusy] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [merchantCloud, setMerchantCloud] = useState<MerchantCloudState>(emptyMerchantCloudState);
  const [adminCloud, setAdminCloud] = useState<AdminCloudState>(emptyAdminCloudState);
  const [cloudConversations, setCloudConversations] = useState<AiConversationThread[]>([]);
  const [cloudUsageLogs, setCloudUsageLogs] = useState<AiUsageLogEntry[]>([]);
  const [appRelease, setAppRelease] = useState<AppReleaseInfo | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState<DismissedUpdateRecord | null>(() =>
    safeLoad(DISMISSED_UPDATE_STORAGE_KEY, isDismissedUpdateRecord),
  );
  const [reminderPrefs, setReminderPrefs] = useState<SubscriptionReminderPrefs>(
    () =>
      safeLoad(SUBSCRIPTION_REMINDER_PREFS_KEY, isSubscriptionReminderPrefs) ?? {
        optedOut: false,
      },
  );
  const [inAppReminderVisible, setInAppReminderVisible] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<
    'granted' | 'denied' | 'default' | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  });

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    return subscribeAppRelease((next) => {
      setAppRelease(next);
    });
  }, []);

  useEffect(() => {
    const handleFirebasePopupRace = (event: PromiseRejectionEvent) => {
      if (!isPendingPromiseAssertionError(event.reason)) return;
      event.preventDefault();
      setCloudAuthBusy(false);
      setCloudAuthError(formatAuthErrorFr(event.reason));
    };
    window.addEventListener('unhandledrejection', handleFirebasePopupRace);
    return () => {
      window.removeEventListener('unhandledrejection', handleFirebasePopupRace);
    };
  }, []);

  useEffect(() => {
    let unsubMerchant: (() => void) | null = null;
    let unsubAdmin: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (unsubMerchant) {
        unsubMerchant();
        unsubMerchant = null;
      }
      if (unsubAdmin) {
        unsubAdmin();
        unsubAdmin = null;
      }

      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setMerchantCloud(emptyMerchantCloudState());
        setAdminCloud(emptyAdminCloudState());
        setCloudConversations([]);
        setCloudUsageLogs([]);
        return;
      }

      setMerchantCloud((prev) => ({ ...prev, loading: true }));
      unsubMerchant = subscribeMerchantCloudData(user.uid, (next) => {
        setMerchantCloud(next);
      });

      if (isSuperAdminEmail(user.email)) {
        setAdminCloud((prev) => ({ ...prev, loading: true }));
        unsubAdmin = subscribeAdminCloudData((next) => {
          setAdminCloud(next);
        });
      } else {
        setAdminCloud(emptyAdminCloudState());
      }
    });

    return () => {
      unsubAuth();
      if (unsubMerchant) unsubMerchant();
      if (unsubAdmin) unsubAdmin();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (firebaseUser !== null && !merchantCloud.loading && merchantCloud.boutique !== null) {
      if (surface === 'auth' || surface === 'onboarding') {
        enterMerchantSurface('cloud');
      }
      return;
    }
    if (firebaseUser === null && surface === 'merchant') {
      const pref = safeLoad(ENTRY_PREF_KEY, isEntryPrefValue);
      if (pref?.mode === 'cloud' || !pref?.hasOnboardedLocal) {
        setAuthMode(pref?.mode === 'cloud' ? 'login' : 'register');
        setSurface('auth');
      }
    }
  }, [authReady, firebaseUser, merchantCloud.loading, merchantCloud.boutique, surface, enterMerchantSurface]);

  useEffect(() => {
    if (adminCloud.plans && adminCloud.plans.length > 0) {
      setPlans(adminCloud.plans);
    }
  }, [adminCloud.plans]);

  useEffect(() => {
    if (adminCloud.platformSettings) {
      setPlatformSettings(adminCloud.platformSettings);
    }
  }, [adminCloud.platformSettings]);

  const isCloudAdmin = isSuperAdminEmail(firebaseUser?.email);
  const isCloudMerchantActive = Boolean(
    firebaseUser && merchantCloud.boutique && merchantCloud.subscription,
  );

  useEffect(() => {
    const b = merchantCloud.boutique;
    if (!b) {
      setCloudConversations([]);
      return;
    }
    setCloudConversations((prev) => {
      if (prev.length > 0 && prev[0].boutiqueId === b.id) return prev;
      const stamp = nowTimestamp();
      return [
        {
          id: `CONV-CLOUD-${b.id.slice(-6)}`,
          boutiqueId: b.id,
          title: `Assistant · ${b.name}`,
          createdAt: stamp,
          updatedAt: stamp,
          messages: [
            {
              id: `ai-cloud-welcome-${b.id}`,
              sender: 'assistant',
              timestamp: stamp.slice(11, 16),
              executionMode: 'structured_function',
              sources: [`Boutique Cloud ${b.name}`],
              text: `Bonjour ${b.ownerName}. Votre espace ${b.name} est connecté en direct au Cloud et synchronisé avec l’administration Boutika AI. Posez vos questions ou enregistrez vos produits et ventes.`,
            },
          ],
        },
      ];
    });
  }, [merchantCloud.boutique]);

  const activeBoutique: BoutiqueProfile =
    isCloudMerchantActive && merchantCloud.boutique ? merchantCloud.boutique : boutique;
  const activeSubscription: SubscriptionRecord =
    isCloudMerchantActive && merchantCloud.subscription ? merchantCloud.subscription : subscription;
  const activeSubPayments: SubscriptionPayment[] = isCloudMerchantActive
    ? merchantCloud.subscriptionPayments
    : subscriptionPayments;
  const activeProducts: BoutikaProduct[] = isCloudMerchantActive
    ? merchantCloud.products
    : products;
  const activeMovements: StockMovement[] = isCloudMerchantActive
    ? merchantCloud.movements
    : movements;
  const activeSales: BoutikaSale[] = isCloudMerchantActive ? merchantCloud.sales : sales;
  const activeOrders: BoutikaOrder[] = isCloudMerchantActive ? merchantCloud.orders : orders;
  const activeClients: BoutikaClient[] = isCloudMerchantActive ? merchantCloud.clients : clients;
  const activeExpenses: BoutikaExpense[] = isCloudMerchantActive
    ? merchantCloud.expenses
    : expenses;
  const activeMemories: BoutiqueMemoryEntry[] = isCloudMerchantActive
    ? merchantCloud.memories
    : memories;
  const activeSuppliers: BoutiqueSupplier[] = isCloudMerchantActive ? [] : suppliers;
  const activeConversations: AiConversationThread[] = isCloudMerchantActive
    ? cloudConversations
    : conversations;
  const activeUsageLogs: AiUsageLogEntry[] = isCloudMerchantActive ? cloudUsageLogs : usageLogs;
  const activeSessions: SessionRecord[] = isCloudMerchantActive
    ? [
        {
          id: 'SES-CLOUD-ACTIVE',
          device: 'Session Cloud Google',
          location: activeBoutique.city || 'Burkina Faso',
          ipMasked: firebaseUser?.email || 'Google Auth',
          lastActive: 'En ligne',
          current: true,
        },
      ]
    : sessions;
  const activeOwnerProfile: OwnerProfileRecord = isCloudMerchantActive
    ? {
        ...ownerProfile,
        fullName: activeBoutique.ownerName,
        whatsappPhone: ownerProfile.whatsappPhone || activeBoutique.phone,
        email: firebaseUser?.email || ownerProfile.email,
      }
    : ownerProfile;

  const activeDigestSettings: DailyDigestSettings =
    isCloudMerchantActive && !digestSettings.recipientPhone
      ? { ...digestSettings, recipientPhone: activeBoutique.phone }
      : digestSettings;

  const currentToday = todayKey(new Date());
  const currentPlan = useMemo(
    () => plans.find((p) => p.id === activeSubscription.planId) || plans[1],
    [plans, activeSubscription.planId],
  );
  const trialStatus = useMemo(
    () =>
      evaluateTrialAccess({
        subscription: activeSubscription,
        sales: activeSales,
        today: currentToday,
        maxFreeDailySales: currentPlan.maxDailySales,
      }),
    [activeSubscription, activeSales, currentToday, currentPlan.maxDailySales],
  );

  // Persistance des préférences de rappel abonnement + écoute du Service Worker
  useEffect(() => {
    safeSave(SUBSCRIPTION_REMINDER_PREFS_KEY, reminderPrefs);
  }, [reminderPrefs]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; sentAt?: number } | null;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'BOUTIKA_REMINDER_OPTED_OUT') {
        setReminderPrefs((prev) => ({
          ...prev,
          optedOut: true,
          optedOutAt: new Date().toISOString(),
        }));
        setInAppReminderVisible(false);
      } else if (data.type === 'BOUTIKA_REMINDER_SENT' && typeof data.sentAt === 'number') {
        setReminderPrefs((prev) => ({ ...prev, lastSentAt: data.sentAt }));
      } else if (data.type === 'BOUTIKA_OPEN_SUBSCRIPTION') {
        setSurface('merchant');
        setMerchantSection('subscription');
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  useEffect(() => {
    const evalState = evaluateSubscriptionReminderState({
      subscription: activeSubscription,
      trialStatus,
      today: currentToday,
      prefs: reminderPrefs,
    });

    void syncReminderWithServiceWorker({
      active: evalState.inRenewalWindow,
      optedOut: reminderPrefs.optedOut,
      expirationDate: activeSubscription.expirationDate,
      daysRemaining: evalState.daysRemaining,
      boutiqueName: activeBoutique.name,
      planName: currentPlan.name,
      lastSentAt: reminderPrefs.lastSentAt,
    });

    if (!evalState.isReminderActive) {
      setInAppReminderVisible(false);
      return;
    }

    const runCheck = () => {
      const check = evaluateSubscriptionReminderState({
        subscription: activeSubscription,
        trialStatus,
        today: currentToday,
        prefs: reminderPrefs,
      });
      if (!check.isReminderDue || check.daysRemaining === null) return;

      const sentAt = Date.now();
      setInAppReminderVisible(true);
      setReminderPrefs((prev) => ({ ...prev, lastSentAt: sentAt }));
      void dispatchSubscriptionNotification({
        boutiqueName: activeBoutique.name,
        planName: currentPlan.name,
        daysRemaining: check.daysRemaining,
        expirationDate: activeSubscription.expirationDate,
      });
    };

    runCheck();
    const intervalId = window.setInterval(runCheck, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') runCheck();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    activeSubscription,
    trialStatus,
    currentToday,
    reminderPrefs,
    activeBoutique.name,
    currentPlan.name,
  ]);

  const handleOptOutReminders = () => {
    setReminderPrefs((prev) => ({
      ...prev,
      optedOut: true,
      optedOutAt: new Date().toISOString(),
    }));
    setInAppReminderVisible(false);
  };

  const handleEnableReminders = () => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => {
          reg.active?.postMessage({ type: 'BOUTIKA_ENABLE_REMINDERS' });
        })
        .catch(() => {});
    }
    setReminderPrefs((prev) => ({
      ...prev,
      optedOut: false,
      optedOutAt: undefined,
    }));
  };

  const handleRequestNotificationPermission = async () => {
    const result = await requestSystemNotificationPermission();
    setNotificationPermission(result);
    if (result === 'granted') {
      const evalState = evaluateSubscriptionReminderState({
        subscription: activeSubscription,
        trialStatus,
        today: currentToday,
        prefs: reminderPrefs,
      });
      void syncReminderWithServiceWorker({
        active: evalState.inRenewalWindow,
        optedOut: reminderPrefs.optedOut,
        expirationDate: activeSubscription.expirationDate,
        daysRemaining: evalState.daysRemaining,
        boutiqueName: activeBoutique.name,
        planName: currentPlan.name,
        lastSentAt: reminderPrefs.lastSentAt,
      });
    }
  };

  // Sauvegarde locale différée (500 ms) sans bloquer l'application en cas d'échec
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ok = safeSave(DEMO_STORAGE_KEY, {
        sales,
        expenses,
        products,
        movements,
        orders,
        clients,
        memories,
        digestSettings,
        digestLogs: digestLogs.slice(0, 10),
        ownerProfile,
        boutique,
        subscription,
        subscriptionPayments,
        unsupportedQuestions: unsupportedQuestions.slice(0, 30),
      } satisfies PersistedDemoState);
      setStorageWarning(!ok);
    }, 500);

    return () => window.clearTimeout(timer);
  }, [
    sales,
    expenses,
    products,
    movements,
    orders,
    clients,
    memories,
    digestSettings,
    digestLogs,
    ownerProfile,
    boutique,
    subscription,
    subscriptionPayments,
    unsupportedQuestions,
  ]);

  const handleRecordDigestAction = useCallback(
    (params: {
      dateKey: DateKey;
      recipientPhone: string;
      periodsLabel: string;
      message: string;
      status: DigestLogStatus;
    }) => {
      const entry: DigestLogEntry = {
        id: `DIG-${Date.now().toString().slice(-6)}`,
        dateKey: params.dateKey,
        triggeredAt: nowTimestamp(),
        recipientPhone: params.recipientPhone,
        periodsLabel: params.periodsLabel,
        message: params.message,
        status: params.status,
      };
      setDigestLogs((prev) => [entry, ...prev].slice(0, 10));
    },
    [],
  );

  const handleDigestDue = useCallback(
    (dueDateKey: DateKey) => {
      const scopedSales = activeSales.filter((s) => s.boutiqueId === activeBoutique.id);
      const scopedExpenses = activeExpenses.filter((e) => e.boutiqueId === activeBoutique.id);
      const scopedProducts = activeProducts.filter((p) => p.boutiqueId === activeBoutique.id);
      const periods = digestPeriods(dueDateKey, activeDigestSettings);
      const reports = periods.map((p) =>
        computeBilan(p, {
          sales: scopedSales,
          expenses: scopedExpenses,
          products: scopedProducts,
        }),
      );
      const message = formatBilanMessage(reports, {
        boutiqueName: activeBoutique.name,
        isDemo: !isCloudMerchantActive,
      });
      const whatsappUrl = buildWhatsAppLink(activeDigestSettings.recipientPhone, message);
      const periodsLabel = periods
        .map((p) => (p.kind === 'day' ? 'Jour' : p.kind === 'month' ? 'Mois' : 'Année'))
        .join(' + ');

      setDigestSettings((prev) => ({ ...prev, lastTriggeredDate: dueDateKey }));
      handleRecordDigestAction({
        dateKey: dueDateKey,
        recipientPhone: activeDigestSettings.recipientPhone,
        periodsLabel,
        message,
        status: isCloudMerchantActive
          ? 'Aperçu'
          : 'Envoi automatique (simulation en démo)',
      });
      setDigestReadyBanner({ message, whatsappUrl });
    },
    [
      activeSales,
      activeExpenses,
      activeProducts,
      activeBoutique.id,
      activeBoutique.name,
      isCloudMerchantActive,
      activeDigestSettings,
      handleRecordDigestAction,
    ],
  );

  useDailyDigestScheduler({
    settings: activeDigestSettings,
    onDue: handleDigestDue,
  });

  const handleSaveOwnerProfile = useCallback(
    (nextOwner: OwnerProfileRecord, syncWhatsAppPhone: string) => {
      setOwnerProfile(nextOwner);
      if (isCloudMerchantActive) {
        void updateCloudBoutiqueProfile(
          {
            ...activeBoutique,
            ownerName: nextOwner.fullName || activeBoutique.ownerName,
            phone: syncWhatsAppPhone || activeBoutique.phone,
          },
          computeBoutiqueMetrics(activeSales, activeProducts),
        );
      } else {
        setBoutique((prev) => ({
          ...prev,
          ownerName: nextOwner.fullName || prev.ownerName,
          phone: syncWhatsAppPhone || prev.phone,
        }));
      }
      if (syncWhatsAppPhone) {
        setDigestSettings((prev) => ({
          ...prev,
          recipientPhone: syncWhatsAppPhone,
        }));
      }
    },
    [isCloudMerchantActive, activeBoutique, activeSales, activeProducts],
  );

  const handleResetDemo = () => {
    safeRemove(DEMO_STORAGE_KEY);
    setBoutique(createDefaultBlankBoutique());
    setSubscription(createDefaultBlankSubscription());
    setSubscriptionPayments([]);
    setOwnerProfile(defaultOwnerProfile());
    setProducts([]);
    setMovements([]);
    setSales([]);
    setOrders([]);
    setClients([]);
    setExpenses([]);
    setMemories([]);
    setConversations([]);
    setUsageLogs([]);
    setDigestSettings(defaultDigestSettings());
    setDigestLogs([]);
    setDigestReadyBanner(null);
    setUnsupportedQuestions([]);
    setStorageWarning(false);
  };

  const handleStartBlankShop = useCallback(
    (input: Omit<BlankShopInput, 'today'>) => {
      const today = todayDate();
      const blank = createBlankShopState({ ...input, today });
      const stamp = nowTimestamp();
      safeRemove(DEMO_STORAGE_KEY);
      setBoutique(blank.boutique);
      setSubscription(blank.subscription);
      setSubscriptionPayments(blank.subscriptionPayments);
      setOwnerProfile(blank.ownerProfile);
      setDigestSettings(blank.digestSettings);
      setProducts(blank.products);
      setMovements(blank.movements);
      setSales(blank.sales);
      setOrders(blank.orders);
      setClients(blank.clients);
      setExpenses(blank.expenses);
      setMemories(blank.memories);
      setUnsupportedQuestions(blank.unsupportedQuestions);
      setDigestLogs([]);
      setDigestReadyBanner(null);
      setUsageLogs([]);
      setConversations([
        {
          id: `CONV-BLANK-${Date.now().toString().slice(-4)}`,
          boutiqueId: blank.boutique.id,
          title: `Assistant · ${blank.boutique.name}`,
          createdAt: stamp,
          updatedAt: stamp,
          messages: [
            {
              id: `ai-blank-${Date.now()}`,
              sender: 'assistant',
              timestamp: stamp.slice(11, 16),
              executionMode: 'structured_function',
              sources: [`Profil ${blank.boutique.name}`],
              text: `Bienvenue ${blank.boutique.ownerName}. Votre boutique vierge « ${blank.boutique.name} » est prête (0 produit, 0 vente). Commencez par ajouter vos vrais articles.`,
            },
          ],
        },
      ]);
      setStorageWarning(false);
      enterMerchantSurface('local', true);
    },
    [enterMerchantSurface],
  );

  const handleExportBackup = useCallback(() => {
    const json = serializeShopBackup(
      {
        boutique: activeBoutique,
        products: activeProducts,
        movements: activeMovements,
        sales: activeSales,
        orders: activeOrders,
        clients: activeClients,
        expenses: activeExpenses,
        memories: activeMemories,
        unsupportedQuestions: isCloudAdmin ? adminCloud.unsupportedQuestions : unsupportedQuestions,
      },
      todayDate(),
    );
    const filename = buildBackupFilename(activeBoutique.name, currentToday);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [
    activeBoutique,
    activeProducts,
    activeMovements,
    activeSales,
    activeOrders,
    activeClients,
    activeExpenses,
    activeMemories,
    isCloudAdmin,
    adminCloud.unsupportedQuestions,
    unsupportedQuestions,
    currentToday,
  ]);

  const handleRestoreBackup = useCallback((rawJson: string): ParseBackupResult => {
    const res = parseShopBackup(rawJson);
    if (!res.ok) return res;
    const { data } = res.backup;
    setBoutique(data.boutique);
    setProducts(data.products);
    setMovements(data.movements);
    setSales(data.sales);
    setOrders(data.orders);
    setClients(data.clients);
    setExpenses(data.expenses);
    setMemories(data.memories);
    setUnsupportedQuestions(data.unsupportedQuestions);
    setDigestReadyBanner(null);
    return res;
  }, []);

  const handleRecordUnsupportedQuestion = useCallback(
    (text: string, closestSamples: string[]) => {
      const clean = text.trim();
      if (!clean) return;
      if (isCloudMerchantActive && firebaseUser) {
        void recordCloudUnsupportedQuestion({
          ownerUid: firebaseUser.uid,
          boutiqueId: activeBoutique.id,
          boutiqueName: activeBoutique.name,
          text: clean,
          createdAtLabel: nowTimestamp(),
          closestSamples,
        });
        return;
      }
      setUnsupportedQuestions((prev) => {
        if (prev[0] && prev[0].text.toLowerCase() === clean.toLowerCase()) {
          return prev;
        }
        const entry: UnsupportedQuestionEntry = {
          id: `UNSUP-${Date.now().toString().slice(-6)}`,
          text: clean,
          createdAt: nowTimestamp(),
          closestSamples: closestSamples.slice(0, 3),
        };
        return [entry, ...prev].slice(0, 30);
      });
    },
    [isCloudMerchantActive, firebaseUser, activeBoutique.id, activeBoutique.name],
  );

  const handleQuickSendToAssistant = (phrase: string) => {
    setAssistantPrefill({ id: Date.now(), text: phrase });
    setMerchantSection('assistant');
  };

  const handleStartAuth = (mode: 'register' | 'login', planId: PlanId = 'decouverte') => {
    setAuthMode(mode);
    setAuthPlanId(planId);
    setSurface('auth');
  };

  const googleSignInInFlightRef = useRef<Promise<boolean> | null>(null);

  const handleGoogleSignIn = useCallback((emailHint?: string): Promise<boolean> => {
    if (googleSignInInFlightRef.current) {
      return googleSignInInFlightRef.current;
    }
    setCloudAuthBusy(true);
    setCloudAuthError(null);
    const task = (async (): Promise<boolean> => {
      try {
        await signInWithGoogleCloud(emailHint);
        return true;
      } catch (err) {
        setCloudAuthError(formatAuthErrorFr(err));
        return false;
      } finally {
        googleSignInInFlightRef.current = null;
        setCloudAuthBusy(false);
      }
    })();
    googleSignInInFlightRef.current = task;
    return task;
  }, []);

  const handleGoogleSignOut = useCallback(async (): Promise<void> => {
    setCloudAuthBusy(true);
    setCloudAuthError(null);
    try {
      await signOutCloud();
      safeSave(ENTRY_PREF_KEY, {
        surface: 'public',
        mode: 'local',
        hasOnboardedLocal: false,
      });
      setSurface('public');
    } catch (err) {
      setCloudAuthError(formatAuthErrorFr(err));
    } finally {
      setCloudAuthBusy(false);
    }
  }, []);

  const handleCompleteOnboarding = async (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
  }) => {
    const plan = plans.find((p) => p.id === params.planId) || plans[1];
    const start = todayDate();
    const rawExp = addDaysIso(plan.durationDays || 30);
    const exp = plan.id === 'decouverte' ? clampTrialExpirationDate(start, rawExp) : rawExp;

    if (firebaseUser) {
      setCloudAuthError(null);
      try {
        if (merchantCloud.boutique) {
          await updateCloudBoutiqueProfile(
            { ...params.boutique, id: merchantCloud.boutique.id },
            computeBoutiqueMetrics(activeSales, activeProducts),
          );
        } else {
          await createCloudBoutique({
            user: firebaseUser,
            boutiqueInput: {
              name: params.boutique.name,
              logoPreset: params.boutique.logoPreset,
              ownerName: params.boutique.ownerName,
              phone: params.boutique.phone,
              city: params.boutique.city,
              address: params.boutique.address,
              openingHours: params.boutique.openingHours,
              category: params.boutique.category,
              acceptedPayments: params.boutique.acceptedPayments,
              currency: params.boutique.currency,
            },
            plan,
            provider: params.provider,
            startDate: start,
            expirationDate: exp,
          });
        }
        safeRemove(DEMO_STORAGE_KEY);
        setOwnerProfile({
          fullName: params.boutique.ownerName,
          whatsappPhone: params.boutique.phone,
          secondaryPhone: '',
          email: firebaseUser.email || '',
          notes: '',
          passwordHash: null,
          passwordSalt: null,
          updatedAt: start,
        });
        setDigestSettings((prev) => ({
          ...prev,
          recipientPhone: params.boutique.phone,
        }));
        enterMerchantSurface('cloud');
      } catch (err) {
        setCloudAuthError(formatAuthErrorFr(err));
      }
      return;
    }

    const refPrefix =
      params.provider === 'Orange Money'
        ? 'OM'
        : params.provider === 'Moov Money'
          ? 'MM'
          : 'AG';
    const reference = `${refPrefix}-${Date.now().toString().slice(-6)}`;

    const blank = createBlankShopState({
      name: params.boutique.name,
      ownerName: params.boutique.ownerName,
      phone: params.boutique.phone,
      city: params.boutique.city,
      today: start,
    });
    const createdBoutique: BoutiqueProfile = {
      ...blank.boutique,
      id: params.boutique.id,
      subdomainSlug: params.boutique.subdomainSlug,
      logoPreset: params.boutique.logoPreset,
      address: params.boutique.address,
      category: params.boutique.category,
      openingHours: params.boutique.openingHours,
      acceptedPayments: params.boutique.acceptedPayments,
      currency: params.boutique.currency,
    };
    const stamp = nowTimestamp();

    safeRemove(DEMO_STORAGE_KEY);
    setBoutique(createdBoutique);
    setOwnerProfile(blank.ownerProfile);
    setDigestSettings(blank.digestSettings);
    setProducts([]);
    setMovements([]);
    setSales([]);
    setOrders([]);
    setClients([]);
    setExpenses([]);
    setMemories([]);
    setUnsupportedQuestions([]);
    setDigestLogs([]);
    setDigestReadyBanner(null);
    setUsageLogs([]);
    setConversations([
      {
        id: `CONV-NEW-${Date.now().toString().slice(-4)}`,
        boutiqueId: createdBoutique.id,
        title: `Assistant · ${createdBoutique.name}`,
        createdAt: stamp,
        updatedAt: stamp,
        messages: [
          {
            id: `ai-new-${Date.now()}`,
            sender: 'assistant',
            timestamp: stamp.slice(11, 16),
            executionMode: 'structured_function',
            sources: [`Profil ${createdBoutique.name}`],
            text: `Bienvenue ${createdBoutique.ownerName}. Votre espace vierge « ${createdBoutique.name} » est prêt (0 produit, 0 vente). Commencez par ajouter vos vrais articles.`,
          },
        ],
      },
    ]);

    setSubscription({
      planId: plan.id,
      status: 'Actif',
      startDate: start,
      expirationDate: exp,
      autoRenew: false,
    });

    const newPayment: SubscriptionPayment = {
      id: `PAY-BF-${Date.now().toString().slice(-4)}`,
      date: start,
      planName: plan.name,
      amountFCFA: plan.priceFCFA,
      provider: params.provider,
      reference,
      status: 'Confirmé (Démo)',
    };
    setSubscriptionPayments([newPayment]);

    const newPlatformTx: PlatformPaymentRecord = {
      id: `TX-BF-${Date.now().toString().slice(-4)}`,
      boutiqueName: createdBoutique.name,
      ownerName: createdBoutique.ownerName,
      planName: plan.name,
      amountFCFA: plan.priceFCFA,
      provider: params.provider,
      reference,
      date: stamp,
      status: 'Confirmé (Démo)',
    };
    setPlatformPayments((prev) => [newPlatformTx, ...prev]);

    setMerchants((prev) => [
      {
        id: `MRC-${createdBoutique.id.slice(-6)}`,
        boutiqueId: createdBoutique.id,
        boutiqueName: createdBoutique.name,
        ownerName: createdBoutique.ownerName,
        phone: createdBoutique.phone,
        city: createdBoutique.city,
        planId: plan.id,
        status: 'Actif',
        expirationDate: exp,
        monthlyRevenueFCFA: plan.priceFCFA,
        productsCount: 0,
        salesCount: 0,
      },
      ...prev.filter((m) => m.boutiqueId !== createdBoutique.id),
    ]);

    enterMerchantSurface('local', true);
  };

  const handleUpdateBoutique = (next: BoutiqueProfile) => {
    if (isCloudMerchantActive) {
      void updateCloudBoutiqueProfile(next, computeBoutiqueMetrics(activeSales, activeProducts));
      return;
    }
    setBoutique(next);
  };

  const handleAddProduct = (p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => {
    const prodId = `PRD-${Date.now().toString().slice(-6)}`;
    const newProd: BoutikaProduct = {
      ...p,
      id: prodId,
      boutiqueId: activeBoutique.id,
      createdAt: todayDate(),
    };
    if (isCloudMerchantActive && firebaseUser) {
      void upsertCloudProduct(firebaseUser.uid, newProd, true, activeProducts.length + 1);
      if (p.quantity > 0) {
        void createCloudMovement(firebaseUser.uid, {
          id: `MVT-${Date.now().toString().slice(-6)}`,
          boutiqueId: activeBoutique.id,
          productId: newProd.id,
          productName: newProd.name,
          type: 'Entrée',
          quantityDelta: p.quantity,
          reason: 'Création produit — stock initial',
          createdAt: nowTimestamp(),
        });
      }
      return;
    }

    setProducts((prev) => [newProd, ...prev]);
    if (p.quantity > 0) {
      setMovements((prev) => [
        {
          id: `MVT-${Date.now().toString().slice(-4)}`,
          boutiqueId: boutique.id,
          productId: newProd.id,
          productName: newProd.name,
          type: 'Entrée',
          quantityDelta: p.quantity,
          reason: 'Création produit — stock initial',
          createdAt: nowTimestamp(),
        },
        ...prev,
      ]);
    }
  };

  const handleUpdateProduct = (
    id: string,
    p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>,
  ) => {
    if (isCloudMerchantActive && firebaseUser) {
      const existing = activeProducts.find((item) => item.id === id);
      if (!existing) return;
      void upsertCloudProduct(firebaseUser.uid, { ...existing, ...p }, false);
      return;
    }
    setProducts((prev) => prev.map((item) => (item.id === id ? { ...item, ...p } : item)));
  };

  const handleDeleteProduct = (id: string) => {
    if (isCloudMerchantActive) {
      void deleteCloudProduct(activeBoutique.id, id, Math.max(0, activeProducts.length - 1));
      return;
    }
    setProducts((prev) => prev.filter((item) => item.id !== id));
  };

  const handleRecordStockMovement = (params: {
    productId: string;
    type: 'Entrée' | 'Sortie';
    quantity: number;
    reason: string;
  }) => {
    const target = activeProducts.find((p) => p.id === params.productId);
    if (!target) return;

    const delta = params.type === 'Entrée' ? params.quantity : -params.quantity;
    const nextQty = Math.max(0, target.quantity + delta);

    if (isCloudMerchantActive && firebaseUser) {
      void createCloudMovement(
        firebaseUser.uid,
        {
          id: `MVT-${Date.now().toString().slice(-6)}`,
          boutiqueId: activeBoutique.id,
          productId: target.id,
          productName: target.name,
          type: params.type,
          quantityDelta: delta,
          reason: params.reason,
          createdAt: nowTimestamp(),
        },
        nextQty,
      );
      return;
    }

    setProducts((prev) =>
      prev.map((p) => (p.id === params.productId ? { ...p, quantity: nextQty } : p)),
    );
    setMovements((prev) => [
      {
        id: `MVT-${Date.now().toString().slice(-4)}`,
        boutiqueId: boutique.id,
        productId: target.id,
        productName: target.name,
        type: params.type,
        quantityDelta: delta,
        reason: params.reason,
        createdAt: nowTimestamp(),
      },
      ...prev,
    ]);
  };

  const handleValidateSale = (params: {
    items: SaleLineItem[];
    discount: number;
    paymentMethod: PaymentMethodBF;
    clientName: string;
    advancePaid?: number;
  }) => {
    if (trialStatus.expired || trialStatus.salesLimitReached) return;
    const subtotal = params.items.reduce((acc, i) => acc + i.lineTotal, 0);
    const total = Math.max(0, subtotal - params.discount);
    const { paidAmount, creditRemaining } = calculateCreditSaleAmounts(
      total,
      params.paymentMethod,
      params.advancePaid ?? 0,
    );
    const saleId = `VNT-${Date.now().toString().slice(-6)}`;
    const stamp = nowTimestamp();
    const today = todayDate();

    const newSale: BoutikaSale = {
      id: saleId,
      boutiqueId: activeBoutique.id,
      items: params.items,
      subtotal,
      discount: params.discount,
      total,
      paymentMethod: params.paymentMethod,
      paidAmount,
      creditRemaining,
      clientName: params.clientName,
      status: 'Validée',
      createdAt: stamp,
    };

    const saleMovements: StockMovement[] = params.items.map((line, idx) => ({
      id: `MVT-${Date.now().toString().slice(-6)}-${idx}`,
      boutiqueId: activeBoutique.id,
      productId: line.productId,
      productName: line.productName,
      type: 'Vente',
      quantityDelta: -line.quantity,
      reason: `Vente ${params.paymentMethod} #${saleId}`,
      createdAt: stamp,
    }));

    const clientRaw = params.clientName.trim();
    const clientNormalized = clientRaw.toLowerCase();
    const isRealClient =
      clientRaw.length > 0 &&
      clientNormalized !== 'client comptoir' &&
      clientNormalized !== 'client enregistré via assistant ia';
    const matchedClient = isRealClient
      ? activeClients.find((c) => c.name.trim().toLowerCase() === clientNormalized)
      : undefined;

    const updatedMatchedClient = matchedClient
      ? applyClientSaleCreditDelta(matchedClient, {
          saleTotal: total,
          creditAdded: creditRemaining,
          today,
        })
      : undefined;

    const newCreditClient: BoutikaClient | undefined =
      !matchedClient && isRealClient && params.paymentMethod === 'Crédit client'
        ? {
            id: `CLI-${Date.now().toString().slice(-6)}`,
            boutiqueId: activeBoutique.id,
            name: clientRaw,
            phone: '',
            city: activeBoutique.city || '',
            totalSpent: total,
            ordersCount: 1,
            creditBalance: creditRemaining,
            lastVisit: today,
          }
        : undefined;

    if (isCloudMerchantActive && firebaseUser) {
      const stockUpdates = params.items
        .map((line) => {
          const prod = activeProducts.find((p) => p.id === line.productId);
          return prod
            ? { productId: prod.id, nextQuantity: Math.max(0, prod.quantity - line.quantity) }
            : null;
        })
        .filter((x): x is { productId: string; nextQuantity: number } => x !== null);

      const clientUpdate = updatedMatchedClient
        ? {
            clientId: updatedMatchedClient.id,
            ordersCount: updatedMatchedClient.ordersCount,
            totalSpent: updatedMatchedClient.totalSpent,
            creditBalance: updatedMatchedClient.creditBalance,
            lastVisit: updatedMatchedClient.lastVisit,
          }
        : undefined;

      const boutiqueMetrics = computeBoutiqueMetrics([newSale, ...activeSales], activeProducts);
      void createCloudSale({
        ownerUid: firebaseUser.uid,
        sale: newSale,
        movements: saleMovements,
        stockUpdates,
        clientCreate: newCreditClient,
        clientUpdate,
        boutiqueMetrics,
      });
      return;
    }

    setSales((prev) => [newSale, ...prev]);

    setProducts((prev) =>
      prev.map((p) => {
        const line = params.items.find((i) => i.productId === p.id);
        return line ? { ...p, quantity: Math.max(0, p.quantity - line.quantity) } : p;
      }),
    );

    setMovements((prev) => [...saleMovements, ...prev]);

    if (updatedMatchedClient) {
      setClients((prev) =>
        prev.map((c) => (c.id === updatedMatchedClient.id ? updatedMatchedClient : c)),
      );
    } else if (newCreditClient) {
      setClients((prev) => [newCreditClient, ...prev]);
    }
  };

  const handleCancelSale = (saleId: string, reason: string) => {
    const target = activeSales.find((s) => s.id === saleId && s.status === 'Validée');
    if (!target) return;
    const stamp = nowTimestamp();

    const restoreMovements: StockMovement[] = target.items.map((line, idx) => ({
      id: `MVT-ANN-${Date.now().toString().slice(-6)}-${idx}`,
      boutiqueId: activeBoutique.id,
      productId: line.productId,
      productName: line.productName,
      type: 'Annulation',
      quantityDelta: line.quantity,
      reason: `Annulation #${saleId} : ${reason}`,
      createdAt: stamp,
    }));

    const clientNormalized = target.clientName.trim().toLowerCase();
    const matchedClient = clientNormalized
      ? activeClients.find((c) => c.name.trim().toLowerCase() === clientNormalized)
      : undefined;
    const revertedClient =
      matchedClient && target.paymentMethod === 'Crédit client'
        ? reverseClientCreditOnSaleCancel(matchedClient, target)
        : undefined;

    if (isCloudMerchantActive && firebaseUser) {
      const stockUpdates = target.items
        .map((line) => {
          const prod = activeProducts.find((p) => p.id === line.productId);
          return prod
            ? { productId: prod.id, nextQuantity: prod.quantity + line.quantity }
            : null;
        })
        .filter((x): x is { productId: string; nextQuantity: number } => x !== null);

      const nextSales = activeSales.map((s) =>
        s.id === saleId ? { ...s, status: 'Annulée' as const, cancelReason: reason } : s,
      );
      void cancelCloudSale({
        ownerUid: firebaseUser.uid,
        boutiqueId: activeBoutique.id,
        saleId,
        cancelReason: reason,
        movements: restoreMovements,
        stockUpdates,
        clientCreditRevert: revertedClient
          ? {
              clientId: revertedClient.id,
              totalSpent: revertedClient.totalSpent,
              creditBalance: revertedClient.creditBalance ?? 0,
            }
          : undefined,
        boutiqueMetrics: computeBoutiqueMetrics(nextSales, activeProducts),
      });
      return;
    }

    setSales((prev) =>
      prev.map((s) =>
        s.id === saleId ? { ...s, status: 'Annulée', cancelReason: reason } : s,
      ),
    );

    setProducts((prev) =>
      prev.map((p) => {
        const line = target.items.find((i) => i.productId === p.id);
        return line ? { ...p, quantity: p.quantity + line.quantity } : p;
      }),
    );

    setMovements((prev) => [...restoreMovements, ...prev]);

    if (revertedClient) {
      setClients((prev) =>
        prev.map((c) => (c.id === revertedClient.id ? revertedClient : c)),
      );
    }
  };

  const handleCreateOrder = (params: {
    clientName: string;
    clientPhone: string;
    productId: string;
    quantity: number;
    paymentMethod: PaymentMethodBF;
  }) => {
    const prod = activeProducts.find((p) => p.id === params.productId);
    if (!prod) return;
    const lineTotal = prod.sellingPrice * params.quantity;
    const newOrder: BoutikaOrder = {
      id: `CMD-${Date.now().toString().slice(-6)}`,
      boutiqueId: activeBoutique.id,
      clientName: params.clientName,
      clientPhone: params.clientPhone,
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          quantity: params.quantity,
          unitPrice: prod.sellingPrice,
          lineTotal,
        },
      ],
      total: lineTotal,
      paymentMethod: params.paymentMethod,
      status: 'En attente',
      createdAt: nowTimestamp(),
    };
    if (isCloudMerchantActive && firebaseUser) {
      void createCloudOrder(firebaseUser.uid, newOrder);
      return;
    }
    setOrders((prev) => [newOrder, ...prev]);
  };

  const handleUpdateOrderStatus = (orderId: string, status: BoutikaOrder['status']) => {
    const existing = activeOrders.find((o) => o.id === orderId);
    if (!existing) return;

    if (isCloudMerchantActive && firebaseUser) {
      void updateCloudOrderStatus(activeBoutique.id, orderId, status);
      if (status === 'Livrée' && existing.status !== 'Livrée') {
        const stamp = nowTimestamp();
        existing.items.forEach((item, idx) => {
          const prod = activeProducts.find((p) => p.id === item.productId);
          const nextQty = prod ? Math.max(0, prod.quantity - item.quantity) : undefined;
          void createCloudMovement(
            firebaseUser.uid,
            {
              id: `MVT-CMD-${Date.now().toString().slice(-6)}-${idx}`,
              boutiqueId: activeBoutique.id,
              productId: item.productId,
              productName: item.productName,
              type: 'Vente',
              quantityDelta: -item.quantity,
              reason: `Livraison commande #${existing.id}`,
              createdAt: stamp,
            },
            nextQty,
          );
        });
      }
      return;
    }

    if (status === 'Livrée' && existing.status !== 'Livrée') {
      const stamp = nowTimestamp();
      setProducts((prev) =>
        prev.map((p) => {
          const item = existing.items.find((i) => i.productId === p.id);
          return item ? { ...p, quantity: Math.max(0, p.quantity - item.quantity) } : p;
        }),
      );
      setMovements((prev) => [
        ...existing.items.map((item, idx) => ({
          id: `MVT-CMD-${Date.now().toString().slice(-4)}-${idx}`,
          boutiqueId: boutique.id,
          productId: item.productId,
          productName: item.productName,
          type: 'Vente' as const,
          quantityDelta: -item.quantity,
          reason: `Livraison commande #${existing.id}`,
          createdAt: stamp,
        })),
        ...prev,
      ]);
    }

    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
  };

  const handleAddClient = (c: { name: string; phone: string; city: string }) => {
    const newClient: BoutikaClient = {
      id: `CLI-${Date.now().toString().slice(-6)}`,
      boutiqueId: activeBoutique.id,
      name: c.name,
      phone: c.phone,
      city: c.city,
      totalSpent: 0,
      ordersCount: 0,
      lastVisit: todayDate(),
    };
    if (isCloudMerchantActive && firebaseUser) {
      void createCloudClient(firebaseUser.uid, newClient);
      return;
    }
    setClients((prev) => [newClient, ...prev]);
  };

  const handleRecordCreditRepayment = (clientId: string, amount: number) => {
    const target = activeClients.find((c) => c.id === clientId);
    if (!target) return;
    const today = todayDate();
    const { updatedClient, acceptedAmount } = applyClientRepayment(target, amount, today);
    if (acceptedAmount <= 0) return;

    if (isCloudMerchantActive && firebaseUser) {
      void recordCloudCreditRepayment(
        activeBoutique.id,
        clientId,
        updatedClient.creditBalance ?? 0,
        today,
      );
      return;
    }

    setClients((prev) => prev.map((c) => (c.id === clientId ? updatedClient : c)));
  };

  const handleAddExpense = (e: { label: string; category: string; amount: number }) => {
    const newExpense: BoutikaExpense = {
      id: `DEP-${Date.now().toString().slice(-6)}`,
      boutiqueId: activeBoutique.id,
      label: e.label,
      category: e.category,
      amount: e.amount,
      date: todayDate(),
    };
    if (isCloudMerchantActive && firebaseUser) {
      void createCloudExpense(firebaseUser.uid, newExpense);
      return;
    }
    setExpenses((prev) => [newExpense, ...prev]);
  };

  // Gestion des conversations & mémoire permanente
  const handleCreateConversation = (): string => {
    const id = `CONV-${Date.now().toString().slice(-4)}`;
    const stamp = nowTimestamp();
    const newThread: AiConversationThread = {
      id,
      boutiqueId: activeBoutique.id,
      title: `Nouvelle discussion · ${stamp.slice(11, 16)}`,
      createdAt: stamp,
      updatedAt: stamp,
      messages: [
        {
          id: `ai-init-${Date.now()}`,
          sender: 'assistant',
          timestamp: stamp.slice(11, 16),
          executionMode: 'structured_function',
          sources: [`Profil ${activeBoutique.name}`],
          text: `Nouvelle conversation ouverte pour ${activeBoutique.name}. Je reste connecté à votre historique commercial et à votre mémoire permanente.`,
        },
      ],
    };
    if (isCloudMerchantActive) {
      setCloudConversations((prev) => [newThread, ...prev]);
    } else {
      setConversations((prev) => [newThread, ...prev]);
    }
    return id;
  };

  const handleRenameConversation = (id: string, title: string) => {
    const updater = (prev: AiConversationThread[]) =>
      prev.map((c) => (c.id === id ? { ...c, title } : c));
    if (isCloudMerchantActive) {
      setCloudConversations(updater);
    } else {
      setConversations(updater);
    }
  };

  const handleAppendMessages = (
    conversationId: string,
    newMessages: AiMessage[],
    usageLog?: Omit<AiUsageLogEntry, 'id' | 'boutiqueId'>,
  ) => {
    const stamp = nowTimestamp();
    const updater = (prev: AiConversationThread[]) =>
      prev.map((c) => {
        if (c.id !== conversationId) return c;
        const firstMerchant = newMessages.find((m) => m.sender === 'merchant');
        const autoTitle =
          c.title.startsWith('Nouvelle discussion') && firstMerchant
            ? firstMerchant.text.slice(0, 38) + (firstMerchant.text.length > 38 ? '…' : '')
            : c.title;
        return {
          ...c,
          title: autoTitle,
          updatedAt: stamp,
          messages: [...c.messages, ...newMessages],
        };
      });

    if (isCloudMerchantActive) {
      setCloudConversations(updater);
    } else {
      setConversations(updater);
    }

    if (usageLog) {
      const logEntry: AiUsageLogEntry = {
        id: `USG-${Date.now().toString().slice(-4)}`,
        boutiqueId: activeBoutique.id,
        ...usageLog,
      };
      if (isCloudMerchantActive) {
        setCloudUsageLogs((prev) => [logEntry, ...prev]);
      } else {
        setUsageLogs((prev) => [logEntry, ...prev]);
      }
    }
  };

  const handleAddMemory = (entry: {
    category: BoutiqueMemoryCategory;
    title: string;
    content: string;
    fileName?: string;
    fileType?: 'PDF' | 'Catalogue' | 'Liste de prix' | 'Note fournisseur';
  }) => {
    const today = todayDate();
    const newEntry: BoutiqueMemoryEntry = {
      id: `MEM-${Date.now().toString().slice(-6)}`,
      boutiqueId: activeBoutique.id,
      category: entry.category,
      title: entry.title,
      content: entry.content,
      sourceLabel:
        entry.category === 'documentary'
          ? `Document importé (${entry.fileType || 'PDF'})`
          : `Ajouté par ${activeBoutique.ownerName}`,
      confidence:
        entry.category === 'documentary' ? 'Document importé' : 'Confirmé par le commerçant',
      createdAt: today,
      updatedAt: today,
      documentMeta:
        entry.category === 'documentary'
          ? {
              fileName: entry.fileName || 'document.pdf',
              fileType: entry.fileType || 'PDF',
              sizeLabel: '310 Ko',
              indexedChunks: 4,
            }
          : undefined,
    };
    if (isCloudMerchantActive && firebaseUser) {
      void createCloudMemory(firebaseUser.uid, newEntry);
      return;
    }
    setMemories((prev) => [newEntry, ...prev]);
  };

  const handleUpdateMemory = (id: string, patch: { title: string; content: string }) => {
    if (isCloudMerchantActive) {
      void updateCloudMemory(activeBoutique.id, id, {
        title: patch.title,
        content: patch.content,
        updatedAtStr: todayDate(),
      });
      return;
    }
    setMemories((prev) =>
      prev.map((m) =>
        m.id === id
          ? { ...m, title: patch.title, content: patch.content, updatedAt: todayDate() }
          : m,
      ),
    );
  };

  const handleToggleArchiveMemory = (id: string) => {
    if (isCloudMerchantActive) {
      const target = activeMemories.find((m) => m.id === id);
      if (!target) return;
      void updateCloudMemory(activeBoutique.id, id, {
        archived: !target.archived,
        updatedAtStr: todayDate(),
      });
      return;
    }
    setMemories((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, archived: !m.archived, updatedAt: todayDate() } : m,
      ),
    );
  };

  const handleDeleteMemory = (id: string) => {
    if (isCloudMerchantActive) {
      void deleteCloudMemory(activeBoutique.id, id);
      return;
    }
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const handleResolvePendingAction = (
    conversationId: string,
    messageId: string,
    decision: 'confirmed' | 'cancelled',
    action: AiPendingAction,
  ) => {
    const updater = (prev: AiConversationThread[]) =>
      prev.map((c) =>
        c.id !== conversationId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, actionStatus: decision } : m,
              ),
            },
      );
    if (isCloudMerchantActive) {
      setCloudConversations(updater);
    } else {
      setConversations(updater);
    }

    if (decision !== 'confirmed') return;
    const stamp = nowTimestamp();

    if (action.type === 'save_memory' && action.memoryEntry) {
      handleAddMemory({
        category: action.memoryEntry.category,
        title: action.memoryEntry.title,
        content: action.memoryEntry.content,
      });
      return;
    }

    if (action.type === 'add_expense') {
      handleAddExpense({
        label: action.productName,
        category: action.expenseCategory || 'Charges boutique',
        amount: action.unitPrice,
      });
      return;
    }

    if (action.type === 'update_price' && action.productId) {
      const target = activeProducts.find((p) => p.id === action.productId);
      if (!target) return;
      handleUpdateProduct(target.id, {
        name: target.name,
        description: target.description,
        imageUrl: target.imageUrl,
        category: target.category,
        costPrice: target.costPrice,
        sellingPrice: action.unitPrice,
        quantity: target.quantity,
        alertThreshold: target.alertThreshold,
      });
      return;
    }

    if (action.type === 'create_order' && action.productId) {
      handleCreateOrder({
        clientName: action.clientName || 'Client commande IA',
        clientPhone: action.clientPhone || '+226 70 00 00 00',
        productId: action.productId,
        quantity: action.quantity,
        paymentMethod: activeBoutique.acceptedPayments[0] || 'Orange Money',
      });
      return;
    }

    if (action.type === 'add_stock') {
      if (action.productId) {
        const target = activeProducts.find((p) => p.id === action.productId);
        if (!target) return;
        const nextQty = target.quantity + action.quantity;
        const nextSellingPrice = action.unitPrice || target.sellingPrice;
        if (isCloudMerchantActive && firebaseUser) {
          if (nextSellingPrice !== target.sellingPrice) {
            void upsertCloudProduct(
              firebaseUser.uid,
              { ...target, sellingPrice: nextSellingPrice, quantity: nextQty },
              false,
            );
            void createCloudMovement(firebaseUser.uid, {
              id: `MVT-IA-${Date.now().toString().slice(-6)}`,
              boutiqueId: activeBoutique.id,
              productId: target.id,
              productName: target.name,
              type: 'Entrée',
              quantityDelta: action.quantity,
              reason: 'Ajout confirmé via Assistant Boutika AI',
              createdAt: stamp,
            });
          } else {
            void createCloudMovement(
              firebaseUser.uid,
              {
                id: `MVT-IA-${Date.now().toString().slice(-6)}`,
                boutiqueId: activeBoutique.id,
                productId: target.id,
                productName: target.name,
                type: 'Entrée',
                quantityDelta: action.quantity,
                reason: 'Ajout confirmé via Assistant Boutika AI',
                createdAt: stamp,
              },
              nextQty,
            );
          }
          return;
        }

        setProducts((prev) =>
          prev.map((p) =>
            p.id === action.productId
              ? {
                  ...p,
                  quantity: p.quantity + action.quantity,
                  sellingPrice: action.unitPrice || p.sellingPrice,
                }
              : p,
          ),
        );
        setMovements((prev) => [
          {
            id: `MVT-IA-${Date.now().toString().slice(-4)}`,
            boutiqueId: boutique.id,
            productId: target.id,
            productName: target.name,
            type: 'Entrée',
            quantityDelta: action.quantity,
            reason: 'Ajout confirmé via Assistant Boutika AI',
            createdAt: stamp,
          },
          ...prev,
        ]);
      } else {
        handleAddProduct({
          name: action.productName,
          description: 'Ajouté via Assistant Boutika AI',
          imageUrl: IMG_PAGNE_WAX,
          category: action.category || 'Divers',
          costPrice: Math.round(action.unitPrice * 0.7),
          sellingPrice: action.unitPrice,
          quantity: action.quantity,
          alertThreshold: 5,
        });
      }
      return;
    }

    if (action.type === 'record_sale' && action.productId) {
      const target = activeProducts.find((p) => p.id === action.productId);
      if (!target) return;
      const qty = Math.min(action.quantity, target.quantity);
      if (qty <= 0) return;

      handleValidateSale({
        items: [
          {
            productId: target.id,
            productName: target.name,
            quantity: qty,
            unitPrice: action.unitPrice,
            unitCost: target.costPrice,
            lineTotal: qty * action.unitPrice,
          },
        ],
        discount: 0,
        paymentMethod: activeBoutique.acceptedPayments[0] || 'Espèces',
        clientName: 'Client enregistré via Assistant IA',
      });
    }
  };

  const handleRevokeOtherSessions = () => {
    setSessions((prev) => prev.filter((s) => s.current));
  };

  const handleChangeSubscriptionStatus = (status: SubscriptionStatus) => {
    if (isCloudMerchantActive) {
      void toggleCloudMerchantStatus(activeBoutique.id, status);
      return;
    }
    setSubscription((prev) => ({ ...prev, status }));
    setMerchants((prev) =>
      prev.map((m) => (m.boutiqueId === boutique.id ? { ...m, status } : m)),
    );
  };

  const handleRenewSubscription = async (
    planId: PlanId,
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA',
  ): Promise<{ ok: boolean; text: string }> => {
    const plan = plans.find((p) => p.id === planId) || plans[2];
    const start = todayDate();
    const exp = computeCumulativeExpirationDate({
      currentExpirationDate: activeSubscription.expirationDate,
      currentStatus: activeSubscription.status,
      currentPlanId: activeSubscription.planId,
      newPlanId: plan.id,
      durationDays: plan.durationDays || 30,
      today: start,
    });

    if (isCloudMerchantActive && firebaseUser) {
      try {
        const ref = await renewCloudSubscription({
          ownerUid: firebaseUser.uid,
          boutique: activeBoutique,
          plan,
          provider,
          startDate: start,
        });
        return {
          ok: true,
          text: `Demande de paiement ${ref} envoyée (${plan.name}). L’administrateur activera votre formule après confirmation.`,
        };
      } catch (err) {
        return {
          ok: false,
          text: formatAuthErrorFr(err),
        };
      }
    }

    const refPrefix =
      provider === 'Orange Money' ? 'OM' : provider === 'Moov Money' ? 'MM' : 'AG';
    const reference = `${refPrefix}-${Date.now().toString().slice(-6)}`;

    setSubscription({
      planId: plan.id,
      status: 'Actif',
      startDate: start,
      expirationDate: exp,
      autoRenew: false,
    });

    setSubscriptionPayments((prev) => [
      {
        id: `PAY-BF-${Date.now().toString().slice(-4)}`,
        date: start,
        planName: plan.name,
        amountFCFA: plan.priceFCFA,
        provider,
        reference,
        status: 'Confirmé (Démo)',
      },
      ...prev,
    ]);

    setPlatformPayments((prev) => [
      {
        id: `TX-BF-${Date.now().toString().slice(-4)}`,
        boutiqueName: boutique.name,
        ownerName: boutique.ownerName,
        planName: plan.name,
        amountFCFA: plan.priceFCFA,
        provider,
        reference,
        date: nowTimestamp(),
        status: 'Confirmé (Démo)',
      },
      ...prev,
    ]);

    setMerchants((prev) =>
      prev.map((m) =>
        m.boutiqueId === boutique.id
          ? {
              ...m,
              planId: plan.id,
              status: 'Actif',
              expirationDate: exp,
              monthlyRevenueFCFA: plan.priceFCFA,
            }
          : m,
      ),
    );
    return {
      ok: true,
      text: `Renouvellement activé en mode local (${reference}).`,
    };
  };

  const handleApproveAdminPayment = async (tx: PlatformPaymentRecord): Promise<void> => {
    if (!firebaseUser || !isCloudAdmin) {
      throw new Error('Action réservée au compte Google Admin connecté.');
    }
    const matchedPlan =
      (tx.planId ? plans.find((p) => p.id === tx.planId) : undefined) ||
      plans.find((p) => p.name.trim().toLowerCase() === tx.planName.trim().toLowerCase()) ||
      plans.find((p) => p.id === 'standard') ||
      plans[1];
    const start = todayDate();
    const exp = addDaysIso(matchedPlan.durationDays || 30);
    await approveCloudAdminPayment({
      tx,
      plans,
      today: start,
      expirationDate: exp,
    });
  };

  const handleRejectAdminPayment = async (tx: PlatformPaymentRecord): Promise<void> => {
    if (!firebaseUser || !isCloudAdmin) {
      throw new Error('Action réservée au compte Google Admin connecté.');
    }
    await rejectCloudAdminPayment(tx);
  };

  const handleUpdatePlan = (planId: PlanId, patch: Partial<SubscriptionPlan>) => {
    setPlans((prev) => prev.map((p) => (p.id === planId ? { ...p, ...patch } : p)));
  };

  const handleToggleMerchantStatus = (merchantId: string) => {
    if (isCloudAdmin) {
      const target = adminCloud.merchants.find((m) => m.id === merchantId);
      if (!target) return;
      const nextStatus: SubscriptionStatus = target.status === 'Suspendu' ? 'Actif' : 'Suspendu';
      void toggleCloudMerchantStatus(target.boutiqueId, nextStatus);
      return;
    }
    setMerchants((prev) =>
      prev.map((m) => {
        if (m.id !== merchantId) return m;
        const nextStatus: SubscriptionStatus = m.status === 'Suspendu' ? 'Actif' : 'Suspendu';
        if (m.boutiqueId === boutique.id) {
          setSubscription((sub) => ({ ...sub, status: nextStatus }));
        }
        return { ...m, status: nextStatus };
      }),
    );
  };

  const handleSaveCloudConfig = async (
    nextPlans?: SubscriptionPlan[],
    nextSettings?: AiPlatformSettings,
  ) => {
    if (!firebaseUser || !isCloudAdmin) {
      throw new Error(
        'Connectez-vous d’abord avec votre compte Google Admin (alainkoeta066@gmail.com) pour diffuser vers tous les téléphones.',
      );
    }
    const plansToSave = nextPlans ?? plans;
    const settingsToSave = nextSettings ?? platformSettings;
    if (nextSettings) {
      setPlatformSettings(nextSettings);
    }
    await saveCloudPlatformConfig(firebaseUser.uid, plansToSave, settingsToSave);
  };

  const requestExit = useCallback(
    (target: 'public' | 'apk_exit') => {
      if (shouldPromptLockOnExit(shopLock)) {
        setExitModalTarget(target);
        return;
      }
      if (target === 'public') {
        exitToPublicSurface();
      } else {
        void CapacitorApp.exitApp();
      }
    },
    [shopLock, exitToPublicSurface],
  );
  requestExitRef.current = requestExit;

  const handleLockShopNow = useCallback(() => {
    if (shopLock.enabled && shopLock.pinHash && shopLock.pinSalt) {
      setShopLock((prev) => ({ ...prev, locked: true }));
      return;
    }
    setExitModalTarget('lock_only');
  }, [shopLock.enabled, shopLock.pinHash, shopLock.pinSalt]);

  const finishExitAfterModal = (target: 'public' | 'apk_exit' | 'lock_only' | null) => {
    if (target === 'public') {
      exitToPublicSurface();
    } else if (target === 'apk_exit') {
      void CapacitorApp.exitApp();
    }
  };

  const handleBackupLocalShopToCloud = useCallback(async (): Promise<{
    ok: boolean;
    text: string;
  }> => {
    if (!isOnline) {
      return {
        ok: false,
        text: 'Connexion Internet requise pour envoyer la sauvegarde dans le Cloud.',
      };
    }
    try {
      const user = firebaseUser ?? auth.currentUser ?? (await signInWithGoogleCloud());
      const plan = plans.find((p) => p.id === activeSubscription.planId) || plans[0];
      const start = activeSubscription.startDate || todayDate();
      const exp = activeSubscription.expirationDate || addDaysIso(plan.durationDays || 2);
      const result = await importLocalShopToCloud({
        user,
        existingCloudBoutiqueId: merchantCloud.boutique?.id ?? null,
        boutique: activeBoutique,
        plan,
        provider: 'Orange Money',
        startDate: start,
        expirationDate: exp,
        products: activeProducts,
        movements: activeMovements,
        sales: activeSales,
        orders: activeOrders,
        clients: activeClients,
        expenses: activeExpenses,
        memories: activeMemories,
      });
      return {
        ok: true,
        text: `Sauvegarde Cloud réussie (${result.uploadedItems} élément(s) synchronisé(s) sur ${user.email || 'votre compte'}).`,
      };
    } catch (err) {
      return { ok: false, text: formatAuthErrorFr(err) };
    }
  }, [
    isOnline,
    firebaseUser,
    plans,
    activeSubscription,
    merchantCloud.boutique,
    activeBoutique,
    activeProducts,
    activeMovements,
    activeSales,
    activeOrders,
    activeClients,
    activeExpenses,
    activeMemories,
  ]);

  return (
    <ErrorBoundary>
      {surface === 'public' && (
        <PublicLanding
          plans={plans}
          onStartAuth={handleStartAuth}
          onEnterMerchantDemo={() => {
            if (firebaseUser && merchantCloud.boutique) {
              enterMerchantSurface('cloud');
            } else {
              handleStartAuth('register', 'decouverte');
            }
          }}
          onEnterAdminDemo={() => setSurface('admin')}
        />
      )}

      {(surface === 'auth' ||
        surface === 'onboarding' ||
        (surface === 'merchant' &&
          authReady &&
          firebaseUser !== null &&
          !merchantCloud.loading &&
          !merchantCloud.boutique)) && (
        <AuthAndBillingFlow
          initialStep={surface === 'onboarding' ? 'onboarding' : 'auth'}
          initialAuthMode={authMode}
          initialPlanId={authPlanId}
          plans={plans}
          initialBoutique={boutique}
          cloudUserEmail={firebaseUser?.email ?? null}
          cloudUserName={firebaseUser?.displayName ?? null}
          hasCloudBoutique={Boolean(merchantCloud.boutique)}
          cloudBoutiqueLoading={firebaseUser !== null && merchantCloud.loading}
          isCloudAdmin={isCloudAdmin}
          cloudAuthBusy={cloudAuthBusy}
          cloudAuthError={cloudAuthError}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleSignOut={handleGoogleSignOut}
          onOpenCloudAdmin={() => setSurface('admin')}
          onBackToPublic={exitToPublicSurface}
          onCompleteOnboarding={handleCompleteOnboarding}
          onLoginExisting={() =>
            enterMerchantSurface(firebaseUser && merchantCloud.boutique ? 'cloud' : 'local')
          }
        />
      )}

      {surface === 'merchant' &&
        (!authReady || (firebaseUser !== null && merchantCloud.loading)) && (
          <div className="min-h-screen bg-[#080E1E] text-white flex items-center justify-center p-6">
            <div className="max-w-sm w-full rounded-2xl border border-[#1E293B] bg-[#0F172A] p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-white">
                Chargement de votre espace boutique…
              </p>
              <p className="text-xs text-[#94A3B8]">
                {firebaseUser
                  ? `Synchronisation avec Firebase (${firebaseUser.email})`
                  : 'Restauration de votre session BOUTIKA AI…'}
              </p>
            </div>
          </div>
        )}

      {surface === 'merchant' &&
        authReady &&
        (firebaseUser === null || (!merchantCloud.loading && merchantCloud.boutique !== null)) &&
        (isShopLockActive(shopLock) ? (
          <ShopLockScreen
            boutiqueName={activeBoutique.name}
            lockConfig={shopLock}
            onUnlock={() => setShopLock((prev) => ({ ...prev, locked: false }))}
          />
        ) : (
          <MerchantShell
            boutique={activeBoutique}
            plans={plans}
            subscription={activeSubscription}
            subscriptionPayments={activeSubPayments}
            isOnline={isOnline}
            isSimulatedOffline={isSimulatedOffline}
            onToggleSimulatedOffline={() => setIsSimulatedOffline((v) => !v)}
            products={activeProducts}
            movements={activeMovements}
            sales={activeSales}
            orders={activeOrders}
            clients={activeClients}
            expenses={activeExpenses}
            suppliers={activeSuppliers}
            memories={activeMemories}
            conversations={activeConversations}
            usageLogs={activeUsageLogs}
            sessions={activeSessions}
            onBackToPublic={exitToPublicSurface}
            onUpdateBoutique={handleUpdateBoutique}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onRecordStockMovement={handleRecordStockMovement}
            onValidateSale={handleValidateSale}
            onCancelSale={handleCancelSale}
            onCreateOrder={handleCreateOrder}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onAddClient={handleAddClient}
            onRecordCreditRepayment={handleRecordCreditRepayment}
            onAddExpense={handleAddExpense}
            onCreateConversation={handleCreateConversation}
            onRenameConversation={handleRenameConversation}
            onAppendMessages={handleAppendMessages}
            onResolvePendingAction={handleResolvePendingAction}
            onAddMemory={handleAddMemory}
            onUpdateMemory={handleUpdateMemory}
            onToggleArchiveMemory={handleToggleArchiveMemory}
            onDeleteMemory={handleDeleteMemory}
            onRevokeOtherSessions={handleRevokeOtherSessions}
            onChangeSubscriptionStatus={handleChangeSubscriptionStatus}
            onRenewSubscription={handleRenewSubscription}
            activeSection={merchantSection}
            onSelectSection={setMerchantSection}
            today={currentToday}
            digestSettings={activeDigestSettings}
            digestLogs={digestLogs}
            digestReadyBanner={digestReadyBanner}
            onDismissDigestBanner={() => setDigestReadyBanner(null)}
            onMarkDigestOpened={() => {
              if (!digestReadyBanner) return;
              handleRecordDigestAction({
                dateKey: currentToday,
                recipientPhone: activeDigestSettings.recipientPhone,
                periodsLabel: 'Bilan du jour',
                message: digestReadyBanner.message,
                status: 'Ouvert dans WhatsApp (envoi manuel)',
              });
              setDigestReadyBanner(null);
            }}
            onChangeDigestSettings={setDigestSettings}
            onRecordDigestAction={handleRecordDigestAction}
            onResetDemo={handleResetDemo}
            storageWarning={storageWarning}
            assistantPrefill={assistantPrefill}
            onQuickSendToAssistant={handleQuickSendToAssistant}
            ownerProfile={activeOwnerProfile}
            onSaveOwnerProfile={handleSaveOwnerProfile}
            onRecordUnsupportedQuestion={handleRecordUnsupportedQuestion}
            cloudUserEmail={isCloudMerchantActive ? firebaseUser?.email ?? null : null}
            onSignOutCloud={isCloudMerchantActive ? handleGoogleSignOut : undefined}
            onStartBlankShop={handleStartBlankShop}
            onExportBackup={handleExportBackup}
            onRestoreBackup={handleRestoreBackup}
            trialStatus={trialStatus}
            onBackupLocalShopToCloud={handleBackupLocalShopToCloud}
            latestAppVersion={appRelease?.latestAppVersion || platformSettings.latestAppVersion}
            apkDownloadUrl={appRelease?.apkDownloadUrl || platformSettings.apkDownloadUrl}
            shopLockConfig={shopLock}
            onUpdateShopLock={setShopLock}
            onLockShopNow={handleLockShopNow}
            onRequestExit={() => requestExit('public')}
            reminderOptedOut={reminderPrefs.optedOut}
            inAppReminderVisible={inAppReminderVisible}
            notificationPermission={notificationPermission}
            onOptOutReminders={handleOptOutReminders}
            onEnableReminders={handleEnableReminders}
            onRequestNotificationPermission={() => void handleRequestNotificationPermission()}
            onDismissInAppReminder={() => setInAppReminderVisible(false)}
          />
        ))}

      <ExitLockModal
        open={exitModalTarget !== null}
        boutiqueName={activeBoutique.name}
        lockConfig={shopLock}
        exitLabel={
          exitModalTarget === 'apk_exit'
            ? "quitter l'application"
            : exitModalTarget === 'lock_only'
              ? 'fermer'
              : 'quitter'
        }
        onCancel={() => setExitModalTarget(null)}
        onLockWithNewPinAndExit={async (pin) => {
          const target = exitModalTarget;
          const next = await createShopLockConfig(pin, {
            today: todayDate(),
            locked: true,
            askOnExit: shopLock.askOnExit,
          });
          setShopLock(next);
          setExitModalTarget(null);
          finishExitAfterModal(target);
        }}
        onLockAndExit={() => {
          const target = exitModalTarget;
          setShopLock((prev) => ({ ...prev, locked: true }));
          setExitModalTarget(null);
          finishExitAfterModal(target);
        }}
        onExitWithoutLock={() => {
          const target = exitModalTarget;
          setExitModalTarget(null);
          finishExitAfterModal(target);
        }}
      />

      {surface === 'admin' && (
        <AdminConsoleView
          plans={plans}
          merchants={isCloudAdmin ? adminCloud.merchants : merchants}
          platformPayments={isCloudAdmin ? adminCloud.platformPayments : platformPayments}
          platformSettings={platformSettings}
          unsupportedQuestions={
            isCloudAdmin ? adminCloud.unsupportedQuestions : unsupportedQuestions
          }
          cloudUserEmail={firebaseUser?.email ?? null}
          isCloudAdmin={isCloudAdmin}
          cloudLoading={adminCloud.loading}
          cloudAuthBusy={cloudAuthBusy}
          cloudAuthError={cloudAuthError}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleSignOut={handleGoogleSignOut}
          onSaveCloudConfig={handleSaveCloudConfig}
          liveAppRelease={appRelease}
          onUpdatePlan={handleUpdatePlan}
          onUpdatePlatformSettings={setPlatformSettings}
          onToggleMerchantStatus={handleToggleMerchantStatus}
          onApprovePayment={handleApproveAdminPayment}
          onRejectPayment={handleRejectAdminPayment}
          onBackToPublic={() => setSurface('public')}
        />
      )}

      {surface !== 'admin' &&
        !(surface === 'merchant' && isShopLockActive(shopLock)) &&
        (() => {
          const effectiveRelease: AppReleaseInfo | null =
            appRelease ??
            (platformSettings.latestAppVersion
              ? {
                  latestAppVersion: platformSettings.latestAppVersion,
                  apkDownloadUrl: platformSettings.apkDownloadUrl ?? '',
                  releaseNotes: platformSettings.releaseNotes,
                }
              : null);
          if (
            !effectiveRelease ||
            !shouldShowUpdateAlert(APP_VERSION, effectiveRelease, dismissedUpdate)
          ) {
            return null;
          }
          const handleAcknowledgeUpdate = (
            action: 'started' | 'dismissed',
            persistOnly = false,
          ) => {
            const record: DismissedUpdateRecord = {
              version: effectiveRelease.latestAppVersion,
              url: sanitizeUpdateUrl(effectiveRelease.apkDownloadUrl) ?? '',
              action,
              updatedAt: new Date().toISOString(),
            };
            safeSave(DISMISSED_UPDATE_STORAGE_KEY, record);
            if (!persistOnly) {
              setDismissedUpdate(record);
            }
          };
          return (
            <AppUpdateModal
              release={effectiveRelease}
              onAcknowledge={handleAcknowledgeUpdate}
              onClose={() => {
                const saved = safeLoad(DISMISSED_UPDATE_STORAGE_KEY, isDismissedUpdateRecord);
                if (saved) {
                  setDismissedUpdate(saved);
                }
              }}
            />
          );
        })()}
    </ErrorBoundary>
  );
}
