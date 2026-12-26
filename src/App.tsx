/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { AdminAccessDeniedView } from './components/boutika/AdminAccessDeniedView';
import { AdminSecurityGate } from './components/boutika/AdminSecurityGate';
import { AuthAndBillingFlow } from './components/boutika/AuthAndBillingFlow';
import { ShopLockScreen } from './components/boutika/ShopLockScreen';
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
  findExistingMerchantBoutiqueId,
  formatAuthErrorFr,
  importLocalShopToCloud,
  isPendingPromiseAssertionError,
  markCloudBoutiqueExpired,
  markSupportThreadRead,
  type MerchantCloudState,
  recordCloudCreditRepayment,
  recordCloudUnsupportedQuestion,
  rejectCloudAdminPayment,
  renewCloudSubscription,
  resetPendingGoogleRedirect,
  saveCloudPaymentSettings,
  saveCloudPlatformConfig,
  sendSupportMessage,
  signInAdminOwnerWithGoogle,
  signInWithGoogleCloud,
  signOutCloud,
  subscribeAdminCloudData,
  subscribeAdminPaymentSettings,
  subscribeAdminSupportThreads,
  subscribeAppRelease,
  subscribeBoutiqueSupportMessages,
  subscribeMerchantCloudData,
  subscribeMerchantSupportThread,
  subscribePublicPaymentConfig,
  subscribePublicPlatformConfig,
  toggleCloudMerchantStatus,
  updateCloudBoutiqueProfile,
  updateCloudMemory,
  updateCloudOrderStatus,
  upsertCloudProduct,
} from './services/boutikaCloud';
import {
  type AdminBillingState,
  type MerchantBillingState,
  approveMerchantTrial48h,
  confirmPaymentRequestAtomically,
  createAdminManualPaymentRequest,
  createEmptyAdminBillingState,
  createEmptyMerchantBillingState,
  decideMerchantTrial,
  ensureMerchantProfileAndTrialRequest,
  fetchServerBillingClock,
  markPaymentRequestUnderReview,
  rejectPaymentRequest,
  submitMerchantPaymentRequest,
  subscribeAdminBillingData,
  subscribeMerchantBillingData,
  toggleMerchantDuplicateFlagByAdmin,
  updateMerchantPhoneByAdmin,
} from './services/billingService';
import {
  type AdminRemoteControlState,
  acknowledgeRemoteCommand,
  createEmptyAdminRemoteControlState,
  loadCachedEffectiveRemoteConfig,
  loadExecutedCommandIds,
  refreshEffectiveRemoteConfigOnce,
  registerOrHeartbeatDevice,
  revokeOrRestoreDevice,
  saveBoutiqueRemoteOverride,
  saveCachedEffectiveRemoteConfig,
  saveGlobalRemoteConfig,
  sendAdminRemoteCommand,
  shouldExecuteCommandOnDevice,
  subscribeAdminRemoteControlData,
  subscribeBoutiqueRemoteOverride,
  subscribeCurrentDeviceStatus,
  subscribeGlobalRemoteConfig,
  subscribeMerchantRemoteCommands,
  updateAdminRemoteCommandStatus,
} from './services/remoteControlService';
import {
  buildStableDeviceId,
  detectDevicePlatform,
  mergeEffectiveBoutiqueConfig,
  stripDangerousText,
} from './utils/remoteControl';
import { deriveEffectiveAccessStatus } from './utils/merchantRecognition';
import { recordAuthDiagnosticEvent } from './services/authDiagnostics';
import {
  changeShopStatusServer,
  isAdminSessionInvalidCode,
  logoutAdminSession,
  postPlatformEvent,
  recordAdminAuditLog,
  verifyServerAdminRole,
} from './services/adminSecurityApi';
import {
  checkDigestNotificationPermission,
  listenDigestNotificationTaps,
  type NormalizedPermissionState,
  notifyDailyPdfFailed,
  notifyDailyPdfReady,
  prepareLiveDailyDigestBundle,
  requestDigestNotificationPermission,
  sendTestDigestNotification,
  syncNativeDigestSchedule,
  type SyncScheduleOutcome,
} from './services/localDigestNotifications';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppUpdateModal } from './components/boutika/AppUpdateModal';
import { ExitLockModal } from './components/boutika/ExitLockModal';
import { type DirectTransferPanelProps } from './components/boutika/DirectShopTransferPanel';
import { type RestoreBackupMode } from './components/boutika/LocalBackupRestorePanel';
import { type DigestReadyBannerData } from './components/boutika/MerchantShell';
import {
  type PublicAutoUpdateBanner,
  PublicLanding,
} from './components/boutika/PublicLanding';
import {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  type LocalPhoneAccountSummary,
} from './utils/googleAuthDraft';

const AdminConsoleView = lazyWithRetry(() =>
  import('./components/boutika/AdminConsoleView').then((m) => ({
    default: m.AdminConsoleView,
  })),
);
const MerchantShell = lazyWithRetry(() =>
  import('./components/boutika/MerchantShell').then((m) => ({
    default: m.MerchantShell,
  })),
);
import { CLOUD_FALLBACK_TO_LOCAL_MSG } from './services/nativeGoogleAuth';
import {
  createLocalPhoneAccount,
  listLegacyUnattachedShops,
  listLocalAccountsSummary,
  loginLocalPhoneAccount,
  migrateLegacyBoutiqueToLocalPhone,
  registerOrAttachLocalAccountForRestoredShop,
  restoreActiveLocalSessionState,
  signOutLocalAccountSession,
  validateLocalAccountPin,
  verifyActiveLocalAccountPin,
} from './services/localMerchantAuth';
import {
  ackApkCommand,
  hasStoredApkDeviceToken,
  submitApkSubscriptionRequest,
  syncLocalShopWithServer,
} from './services/apkRegistryClient';
import { loadStoredProfilePhoto, saveStoredProfilePhoto } from './utils/profilePhoto';
import {
  migrateLegacyLocalShopIfNeeded,
  readSyncLocalSession,
  saveIsolatedShop,
  setActiveLocalSession,
  updateShopBackupTimestamp,
  type PersistedIsolatedShop,
} from './services/localShopDatabase';
import {
  bundleToIsolatedShopRecord,
  type FullEncryptedShopBundle,
} from './utils/encryptedBackup';
import { initPendingPostSignupGoal } from './utils/investmentGoal';
import { useDailyDigestScheduler } from './hooks/useDailyDigestScheduler';
import {
  APP_VERSION,
  type AppReleaseInfo,
  DISMISSED_UPDATE_STORAGE_KEY,
  type DismissedUpdateRecord,
  isDismissedUpdateRecord,
  PUBLIC_UPDATE_DONE_SESSION_KEY,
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
import {
  DailyDigestSettings,
  digestPeriods,
  digestSlotKey,
  syncDailyDigestWithServiceWorker,
  todayKey,
} from './utils/digestSchedule';
import { downloadPdfBytes, sharePreparedDailyPdf } from './utils/pdfDownloadShare';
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
  SUBSCRIPTION_REMINDER_PREFS_KEY,
  syncReminderWithServiceWorker,
  type SubscriptionReminderPrefs,
} from './utils/subscriptionReminders';
import {
  addExactDurationIso,
  clampTrialExpirationDate,
  evaluateTrialAccess,
  isSubscriptionPeriodExpired,
  toSubscriptionIsoUtc,
} from './utils/trialLimits';
import { buildWhatsAppLink, formatBilanMessage, normalizeBfPhone } from './utils/whatsapp';
import { isValidPlansList } from './utils/publicTariffs';
import {
  IMG_PAGNE_WAX,
  INITIAL_AI_PLATFORM_SETTINGS,
  INITIAL_PLANS,
} from './data/boutikaSeed';
const SYNCED_PLANS_STORAGE_KEY = 'boutika-synced-plans-v1';
import {
  AdminIamCapabilities,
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
  LocalMerchantAccount,
  MerchantSection,
  MobileMoneyOperatorConfig,
  OwnerProfileRecord,
  PaymentMethodBF,
  PaymentSettingsHistoryEntry,
  PaymentSettingsRecord,
  PlanId,
  MerchantTrialRecord,
  MobileMoneyOperatorLabel,
  PaymentRequestRecord,
  PlatformPaymentRecord,
  PlatformUserRole,
  BoutiqueRemoteOverride,
  EffectiveBoutiqueRemoteConfig,
  FeatureFlagsConfig,
  GlobalRemoteConfig,
  PublicPaymentConfig,
  RemoteAnnouncementSeverity,
  RemoteCommandPayload,
  RemoteCommandScope,
  RemoteCommandStatus,
  RemoteCommandType,
  SaleLineItem,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  SupportMessage,
  SupportMessageTopic,
  SupportThreadSummary,
  UnsupportedQuestionEntry,
} from './types/boutika';

const LOCAL_SHOP_STORAGE_KEY = 'boutika-local-state-v1';
const LEGACY_LOCAL_SHOP_STORAGE_KEY = 'boutika-demo-state-v1';
const ENTRY_PREF_KEY = 'boutika-entry-pref-v1';
const SHOP_LOCK_KEY = 'boutika-shop-lock-v1';

interface EntryPref {
  surface: 'merchant' | 'public';
  mode: 'cloud' | 'local';
  hasOnboardedLocal?: boolean;
}

interface PersistedLocalState {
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
  const start = toSubscriptionIsoUtc();
  return {
    planId: 'decouverte',
    status: 'Actif',
    startDate: start,
    expirationDate: clampTrialExpirationDate(start, addExactDurationIso(start, 2)),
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
    includePdf: true,
    lastTriggeredDate: null,
    lastTriggeredSlot: null,
    lastTriggeredBoutiqueId: null,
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
  const validIncludePdf = u.includePdf === undefined || typeof u.includePdf === 'boolean';
  const validSlot =
    u.lastTriggeredSlot === undefined ||
    u.lastTriggeredSlot === null ||
    typeof u.lastTriggeredSlot === 'string';
  const validBoutiqueId =
    u.lastTriggeredBoutiqueId === undefined ||
    u.lastTriggeredBoutiqueId === null ||
    typeof u.lastTriggeredBoutiqueId === 'string';
  return (
    typeof u.enabled === 'boolean' &&
    typeof u.time === 'string' &&
    typeof u.recipientPhone === 'string' &&
    typeof u.appendMonthEnd === 'boolean' &&
    typeof u.appendYearEnd === 'boolean' &&
    (u.lastTriggeredDate === null || typeof u.lastTriggeredDate === 'string') &&
    validIncludePdf &&
    validSlot &&
    validBoutiqueId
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

function isPersistedLocalState(u: unknown): u is PersistedLocalState {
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

function addDaysIso(days: number, fromMs: number = Date.now()): string {
  return addExactDurationIso(fromMs, Math.max(1, days));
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
    error: null,
    merchants: [],
    platformPayments: [],
    unsupportedQuestions: [],
    plans: null,
    platformSettings: null,
  };
}

function isAdminUrlRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return (
    normalizedPath === '/admin' ||
    params.get('admin') === '1' ||
    window.location.hash.toLowerCase() === '#/admin'
  );
}

async function enrollLocalBoutiqueOnline(
  sourceBoutique: BoutiqueProfile,
  planId: PlanId,
): Promise<
  | { ok: true; boutiqueId: string; boutique: BoutiqueProfile; createdAt: string }
  | { ok: false; error: string }
> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      error: 'Une connexion Internet est obligatoire pour enregistrer une nouvelle boutique auprès de la console.',
    };
  }

  const randomBytes = new Uint8Array(4);
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(randomBytes), (value) =>
          value.toString(16).padStart(2, '0'),
        ).join('').toUpperCase()
      : Math.random().toString(36).slice(2, 10).toUpperCase();
  const boutiqueId = `BTK-LOC-${Date.now().toString(36).toUpperCase()}${randomSuffix}`;
  const createdAt = new Date().toISOString();
  const boutique: BoutiqueProfile = {
    ...sourceBoutique,
    id: boutiqueId,
    accountMode: 'local',
    createdAt,
    subdomainSlug:
      sourceBoutique.subdomainSlug ||
      sourceBoutique.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) ||
      'ma-boutique',
    address: sourceBoutique.address || sourceBoutique.city,
    openingHours: sourceBoutique.openingHours || '08h00 - 20h00',
    category: sourceBoutique.category || 'Commerce général',
  };

  const result = await syncLocalShopWithServer({
    boutique,
    subscription: {
      planId,
      status: 'En attente de paiement',
      startDate: createdAt,
      expirationDate: createdAt,
      autoRenew: false,
    },
  });

  if (!result.ok) {
    return {
      ok: false,
      error: `Inscription centrale impossible : ${result.error} Aucune boutique locale n’a été créée.`,
    };
  }

  return { ok: true, boutiqueId, boutique, createdAt };
}

export default function App() {
  const initialEntryPref = useMemo(() => safeLoad(ENTRY_PREF_KEY, isEntryPrefValue), []);
  const [surface, setSurface] = useState<AppSurface>(() => {
    if (isAdminUrlRequested()) {
      return 'admin';
    }
    const hasLocalSession = Boolean(readSyncLocalSession());
    return initialEntryPref?.surface === 'merchant' &&
      (initialEntryPref.mode === 'cloud' ||
        initialEntryPref.hasOnboardedLocal === true ||
        hasLocalSession)
      ? 'merchant'
      : 'public';
  });
  const [adminEntryMode, setAdminEntryMode] = useState<'direct_url' | 'shield' | 'settings'>(() =>
    isAdminUrlRequested() ? 'direct_url' : 'shield',
  );
  const [adminSession, setAdminSession] = useState<{ token: string; expiresAt: number } | null>(
    null,
  );
  const [adminGateNotice, setAdminGateNotice] = useState<string | null>(null);
  const [serverAdminAuth, setServerAdminAuth] = useState<{
    status: 'idle' | 'checking' | 'authorized' | 'denied' | 'error';
    role: PlatformUserRole;
    iamCapabilities?: AdminIamCapabilities;
    errorCode?: string;
    errorMessage?: string;
  }>({
    status: 'idle',
    role: 'unauthenticated',
  });
  const [adminRoleCheckNonce, setAdminRoleCheckNonce] = useState(0);
  const retryServerAdminRoleCheck = useCallback(() => {
    setAdminRoleCheckNonce((n) => n + 1);
  }, []);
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
      if (mode === 'cloud') {
        clearPendingGoogleAuthDraft();
      }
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
    if (typeof window !== 'undefined' && isAdminUrlRequested()) {
      const url = new URL(window.location.href);
      url.searchParams.delete('admin');
      if (url.hash.toLowerCase() === '#/admin') {
        url.hash = '';
      }
      if (url.pathname.replace(/\/+$/, '').toLowerCase() === '/admin') {
        url.pathname = '/';
      }
      window.history.replaceState(null, '', url.toString());
    }
    setAdminEntryMode('direct_url');
    setSurface('public');
  }, []);

  const openAdminPortal = useCallback(() => {
    setAdminEntryMode('settings');
    setSurface('admin');
  }, []);

  const openAdminPortalFromShield = useCallback(() => {
    setAdminEntryMode('shield');
    setSurface('admin');
  }, []);

  useEffect(() => {
    const syncAdminFromUrl = () => {
      if (isAdminUrlRequested()) {
        setAdminEntryMode('direct_url');
        setSurface('admin');
      }
    };
    window.addEventListener('hashchange', syncAdminFromUrl);
    window.addEventListener('popstate', syncAdminFromUrl);
    return () => {
      window.removeEventListener('hashchange', syncAdminFromUrl);
      window.removeEventListener('popstate', syncAdminFromUrl);
    };
  }, []);

  // Configuration native Capacitor (barre d'état, écran de démarrage, bouton Retour Android)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void (async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: '#17324D' });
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

  const initialLocalShop = useMemo(
    () =>
      safeLoad(LOCAL_SHOP_STORAGE_KEY, isPersistedLocalState) ??
      safeLoad(LEGACY_LOCAL_SHOP_STORAGE_KEY, isPersistedLocalState),
    [],
  );

  // Real Mode State (blank slate until merchant fills Identity + Google Cloud onboarding)
  const [plans, setPlans] = useState<SubscriptionPlan[]>(() => {
    const cached = safeLoad(SYNCED_PLANS_STORAGE_KEY, isValidPlansList);
    return cached && cached.length > 0 ? cached : INITIAL_PLANS;
  });
  const [platformSettings, setPlatformSettings] = useState<AiPlatformSettings>(
    INITIAL_AI_PLATFORM_SETTINGS,
  );
  const [boutique, setBoutique] = useState<BoutiqueProfile>(
    () => initialLocalShop?.boutique ?? createDefaultBlankBoutique(),
  );
  const [subscription, setSubscription] = useState<SubscriptionRecord>(
    () => initialLocalShop?.subscription ?? createDefaultBlankSubscription(),
  );
  const [subscriptionPayments, setSubscriptionPayments] = useState<SubscriptionPayment[]>(
    () => initialLocalShop?.subscriptionPayments ?? [],
  );
  const [ownerProfile, setOwnerProfile] = useState<OwnerProfileRecord>(() => {
    const base = initialLocalShop?.ownerProfile ?? defaultOwnerProfile();
    const persistedPhoto = loadStoredProfilePhoto(initialLocalShop?.boutique?.id);
    return base.photoDataUrl || !persistedPhoto ? base : { ...base, photoDataUrl: persistedPhoto };
  });

  const [products, setProducts] = useState<BoutikaProduct[]>(() => initialLocalShop?.products ?? []);
  const [movements, setMovements] = useState<StockMovement[]>(() => initialLocalShop?.movements ?? []);
  const [sales, setSales] = useState<BoutikaSale[]>(() => initialLocalShop?.sales ?? []);
  const [orders, setOrders] = useState<BoutikaOrder[]>(() => initialLocalShop?.orders ?? []);
  const [clients, setClients] = useState<BoutikaClient[]>(() => initialLocalShop?.clients ?? []);
  const [expenses, setExpenses] = useState<BoutikaExpense[]>(() => initialLocalShop?.expenses ?? []);
  const [suppliers] = useState<BoutiqueSupplier[]>([]);
  const [memories, setMemories] = useState<BoutiqueMemoryEntry[]>(
    () => initialLocalShop?.memories ?? [],
  );
  const [conversations, setConversations] = useState<AiConversationThread[]>([]);
  const [usageLogs, setUsageLogs] = useState<AiUsageLogEntry[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);

  const [digestSettings, setDigestSettings] = useState<DailyDigestSettings>(
    () => initialLocalShop?.digestSettings ?? defaultDigestSettings(),
  );
  const [digestLogs, setDigestLogs] = useState<DigestLogEntry[]>(
    () => initialLocalShop?.digestLogs ?? [],
  );
  const lastTriggeredDigestSlotRef = useRef<string | null>(null);
  const [digestReadyBanner, setDigestReadyBanner] = useState<DigestReadyBannerData | null>(null);
  const [digestScheduleOutcome, setDigestScheduleOutcome] = useState<SyncScheduleOutcome | null>(
    null,
  );
  const [storageWarning, setStorageWarning] = useState(false);
  const [assistantPrefill, setAssistantPrefill] = useState<{ id: number; text: string } | null>(
    null,
  );

  const [merchants, setMerchants] = useState<AdminMerchantRecord[]>([]);
  const [platformPayments, setPlatformPayments] = useState<PlatformPaymentRecord[]>([]);
  const [unsupportedQuestions, setUnsupportedQuestions] = useState<UnsupportedQuestionEntry[]>(
    () => initialLocalShop?.unsupportedQuestions ?? [],
  );

  // Comptes locaux téléphone (+226) + stockage multi-boutiques IndexedDB isolé
  const [localAccount, setLocalAccount] = useState<LocalMerchantAccount | null>(null);
  const [localAccountsSummary, setLocalAccountsSummary] = useState<LocalPhoneAccountSummary[]>([]);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [localDbReady, setLocalDbReady] = useState(false);
  const hydratingShopRef = useRef(false);

  const applyIsolatedShopToReactState = useCallback(
    (shop: PersistedIsolatedShop, account: LocalMerchantAccount | null) => {
      hydratingShopRef.current = true;
      setBoutique(shop.boutique);
      setSubscription(shop.subscription);
      setSubscriptionPayments(shop.subscriptionPayments ?? []);
      const hydratedOwner = shop.ownerProfile ?? defaultOwnerProfile();
      const persistedPhoto = loadStoredProfilePhoto(shop.boutique.id);
      setOwnerProfile(
        hydratedOwner.photoDataUrl || !persistedPhoto
          ? hydratedOwner
          : { ...hydratedOwner, photoDataUrl: persistedPhoto },
      );
      setProducts(shop.products ?? []);
      setMovements(shop.movements ?? []);
      setSales(shop.sales ?? []);
      setOrders(shop.orders ?? []);
      setClients(shop.clients ?? []);
      setExpenses(shop.expenses ?? []);
      setMemories(shop.memories ?? []);
      setConversations(shop.conversations ?? []);
      setUsageLogs(shop.usageLogs ?? []);
      setDigestSettings(shop.digestSettings ?? defaultDigestSettings());
      setDigestLogs(shop.digestLogs ?? []);
      setUnsupportedQuestions(shop.unsupportedQuestions ?? []);
      setShopLock(shop.shopLock ?? createDefaultShopLockConfig());
      setLastBackupAt(shop.lastBackupAt ?? null);
      setLocalAccount(account);
      setSessions([
        {
          id: 'SES-LOCAL-ACTIVE',
          device: 'Appareil local (hors ligne garanti)',
          location: shop.boutique.city || 'Burkina Faso',
          ipMasked: account?.phoneDisplay || shop.boutique.phone || 'Compte local',
          lastActive: 'Actif',
          current: true,
        },
      ]);
      setDigestReadyBanner(null);
      setStorageWarning(false);
      window.setTimeout(() => {
        hydratingShopRef.current = false;
      }, 0);
    },
    [],
  );

  const refreshLocalAccountsSummary = useCallback(async () => {
    try {
      const list = await listLocalAccountsSummary();
      setLocalAccountsSummary(list);
    } catch {
      // Ignore si IndexedDB bloqué
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await migrateLegacyLocalShopIfNeeded();
        const [summary, restored] = await Promise.all([
          listLocalAccountsSummary(),
          restoreActiveLocalSessionState(),
        ]);
        if (cancelled) return;
        setLocalAccountsSummary(summary);
        if (restored) {
          applyIsolatedShopToReactState(restored.shop, restored.account);
        }
      } catch {
        // Repli sur les données initiales en mémoire / safeStorage
      } finally {
        if (!cancelled) {
          setLocalDbReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyIsolatedShopToReactState]);

  // Firebase Auth + Firestore Cloud State (étape vraie base connectée vers Console Admin)
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudAuthBusy, setCloudAuthBusy] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [cloudFallbackNotice, setCloudFallbackNotice] = useState<string | null>(null);
  const [merchantCloud, setMerchantCloud] = useState<MerchantCloudState>(emptyMerchantCloudState);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<string | null>(null);
  const [adminCloud, setAdminCloud] = useState<AdminCloudState>(emptyAdminCloudState);
  const [adminRefreshNonce, setAdminRefreshNonce] = useState(0);
  const [cloudConversations, setCloudConversations] = useState<AiConversationThread[]>([]);
  const [cloudUsageLogs, setCloudUsageLogs] = useState<AiUsageLogEntry[]>([]);
  const [appRelease, setAppRelease] = useState<AppReleaseInfo | null>(null);
  const [publicPaymentConfig, setPublicPaymentConfig] = useState<PublicPaymentConfig | null>(null);
  const [adminPaymentSettings, setAdminPaymentSettings] = useState<PaymentSettingsRecord | null>(null);
  const [adminPaymentSettingsHistory, setAdminPaymentSettingsHistory] = useState<PaymentSettingsHistoryEntry[]>([]);
  const [adminPaymentSettingsError, setAdminPaymentSettingsError] = useState<string | null>(null);
  const [adminBilling, setAdminBilling] = useState<AdminBillingState>(createEmptyAdminBillingState);
  const [adminRemoteControl, setAdminRemoteControl] = useState<AdminRemoteControlState>(
    createEmptyAdminRemoteControlState,
  );
  const [globalRemoteConfig, setGlobalRemoteConfig] = useState<GlobalRemoteConfig | null>(null);
  const [boutiqueRemoteOverride, setBoutiqueRemoteOverride] = useState<BoutiqueRemoteOverride | null>(
    null,
  );
  const [cachedEffectiveRemoteConfig, setCachedEffectiveRemoteConfig] =
    useState<EffectiveBoutiqueRemoteConfig | null>(() => loadCachedEffectiveRemoteConfig());
  const [remoteAnnouncementBanner, setRemoteAnnouncementBanner] = useState<{
    title: string;
    message: string;
    severity: RemoteAnnouncementSeverity;
  } | null>(null);
  const [deviceRevokedReason, setDeviceRevokedReason] = useState<string | null>(null);
  const [apkEnforcement, setApkEnforcement] = useState<{
    status: 'en_attente' | 'suspendu' | 'bloque' | 'device_revoked' | 'abonnement_expire';
    reason: string;
  } | null>(null);
  const [apkSyncRetryNonce, setApkSyncRetryNonce] = useState(0);
  const [apkSyncChecking, setApkSyncChecking] = useState(false);
  const ackedApkCommandIdsRef = useRef<Set<string>>(new Set());
  const lastApkRemoteConfigVersionRef = useRef<number | null>(null);
  const clearOwnerPhotoPendingRef = useRef(false);
  const apkSyncPayloadRef = useRef<{
    boutique: BoutiqueProfile;
    subscription: SubscriptionRecord;
  }>({ boutique, subscription });
  const [merchantBilling, setMerchantBilling] = useState<MerchantBillingState>(
    createEmptyMerchantBillingState,
  );
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [serverClockSynced, setServerClockSynced] = useState(false);
  const [merchantSupportThread, setMerchantSupportThread] = useState<SupportThreadSummary | null>(null);
  const [merchantSupportMessages, setMerchantSupportMessages] = useState<SupportMessage[]>([]);
  const [merchantSupportLoading, setMerchantSupportLoading] = useState(false);
  const [adminSupportThreads, setAdminSupportThreads] = useState<SupportThreadSummary[]>([]);
  const [dismissedUpdate, setDismissedUpdate] = useState<DismissedUpdateRecord | null>(() =>
    safeLoad(DISMISSED_UPDATE_STORAGE_KEY, isDismissedUpdateRecord),
  );
  const [pendingPublicUpdate, setPendingPublicUpdate] = useState<PublicAutoUpdateBanner | null>(null);
  const updateTimersRef = useRef<number[]>([]);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(PUBLIC_UPDATE_DONE_SESSION_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(PUBLIC_UPDATE_DONE_SESSION_KEY);
      const parsed = JSON.parse(raw) as { version?: string; releaseNotes?: string } | null;
      const version =
        typeof parsed?.version === 'string' && parsed.version.trim()
          ? parsed.version.trim()
          : APP_VERSION;
      setSurface('public');
      setPendingPublicUpdate({
        version,
        status: 'completed',
        mode: 'pwa',
        message:
          'Votre application a été actualisée depuis la page publique. Vous pouvez retourner directement dans votre boutique sans vous reconnecter.',
        downloadUrl: null,
        releaseNotes: typeof parsed?.releaseNotes === 'string' ? parsed.releaseNotes : undefined,
        canReturnToShop: true,
      });
    } catch {
      // sessionStorage indisponible ou corrompu
    }
  }, []);

  useEffect(() => {
    return () => {
      updateTimersRef.current.forEach((id) => window.clearTimeout(id));
      updateTimersRef.current = [];
    };
  }, []);

  const triggerHiddenApkDownload = useCallback((url: string) => {
    try {
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', '');
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // Fallback manuel affiché dans le bandeau public
    }
  }, []);

  const handleStartPublicAutoUpdate = useCallback(
    (release: AppReleaseInfo) => {
      updateTimersRef.current.forEach((id) => window.clearTimeout(id));
      updateTimersRef.current = [];

      const safeUrl = sanitizeUpdateUrl(release.apkDownloadUrl);
      const targetVersion = (release.latestAppVersion || APP_VERSION).trim();
      const record: DismissedUpdateRecord = {
        version: targetVersion,
        url: safeUrl ?? '',
        action: 'started',
        updatedAt: new Date().toISOString(),
      };
      safeSave(DISMISSED_UPDATE_STORAGE_KEY, record);
      setDismissedUpdate(record);

      // Retourne le commerçant sur le site public SANS déconnecter Google ni effacer ses données locales
      const hasReturnableShop = Boolean(
        firebaseUser || merchantCloud.boutique || safeLoad(ENTRY_PREF_KEY, isEntryPrefValue)?.hasOnboardedLocal,
      );
      setSurface('public');
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        // Ignore dans les environnements sans scrollTo smooth
      }

      setPendingPublicUpdate({
        version: targetVersion,
        status: 'preparing',
        mode: safeUrl ? 'apk' : 'pwa',
        message:
          'Vérification de la nouvelle version sur le site public… Ne fermez pas cette page.',
        downloadUrl: safeUrl,
        releaseNotes: release.releaseNotes,
        canReturnToShop: hasReturnableShop,
      });

      void (async () => {
        // 1. Demander la mise à jour du Service Worker (sans toucher à localStorage ni Firebase Auth IndexedDB)
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(
              regs.map(async (reg) => {
                try {
                  await reg.update();
                  if (reg.waiting) {
                    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                  }
                } catch {
                  // Ignorer si hors ligne
                }
              }),
            );
          } catch {
            // Ignorer
          }
        }

        if (safeUrl) {
          setPendingPublicUpdate({
            version: targetVersion,
            status: 'downloading',
            mode: 'apk',
            message:
              'Téléchargement automatique en cours depuis le site public. Patientez quelques instants…',
            downloadUrl: safeUrl,
            releaseNotes: release.releaseNotes,
            canReturnToShop: hasReturnableShop,
          });
          const t1 = window.setTimeout(() => {
            triggerHiddenApkDownload(safeUrl);
          }, 500);
          const t2 = window.setTimeout(() => {
            setPendingPublicUpdate({
              version: targetVersion,
              status: 'ready',
              mode: 'apk',
              message:
                'Téléchargement démarré. Ouvrez le fichier téléchargé pour installer la mise à jour par-dessus votre version actuelle (ne désinstallez pas l’application). Si rien ne démarre, appuyez sur « Relancer le téléchargement ».',
              downloadUrl: safeUrl,
              releaseNotes: release.releaseNotes,
              canReturnToShop: hasReturnableShop,
            });
          }, 1600);
          updateTimersRef.current.push(t1, t2);
          return;
        }

        // 2. Mise à jour Web / PWA : vider uniquement les caches statiques (les données boutique et la session restent intactes)
        if (typeof window !== 'undefined' && 'caches' in window) {
          try {
            const cacheKeys = await window.caches.keys();
            await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
          } catch {
            // Ignorer si Cache Storage restreint
          }
        }

        setPendingPublicUpdate({
          version: targetVersion,
          status: 'reloading',
          mode: 'pwa',
          message:
            'Nouvelle version prête. Rechargement automatique sur la page publique dans un instant…',
          downloadUrl: null,
          releaseNotes: release.releaseNotes,
          canReturnToShop: hasReturnableShop,
        });

        try {
          window.sessionStorage.setItem(
            PUBLIC_UPDATE_DONE_SESSION_KEY,
            JSON.stringify({
              version: targetVersion,
              releaseNotes: release.releaseNotes,
            }),
          );
        } catch {
          // Ignorer
        }

        const tReload = window.setTimeout(() => {
          window.location.reload();
        }, 1800);
        updateTimersRef.current.push(tReload);
      })();
    },
    [firebaseUser, merchantCloud.boutique, triggerHiddenApkDownload],
  );
  const [reminderPrefs, setReminderPrefs] = useState<SubscriptionReminderPrefs>(
    () =>
      safeLoad(SUBSCRIPTION_REMINDER_PREFS_KEY, isSubscriptionReminderPrefs) ?? {
        optedOut: false,
      },
  );
  const [inAppReminderVisible, setInAppReminderVisible] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NormalizedPermissionState>(
    () => {
      if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
      return Notification.permission;
    },
  );

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    return subscribeAppRelease((next) => {
      setAppRelease(next);
    });
  }, []);

  useEffect(() => {
    return subscribePublicPaymentConfig((cfg) => {
      if (cfg) {
        setPublicPaymentConfig(cfg);
      }
    });
  }, []);

  useEffect(() => {
    return subscribePublicPlatformConfig((cfg) => {
      if (cfg.plans && isValidPlansList(cfg.plans)) {
        setPlans(cfg.plans);
        safeSave(SYNCED_PLANS_STORAGE_KEY, cfg.plans);
      }
      if (cfg.platformSettings) {
        setPlatformSettings(cfg.platformSettings);
      }
      if (cfg.paymentOperators) {
        setPublicPaymentConfig(cfg.paymentOperators);
      }
      if (cfg.release) {
        setAppRelease((prev) => {
          if (
            prev &&
            prev.latestAppVersion === cfg.release?.latestAppVersion &&
            prev.apkDownloadUrl === cfg.release?.apkDownloadUrl &&
            prev.releaseNotes === cfg.release?.releaseNotes
          ) {
            return prev;
          }
          return cfg.release ?? prev;
        });
      }
    });
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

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

  const merchantUnsubRef = useRef<(() => void) | null>(null);

  const startMerchantCloudSubscription = useCallback(
    (uid: string, options?: { preserveCurrent?: boolean }) => {
      if (merchantUnsubRef.current) {
        merchantUnsubRef.current();
        merchantUnsubRef.current = null;
      }
      if (!options?.preserveCurrent) {
        setMerchantCloud((prev) => ({ ...prev, loading: true, error: null }));
      }
      merchantUnsubRef.current = subscribeMerchantCloudData(uid, (next) => {
        setMerchantCloud((prev) => {
          // Juste après la création d'une nouvelle boutique, ne pas écraser l'état optimiste par un snapshot vide transitoire
          if (options?.preserveCurrent && next.boutique === null && !next.error && prev.boutique !== null) {
            return prev;
          }
          return next;
        });
        if (!next.loading && next.boutique !== null) {
          const now = new Date();
          setLastCloudSyncedAt(
            `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
          );
        }
      });
    },
    [],
  );

  useEffect(() => {
    // Aucun appel Google OAuth / getRedirectResult au démarrage de l'application.
    clearPendingGoogleAuthDraft();

    const resetToSignedOutLocalState = () => {
      setFirebaseUser(null);
      setAuthReady(true);
      setMerchantCloud({ ...emptyMerchantCloudState(), loading: false });
      setLastCloudSyncedAt(null);
      setAdminCloud(emptyAdminCloudState());
      setAdminSession(null);
      setServerAdminAuth({ status: 'denied', role: 'unauthenticated' });
      setCloudConversations([]);
      setCloudUsageLogs([]);
    };

    if (!auth) {
      resetToSignedOutLocalState();
      return () => {
        if (merchantUnsubRef.current) {
          merchantUnsubRef.current();
          merchantUnsubRef.current = null;
        }
      };
    }

    let unsubAuth: (() => void) | null = null;
    try {
      unsubAuth = onAuthStateChanged(auth, (user) => {
        if (merchantUnsubRef.current) {
          merchantUnsubRef.current();
          merchantUnsubRef.current = null;
        }

        setFirebaseUser(user);
        setAuthReady(true);
        if (!user) {
          setMerchantCloud(emptyMerchantCloudState());
          setLastCloudSyncedAt(null);
          setAdminCloud(emptyAdminCloudState());
          setAdminSession(null);
          setServerAdminAuth({ status: 'denied', role: 'unauthenticated' });
          setCloudConversations([]);
          setCloudUsageLogs([]);
          return;
        }

        if (!user.emailVerified) {
          setMerchantCloud({
            ...emptyMerchantCloudState(),
            loading: false,
            error:
              'Votre adresse Google n’est pas vérifiée. Utilisez un compte Gmail vérifié pour accéder à votre boutique Cloud.',
          });
          return;
        }

        startMerchantCloudSubscription(user.uid);
      });
    } catch (err) {
      console.warn('[auth] Impossible d’écouter l’état Firebase Auth, démarrage en mode local :', err);
      resetToSignedOutLocalState();
    }

    return () => {
      if (unsubAuth) unsubAuth();
      if (merchantUnsubRef.current) {
        merchantUnsubRef.current();
        merchantUnsubRef.current = null;
      }
    };
  }, [startMerchantCloudSubscription]);

  const handleRetryMerchantCloudLookup = useCallback(() => {
    const uid = (firebaseUser ?? auth?.currentUser)?.uid;
    if (!uid) return;
    startMerchantCloudSubscription(uid);
  }, [firebaseUser, startMerchantCloudSubscription]);

  // Vérification autoritaire côté serveur du rôle plateforme propriétaire (aucune décision purement frontend par e-mail)
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      setServerAdminAuth({ status: 'denied', role: 'unauthenticated' });
      setAdminSession(null);
      return;
    }
    // Ne pas appeler l'endpoint admin hors de la surface /admin (aucune vérification par e-mail côté client)
    if (surface !== 'admin') {
      setServerAdminAuth((prev) => ({ status: 'idle', role: prev.role }));
      setAdminSession(null);
      return;
    }

    let cancelled = false;
    setServerAdminAuth((prev) => ({
      status: 'checking',
      role: prev.role,
      iamCapabilities: prev.iamCapabilities,
    }));

    void verifyServerAdminRole({
      directAdminUrl: surface === 'admin' && adminEntryMode === 'direct_url',
      forceRefresh: adminRoleCheckNonce > 0,
    }).then((res) => {
      if (cancelled) return;
      if (res.ok && res.authorized && res.role === 'platform_owner') {
        setServerAdminAuth({
          status: 'authorized',
          role: res.role,
          iamCapabilities: res.iamCapabilities,
        });
        return;
      }

      if (res.denied) {
        setServerAdminAuth({
          status: 'denied',
          role: res.role,
          iamCapabilities: res.iamCapabilities,
          errorCode: res.code,
          errorMessage: res.error,
        });
        setAdminSession(null);
        setAdminCloud(emptyAdminCloudState());
        if (surface === 'admin') {
          void postPlatformEvent({
            boutiqueId: merchantCloud.boutique?.id || 'platform',
            boutiqueName: merchantCloud.boutique?.name || 'Console Admin',
            type: 'unauthorized_admin_attempt',
            severity: 'critical',
            message: 'Tentative d’accès direct à /admin refusée (compte non propriétaire)',
          });
        }
        return;
      }

      setServerAdminAuth({
        status: 'error',
        role: res.role,
        iamCapabilities: res.iamCapabilities,
        errorCode: res.code,
        errorMessage:
          res.error ||
          'Impossible de vérifier vos droits administrateur auprès du serveur. Réessayez.',
      });
      setAdminSession(null);
      setAdminCloud(emptyAdminCloudState());
    });

    return () => {
      cancelled = true;
    };
  }, [
    authReady,
    firebaseUser?.uid,
    firebaseUser?.emailVerified,
    surface,
    adminEntryMode,
    adminRoleCheckNonce,
  ]);

  const isCloudAdmin = serverAdminAuth.status === 'authorized';
  const isCloudMerchantActive = Boolean(
    firebaseUser && merchantCloud.boutique && merchantCloud.subscription,
  );

  // Chargement des données globales Admin UNIQUEMENT après confirmation serveur + 2FA déverrouillé
  useEffect(() => {
    if (
      !firebaseUser ||
      !isCloudAdmin ||
      surface !== 'admin' ||
      !adminSession ||
      adminSession.expiresAt <= Date.now()
    ) {
      setAdminCloud(emptyAdminCloudState());
      setAdminSupportThreads([]);
      setAdminPaymentSettings(null);
      setAdminPaymentSettingsHistory([]);
      setAdminPaymentSettingsError(null);
      setAdminBilling(createEmptyAdminBillingState());
      setAdminRemoteControl(createEmptyAdminRemoteControlState());
      return;
    }

    setAdminCloud((prev) => ({ ...prev, loading: true, error: null }));
    setAdminPaymentSettingsError(null);
    const unsubAdmin = subscribeAdminCloudData((next) => {
      setAdminCloud(next);
    });
    const unsubSupportThreads = subscribeAdminSupportThreads((threads) => {
      setAdminSupportThreads(threads);
    });
    const unsubPaymentSettings = subscribeAdminPaymentSettings({
      onSettings: (settings) => {
        setAdminPaymentSettingsError(null);
        setAdminPaymentSettings(settings);
      },
      onHistory: (entries) => setAdminPaymentSettingsHistory(entries),
      onError: (err) => setAdminPaymentSettingsError(formatAuthErrorFr(err)),
    });
    const unsubBilling = subscribeAdminBillingData((next) => {
      setAdminBilling(next);
    });
    const unsubRemote = subscribeAdminRemoteControlData((next) => {
      setAdminRemoteControl(next);
    });
    return () => {
      unsubAdmin();
      unsubSupportThreads();
      unsubPaymentSettings();
      unsubBilling();
      unsubRemote();
    };
  }, [firebaseUser, isCloudAdmin, surface, adminSession, adminRefreshNonce]);

  // Synchronisation temps réel du contrôle à distance côté commerçant
  const effectiveRemoteConfig = useMemo<EffectiveBoutiqueRemoteConfig | null>(() => {
    if (globalRemoteConfig || boutiqueRemoteOverride) {
      return mergeEffectiveBoutiqueConfig(globalRemoteConfig, boutiqueRemoteOverride);
    }
    return cachedEffectiveRemoteConfig;
  }, [globalRemoteConfig, boutiqueRemoteOverride, cachedEffectiveRemoteConfig]);

  useEffect(() => {
    if (globalRemoteConfig || boutiqueRemoteOverride) {
      const merged = mergeEffectiveBoutiqueConfig(globalRemoteConfig, boutiqueRemoteOverride);
      saveCachedEffectiveRemoteConfig(merged);
      setCachedEffectiveRemoteConfig(merged);
    }
  }, [globalRemoteConfig, boutiqueRemoteOverride]);

  useEffect(() => {
    const bId = merchantCloud.boutique?.id;
    const ownerUid = firebaseUser?.uid;
    if (!isCloudMerchantActive || !bId || !ownerUid) {
      return;
    }
    const deviceId = buildStableDeviceId();
    const unsubGlobal = subscribeGlobalRemoteConfig((cfg) => {
      setGlobalRemoteConfig(cfg);
    });
    const unsubOverride = subscribeBoutiqueRemoteOverride(bId, (ov) => {
      setBoutiqueRemoteOverride(ov);
    });
    const unsubDevice = subscribeCurrentDeviceStatus(deviceId, (reason) => {
      setDeviceRevokedReason(reason || 'Appareil révoqué par l’administration.');
    });

    const unsubCommands = subscribeMerchantRemoteCommands(bId, (commands) => {
      const executedSet = loadExecutedCommandIds();
      for (const cmd of commands) {
        const check = shouldExecuteCommandOnDevice(cmd, bId, deviceId, executedSet);
        if (!check.execute) continue;
        executedSet.add(cmd.commandId);

        void (async () => {
          if (cmd.type === 'refresh_config') {
            const refreshed = await refreshEffectiveRemoteConfigOnce(bId);
            setCachedEffectiveRemoteConfig(refreshed);
            await acknowledgeRemoteCommand({
              commandId: cmd.commandId,
              boutiqueId: bId,
              deviceId,
              ownerUid,
              status: 'executee',
              resultMessage: `Configuration actualisée (v${refreshed.configVersion}).`,
            });
          } else if (cmd.type === 'show_announcement') {
            const title = stripDangerousText(cmd.payload?.title, 120);
            const message = stripDangerousText(cmd.payload?.message, 600);
            const severity: RemoteAnnouncementSeverity =
              cmd.payload?.severity === 'warning' || cmd.payload?.severity === 'critical'
                ? cmd.payload.severity
                : 'info';
            if (title || message) {
              setRemoteAnnouncementBanner({ title, message, severity });
            }
            await acknowledgeRemoteCommand({
              commandId: cmd.commandId,
              boutiqueId: bId,
              deviceId,
              ownerUid,
              status: 'executee',
              resultMessage: 'Annonce affichée dans l’espace commerçant.',
            });
          } else if (cmd.type === 'set_maintenance' || cmd.type === 'toggle_feature') {
            const refreshed = await refreshEffectiveRemoteConfigOnce(bId);
            setCachedEffectiveRemoteConfig(refreshed);
            await acknowledgeRemoteCommand({
              commandId: cmd.commandId,
              boutiqueId: bId,
              deviceId,
              ownerUid,
              status: 'executee',
              resultMessage:
                cmd.type === 'set_maintenance'
                  ? 'État maintenance rafraîchi (ventes locales préservées).'
                  : 'État des modules rafraîchi.',
            });
          } else if (cmd.type === 'request_diagnostic') {
            const platform = detectDevicePlatform();
            const diagSummary = `version=v${APP_VERSION}; platform=${platform}; online=${navigator.onLine ? 'oui' : 'non'}; produits=${merchantCloud.products.length}; ventes=${merchantCloud.sales.length}`;
            await acknowledgeRemoteCommand({
              commandId: cmd.commandId,
              boutiqueId: bId,
              deviceId,
              ownerUid,
              status: 'executee',
              resultMessage: 'Diagnostic technique minimal transmis.',
              diagnosticSummary: diagSummary,
            });
          } else if (cmd.type === 'request_sync') {
            const refreshed = await refreshEffectiveRemoteConfigOnce(bId);
            setCachedEffectiveRemoteConfig(refreshed);
            await registerOrHeartbeatDevice({
              boutiqueId: bId,
              boutiqueName: merchantCloud.boutique?.name || 'Boutique',
              ownerUid,
              appVersion: APP_VERSION,
            });
            await acknowledgeRemoteCommand({
              commandId: cmd.commandId,
              boutiqueId: bId,
              deviceId,
              ownerUid,
              status: 'executee',
              resultMessage: 'Synchronisation de contrôle exécutée.',
            });
          } else if (cmd.type === 'revoke_session') {
            const msg = cmd.reason || 'Session Cloud révoquée par l’administration.';
            setDeviceRevokedReason(msg);
            await acknowledgeRemoteCommand({
              commandId: cmd.commandId,
              boutiqueId: bId,
              deviceId,
              ownerUid,
              status: 'executee',
              resultMessage: 'Session Cloud déconnectée (aucune donnée locale supprimée).',
            });
            void handleGoogleSignOut();
          }
        })();
      }
    });

    return () => {
      unsubGlobal();
      unsubOverride();
      unsubDevice();
      unsubCommands();
    };
  }, [isCloudMerchantActive, merchantCloud.boutique?.id, firebaseUser?.uid]);

  useEffect(() => {
    const bId = merchantCloud.boutique?.id;
    const ownerUid = firebaseUser?.uid;
    if (!isCloudMerchantActive || !bId || !ownerUid || !isOnline) return;
    void registerOrHeartbeatDevice({
      boutiqueId: bId,
      boutiqueName: merchantCloud.boutique?.name || 'Boutique',
      ownerUid,
      appVersion: APP_VERSION,
    }).then((res) => {
      if (res.revoked) {
        setDeviceRevokedReason(res.revokedReason || 'Appareil révoqué par l’administration.');
      } else {
        setDeviceRevokedReason(null);
      }
    });
  }, [isCloudMerchantActive, merchantCloud.boutique?.id, merchantCloud.boutique?.name, firebaseUser?.uid, isOnline]);

  // Synchronisation temps réel de la messagerie privée Admin <-> Boutique côté commerçant
  useEffect(() => {
    const bId = merchantCloud.boutique?.id;
    const ownerUid = firebaseUser?.uid;
    if (!isCloudMerchantActive || !bId || !ownerUid) {
      setMerchantSupportThread(null);
      setMerchantSupportMessages([]);
      setMerchantSupportLoading(false);
      return;
    }

    setMerchantSupportLoading(true);
    const unsubThread = subscribeMerchantSupportThread(bId, (thread) => {
      setMerchantSupportThread(thread);
    });
    const unsubMsgs = subscribeBoutiqueSupportMessages({
      boutiqueId: bId,
      ownerUid,
      isAdminMode: false,
      onUpdate: (msgs) => {
        setMerchantSupportMessages(msgs);
        setMerchantSupportLoading(false);
      },
      onError: () => {
        setMerchantSupportLoading(false);
      },
    });
    return () => {
      unsubThread();
      unsubMsgs();
    };
  }, [isCloudMerchantActive, merchantCloud.boutique?.id, firebaseUser?.uid]);

  // Synchronisation de l'horloge serveur pour sécuriser la durée d'essai 48 h et l'expiration
  useEffect(() => {
    let cancelled = false;
    const syncClock = async () => {
      const snap = await fetchServerBillingClock();
      if (cancelled) return;
      setServerClockOffsetMs(snap.offsetMs);
      setServerClockSynced(snap.synced);
    };
    void syncClock();
    const timer = window.setInterval(() => {
      void syncClock();
    }, 5 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Synchronisation temps réel Billing Phase D côté commerçant Cloud
  useEffect(() => {
    const ownerUid = firebaseUser?.uid;
    if (!isCloudMerchantActive || !ownerUid) {
      setMerchantBilling(createEmptyMerchantBillingState());
      return;
    }
    const unsub = subscribeMerchantBillingData(ownerUid, (next) => {
      setMerchantBilling(next);
    });
    return () => unsub();
  }, [isCloudMerchantActive, firebaseUser?.uid]);

  const serverNowMs = Date.now() + serverClockOffsetMs;
  const merchantBillingAccessStatus = useMemo(() => {
    if (!isCloudMerchantActive) return null;
    if (!merchantBilling.profile && !merchantBilling.trial) return null;
    const rawStored =
      merchantBilling.profile?.accessStatus ??
      (merchantCloud.subscription?.status === 'Actif'
        ? merchantCloud.subscription.planId === 'decouverte'
          ? 'ESSAI_ACTIF'
          : 'ABONNEMENT_ACTIF'
        : merchantCloud.subscription?.status === 'Expiré'
          ? merchantCloud.subscription.planId === 'decouverte'
            ? 'ESSAI_EXPIRE'
            : 'ABONNEMENT_EXPIRE'
          : merchantCloud.subscription?.status === 'Suspendu'
            ? 'COMPTE_SUSPENDU'
            : merchantCloud.subscription?.status === 'Annulé'
              ? 'COMPTE_REFUSE'
              : merchantCloud.subscription?.planId === 'decouverte'
                ? 'ESSAI_EN_ATTENTE'
                : 'ABONNEMENT_EN_ATTENTE');
    return deriveEffectiveAccessStatus({
      storedStatus: rawStored,
      trialExpiresAt: merchantBilling.trial?.trialExpiresAt,
      subscriptionExpirationDate: merchantCloud.subscription?.expirationDate,
      serverNowMs,
    }).effectiveStatus;
  }, [
    isCloudMerchantActive,
    merchantBilling.profile,
    merchantBilling.trial,
    merchantCloud.subscription,
    serverNowMs,
  ]);
  const isCloudMerchantBillingBlocked =
    isCloudMerchantActive &&
    merchantBillingAccessStatus !== null &&
    merchantBillingAccessStatus !== 'ESSAI_ACTIF' &&
    merchantBillingAccessStatus !== 'ABONNEMENT_ACTIF';

  useEffect(() => {
    if (!authReady || !localDbReady) return;
    if (surface === 'merchant' && isShopLockActive(shopLockRef.current)) {
      return;
    }
    if (firebaseUser !== null && !merchantCloud.loading && merchantCloud.boutique !== null) {
      if (surface === 'onboarding' || surface === 'auth') {
        enterMerchantSurface('cloud');
      }
      return;
    }
    if (firebaseUser === null && surface === 'merchant') {
      const pref = safeLoad(ENTRY_PREF_KEY, isEntryPrefValue);
      const hasLocalAccess = Boolean(
        localAccount || readSyncLocalSession() || pref?.hasOnboardedLocal,
      );
      if (pref?.mode === 'cloud' || !hasLocalAccess) {
        setAuthMode(pref?.mode === 'cloud' || localAccountsSummary.length > 0 ? 'login' : 'register');
        setSurface('auth');
      }
    }
  }, [
    authReady,
    localDbReady,
    firebaseUser,
    merchantCloud.loading,
    merchantCloud.boutique,
    surface,
    localAccount,
    localAccountsSummary.length,
    enterMerchantSurface,
  ]);

  useEffect(() => {
    if (adminCloud.plans && isValidPlansList(adminCloud.plans)) {
      setPlans(adminCloud.plans);
      safeSave(SYNCED_PLANS_STORAGE_KEY, adminCloud.plans);
    }
  }, [adminCloud.plans]);

  useEffect(() => {
    if (adminCloud.platformSettings) {
      setPlatformSettings(adminCloud.platformSettings);
    }
  }, [adminCloud.platformSettings]);

  useEffect(() => {
    if (!isCloudAdmin || surface !== 'admin') {
      if (adminSession !== null) setAdminSession(null);
      return;
    }
    if (!adminSession) return;
    const msLeft = adminSession.expiresAt - Date.now();
    if (msLeft <= 0) {
      setAdminSession(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setAdminSession(null);
    }, msLeft);
    return () => window.clearTimeout(timer);
  }, [isCloudAdmin, surface, adminSession]);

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
              text: `Bonjour ${b.ownerName}. Votre espace ${b.name} est connecté en direct au Cloud et synchronisé avec l’administration BOUTIKA-GESTION. Posez vos questions ou enregistrez vos produits et ventes.`,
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
  const persistedActivePhoto = loadStoredProfilePhoto(activeBoutique.id);
  const activeOwnerProfile: OwnerProfileRecord = isCloudMerchantActive
    ? {
        ...ownerProfile,
        fullName: activeBoutique.ownerName,
        whatsappPhone: ownerProfile.whatsappPhone || activeBoutique.phone,
        email: firebaseUser?.email || ownerProfile.email,
        photoDataUrl: ownerProfile.photoDataUrl || persistedActivePhoto,
      }
    : ownerProfile.photoDataUrl || !persistedActivePhoto
      ? ownerProfile
      : { ...ownerProfile, photoDataUrl: persistedActivePhoto };

  const fallbackDigestPhone =
    digestSettings.recipientPhone.trim() ||
    ownerProfile.whatsappPhone.trim() ||
    activeBoutique.phone.trim();
  const activeDigestSettings: DailyDigestSettings =
    fallbackDigestPhone && !digestSettings.recipientPhone.trim()
      ? { ...digestSettings, recipientPhone: fallbackDigestPhone }
      : digestSettings;

  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const refresh = () => setNowTickMs(Date.now());
    const id = window.setInterval(refresh, 15_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const currentToday = todayKey(new Date(nowTickMs));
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
        nowMs: nowTickMs,
        maxFreeDailySales: currentPlan.maxDailySales,
      }),
    [activeSubscription, activeSales, currentToday, nowTickMs, currentPlan.maxDailySales],
  );

  // Bascule automatiquement le statut d'abonnement sur « Expiré » dès l'heure exacte dépassée
  const expiredSyncedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (isCloudMerchantActive) {
      const bId = merchantCloud.boutique?.id;
      const cloudSub = merchantCloud.subscription;
      if (!bId || !cloudSub) return;
      const isOver = isSubscriptionPeriodExpired({
        planId: cloudSub.planId,
        startDate: cloudSub.startDate,
        expirationDate: cloudSub.expirationDate,
        nowMs: nowTickMs,
      });
      if (isOver && !expiredSyncedRef.current.has(`${bId}:${cloudSub.expirationDate}`)) {
        expiredSyncedRef.current.add(`${bId}:${cloudSub.expirationDate}`);
        void markCloudBoutiqueExpired(bId);
      }
      return;
    }

    if (
      subscription.status === 'Actif' &&
      isSubscriptionPeriodExpired({
        planId: subscription.planId,
        startDate: subscription.startDate,
        expirationDate: subscription.expirationDate,
        nowMs: nowTickMs,
      })
    ) {
      setSubscription((prev) => (prev.status === 'Actif' ? { ...prev, status: 'Expiré' } : prev));
      setMerchants((prev) =>
        prev.map((m) => (m.boutiqueId === boutique.id && m.status === 'Actif' ? { ...m, status: 'Expiré' } : m)),
      );
    }
  }, [
    isCloudMerchantActive,
    merchantCloud.boutique?.id,
    merchantCloud.subscription,
    subscription.status,
    subscription.planId,
    subscription.startDate,
    subscription.expirationDate,
    boutique.id,
    nowTickMs,
  ]);

  // Bascule automatiquement en base Firestore les boutiques expirées lorsqu'un admin ouvre la console
  useEffect(() => {
    if (!isCloudAdmin || !adminCloud.merchants.length) return;
    for (const m of adminCloud.merchants) {
      const key = `admin:${m.boutiqueId}:${m.expirationDate}`;
      if (expiredSyncedRef.current.has(key)) continue;
      if (
        m.status === 'Expiré' &&
        isSubscriptionPeriodExpired({
          planId: m.planId,
          startDate: m.subscriptionStartDate,
          expirationDate: m.expirationDate,
          nowMs: nowTickMs,
        })
      ) {
        // Ne pas spammer si déjà synchronisé dans cette session
        expiredSyncedRef.current.add(key);
        void markCloudBoutiqueExpired(m.boutiqueId);
      }
    }
  }, [isCloudAdmin, adminCloud.merchants, nowTickMs]);

  const liveDigestCtxRef = useRef({
    boutique: activeBoutique,
    ownerName: activeOwnerProfile.fullName || activeBoutique.ownerName,
    sales: activeSales,
    expenses: activeExpenses,
    products: activeProducts,
    orders: activeOrders,
    movements: activeMovements,
    clients: activeClients,
    today: currentToday,
    settings: activeDigestSettings,
    isCloudMode: isCloudMerchantActive,
    isOnline,
    dataLoading: isCloudMerchantActive && merchantCloud.loading,
  });
  liveDigestCtxRef.current = {
    boutique: activeBoutique,
    ownerName: activeOwnerProfile.fullName || activeBoutique.ownerName,
    sales: activeSales,
    expenses: activeExpenses,
    products: activeProducts,
    orders: activeOrders,
    movements: activeMovements,
    clients: activeClients,
    today: currentToday,
    settings: activeDigestSettings,
    isCloudMode: isCloudMerchantActive,
    isOnline,
    dataLoading: isCloudMerchantActive && merchantCloud.loading,
  };

  // Vérification initiale et au retour au premier plan des permissions de notification (Android + Web)
  useEffect(() => {
    let cancelled = false;
    const refreshPermission = () => {
      void checkDigestNotificationPermission().then((perm) => {
        if (!cancelled) setNotificationPermission(perm);
      });
    };
    refreshPermission();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshPermission();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) refreshPermission();
      }).then((h) => {
        if (cancelled) {
          void h.remove();
        } else {
          appStateHandle = h;
        }
      });
    }

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (appStateHandle) void appStateHandle.remove();
    };
  }, []);

  // Persistance des préférences de rappel abonnement + écoute du Service Worker
  useEffect(() => {
    safeSave(SUBSCRIPTION_REMINDER_PREFS_KEY, reminderPrefs);
  }, [reminderPrefs]);

  const openPreparedDigestFromNotification = useCallback(async (requestedDateKey?: string) => {
    const ctx = liveDigestCtxRef.current;
    const effectiveDateKey = requestedDateKey || ctx.today;
    setSurface('merchant');
    setMerchantSection('reports');

    const prepared = await prepareLiveDailyDigestBundle({
      boutique: ctx.boutique,
      ownerName: ctx.ownerName,
      sales: ctx.sales,
      expenses: ctx.expenses,
      products: ctx.products,
      orders: ctx.orders,
      movements: ctx.movements,
      clients: ctx.clients,
      today: effectiveDateKey,
      generatedAtStamp: nowTimestamp(),
      settings: ctx.settings,
      isCloudMode: ctx.isCloudMode,
      isOnline: ctx.isOnline,
      dataLoading: ctx.dataLoading,
      includePdf: ctx.settings.includePdf !== false,
    });

    setDigestReadyBanner({
      prepared,
      triggeredTime: ctx.settings.time,
      statusDetail: prepared.pdfOk
        ? `Bilan actualisé à partir des dernières données (${prepared.dayBilan.salesCount} vente(s)). Touchez « Partager PDF sur WhatsApp » puis confirmez l’envoi dans WhatsApp.`
        : `Bilan calculé (${prepared.dayBilan.salesCount} vente(s)). ${prepared.pdfError || 'Touchez « Ouvrir WhatsApp » pour envoyer le message texte.'}`,
      errorDetail:
        ctx.settings.includePdf !== false && !prepared.pdfOk
          ? prepared.pdfError || 'Échec de préparation du PDF.'
          : undefined,
    });
  }, []);

  // Écoute des clics sur notification locale Android (Capacitor)
  useEffect(() => {
    return listenDigestNotificationTaps((payload) => {
      void openPreparedDigestFromNotification(payload.dateKey);
    });
  }, [openPreparedDigestFromNotification]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; sentAt?: number; dateKey?: string } | null;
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
      } else if (data.type === 'BOUTIKA_DIGEST_OPENED_FROM_NOTIFICATION') {
        void openPreparedDigestFromNotification(data.dateKey);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [openPreparedDigestFromNotification]);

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

  const handleRequestNotificationPermission = useCallback(async () => {
    const result = await requestDigestNotificationPermission();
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
  }, [activeSubscription, trialStatus, currentToday, reminderPrefs, activeBoutique.name, currentPlan.name]);

  // Sauvegarde locale différée (500 ms) isolée par boutique dans IndexedDB + repli compact
  useEffect(() => {
    if (!localDbReady || hydratingShopRef.current) return;
    if (isCloudMerchantActive) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        let idbOk = true;
        if (boutique.id !== 'BTK-VIERGE') {
          try {
            await saveIsolatedShop({
              boutiqueId: boutique.id,
              accountId: localAccount?.accountId ?? boutique.ownerAccountId ?? null,
              accountMode: 'local',
              boutique: {
                ...boutique,
                ownerAccountId: localAccount?.accountId ?? boutique.ownerAccountId,
                accountMode: 'local',
              },
              subscription,
              subscriptionPayments,
              ownerProfile,
              products,
              movements,
              sales,
              orders,
              clients,
              expenses,
              memories,
              conversations,
              usageLogs,
              digestSettings,
              digestLogs: digestLogs.slice(0, 10),
              unsupportedQuestions: unsupportedQuestions.slice(0, 30),
              shopLock,
              lastBackupAt,
              updatedAt: new Date().toISOString(),
            });
          } catch {
            idbOk = false;
          }
        }

        const localStorageOk = safeSave(LOCAL_SHOP_STORAGE_KEY, {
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
        } satisfies PersistedLocalState);

        setStorageWarning(!idbOk && !localStorageOk);
      })();
    }, 500);

    return () => window.clearTimeout(timer);
  }, [
    localDbReady,
    isCloudMerchantActive,
    localAccount?.accountId,
    sales,
    expenses,
    products,
    movements,
    orders,
    clients,
    memories,
    conversations,
    usageLogs,
    digestSettings,
    digestLogs,
    ownerProfile,
    boutique,
    subscription,
    subscriptionPayments,
    unsupportedQuestions,
    shopLock,
    lastBackupAt,
  ]);

  useEffect(() => {
    apkSyncPayloadRef.current = {
      boutique: activeBoutique,
      subscription: activeSubscription,
    };
  }, [activeBoutique, activeSubscription]);

  // Aucun compte local ancien/restauré ne peut ouvrir la boutique sans enrôlement central préalable.
  // Une installation déjà autorisée conserve son fonctionnement hors ligne grâce à son jeton local.
  useEffect(() => {
    if (!localDbReady || surface !== 'merchant' || isCloudMerchantActive) return;
    const boutiqueId = activeBoutique.id;
    if (!boutiqueId || boutiqueId === 'BTK-VIERGE') return;
    if (!hasStoredApkDeviceToken(boutiqueId)) {
      setApkEnforcement({
        status: 'en_attente',
        reason: isOnline
          ? 'Cette installation doit être enregistrée auprès du serveur central avant son utilisation.'
          : 'Connexion Internet obligatoire pour enregistrer cette installation auprès de la console administrateur.',
      });
    }
  }, [localDbReady, surface, isCloudMerchantActive, activeBoutique.id, isOnline]);

  // Synchronisation automatique des boutiques APK locales vers le registre serveur central
  // (visibilité temps réel dans la Console Admin, validation d'abonnement, suspension/révocation non destructive).
  useEffect(() => {
    if (!localDbReady || isCloudMerchantActive || surface !== 'merchant') {
      return;
    }
    const boutiqueId = activeBoutique.id;
    if (!boutiqueId || boutiqueId === 'BTK-VIERGE') {
      setApkEnforcement(null);
      return;
    }
    if (!isOnline) {
      return;
    }

    let cancelled = false;
    const runSync = async (isManualRetry: boolean) => {
      if (isManualRetry) setApkSyncChecking(true);
      try {
        const snapshot = apkSyncPayloadRef.current;
        const shouldClearPhoto = clearOwnerPhotoPendingRef.current;
        const result = await syncLocalShopWithServer({
          boutique: snapshot.boutique,
          subscription: snapshot.subscription,
          ownerPhotoDataUrl: activeOwnerProfile.photoDataUrl || undefined,
          clearOwnerPhoto: shouldClearPhoto,
        });
        if (cancelled || !result.ok) return;
        if (shouldClearPhoto) {
          clearOwnerPhotoPendingRef.current = false;
        }

        const { sync } = result;
        if (sync.remoteConfig) {
          setGlobalRemoteConfig(sync.remoteConfig);
          setBoutiqueRemoteOverride(sync.boutiqueOverride ?? null);
          if (
            sync.remoteConfig.announcementActive &&
            lastApkRemoteConfigVersionRef.current !== sync.remoteConfig.configVersion
          ) {
            setRemoteAnnouncementBanner({
              title: sync.remoteConfig.announcementTitle || 'Information de BOUTIKA-Pro',
              message: sync.remoteConfig.announcementMessage || sync.remoteConfig.welcomeMessage,
              severity: sync.remoteConfig.announcementSeverity || 'info',
            });
          }
          lastApkRemoteConfigVersionRef.current = sync.remoteConfig.configVersion;
        }
        if (sync.deviceRevoked) {
          setApkEnforcement({
            status: 'device_revoked',
            reason: sync.revokedReason || 'Appareil révoqué par l’administration.',
          });
        } else if (sync.subscription.status === 'Expiré') {
          setApkEnforcement({
            status: 'abonnement_expire',
            reason: sync.statusReason || 'Votre abonnement est expiré. Contactez l’administration pour le renouveler.',
          });
        } else if (sync.status === 'suspendu' || sync.status === 'bloque') {
          setApkEnforcement({
            status: sync.status,
            reason: sync.statusReason || 'Boutique suspendue par l’administration.',
          });
        } else if (
          sync.status === 'en_attente' ||
          !sync.subscription.authoritative ||
          sync.subscription.status !== 'Actif'
        ) {
          setApkEnforcement({
            status: 'en_attente',
            reason: sync.statusReason || 'Votre inscription doit être approuvée par l’administrateur avant l’activation de la boutique.',
          });
        } else {
          setApkEnforcement(null);
        }

        if (sync.subscription.authoritative) {
          setSubscription((prev) => {
            const nextPlanId = plans.some((p) => p.id === sync.subscription.planId)
              ? (sync.subscription.planId as PlanId)
              : prev.planId;
            const nextStatus = sync.subscription.status;
            const nextStart = sync.subscription.startDate || prev.startDate;
            const nextExpiration = sync.subscription.expirationDate || prev.expirationDate;
            if (
              prev.planId === nextPlanId &&
              prev.status === nextStatus &&
              prev.startDate === nextStart &&
              prev.expirationDate === nextExpiration
            ) {
              return prev;
            }
            return {
              ...prev,
              planId: nextPlanId,
              status: nextStatus,
              startDate: nextStart,
              expirationDate: nextExpiration,
            };
          });
        }

        for (const cmd of sync.commands) {
          if (ackedApkCommandIdsRef.current.has(cmd.commandId)) continue;
          if (cmd.type === 'announcement' && cmd.message.trim()) {
            setRemoteAnnouncementBanner({
              title: 'Message de l’administration',
              message: cmd.message,
              severity: 'info',
            });
          }
          // refresh_config utilise la configuration Firestore jointe à cette réponse de synchronisation.
          // Les commandes de suspension/révocation/abonnement sont déjà appliquées ci-dessus via l'état serveur.
          ackedApkCommandIdsRef.current.add(cmd.commandId);
          void ackApkCommand({ boutiqueId: sync.boutiqueId, commandId: cmd.commandId }).then(
            (ok) => {
              if (!ok) {
                ackedApkCommandIdsRef.current.delete(cmd.commandId);
              }
            },
          );
        }
      } finally {
        if (isManualRetry && !cancelled) {
          setApkSyncChecking(false);
        }
      }
    };

    void runSync(apkSyncRetryNonce > 0);
    const intervalId = window.setInterval(() => {
      void runSync(false);
    }, 5 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    localDbReady,
    isCloudMerchantActive,
    surface,
    activeBoutique.id,
    activeBoutique.name,
    activeBoutique.phone,
    activeOwnerProfile.photoDataUrl,
    isOnline,
    plans,
    apkSyncRetryNonce,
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

  // Synchronisation automatique des notifications locales Android avec l'heure & boutique actives
  useEffect(() => {
    let cancelled = false;
    void syncNativeDigestSchedule({
      boutiqueId: activeBoutique.id,
      boutiqueName: activeBoutique.name,
      settings: activeDigestSettings,
      requestPermissionIfNeeded: false,
    }).then((outcome) => {
      if (cancelled) return;
      setDigestScheduleOutcome(outcome);
      setNotificationPermission(outcome.permission);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeBoutique.id,
    activeBoutique.name,
    activeDigestSettings.enabled,
    activeDigestSettings.time,
    activeDigestSettings.recipientPhone,
    notificationPermission,
  ]);

  const handleSyncDigestSchedule = useCallback(
    async (nextSettings?: DailyDigestSettings): Promise<SyncScheduleOutcome> => {
      const effectiveSettings = nextSettings ?? activeDigestSettings;
      const outcome = await syncNativeDigestSchedule({
        boutiqueId: activeBoutique.id,
        boutiqueName: activeBoutique.name,
        settings: effectiveSettings,
        requestPermissionIfNeeded: effectiveSettings.enabled,
      });
      setDigestScheduleOutcome(outcome);
      setNotificationPermission(outcome.permission);
      if (outcome.scheduled && outcome.mode === 'android_native') {
        handleRecordDigestAction({
          dateKey: currentToday,
          recipientPhone: effectiveSettings.recipientPhone,
          periodsLabel: `Rappel ${effectiveSettings.time}`,
          message: outcome.detail,
          status: 'Notification programmée (Android)',
        });
      }
      return outcome;
    },
    [
      activeBoutique.id,
      activeBoutique.name,
      activeDigestSettings,
      currentToday,
      handleRecordDigestAction,
    ],
  );

  const handleTestDigestNotification = useCallback(async (): Promise<{
    ok: boolean;
    permission: NormalizedPermissionState;
    message: string;
  }> => {
    const res = await sendTestDigestNotification({
      boutiqueId: activeBoutique.id,
      boutiqueName: activeBoutique.name,
      time: activeDigestSettings.time,
      recipientPhone: activeDigestSettings.recipientPhone,
    });
    setNotificationPermission(res.permission);
    if (res.ok) {
      handleRecordDigestAction({
        dateKey: currentToday,
        recipientPhone: activeDigestSettings.recipientPhone,
        periodsLabel: `Test ${activeDigestSettings.time}`,
        message: 'Notification de test du bilan quotidien',
        status: 'Notification test envoyée',
      });
    }
    return res;
  }, [
    activeBoutique.id,
    activeBoutique.name,
    activeDigestSettings.time,
    activeDigestSettings.recipientPhone,
    currentToday,
    handleRecordDigestAction,
  ]);

  const handleDigestDue = useCallback(
    (dueDateKey: DateKey) => {
      const ctx = liveDigestCtxRef.current;
      const slotKey = digestSlotKey(dueDateKey, ctx.settings.time);
      const boutiqueSlotKey = `${ctx.boutique.id}::${slotKey}`;
      if (lastTriggeredDigestSlotRef.current === boutiqueSlotKey) {
        return;
      }
      if (
        ctx.settings.lastTriggeredBoutiqueId === ctx.boutique.id &&
        ctx.settings.lastTriggeredDate === dueDateKey &&
        ctx.settings.lastTriggeredSlot === slotKey
      ) {
        return;
      }
      lastTriggeredDigestSlotRef.current = boutiqueSlotKey;

      setDigestSettings((prev) => ({
        ...prev,
        recipientPhone: prev.recipientPhone || ctx.settings.recipientPhone,
        lastTriggeredDate: dueDateKey,
        lastTriggeredSlot: slotKey,
        lastTriggeredBoutiqueId: ctx.boutique.id,
      }));

      void (async () => {
        const includePdf = ctx.settings.includePdf !== false;
        const prepared = await prepareLiveDailyDigestBundle({
          boutique: ctx.boutique,
          ownerName: ctx.ownerName,
          sales: ctx.sales,
          expenses: ctx.expenses,
          products: ctx.products,
          orders: ctx.orders,
          movements: ctx.movements,
          clients: ctx.clients,
          today: dueDateKey,
          generatedAtStamp: nowTimestamp(),
          settings: ctx.settings,
          isCloudMode: ctx.isCloudMode,
          isOnline: ctx.isOnline,
          dataLoading: ctx.dataLoading,
          includePdf,
        });

        if (includePdf && !prepared.pdfOk) {
          const reason =
            prepared.pdfError || 'Impossible de générer ou enregistrer le PDF quotidien.';
          await notifyDailyPdfFailed({
            boutiqueId: ctx.boutique.id,
            boutiqueName: ctx.boutique.name,
            dateKey: dueDateKey,
            time: ctx.settings.time,
            errorReason: reason,
          });
          handleRecordDigestAction({
            dateKey: dueDateKey,
            recipientPhone: ctx.settings.recipientPhone,
            periodsLabel: prepared.periodsLabel,
            message: prepared.fullMessage,
            status: 'Échec génération PDF',
          });
          setDigestReadyBanner({
            prepared,
            triggeredTime: ctx.settings.time,
            statusDetail: reason,
            errorDetail: reason,
          });
          return;
        }

        await notifyDailyPdfReady({
          boutiqueId: ctx.boutique.id,
          boutiqueName: ctx.boutique.name,
          dateKey: dueDateKey,
          time: ctx.settings.time,
          fileName: prepared.pdfFileName,
          nativeUri: prepared.pdfNativeUri,
          whatsappUrl: prepared.whatsappUrl,
          summaryPreview: prepared.shortWhatsAppText,
          recipientPhone: ctx.settings.recipientPhone,
        });

        handleRecordDigestAction({
          dateKey: dueDateKey,
          recipientPhone: ctx.settings.recipientPhone,
          periodsLabel: prepared.periodsLabel,
          message: prepared.fullMessage,
          status: includePdf
            ? 'PDF généré — prêt à partager'
            : 'Notification envoyée (en attente WhatsApp)',
        });

        setDigestReadyBanner({
          prepared,
          triggeredTime: ctx.settings.time,
          statusDetail: includePdf
            ? `PDF généré (${prepared.pdfFileName}) à partir de vos données actuelles. Touchez « Partager PDF sur WhatsApp » pour choisir le destinataire et confirmer l’envoi.`
            : 'Bilan prêt à être ouvert dans WhatsApp. Confirmez vous-même l’envoi.',
        });
      })();
    },
    [handleRecordDigestAction],
  );

  // Synchronisation de la programmation WhatsApp avec le Service Worker (Web / PWA)
  useEffect(() => {
    const scopedSales = activeSales.filter((s) => s.boutiqueId === activeBoutique.id);
    const scopedExpenses = activeExpenses.filter((e) => e.boutiqueId === activeBoutique.id);
    const scopedProducts = activeProducts.filter((p) => p.boutiqueId === activeBoutique.id);
    const periods = digestPeriods(currentToday, activeDigestSettings);
    const reports = periods.map((p) =>
      computeBilan(p, {
        sales: scopedSales,
        expenses: scopedExpenses,
        products: scopedProducts,
      }),
    );
    const msg = formatBilanMessage(reports, {
      boutiqueName: activeBoutique.name,
      isLocalMode: !isCloudMerchantActive,
    });
    const waUrl = normalizeBfPhone(activeDigestSettings.recipientPhone)
      ? buildWhatsAppLink(activeDigestSettings.recipientPhone, msg)
      : null;

    void syncDailyDigestWithServiceWorker({
      enabled: activeDigestSettings.enabled,
      time: activeDigestSettings.time,
      recipientPhone: activeDigestSettings.recipientPhone,
      boutiqueName: activeBoutique.name,
      whatsappUrl: waUrl,
      summaryText: msg,
      lastTriggeredDate: activeDigestSettings.lastTriggeredDate,
    });
  }, [
    activeDigestSettings,
    activeBoutique.id,
    activeBoutique.name,
    activeSales,
    activeExpenses,
    activeProducts,
    currentToday,
    isCloudMerchantActive,
  ]);

  useDailyDigestScheduler({
    boutiqueId: activeBoutique.id,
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

  const handleUpdateProfilePhoto = useCallback(
    (photoDataUrl: string | null) => {
      saveStoredProfilePhoto(activeBoutique.id, photoDataUrl);
      clearOwnerPhotoPendingRef.current = !photoDataUrl;
      setOwnerProfile((prev) => ({
        ...prev,
        photoDataUrl: photoDataUrl || undefined,
        updatedAt: todayDate(),
      }));
      setApkSyncRetryNonce((n) => n + 1);
    },
    [activeBoutique.id],
  );

  const handleResetLocalShop = () => {
    safeRemove(LOCAL_SHOP_STORAGE_KEY);
    safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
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
      safeRemove(LOCAL_SHOP_STORAGE_KEY);
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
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

  const handleCreateLocalPhoneAccount = useCallback(
    async (params: {
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
      pinConfirm: string;
      ownerName: string;
      boutiqueName: string;
      city: string;
      address?: string;
      openingHours?: string;
      category?: string;
      acceptedPayments?: PaymentMethodBF[];
      currency?: string;
      logoPreset: BoutiqueProfile['logoPreset'];
      planId: PlanId;
      fallbackFromCloud?: boolean;
    }): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { ok: false, error: 'Une connexion Internet est obligatoire pour inscrire une nouvelle boutique. Aucune inscription locale hors ligne ne sera créée.' };
      }

      const selectedPlan = plans.find((p) => p.id === params.planId) || plans[0];
      const randomBytes = new Uint8Array(4);
      const randomSuffix =
        typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
          ? Array.from(crypto.getRandomValues(randomBytes), (v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()
          : Math.random().toString(36).slice(2, 10).toUpperCase();
      const boutiqueId = `BTK-LOC-${Date.now().toString(36).toUpperCase()}${randomSuffix}`;
      const nowIso = new Date().toISOString();
      const enrollmentBoutique: BoutiqueProfile = {
        id: boutiqueId,
        subdomainSlug: params.boutiqueName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'ma-boutique',
        name: params.boutiqueName.trim(),
        logoPreset: params.logoPreset,
        ownerName: params.ownerName.trim(),
        phone: `${params.countryDialCode}${params.phoneRaw}`,
        city: params.city.trim(),
        address: params.address?.trim() || params.city.trim(),
        openingHours: params.openingHours?.trim() || '08h00 - 20h00',
        category: params.category?.trim() || 'Commerce général',
        acceptedPayments: params.acceptedPayments || ['Espèces', 'Orange Money', 'Moov Money', 'Crédit client'],
        currency: params.currency || 'F CFA',
        accountMode: 'local',
        createdAt: nowIso,
      };
      const enrollmentResult = await syncLocalShopWithServer({
        boutique: enrollmentBoutique,
        subscription: {
          planId: params.planId,
          status: 'En attente de paiement',
          startDate: nowIso,
          expirationDate: nowIso,
          autoRenew: false,
        },
      });
      if (!enrollmentResult.ok) {
        return {
          ok: false,
          error: `Inscription centrale impossible : ${enrollmentResult.error} Aucune boutique n’a été créée sur cet appareil.`,
        };
      }

      const res = await createLocalPhoneAccount({
        ...params,
        boutiqueId,
        plan: selectedPlan,
      });
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      if (firebaseUser) {
        setMerchantCloud(emptyMerchantCloudState());
        setFirebaseUser(null);
        await signOutCloud().catch(() => {});
      }
      safeRemove(LOCAL_SHOP_STORAGE_KEY);
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
      applyIsolatedShopToReactState(res.shop, res.account);
      setApkEnforcement({
        status: 'en_attente',
        reason: 'Votre boutique est bien enregistrée. L’administrateur doit approuver votre demande avant l’ouverture des fonctions de gestion.',
      });
      initPendingPostSignupGoal(res.shop.boutiqueId);
      await refreshLocalAccountsSummary();
      setCloudFallbackNotice(params.fallbackFromCloud ? CLOUD_FALLBACK_TO_LOCAL_MSG : null);
      enterMerchantSurface('local', true);
      setMerchantSection('dashboard');
      return { ok: true };
    },
    [
      plans,
      firebaseUser,
      applyIsolatedShopToReactState,
      syncLocalShopWithServer,
      refreshLocalAccountsSummary,
      enterMerchantSurface,
    ],
  );

  const handleLoginLocalPhoneAccount = useCallback(
    async (params: {
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
    }): Promise<{ ok: true } | { ok: false; error: string }> => {
      const res = await loginLocalPhoneAccount(params);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      if (firebaseUser) {
        setMerchantCloud(emptyMerchantCloudState());
        setFirebaseUser(null);
        await signOutCloud().catch(() => {});
      }
      safeRemove(LOCAL_SHOP_STORAGE_KEY);
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
      applyIsolatedShopToReactState(res.shop, res.account);
      await refreshLocalAccountsSummary();
      setCloudFallbackNotice(null);
      enterMerchantSurface('local', true);
      setMerchantSection('dashboard');
      return { ok: true };
    },
    [firebaseUser, applyIsolatedShopToReactState, refreshLocalAccountsSummary, enterMerchantSurface],
  );

  const handleLocalSignOut = useCallback(async (): Promise<void> => {
    if (!isCloudMerchantActive && boutique.id !== 'BTK-VIERGE') {
      try {
        await saveIsolatedShop({
          boutiqueId: boutique.id,
          accountId: localAccount?.accountId ?? boutique.ownerAccountId ?? null,
          accountMode: 'local',
          boutique: {
            ...boutique,
            ownerAccountId: localAccount?.accountId ?? boutique.ownerAccountId,
            accountMode: 'local',
          },
          subscription,
          subscriptionPayments,
          ownerProfile,
          products,
          movements,
          sales,
          orders,
          clients,
          expenses,
          memories,
          conversations,
          usageLogs,
          digestSettings,
          digestLogs: digestLogs.slice(0, 10),
          unsupportedQuestions: unsupportedQuestions.slice(0, 30),
          shopLock,
          lastBackupAt,
          updatedAt: new Date().toISOString(),
        });
      } catch {
        // Ne pas bloquer la fermeture de session si une écriture finale échoue
      }
    }

    await signOutLocalAccountSession();
    safeRemove(LOCAL_SHOP_STORAGE_KEY);
    safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
    safeSave(ENTRY_PREF_KEY, {
      surface: 'public',
      mode: 'local',
      hasOnboardedLocal: false,
    });

    hydratingShopRef.current = true;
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
    setUnsupportedQuestions([]);
    setShopLock(createDefaultShopLockConfig());
    setLastBackupAt(null);
    setLocalAccount(null);
    setSessions([]);
    setDigestReadyBanner(null);
    window.setTimeout(() => {
      hydratingShopRef.current = false;
    }, 0);

    setAuthMode('login');
    setSurface('auth');
  }, [
    isCloudMerchantActive,
    boutique,
    localAccount,
    subscription,
    subscriptionPayments,
    ownerProfile,
    products,
    movements,
    sales,
    orders,
    clients,
    expenses,
    memories,
    conversations,
    usageLogs,
    digestSettings,
    digestLogs,
    unsupportedQuestions,
    shopLock,
    lastBackupAt,
  ]);

  const handleRestoreLocalAccountFromBackup = useCallback(
    async (params: {
      bundle: FullEncryptedShopBundle;
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
      pinConfirm: string;
    }): Promise<{ ok: true } | { ok: false; error: string }> => {
      const shopRecord = bundleToIsolatedShopRecord({ bundle: params.bundle });
      const res = await registerOrAttachLocalAccountForRestoredShop({
        shop: shopRecord,
        phoneRaw: params.phoneRaw,
        countryDialCode: params.countryDialCode,
        pin: params.pin,
        pinConfirm: params.pinConfirm,
      });
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      safeRemove(LOCAL_SHOP_STORAGE_KEY);
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
      applyIsolatedShopToReactState(res.shop, res.account);
      await refreshLocalAccountsSummary();
      enterMerchantSurface('local', true);
      return { ok: true };
    },
    [applyIsolatedShopToReactState, refreshLocalAccountsSummary, enterMerchantSurface],
  );

  const handleMigrateLegacyBoutique = useCallback(
    async (params: {
      boutiqueId: string;
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
      pinConfirm: string;
      expectedOwnerName: string;
      expectedCity: string;
      explicitConfirmation: boolean;
    }): Promise<{ ok: true } | { ok: false; error: string }> => {
      const res = await migrateLegacyBoutiqueToLocalPhone(params);
      if (!res.ok) {
        return { ok: false, error: res.error };
      }
      if (firebaseUser) {
        setMerchantCloud(emptyMerchantCloudState());
        setFirebaseUser(null);
        await signOutCloud().catch(() => {});
      }
      safeRemove(LOCAL_SHOP_STORAGE_KEY);
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
      applyIsolatedShopToReactState(res.shop, res.account);
      await refreshLocalAccountsSummary();
      enterMerchantSurface('local', true);
      return { ok: true };
    },
    [firebaseUser, applyIsolatedShopToReactState, refreshLocalAccountsSummary, enterMerchantSurface],
  );

  // Verrouillage automatique configurable après inactivité (ne supprime aucune donnée)
  useEffect(() => {
    const minutes = shopLock.autoLockMinutes ?? 0;
    if (
      surface !== 'merchant' ||
      !shopLock.enabled ||
      shopLock.locked ||
      !shopLock.pinHash ||
      minutes <= 0
    ) {
      return;
    }
    const timeoutMs = minutes * 60 * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setShopLock((prev) =>
          prev.enabled && prev.pinHash && !prev.locked ? { ...prev, locked: true } : prev,
        );
      }, timeoutMs);
    };
    resetTimer();
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, resetTimer, { passive: true }));
    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, [surface, shopLock.enabled, shopLock.locked, shopLock.pinHash, shopLock.autoLockMinutes]);

  const handleDirectShopReceived = useCallback<
    DirectTransferPanelProps['onDirectShopReceived']
  >(
    async ({ shop, localAccessCredentials }) => {
      if (isCloudMerchantActive) {
        // Passer d'abord l'entrée en local pour éviter qu'un retour onAuthStateChanged(null) renvoie vers l'écran d'authentification
        enterMerchantSurface('local', true);
        setMerchantCloud(emptyMerchantCloudState());
        await signOutCloud().catch(() => {});
      }

      if (localAccessCredentials) {
        const attached = await registerOrAttachLocalAccountForRestoredShop({
          shop,
          phoneRaw: localAccessCredentials.phoneRaw,
          countryDialCode: localAccessCredentials.countryDialCode,
          pin: localAccessCredentials.pin,
          pinConfirm: localAccessCredentials.pinConfirm,
        });
        if (!attached.ok) {
          return { ok: false, error: attached.error };
        }
        safeRemove(LOCAL_SHOP_STORAGE_KEY);
        safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
        applyIsolatedShopToReactState(attached.shop, attached.account);
        await refreshLocalAccountsSummary();
        enterMerchantSurface('local', true);
        setMerchantSection('dashboard');
        return { ok: true };
      }

      const matchingLocalAccount =
        localAccount && localAccount.boutiqueId === shop.boutiqueId ? localAccount : null;
      const shopToSave: PersistedIsolatedShop = matchingLocalAccount
        ? {
            ...shop,
            accountId: matchingLocalAccount.accountId,
            boutique: {
              ...shop.boutique,
              ownerAccountId: matchingLocalAccount.accountId,
            },
          }
        : {
            ...shop,
            accountId: null,
            boutique: {
              ...shop.boutique,
              ownerAccountId: undefined,
            },
          };

      await saveIsolatedShop(shopToSave);
      if (!matchingLocalAccount) {
        await signOutLocalAccountSession();
        safeSave(LOCAL_SHOP_STORAGE_KEY, {
          sales: shopToSave.sales,
          expenses: shopToSave.expenses,
          products: shopToSave.products,
          movements: shopToSave.movements,
          orders: shopToSave.orders,
          clients: shopToSave.clients,
          memories: shopToSave.memories,
          digestSettings: shopToSave.digestSettings,
          digestLogs: shopToSave.digestLogs.slice(0, 10),
          ownerProfile: shopToSave.ownerProfile,
          boutique: shopToSave.boutique,
          subscription: shopToSave.subscription,
          subscriptionPayments: shopToSave.subscriptionPayments,
          unsupportedQuestions: shopToSave.unsupportedQuestions.slice(0, 30),
        } satisfies PersistedLocalState);
      } else {
        safeRemove(LOCAL_SHOP_STORAGE_KEY);
      }
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
      applyIsolatedShopToReactState(shopToSave, matchingLocalAccount);
      await refreshLocalAccountsSummary();
      enterMerchantSurface('local', true);
      setMerchantSection('dashboard');
      return { ok: true };
    },
    [
      isCloudMerchantActive,
      localAccount,
      applyIsolatedShopToReactState,
      refreshLocalAccountsSummary,
      enterMerchantSurface,
    ],
  );

  const handleMarkBackupExported = useCallback(
    (exportedAtIso: string) => {
      setLastBackupAt(exportedAtIso);
      if (activeBoutique.id && activeBoutique.id !== 'BTK-VIERGE') {
        void updateShopBackupTimestamp(activeBoutique.id, exportedAtIso);
      }
    },
    [activeBoutique.id],
  );

  const handleRestoreEncryptedBundle = useCallback(
    async (
      bundle: FullEncryptedShopBundle,
      mode: RestoreBackupMode,
    ): Promise<{ ok: boolean; text: string }> => {
      if (isCloudMerchantActive) {
        return {
          ok: false,
          text: 'Vous êtes actuellement sur une boutique Cloud Google. Déconnectez-vous du Cloud ou utilisez un compte local sur l’écran de connexion pour importer cette sauvegarde en local.',
        };
      }

      if (mode === 'replace_current') {
        const targetId =
          activeBoutique.id && activeBoutique.id !== 'BTK-VIERGE'
            ? activeBoutique.id
            : bundle.boutique.id;
        const restoredShop = bundleToIsolatedShopRecord({
          bundle,
          targetBoutiqueId: targetId,
          targetAccountId: localAccount?.accountId ?? null,
          shopLock,
        });
        await saveIsolatedShop(restoredShop);
        applyIsolatedShopToReactState(restoredShop, localAccount);
        return {
          ok: true,
          text: `Sauvegarde chiffrée restaurée sur la boutique « ${restoredShop.boutique.name} » (${restoredShop.products.length} produit(s), ${restoredShop.sales.length} vente(s)).`,
        };
      }

      const targetId =
        bundle.boutique.id === activeBoutique.id
          ? `${bundle.boutique.id}-IMP-${Date.now().toString(36).toUpperCase().slice(-4)}`
          : bundle.boutique.id;
      const importedShop = bundleToIsolatedShopRecord({
        bundle,
        targetBoutiqueId: targetId,
        targetAccountId: null,
      });
      await saveIsolatedShop(importedShop);
      await signOutLocalAccountSession();
      applyIsolatedShopToReactState(importedShop, null);
      enterMerchantSurface('local', true);
      return {
        ok: true,
        text: `Nouvelle boutique isolée « ${importedShop.boutique.name} » importée (${importedShop.products.length} produit(s), ${importedShop.sales.length} vente(s)). Vos autres boutiques restent intactes sur cet appareil.`,
      };
    },
    [
      isCloudMerchantActive,
      activeBoutique.id,
      localAccount,
      shopLock,
      applyIsolatedShopToReactState,
      enterMerchantSurface,
    ],
  );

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

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      resetPendingGoogleRedirect();
      googleSignInInFlightRef.current = null;
      setCloudAuthBusy(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  // Réservé exclusivement à la Console Admin (/admin — propriétaire plateforme).
  const handleAdminOwnerSignIn = useCallback(
    (emailHint?: string): Promise<boolean> => {
      if (googleSignInInFlightRef.current) {
        return googleSignInInFlightRef.current;
      }
      setCloudAuthBusy(true);
      setCloudAuthError(null);
      const signInPromise = signInAdminOwnerWithGoogle(emailHint);
      const task = (async (): Promise<boolean> => {
        try {
          const signedUser = await signInPromise;
          if (!signedUser.emailVerified) {
            const unverifiedErr = Object.assign(new Error('Google account email not verified'), {
              code: 'auth/unverified-email',
            });
            recordAuthDiagnosticEvent({
              flow: 'popup',
              step: 'admin-verify-email',
              error: unverifiedErr,
            });
            setCloudAuthError(formatAuthErrorFr(unverifiedErr));
            await signOutCloud().catch(() => {});
            return false;
          }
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
    },
    [],
  );

  const handleMerchantGoogleSignIn = useCallback(async (): Promise<boolean> => {
    if (googleSignInInFlightRef.current) return googleSignInInFlightRef.current;
    setCloudAuthBusy(true);
    setCloudAuthError(null);
    const task = (async (): Promise<boolean> => {
      try {
        const signedUser = await signInWithGoogleCloud();
        if (!signedUser.emailVerified) {
          throw Object.assign(new Error('Google account email not verified'), { code: 'auth/unverified-email' });
        }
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
      if (adminSession?.token) {
        await logoutAdminSession(adminSession.token);
        setAdminSession(null);
      }
      await signOutCloud();
      if (surface !== 'admin' && surface !== 'auth' && surface !== 'onboarding') {
        safeSave(ENTRY_PREF_KEY, {
          surface: 'public',
          mode: 'local',
          hasOnboardedLocal: false,
        });
        setSurface('public');
      }
    } catch (err) {
      setCloudAuthError(formatAuthErrorFr(err));
    } finally {
      setCloudAuthBusy(false);
    }
  }, [adminSession, surface]);

  const handleLockAdminConsole = useCallback(async (): Promise<void> => {
    if (adminSession?.token) {
      await logoutAdminSession(adminSession.token);
    }
    setAdminGateNotice('Console Admin verrouillée manuellement.');
    setAdminSession(null);
  }, [adminSession]);

  const handleAdminSessionInvalidated = useCallback((reason?: string) => {
    setAdminSession(null);
    setAdminGateNotice(
      reason ||
        'Votre session Admin a expiré ou a été révoquée. Ressaisissez votre Code Maître pour continuer.',
    );
  }, []);

  const handleCompleteOnboarding = async (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
    fallbackCredentials?: {
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
      pinConfirm: string;
    };
  }) => {
    const plan = plans.find((p) => p.id === params.planId) || plans[1];
    const nowMs = Date.now();
    const start = toSubscriptionIsoUtc(nowMs);
    const rawExp = addExactDurationIso(nowMs, plan.durationDays || 30);
    const exp = plan.id === 'decouverte' ? clampTrialExpirationDate(start, rawExp) : rawExp;

    // Toute nouvelle boutique doit être liée à une identité Firebase authentifiée.
    if (!firebaseUser) {
      setCloudAuthError('Connectez-vous avec Google avant de créer votre boutique. La création locale autonome est désactivée.');
      return;
    }

    try {
      const boutiqueId = await createCloudBoutique({
        user: firebaseUser,
        boutiqueInput: {
          name: params.boutique.name,
          logoPreset: params.boutique.logoPreset,
          ownerName: params.boutique.ownerName,
          phone: params.boutique.phone,
          city: params.boutique.city,
          address: params.boutique.address || '',
          openingHours: params.boutique.openingHours || '08h00 - 20h00',
          category: params.boutique.category || 'Commerce général',
          acceptedPayments: params.boutique.acceptedPayments,
          currency: params.boutique.currency || 'F CFA',
        },
        plan,
        provider: params.provider,
        startDate: start,
        expirationDate: exp,
      });
      const cloudBoutique: BoutiqueProfile = {
        ...params.boutique,
        id: boutiqueId,
        accountMode: 'cloud',
        createdAt: params.boutique.createdAt || start,
      };
      const registryResult = await syncLocalShopWithServer({
        boutique: cloudBoutique,
        subscription: {
          planId: plan.id,
          status: 'En attente de paiement',
          startDate: start,
          expirationDate: exp,
          autoRenew: false,
        },
      });
      if (!registryResult.ok) {
        setCloudAuthError('La boutique Cloud est créée mais son appareil n’a pas encore été enregistré dans le registre central : ' + registryResult.error + '. Réessayez avec Internet ; aucune inscription locale de remplacement n’a été créée.');
        return;
      }
      setCloudAuthError(null);
      setCloudFallbackNotice(null);
      setMerchantCloud((current) => ({ ...current, loading: true, error: null }));
      setSurface('merchant');
      setMerchantSection('dashboard');
    } catch (err) {
      setCloudAuthError(formatAuthErrorFr(err));
    }
    return;

    const fallbackToLocalCreation = async () => {
      setCloudAuthError(null);

      const creds = params.fallbackCredentials;
      if (
        creds &&
        validateLocalAccountPin(creds.pin).valid &&
        creds.pin.trim() === creds.pinConfirm.trim()
      ) {
        const enrollment = await enrollLocalBoutiqueOnline(params.boutique, plan.id);
        if (!enrollment.ok) {
          setCloudAuthError(enrollment.error);
          return;
        }

        const res = await createLocalPhoneAccount({
          phoneRaw: creds.phoneRaw || params.boutique.phone,
          countryDialCode: creds.countryDialCode || '+226',
          pin: creds.pin,
          pinConfirm: creds.pinConfirm,
          ownerName: params.boutique.ownerName,
          boutiqueName: params.boutique.name,
          city: params.boutique.city,
          address: params.boutique.address,
          openingHours: params.boutique.openingHours,
          category: params.boutique.category,
          acceptedPayments: params.boutique.acceptedPayments,
          currency: params.boutique.currency,
          logoPreset: params.boutique.logoPreset,
          planId: plan.id,
          boutiqueId: enrollment.boutiqueId,
          plan,
        });
        if (!res.ok) {
          setCloudAuthError(res.error);
          return;
        }

        safeRemove(LOCAL_SHOP_STORAGE_KEY);
        safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
        applyIsolatedShopToReactState(res.shop, res.account);
        setApkEnforcement({
          status: 'en_attente',
          reason: 'Votre boutique est enregistrée. L’administrateur doit approuver l’essai gratuit de 48 heures avant l’ouverture de la gestion.',
        });
        await refreshLocalAccountsSummary();
        clearPendingGoogleAuthDraft();
        setMerchantCloud(emptyMerchantCloudState());
        setFirebaseUser(null);
        await signOutCloud().catch(() => {});
        setCloudFallbackNotice(CLOUD_FALLBACK_TO_LOCAL_MSG);
        enterMerchantSurface('local', true);
        setMerchantSection('dashboard');
        return;
      }

      // Même sans PIN, l'enregistrement central en ligne reste obligatoire.
      const enrollment = await enrollLocalBoutiqueOnline(params.boutique, plan.id);
      if (!enrollment.ok) {
        setCloudAuthError(enrollment.error);
        return;
      }

      const localBoutiqueId = enrollment.boutiqueId;
      const localBoutique = enrollment.boutique;
      const start = enrollment.createdAt;
      const localSub: SubscriptionRecord = {
        planId: plan.id,
        status: 'En attente de paiement',
        startDate: start,
        expirationDate: start,
        autoRenew: false,
      };
      const today = start.slice(0, 10);
      const stamp = `${today} ${start.slice(11, 16)}`;
      const localShop: PersistedIsolatedShop = {
        boutiqueId: localBoutiqueId,
        accountId: null,
        accountMode: 'local',
        boutique: localBoutique,
        subscription: localSub,
        subscriptionPayments: [],
        ownerProfile: {
          fullName: params.boutique.ownerName,
          whatsappPhone: params.boutique.phone,
          secondaryPhone: '',
          email: '',
          notes: 'Boutique enregistrée localement après enrôlement central en ligne.',
          passwordHash: null,
          passwordSalt: null,
          updatedAt: today,
        },
        products: [],
        movements: [],
        sales: [],
        orders: [],
        clients: [],
        expenses: [],
        memories: [],
        conversations: [
          {
            id: `CONV-LOC-${nowMs.toString().slice(-5)}`,
            boutiqueId: localBoutiqueId,
            title: `Assistant · ${localBoutique.name}`,
            createdAt: stamp,
            updatedAt: stamp,
            messages: [
              {
                id: `ai-loc-welcome-${nowMs}`,
                sender: 'assistant',
                timestamp: stamp.slice(11, 16),
                executionMode: 'structured_function',
                sources: [`Boutique locale ${localBoutique.name}`],
                text: `Bonjour ${localBoutique.ownerName}. Votre boutique « ${localBoutique.name} » est enregistrée auprès de la console. L'accès sera ouvert après validation de l'administrateur.`,
              },
            ],
          },
        ],
        usageLogs: [],
        digestSettings: {
          enabled: false,
          time: '19:00',
          recipientPhone: params.boutique.phone,
          appendMonthEnd: true,
          appendYearEnd: true,
          includePdf: true,
          lastTriggeredDate: null,
          lastTriggeredSlot: null,
          lastTriggeredBoutiqueId: null,
        },
        digestLogs: [],
        unsupportedQuestions: [],
        shopLock: createDefaultShopLockConfig(),
        lastBackupAt: null,
        updatedAt: start,
      };

      await saveIsolatedShop(localShop).catch(() => {});
      await setActiveLocalSession({
        activeAccountId: 'LOCAL-DEVICE',
        activeBoutiqueId: localBoutiqueId,
        signedInAt: start,
      }).catch(() => {});
      safeRemove(LOCAL_SHOP_STORAGE_KEY);
      safeRemove(LEGACY_LOCAL_SHOP_STORAGE_KEY);
      applyIsolatedShopToReactState(localShop, null);
      setApkEnforcement({
        status: 'en_attente',
        reason: 'Votre boutique est enregistrée. L’administrateur doit approuver l’essai gratuit de 48 heures avant l’ouverture de la gestion.',
      });
      initPendingPostSignupGoal(localBoutiqueId);
      await refreshLocalAccountsSummary();
      clearPendingGoogleAuthDraft();
      setMerchantCloud(emptyMerchantCloudState());
      setFirebaseUser(null);
      await signOutCloud().catch(() => {});
      setCloudFallbackNotice(CLOUD_FALLBACK_TO_LOCAL_MSG);
      enterMerchantSurface('local', true);
      setMerchantSection('dashboard');
    };

    // Les données de vente restent locales, mais chaque nouvelle boutique doit d'abord
    // être enrôlée en ligne et approuvée par la console administrateur.
    await fallbackToLocalCreation();
  };

  const handleUpdateBoutique = (next: BoutiqueProfile) => {
    if (isCloudMerchantActive) {
      void updateCloudBoutiqueProfile(next, computeBoutiqueMetrics(activeSales, activeProducts));
      void postPlatformEvent({
        boutiqueId: next.id,
        boutiqueName: next.name,
        type: 'settings_changed',
        severity: 'info',
        message: 'Paramètres de la boutique mis à jour',
      });
      return;
    }
    setBoutique(next);
  };

  const handleAddProduct = (p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => {
    if (isCloudMerchantBillingBlocked) {
      setMerchantSection('subscription');
      return;
    }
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
    if (trialStatus.expired || trialStatus.salesLimitReached || isCloudMerchantBillingBlocked) {
      if (isCloudMerchantBillingBlocked) setMerchantSection('subscription');
      return;
    }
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
    if (isCloudMerchantBillingBlocked) {
      setMerchantSection('subscription');
      return;
    }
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
    if (isCloudMerchantBillingBlocked) {
      setMerchantSection('subscription');
      return;
    }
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
              reason: 'Ajout confirmé via Assistant BOUTIKA-GESTION',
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
                reason: 'Ajout confirmé via Assistant BOUTIKA-GESTION',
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
            reason: 'Ajout confirmé via Assistant BOUTIKA-GESTION',
            createdAt: stamp,
          },
          ...prev,
        ]);
      } else {
        handleAddProduct({
          name: action.productName,
          description: 'Ajouté via Assistant BOUTIKA-GESTION',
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
    referenceInput?: string,
  ): Promise<{ ok: boolean; text: string }> => {
    const plan = plans.find((p) => p.id === planId) || plans[2];
    const startDay = todayDate();
    const cleanedRef = (referenceInput || '').trim().slice(0, 80);

    if (isCloudMerchantActive && firebaseUser) {
      try {
        const ref = await renewCloudSubscription({
          ownerUid: firebaseUser.uid,
          boutique: activeBoutique,
          plan,
          provider,
          startDate: startDay,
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

    if (!activeBoutique.id || activeBoutique.id === 'BTK-VIERGE') {
      return {
        ok: false,
        text: 'Créez ou ouvrez d’abord votre boutique avant d’envoyer une demande de paiement.',
      };
    }

    if (!isOnline) {
      return {
        ok: false,
        text: 'Connexion Internet requise pour envoyer votre demande de paiement à l’administrateur.',
      };
    }

    const syncRes = await syncLocalShopWithServer({
      boutique: activeBoutique,
      subscription: activeSubscription,
    });
    if (!syncRes.ok) {
      return {
        ok: false,
        text:
          syncRes.state === 'unconfigured'
            ? 'Serveur central non configuré dans cette version de l’application (VITE_API_BASE_URL manquant).'
            : `Impossible de contacter le serveur pour envoyer la demande : ${syncRes.error}`,
      };
    }

    const requestRef = cleanedRef || `APK-${Date.now().toString(36).toUpperCase()}`;
    const submitRes = await submitApkSubscriptionRequest({
      boutiqueId: activeBoutique.id,
      planId: plan.id,
      provider,
      reference: requestRef,
      amountXof: plan.priceFCFA,
      note: cleanedRef ? `Référence saisie par le commerçant (${provider})` : `Demande ${plan.name}`,
    });

    if (!submitRes.ok) {
      return {
        ok: false,
        text: submitRes.error || 'Échec de l’envoi de la demande de paiement.',
      };
    }

    setSubscription((prev) =>
      prev.status === 'Actif' ? prev : { ...prev, status: 'En attente de paiement' },
    );

    return {
      ok: true,
      text: `Demande de paiement ${requestRef} envoyée (${plan.name}, ${provider}). L’administrateur validera votre abonnement dans la Console Admin (onglet Boutiques APK).`,
    };
  };

  const handleApproveAdminPayment = async (tx: PlatformPaymentRecord): Promise<void> => {
    if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
      throw new Error('Action réservée au propriétaire authentifié avec session Admin active.');
    }
    const matchedPlan =
      (tx.planId ? plans.find((p) => p.id === tx.planId) : undefined) ||
      plans.find((p) => p.name.trim().toLowerCase() === tx.planName.trim().toLowerCase()) ||
      plans.find((p) => p.id === 'standard') ||
      plans[1];
    const nowMs = Date.now();
    const start = todayDate();
    const exp = addExactDurationIso(nowMs, matchedPlan.durationDays || 30);
    await approveCloudAdminPayment({
      tx,
      plans,
      today: start,
      expirationDate: exp,
    });
    void recordAdminAuditLog({
      adminSessionToken: adminSession.token,
      action: 'admin_payment_reviewed',
      targetBoutiqueId: tx.boutiqueId,
      detail: `Paiement ${tx.reference} (${tx.planName}) validé pour ${tx.boutiqueName}.`,
    });
  };

  const handleRejectAdminPayment = async (tx: PlatformPaymentRecord): Promise<void> => {
    if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
      throw new Error('Action réservée au propriétaire authentifié avec session Admin active.');
    }
    await rejectCloudAdminPayment(tx);
    void recordAdminAuditLog({
      adminSessionToken: adminSession.token,
      action: 'admin_payment_reviewed',
      targetBoutiqueId: tx.boutiqueId,
      detail: `Paiement ${tx.reference} refusé pour ${tx.boutiqueName}.`,
    });
  };

  const handleUpdatePlan = (planId: PlanId, patch: Partial<SubscriptionPlan>) => {
    setPlans((prev) => {
      const next = prev.map((p) => (p.id === planId ? { ...p, ...patch } : p));
      safeSave(SYNCED_PLANS_STORAGE_KEY, next);
      return next;
    });
  };

  const handleReplacePlans = (nextPlans: SubscriptionPlan[]) => {
    if (!isValidPlansList(nextPlans)) return;
    setPlans(nextPlans);
    safeSave(SYNCED_PLANS_STORAGE_KEY, nextPlans);
  };

  const handleToggleMerchantStatus = async (merchantId: string, reason?: string) => {
    if (isCloudAdmin && adminSession?.token) {
      const target = adminCloud.merchants.find((m) => m.id === merchantId);
      if (!target) return;
      const nextStatus: 'Actif' | 'Suspendu' = target.status === 'Suspendu' ? 'Actif' : 'Suspendu';
      const cleanReason = (reason ?? '').trim();
      if (cleanReason.length < 5) {
        throw new Error('Un motif administratif d’au moins 5 caractères est obligatoire.');
      }
      const res = await changeShopStatusServer({
        adminSessionToken: adminSession.token,
        boutiqueId: target.boutiqueId,
        boutiqueName: target.boutiqueName,
        nextStatus,
        reason: cleanReason,
        confirmed: true,
      });
      if (!res.ok) {
        if (isAdminSessionInvalidCode(res.code)) {
          handleAdminSessionInvalidated(res.error);
        }
        throw new Error(res.error || 'Échec de la mise à jour serveur du statut.');
      }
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
    if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
      throw new Error(
        'Connectez-vous avec votre session propriétaire vérifiée et déverrouillez la Console Admin.',
      );
    }
    const plansToSave = nextPlans ?? plans;
    const settingsToSave = nextSettings ?? platformSettings;
    if (nextPlans) {
      setPlans(nextPlans);
      safeSave(SYNCED_PLANS_STORAGE_KEY, nextPlans);
    }
    if (nextSettings) {
      setPlatformSettings(nextSettings);
    }
    await saveCloudPlatformConfig(firebaseUser.uid, plansToSave, settingsToSave);
    void recordAdminAuditLog({
      adminSessionToken: adminSession.token,
      action: 'admin_platform_config_updated',
      detail: 'Configuration globale des tarifs / paramètres IA / mise à jour APK enregistrée.',
    });
  };

  const handleSavePaymentSettings = async (draft: {
    orangeMoney: MobileMoneyOperatorConfig;
    moovMoney: MobileMoneyOperatorConfig;
    instructions: string;
    paymentSystemEnabled: boolean;
  }) => {
    if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
      throw new Error(
        'Connectez-vous avec votre session propriétaire vérifiée et déverrouillez la Console Admin.',
      );
    }
    const { saved, publicConfig } = await saveCloudPaymentSettings({
      adminUid: firebaseUser.uid,
      adminEmail: firebaseUser.email,
      orangeMoney: draft.orangeMoney,
      moovMoney: draft.moovMoney,
      instructions: draft.instructions,
      paymentSystemEnabled: draft.paymentSystemEnabled,
      previous: adminPaymentSettings,
    });
    setAdminPaymentSettings(saved);
    setPublicPaymentConfig(publicConfig);
    void recordAdminAuditLog({
      adminSessionToken: adminSession.token,
      action: 'admin_payment_settings_updated',
      detail: `Numéros de réception mis à jour (OM BF: ${saved.orangeMoney.active ? 'actif' : 'inactif'}, Moov BF: ${saved.moovMoney.active ? 'actif' : 'inactif'}, système: ${saved.paymentSystemEnabled ? 'activé' : 'désactivé'}).`,
    });
  };

  const handleInitializeMerchantBillingProfile = async () => {
    if (!isCloudMerchantActive || !firebaseUser) {
      throw new Error('Connexion Internet et compte Cloud requis pour initialiser votre dossier.');
    }
    await ensureMerchantProfileAndTrialRequest({
      ownerUid: firebaseUser.uid,
      boutique: activeBoutique,
      existingProfile: merchantBilling.profile,
    });
  };

  const handleSubmitMerchantPaymentRequest = async (input: {
    plan: SubscriptionPlan;
    provider: MobileMoneyOperatorLabel;
    declaredAmountFCFA: number;
    transactionReference: string;
    declaredPaymentDate: string;
  }): Promise<PaymentRequestRecord> => {
    if (!isCloudMerchantActive || !firebaseUser) {
      throw new Error('Connectez-vous à votre compte en ligne pour soumettre un paiement.');
    }
    if (!merchantBilling.profile) {
      throw new Error('Initialisez d’abord votre dossier commerçant avant d’envoyer une demande.');
    }
    return submitMerchantPaymentRequest({
      ownerUid: firebaseUser.uid,
      merchant: merchantBilling.profile,
      boutique: activeBoutique,
      plan: input.plan,
      provider: input.provider,
      declaredAmountFCFA: input.declaredAmountFCFA,
      transactionReference: input.transactionReference,
      declaredPaymentDate: input.declaredPaymentDate,
      publicPaymentConfig,
    });
  };

  const adminBillingActions = useMemo(
    () => ({
      onConfirmPaymentRequest: async (
        req: PaymentRequestRecord,
        validatedAmountFCFA: number,
        decisionNote?: string,
      ) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        const res = await confirmPaymentRequestAtomically({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          request: req,
          plans,
          validatedAmountFCFA,
          decisionNote,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_payment_confirmed',
          targetBoutiqueId: req.boutiqueId,
          detail: `Paiement ${req.requestId} confirmé (tx: ${res.transactionId}, sub: ${res.subscriptionId}, ${validatedAmountFCFA} FCFA, ${req.provider}).`,
        });
      },
      onMarkPaymentUnderReview: async (req: PaymentRequestRecord, decisionNote?: string) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await markPaymentRequestUnderReview({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          request: req,
          decisionNote,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_payment_requested_check',
          targetBoutiqueId: req.boutiqueId,
          detail: `Demande ${req.requestId} placée en vérification.`,
        });
      },
      onRejectPaymentRequest: async (req: PaymentRequestRecord, reason: string) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await rejectPaymentRequest({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          request: req,
          decisionNote: reason,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_payment_rejected',
          targetBoutiqueId: req.boutiqueId,
          reason,
          detail: `Demande ${req.requestId} refusée.`,
        });
      },
      onCreateManualSmsPayment: async (input: {
        merchant: typeof adminBilling.merchants[number];
        boutiqueId: string;
        boutiqueName: string;
        plan: SubscriptionPlan;
        provider: MobileMoneyOperatorLabel;
        declaredAmountFCFA: number;
        transactionReference: string;
        declaredPaymentDate: string;
        decisionNote?: string;
      }) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        const created = await createAdminManualPaymentRequest({
          adminUid: firebaseUser.uid,
          ...input,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_payment_requested_check',
          targetBoutiqueId: input.boutiqueId,
          detail: `Import SMS manuel ${created.requestId} (${input.provider}, réf. ${created.normalizedReference}).`,
        });
      },
      onApproveTrial48h: async (trial: MerchantTrialRecord, note?: string) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        const res = await approveMerchantTrial48h({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          trial,
          decisionNote: note,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_trial_approved',
          targetBoutiqueId: trial.boutiqueId,
          detail: `Essai 48 h autorisé (${trial.trialId}, expiration: ${res.trialExpiresAt}).`,
        });
      },
      onDecideTrial: async (
        trial: MerchantTrialRecord,
        decision: 'REFUSE' | 'INFO_DEMANDEE',
        note: string,
      ) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await decideMerchantTrial({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          trial,
          decision,
          decisionNote: note,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action:
            decision === 'REFUSE' ? 'admin_trial_rejected' : 'admin_trial_info_requested',
          targetBoutiqueId: trial.boutiqueId,
          reason: note,
          detail: `Décision essai ${trial.trialId} : ${decision}.`,
        });
      },
      onUpdateMerchantPhone: async (
        merchantId: string,
        newPhoneRaw: string,
        reason: string,
      ) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        const updated = await updateMerchantPhoneByAdmin({
          merchantId,
          newPhoneRaw,
          reason,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_merchant_phone_changed',
          reason,
          detail: `Téléphone mis à jour pour ${merchantId} -> ${updated.phoneDisplay}.`,
        });
      },
      onToggleMerchantDuplicateFlag: async (
        merchantId: string,
        flagged: boolean,
        reason: string,
      ) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await toggleMerchantDuplicateFlagByAdmin({
          merchantId,
          flagged,
          reason,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_merchant_duplicate_flagged',
          reason,
          detail: `${merchantId} : doublon=${flagged ? 'oui' : 'non'}.`,
        });
      },
    }),
    [firebaseUser, isCloudAdmin, adminSession?.token, plans],
  );

  const adminRemoteControlActions = useMemo(
    () => ({
      onSaveGlobalConfig: async (
        draft: Omit<
          GlobalRemoteConfig,
          'id' | 'updatedByUid' | 'updatedByEmailMasked' | 'updatedAt' | 'configVersion'
        >,
        previousVersion: number,
      ) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        const nextVersion = await saveGlobalRemoteConfig({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          draft,
          previousVersion,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_remote_config_updated',
          reason: `Mise à jour configuration globale v${nextVersion}`,
          detail: `maintenance=${draft.maintenanceMode ? 'on' : 'off'}, ia=${draft.aiGlobalEnabled ? 'on' : 'off'}, minVer=${draft.minSupportedVersion}.`,
        });
        return nextVersion;
      },
      onSaveBoutiqueOverride: async (params: {
        boutiqueId: string;
        enabled: boolean;
        welcomeMessageOverride?: string;
        announcementActiveOverride?: boolean;
        announcementTitleOverride?: string;
        announcementMessageOverride?: string;
        maintenanceModeOverride?: boolean;
        maintenanceMessageOverride?: string;
        featureFlagsOverride?: Partial<FeatureFlagsConfig>;
        aiEnabledOverride?: boolean;
        notes?: string;
      }) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await saveBoutiqueRemoteOverride({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          ...params,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_boutique_override_updated',
          targetBoutiqueId: params.boutiqueId,
          reason: `Surcharge ${params.enabled ? 'activée' : 'désactivée'} pour ${params.boutiqueId}`,
          detail: params.notes || 'Surcharge isolée enregistrée sans modifier la config globale.',
        });
      },
      onSendCommand: async (params: {
        type: RemoteCommandType;
        targetScope: RemoteCommandScope;
        targetBoutiqueId?: string;
        targetDeviceId?: string;
        payload: RemoteCommandPayload;
        reason: string;
        ttlHours: number;
      }) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        const cmdId = await sendAdminRemoteCommand({
          adminUid: firebaseUser.uid,
          adminEmail: firebaseUser.email,
          ...params,
        });
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: 'admin_remote_command_sent',
          targetBoutiqueId: params.targetBoutiqueId,
          reason: params.reason,
          detail: `Commande ${cmdId} (${params.type}) -> ${params.targetScope}${params.targetBoutiqueId ? `:${params.targetBoutiqueId}` : ''}.`,
        });
        return cmdId;
      },
      onUpdateCommandStatus: async (commandId: string, status: RemoteCommandStatus) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await updateAdminRemoteCommandStatus(commandId, status);
      },
      onRevokeOrRestoreDevice: async (params: {
        deviceId: string;
        revoked: boolean;
        reason: string;
      }) => {
        if (!firebaseUser || !isCloudAdmin || !adminSession?.token) {
          throw new Error('Session administrateur vérifiée requise.');
        }
        await revokeOrRestoreDevice(params);
        void recordAdminAuditLog({
          adminSessionToken: adminSession.token,
          action: params.revoked ? 'admin_device_revoked' : 'admin_device_restored',
          reason: params.reason,
          detail: `Appareil ${params.deviceId} ${params.revoked ? 'révoqué' : 'restauré'} (données locales préservées).`,
        });
      },
    }),
    [firebaseUser, isCloudAdmin, adminSession?.token],
  );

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
      const user = firebaseUser ?? auth?.currentUser;
      if (!user) {
        return {
          ok: false,
          text: 'L’authentification Google est désactivée pour les commerçants. Utilisez l’export de sauvegarde chiffrée (.boutika) dans les Paramètres.',
        };
      }
      const plan = plans.find((p) => p.id === activeSubscription.planId) || plans[0];
      const start = activeSubscription.startDate || toSubscriptionIsoUtc();
      const exp = activeSubscription.expirationDate || addExactDurationIso(start, plan.durationDays || 2);
      const existingCloudId =
        merchantCloud.boutique?.id ?? (await findExistingMerchantBoutiqueId(user.uid));
      const result = await importLocalShopToCloud({
        user,
        existingCloudBoutiqueId: existingCloudId,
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
      setCloudFallbackNotice(null);
      startMerchantCloudSubscription(user.uid);
      return {
        ok: true,
        text: `Sauvegarde Cloud activée et synchronisée (${result.uploadedItems} élément(s) sur ${user.email || 'votre compte'}).`,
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
    startMerchantCloudSubscription,
  ]);

  const handleSendMerchantSupportMessage = useCallback(
    async ({ body, topic }: { body: string; topic: SupportMessageTopic }) => {
      if (!firebaseUser?.uid || !merchantCloud.boutique) {
        throw new Error('Le chat support en direct nécessite une session distante. Utilisez WhatsApp ou la sauvegarde .boutika hors ligne.');
      }
      await sendSupportMessage({
        boutiqueId: merchantCloud.boutique.id,
        boutiqueName: merchantCloud.boutique.name,
        ownerUid: firebaseUser.uid,
        ownerName: merchantCloud.boutique.ownerName,
        senderUid: firebaseUser.uid,
        senderRole: 'merchant',
        senderLabel: `${merchantCloud.boutique.ownerName} (${merchantCloud.boutique.name})`,
        body,
        topic,
        existingThread: merchantSupportThread,
      });
    },
    [firebaseUser?.uid, merchantCloud.boutique, merchantSupportThread],
  );

  const handleMarkMerchantSupportRead = useCallback(() => {
    const bId = merchantCloud.boutique?.id;
    if (!bId || !merchantSupportThread || merchantSupportThread.unreadByMerchant <= 0) return;
    void markSupportThreadRead({ boutiqueId: bId, readerRole: 'merchant' });
  }, [merchantCloud.boutique?.id, merchantSupportThread]);

  return (
    <ErrorBoundary>
      {surface === 'public' && (
        <PublicLanding
          plans={plans}
          appRelease={
            appRelease ??
            (platformSettings.latestAppVersion
              ? {
                  latestAppVersion: platformSettings.latestAppVersion,
                  apkDownloadUrl: platformSettings.apkDownloadUrl ?? '',
                  releaseNotes: platformSettings.releaseNotes,
                }
              : null)
          }
          currentAppVersion={APP_VERSION}
          onTriggerPublicUpdate={handleStartPublicAutoUpdate}
          onStartAuth={handleStartAuth}
          onSecurityBadgeClick={openAdminPortalFromShield}
          pendingUpdate={
            pendingPublicUpdate
              ? {
                  ...pendingPublicUpdate,
                  canReturnToShop: Boolean(
                    pendingPublicUpdate.canReturnToShop &&
                      (firebaseUser && merchantCloud.boutique
                        ? true
                        : Boolean(localAccount) ||
                          safeLoad(ENTRY_PREF_KEY, isEntryPrefValue)?.hasOnboardedLocal ||
                          firebaseUser !== null),
                  ),
                }
              : null
          }
          onRetryApkDownload={() => {
            if (pendingPublicUpdate?.downloadUrl) {
              triggerHiddenApkDownload(pendingPublicUpdate.downloadUrl);
            }
          }}
          onReturnToShopAfterUpdate={() => {
            setPendingPublicUpdate(null);
            if (firebaseUser && merchantCloud.boutique) {
              enterMerchantSurface('cloud');
            } else if (firebaseUser) {
              setSurface('auth');
            } else {
              enterMerchantSurface('local');
            }
          }}
          onDismissUpdateBanner={() => setPendingPublicUpdate(null)}
          onEnterMerchantSpace={() => {
            if (firebaseUser && merchantCloud.boutique) {
              enterMerchantSurface('cloud');
            } else if (localAccount) {
              enterMerchantSurface('local', true);
            } else {
              handleStartAuth(localAccountsSummary.length > 0 ? 'login' : 'register', 'decouverte');
            }
          }}
        />
      )}

      {(surface === 'auth' ||
        surface === 'onboarding' ||
        (surface === 'merchant' &&
          !isShopLockActive(shopLock) &&
          authReady &&
          firebaseUser !== null &&
          !merchantCloud.loading &&
          !merchantCloud.boutique)) && (
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] flex items-center justify-center p-6">
              <div className="w-6 h-6 rounded-full border-2 border-[#17324D] border-t-[#087E83] animate-spin" />
            </div>
          }
        >
          <AuthAndBillingFlow
            initialStep={surface === 'onboarding' ? 'onboarding' : 'auth'}
            initialAuthMode={authMode}
            initialPlanId={authPlanId}
            plans={plans}
            initialBoutique={boutique}
            cloudUserEmail={firebaseUser?.emailVerified ? (firebaseUser.email ?? null) : null}
            cloudUserName={firebaseUser?.emailVerified ? (firebaseUser.displayName ?? null) : null}
            hasCloudBoutique={Boolean(merchantCloud.boutique)}
            cloudBoutiqueLoading={firebaseUser !== null && merchantCloud.loading}
            cloudBoutiqueError={merchantCloud.error ?? null}
            onRetryCloudLookup={handleRetryMerchantCloudLookup}
            cloudAuthBusy={cloudAuthBusy}
            cloudAuthError={cloudAuthError}
            onSignInGoogle={handleMerchantGoogleSignIn}
            onBackToPublic={exitToPublicSurface}
            onCompleteOnboarding={handleCompleteOnboarding}
            onLoginExisting={() => enterMerchantSurface('local')}
            existingLocalAccounts={localAccountsSummary}
            onLoginLocalPhoneAccount={handleLoginLocalPhoneAccount}
            onRestoreLocalAccountFromBackup={handleRestoreLocalAccountFromBackup}
            onDirectShopReceived={handleDirectShopReceived}
            onListLegacyShops={() => listLegacyUnattachedShops()}
            onMigrateLegacyBoutique={handleMigrateLegacyBoutique}
          />
        </Suspense>
      )}

      {surface === 'merchant' &&
        !isShopLockActive(shopLock) &&
        (!authReady || !localDbReady || (firebaseUser !== null && merchantCloud.loading)) && (
          <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] flex items-center justify-center p-6">
            <div className="max-w-sm w-full rounded-xl border border-[#E1E8EF] bg-white p-6 text-center space-y-3 shadow-xs">
              <div className="w-10 h-10 rounded-xl bg-[#17324D] text-white flex items-center justify-center mx-auto">
                <div className="w-4 h-4 rounded-full border-2 border-white border-t-[#087E83] animate-spin" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-display font-bold text-[#17324D]">
                  Chargement de votre espace boutique…
                </p>
                <p className="text-xs text-[#617282]">
                  {firebaseUser
                    ? `Synchronisation sécurisée (${firebaseUser.email})`
                    : 'Restauration de votre session BOUTIKA-GESTION…'}
                </p>
              </div>
            </div>
          </div>
        )}

      {surface === 'merchant' && isShopLockActive(shopLock) && (
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#17324D] text-white flex items-center justify-center p-6">
              <div className="w-6 h-6 rounded-full border-2 border-white border-t-[#087E83] animate-spin" />
            </div>
          }
        >
          <ShopLockScreen
            boutiqueName={activeBoutique.name}
            lockConfig={shopLock}
            recoveryReference={{
              boutiqueName: activeBoutique.name,
              ownerName: activeBoutique.ownerName,
              ownerProfileName: activeOwnerProfile.fullName,
              phone: activeBoutique.phone,
              ownerProfilePhone: activeOwnerProfile.whatsappPhone,
              city: activeBoutique.city,
            }}
            isOnline={isOnline}
            accountMode="local"
            onUnlock={() => setShopLock((prev) => ({ ...prev, locked: false }))}
            onVerifyGoogleAccount={async () => ({
              ok: false,
              error:
                'La vérification Google est désactivée pour les commerçants. Utilisez votre code PIN local.',
            })}
            onVerifyLocalAccountPin={
              localAccount
                ? async (pin) => {
                    const res = await verifyActiveLocalAccountPin(localAccount.accountId, pin);
                    return res.ok
                      ? { ok: true, label: res.account.phoneDisplay }
                      : { ok: false, error: res.error };
                  }
                : undefined
            }
            onResetClosingPin={async (newPin) => {
              const next = await createShopLockConfig(newPin, {
                today: todayDate(),
                locked: false,
                askOnExit: shopLock.askOnExit,
                autoLockMinutes: shopLock.autoLockMinutes ?? 0,
              });
              setShopLock(next);
            }}
          />
        </Suspense>
      )}

      {surface === 'merchant' &&
        !isCloudMerchantActive &&
        apkEnforcement &&
        !isShopLockActive(shopLock) &&
        authReady &&
        localDbReady && (
          <div className="min-h-screen bg-[#102438] text-white flex items-center justify-center p-4 sm:p-6">
            <div className="w-full max-w-md rounded-2xl border border-[#25476B] bg-[#17324D] p-6 space-y-5 shadow-2xl">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#FF9E9E]">
                  {apkEnforcement.status === 'device_revoked'
                    ? 'Appareil révoqué'
                    : apkEnforcement.status === 'abonnement_expire'
                      ? 'Abonnement expiré'
                      : apkEnforcement.status === 'en_attente'
                        ? 'Inscription en attente'
                        : apkEnforcement.status === 'bloque'
                          ? 'Boutique bloquée'
                          : 'Boutique suspendue'}
                </p>
                <h1 className="text-xl font-display font-bold text-white">
                  {apkEnforcement.status === 'en_attente'
                    ? 'Validation de votre boutique requise'
                    : apkEnforcement.status === 'abonnement_expire'
                      ? 'Renouvellement de l’abonnement requis'
                      : 'Accès temporairement restreint'}
                </h1>
                <p className="text-sm text-[#D5E1EC]">
                  Boutique : <strong className="text-white">{activeBoutique.name}</strong> (
                  {activeBoutique.id})
                </p>
                {apkEnforcement.status === 'en_attente' && (
                  <p className="text-xs text-[#F3C87D]">
                    Les ventes et le stock seront accessibles dès que l’administration aura autorisé cette boutique. La vérification doit être faite en ligne.
                  </p>
                )}
                {apkEnforcement.status === 'abonnement_expire' && (
                  <p className="text-xs text-[#F3C87D]">
                    Les données locales restent intactes. L’accès sera rétabli après validation du renouvellement par l’administration.
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#7B2B2B] bg-[#4A1818] p-3.5 text-sm text-[#FAD4D4]">
                {apkEnforcement.reason}
              </div>

              <div className="rounded-xl border border-[#1F6F49] bg-[#134E32] p-3 text-xs text-[#D1FAE5]">
                Vos données locales (produits, ventes, clients, historique) sont intactes et aucune
                information n’est supprimée. Contactez l’administrateur pour réactiver l’accès.
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={apkSyncChecking || !isOnline}
                  onClick={() => setApkSyncRetryNonce((n) => n + 1)}
                  className="min-h-[44px] w-full rounded-xl bg-[#087E83] text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60"
                >
                  {apkSyncChecking ? 'Vérification...' : 'Vérifier le statut'}
                </button>
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="min-h-[44px] w-full rounded-xl border border-[#25476B] bg-[#102438] text-[#D5E1EC] text-sm font-semibold hover:text-white"
                >
                  Exporter ma sauvegarde
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (localAccount) {
                      void handleLocalSignOut();
                    } else {
                      exitToPublicSurface();
                    }
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-[#25476B] bg-transparent text-[#9FB8D1] text-sm font-semibold hover:text-white"
                >
                  {localAccount ? 'Se déconnecter' : 'Retour à l’accueil'}
                </button>
              </div>
            </div>
          </div>
        )}

      {surface === 'merchant' &&
        (!apkEnforcement || isCloudMerchantActive) &&
        !isShopLockActive(shopLock) &&
        authReady &&
        localDbReady &&
        (firebaseUser === null || (!merchantCloud.loading && merchantCloud.boutique !== null)) && (
          <Suspense
            fallback={
              <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] flex items-center justify-center p-6">
                <div className="w-6 h-6 rounded-full border-2 border-[#17324D] border-t-[#087E83] animate-spin" />
              </div>
            }
          >
            <MerchantShell
            boutique={activeBoutique}
            plans={plans}
            subscription={activeSubscription}
            subscriptionPayments={activeSubPayments}
            isOnline={isOnline}
            isSimulatedOffline={isSimulatedOffline}
            onToggleSimulatedOffline={() => setIsSimulatedOffline((v) => !v)}
            cloudSyncing={isCloudMerchantActive && merchantCloud.loading}
            lastSyncedLabel={lastCloudSyncedAt}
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
            digestScheduleOutcome={digestScheduleOutcome}
            onSyncDigestSchedule={handleSyncDigestSchedule}
            onTestDigestNotification={handleTestDigestNotification}
            onDismissDigestBanner={() => setDigestReadyBanner(null)}
            onMarkDigestOpened={() => {
              if (!digestReadyBanner) return;
              handleRecordDigestAction({
                dateKey: digestReadyBanner.prepared.dateKey,
                recipientPhone: activeDigestSettings.recipientPhone,
                periodsLabel: digestReadyBanner.prepared.periodsLabel,
                message: digestReadyBanner.prepared.fullMessage,
                status: 'Ouvert dans WhatsApp (envoi manuel)',
              });
            }}
            onDownloadDigestPdf={() => {
              if (!digestReadyBanner) return { ok: false, message: 'Aucun bilan prêt.' };
              const { prepared } = digestReadyBanner;
              if (!prepared.pdfBytes) {
                return {
                  ok: false,
                  message:
                    prepared.pdfError ||
                    'Le PDF n’a pas encore été généré (cochez la case PDF puis réessayez).',
                };
              }
              return downloadPdfBytes(prepared.pdfFileName, prepared.pdfBytes);
            }}
            onShareDigestPdf={async () => {
              if (!digestReadyBanner) return { message: 'Aucun bilan prêt.' };
              let bundle = digestReadyBanner.prepared;
              if (!bundle.pdfOk || !bundle.pdfBytes) {
                const ctx = liveDigestCtxRef.current;
                bundle = await prepareLiveDailyDigestBundle({
                  boutique: ctx.boutique,
                  ownerName: ctx.ownerName,
                  sales: ctx.sales,
                  expenses: ctx.expenses,
                  products: ctx.products,
                  orders: ctx.orders,
                  movements: ctx.movements,
                  clients: ctx.clients,
                  today: bundle.dateKey,
                  generatedAtStamp: nowTimestamp(),
                  settings: ctx.settings,
                  isCloudMode: ctx.isCloudMode,
                  isOnline: ctx.isOnline,
                  dataLoading: ctx.dataLoading,
                  includePdf: true,
                });
              }
              if (!bundle.pdfOk || !bundle.pdfBytes) {
                return {
                  message:
                    bundle.pdfError ||
                    'Impossible de préparer le fichier PDF pour le partage WhatsApp.',
                };
              }
              const res = await sharePreparedDailyPdf({
                fileName: bundle.pdfFileName,
                bytes: bundle.pdfBytes,
                nativeUri: bundle.pdfNativeUri,
                title: `BOUTIKA-GESTION — Bilan du ${bundle.dateKey}`,
                summaryText: bundle.shortWhatsAppText,
              });
              if (res.status === 'shared') {
                handleRecordDigestAction({
                  dateKey: bundle.dateKey,
                  recipientPhone: activeDigestSettings.recipientPhone,
                  periodsLabel: 'PDF + Bilan du jour',
                  message: bundle.fullMessage,
                  status: 'PDF partagé sur WhatsApp (confirmation manuelle)',
                });
              }
              return { message: res.message };
            }}
            onChangeDigestSettings={setDigestSettings}
            onRecordDigestAction={handleRecordDigestAction}
            onResetLocalShop={handleResetLocalShop}
            storageWarning={storageWarning}
            assistantPrefill={assistantPrefill}
            onQuickSendToAssistant={handleQuickSendToAssistant}
            ownerProfile={activeOwnerProfile}
            onSaveOwnerProfile={handleSaveOwnerProfile}
            onUpdateProfilePhoto={handleUpdateProfilePhoto}
            onRecordUnsupportedQuestion={handleRecordUnsupportedQuestion}
            cloudUserEmail={isCloudMerchantActive ? firebaseUser?.email ?? null : null}
            onSignOutCloud={isCloudMerchantActive ? handleGoogleSignOut : undefined}
            localAccount={isCloudMerchantActive ? null : localAccount}
            onSignOutLocal={!isCloudMerchantActive && localAccount ? handleLocalSignOut : undefined}
            lastBackupAt={lastBackupAt}
            unsupportedQuestions={isCloudAdmin ? adminCloud.unsupportedQuestions : unsupportedQuestions}
            onMarkBackupExported={handleMarkBackupExported}
            onRestoreEncryptedBundle={handleRestoreEncryptedBundle}
            onDirectShopReceived={handleDirectShopReceived}
            onStartBlankShop={handleStartBlankShop}
            onExportBackup={handleExportBackup}
            onRestoreBackup={handleRestoreBackup}
            trialStatus={trialStatus}
            onBackupLocalShopToCloud={isCloudMerchantActive ? handleBackupLocalShopToCloud : undefined}
            latestAppVersion={appRelease?.latestAppVersion || platformSettings.latestAppVersion}
            apkDownloadUrl={appRelease?.apkDownloadUrl || platformSettings.apkDownloadUrl}
            onStartAppUpdate={() =>
              handleStartPublicAutoUpdate(
                appRelease ?? {
                  latestAppVersion: platformSettings.latestAppVersion || APP_VERSION,
                  apkDownloadUrl: platformSettings.apkDownloadUrl ?? '',
                  releaseNotes: platformSettings.releaseNotes,
                },
              )
            }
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
            supportUnreadCount={merchantSupportThread?.unreadByMerchant ?? 0}
            supportThread={merchantSupportThread}
            supportMessages={merchantSupportMessages}
            supportMessagesLoading={merchantSupportLoading}
            onSendSupportMessage={handleSendMerchantSupportMessage}
            onMarkSupportRead={handleMarkMerchantSupportRead}
            cloudFallbackNotice={cloudFallbackNotice}
            onDismissCloudFallbackNotice={() => setCloudFallbackNotice(null)}
            publicPaymentConfig={publicPaymentConfig}
            merchantBillingProfile={merchantBilling.profile}
            merchantBillingTrial={merchantBilling.trial}
            billingPaymentRequests={merchantBilling.paymentRequests}
            billingAccessStatus={merchantBillingAccessStatus}
            serverNowMs={serverNowMs}
            serverClockSynced={serverClockSynced}
            onSubmitPaymentRequest={handleSubmitMerchantPaymentRequest}
            onInitializeMerchantProfile={handleInitializeMerchantBillingProfile}
            effectiveRemoteConfig={effectiveRemoteConfig}
            merchantRole="Propriétaire"
            remoteAnnouncementBanner={remoteAnnouncementBanner}
            onDismissRemoteAnnouncement={() => setRemoteAnnouncementBanner(null)}
            appVersion={APP_VERSION}
            currentDeviceRevokedReason={deviceRevokedReason}
          />
          </Suspense>
        )}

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
            autoLockMinutes: shopLock.autoLockMinutes ?? 0,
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

      {surface === 'admin' &&
        (!authReady ||
        (firebaseUser !== null &&
          (serverAdminAuth.status === 'checking' || serverAdminAuth.status === 'idle')) ? (
          <div className="min-h-screen bg-[#17324D] text-white flex items-center justify-center p-6">
            <div className="max-w-sm w-full rounded-xl border border-[#25476B] bg-[#102438] p-6 text-center space-y-3 shadow-2xl">
              <div className="w-10 h-10 rounded-xl bg-[#17324D] text-white flex items-center justify-center mx-auto border border-[#25476B]">
                <div className="w-4 h-4 rounded-full border-2 border-white border-t-[#087E83] animate-spin" />
              </div>
              <p className="text-sm font-display font-bold text-white">
                Vérification des droits serveur…
              </p>
              <p className="text-xs text-[#C6DAEE]">
                Aucune donnée d’administration n’est chargée avant validation serveur.
              </p>
            </div>
          </div>
        ) : adminEntryMode === 'direct_url' &&
          (!firebaseUser || serverAdminAuth.status === 'denied') ? (
          <Suspense
            fallback={
              <div className="min-h-screen bg-[#17324D] text-white flex items-center justify-center p-6">
                <div className="w-6 h-6 rounded-full border-2 border-white border-t-[#087E83] animate-spin" />
              </div>
            }
          >
            <AdminAccessDeniedView
              reason={
                !firebaseUser
                  ? 'unauthenticated'
                  : !firebaseUser.emailVerified
                    ? 'unverified'
                    : serverAdminAuth.role === 'employee'
                      ? 'employee'
                      : 'merchant'
              }
              onBackToHome={exitToPublicSurface}
              onGoToMerchant={
                firebaseUser && merchantCloud.boutique
                  ? () => enterMerchantSurface('cloud')
                  : undefined
              }
            />
          </Suspense>
        ) : firebaseUser &&
          serverAdminAuth.status === 'authorized' &&
          adminSession !== null &&
          adminSession.expiresAt > Date.now() ? (
          <Suspense
            fallback={
              <div className="min-h-screen bg-[#102438] text-white flex items-center justify-center p-6">
                <div className="w-6 h-6 rounded-full border-2 border-white border-t-[#087E83] animate-spin" />
              </div>
            }
          >
            <AdminConsoleView
              plans={plans}
              merchants={adminCloud.merchants}
              platformPayments={adminCloud.platformPayments}
              platformSettings={platformSettings}
              unsupportedQuestions={adminCloud.unsupportedQuestions}
              cloudUserEmail={firebaseUser?.email ?? null}
              isCloudAdmin={isCloudAdmin}
              cloudLoading={adminCloud.loading}
              cloudError={adminCloud.error ?? null}
              adminSessionToken={adminSession.token}
              adminSessionExpiresAt={adminSession.expiresAt}
              iamCapabilities={serverAdminAuth.iamCapabilities}
              onLockAdmin={handleLockAdminConsole}
              onSessionInvalidated={handleAdminSessionInvalidated}
              onRefreshCloud={() => setAdminRefreshNonce((n) => n + 1)}
              onSaveCloudConfig={handleSaveCloudConfig}
              liveAppRelease={appRelease}
              onUpdatePlan={handleUpdatePlan}
              onReplacePlans={handleReplacePlans}
              onUpdatePlatformSettings={setPlatformSettings}
              onToggleMerchantStatus={handleToggleMerchantStatus}
              onApprovePayment={handleApproveAdminPayment}
              onRejectPayment={handleRejectAdminPayment}
              paymentSettings={adminPaymentSettings}
              paymentSettingsHistory={adminPaymentSettingsHistory}
              paymentSettingsError={adminPaymentSettingsError}
              onSavePaymentSettings={handleSavePaymentSettings}
              onBackToPublic={exitToPublicSurface}
              adminUid={firebaseUser?.uid ?? null}
              supportThreads={adminSupportThreads}
              billingMerchants={adminBilling.merchants}
              billingTrials={adminBilling.trials}
              billingPaymentRequests={adminBilling.paymentRequests}
              billingSubscriptions={adminBilling.subscriptions}
              billingLoading={adminBilling.loading}
              billingError={adminBilling.error}
              serverNowMs={serverNowMs}
              billingActions={adminBillingActions}
              remoteControlState={adminRemoteControl}
              remoteControlActions={adminRemoteControlActions}
            />
          </Suspense>
        ) : (
          <Suspense
            fallback={
              <div className="min-h-screen bg-[#17324D] text-white flex items-center justify-center p-6">
                <div className="w-6 h-6 rounded-full border-2 border-white border-t-[#087E83] animate-spin" />
              </div>
            }
          >
            <AdminSecurityGate
              firebaseUserEmail={firebaseUser?.email ?? null}
              firebaseEmailVerified={Boolean(firebaseUser?.emailVerified)}
              isOwnerGoogleAuthorized={isCloudAdmin}
              serverRoleStatus={serverAdminAuth.status}
              serverRoleErrorCode={serverAdminAuth.errorCode ?? null}
              serverRoleError={
                serverAdminAuth.status === 'error'
                  ? serverAdminAuth.errorMessage ??
                    'Serveur de vérification momentanément indisponible.'
                  : null
              }
              sessionNotice={adminGateNotice}
              cloudAuthBusy={cloudAuthBusy}
              cloudAuthError={cloudAuthError}
              onGoogleSignIn={() => handleAdminOwnerSignIn()}
              onGoogleSignOut={handleGoogleSignOut}
              onRetryServerRoleCheck={retryServerAdminRoleCheck}
              onVerified={(session) => {
                setAdminGateNotice(null);
                setAdminSession(session);
              }}
              onBackToPublic={exitToPublicSurface}
            />
          </Suspense>
        ))}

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
              onStartPublicAutoUpdate={handleStartPublicAutoUpdate}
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
