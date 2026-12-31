import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  Bot,
  Boxes,
  Camera,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  HelpCircle,
  Home,
  Info,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { formatPlanDurationLabel } from '../../utils/publicTariffs';
import { evaluateAiQuotaStatus } from '../../utils/aiQuotas';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import type { DateKey } from '../../utils/bilan';
import type { DailyDigestSettings } from '../../utils/digestSchedule';
import { isVersionBelowMinimum } from '../../utils/remoteControl';
import { isValidProfilePhotoDataUrl, processProfilePhotoFile } from '../../utils/profilePhoto';
import type { ShopLockConfig } from '../../utils/shopLock';
import type { TrialAccessStatus } from '../../utils/trialLimits';
import type {
  NormalizedPermissionState,
  PreparedDigestBundle,
  SyncScheduleOutcome,
} from '../../services/localDigestNotifications';
import {
  AiConversationThread,
  AiMessage,
  AiPendingAction,
  AiUsageLogEntry,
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
  EffectiveBoutiqueRemoteConfig,
  FeatureFlagsConfig,
  InstallationLicenseSnapshot,
  LifetimePaymentMethod,
  LocalMerchantAccount,
  MerchantAccessStatus,
  MerchantBillingProfile,
  MerchantSection,
  MerchantTrialRecord,
  MobileMoneyOperatorLabel,
  OwnerProfileRecord,
  PaymentMethodBF,
  PaymentRequestRecord,
  PlanId,
  PublicPaymentConfig,
  RemoteAnnouncementSeverity,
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
} from '../../types/boutika';
import type { LocalPhoneAccountSummary } from '../../utils/googleAuthDraft';
import {
  buildOwnerWhatsAppUrl,
  OFFICIAL_OWNER_PHONE_DISPLAY,
} from '../../utils/lifetimeLicensePublicKey';
import { SUPPORT_HOURS_SHORT_HINT } from '../../utils/supportSchedule';
import type { FullEncryptedShopBundle } from '../../utils/encryptedBackup';
import type { DirectTransferPanelProps } from './DirectShopTransferPanel';
import type { RestoreBackupMode } from './LocalBackupRestorePanel';
import { DashboardStats } from './DashboardStats';
import { MerchantDashboardView } from './MerchantDashboardView';
import { QuickAccessFab } from './QuickAccessFab';
import { TrustSyncBanner } from './ui/TrustPrimitives';
import { PostSignupGoalModal } from './PostSignupGoalModal';
import { InvestmentCelebrationOverlay } from './InvestmentCelebrationOverlay';
import {
  computeValidatedSalesTotal,
  evaluateGoalAchievement,
  type InvestmentGoalRecord,
  isCelebrationActive,
  loadInvestmentGoal,
  saveInvestmentGoal,
  setInvestmentGoalTarget,
} from '../../utils/investmentGoal';

const AssistantAiView = lazyWithRetry(() =>
  import('./AssistantAiView').then((m) => ({ default: m.AssistantAiView })),
);
const BoutikaProductsView = lazyWithRetry(() =>
  import('./BoutikaProductsView').then((m) => ({ default: m.BoutikaProductsView })),
);
const StockManagementView = lazyWithRetry(() =>
  import('./StockManagementView').then((m) => ({ default: m.StockManagementView })),
);
const BoutikaSalesView = lazyWithRetry(() =>
  import('./BoutikaSalesView').then((m) => ({ default: m.BoutikaSalesView })),
);
const ClientsView = lazyWithRetry(() =>
  import('./OrdersClientsExpensesViews').then((m) => ({ default: m.ClientsView })),
);
const ExpensesView = lazyWithRetry(() =>
  import('./OrdersClientsExpensesViews').then((m) => ({ default: m.ExpensesView })),
);
const OrdersView = lazyWithRetry(() =>
  import('./OrdersClientsExpensesViews').then((m) => ({ default: m.OrdersView })),
);
const BoutiqueSettingsView = lazyWithRetry(() =>
  import('./ReportsSettingsSubViews').then((m) => ({ default: m.BoutiqueSettingsView })),
);
const ReportsView = lazyWithRetry(() =>
  import('./ReportsSettingsSubViews').then((m) => ({ default: m.ReportsView })),
);
const SubscriptionView = lazyWithRetry(() =>
  import('./ReportsSettingsSubViews').then((m) => ({ default: m.SubscriptionView })),
);
const HelpSupportView = lazyWithRetry(() =>
  import('./HelpSupportView').then((m) => ({ default: m.HelpSupportView })),
);
const AboutBoutikaView = lazyWithRetry(() =>
  import('./AboutBoutikaView').then((m) => ({ default: m.AboutBoutikaView })),
);

export interface DigestReadyBannerData {
  prepared: PreparedDigestBundle;
  triggeredTime: string;
  statusDetail: string;
  errorDetail?: string;
}

export interface RemoteAnnouncementBannerData {
  title: string;
  message: string;
  severity: RemoteAnnouncementSeverity;
}

interface Props {
  boutique: BoutiqueProfile;
  plans: SubscriptionPlan[];
  subscription: SubscriptionRecord;
  subscriptionPayments: SubscriptionPayment[];
  isOnline: boolean;
  isSimulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  cloudSyncing?: boolean;
  lastSyncedLabel?: string | null;
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  suppliers: BoutiqueSupplier[];
  memories: BoutiqueMemoryEntry[];
  conversations: AiConversationThread[];
  usageLogs: AiUsageLogEntry[];
  sessions: SessionRecord[];
  onBackToPublic: () => void;
  onUpdateBoutique: (next: BoutiqueProfile) => void;
  onAddProduct: (p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => void;
  onUpdateProduct: (id: string, p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => void;
  onDeleteProduct: (id: string) => void;
  onRecordStockMovement: (params: {
    productId: string;
    type: 'Entrée' | 'Sortie';
    quantity: number;
    reason: string;
  }) => void;
  onValidateSale: (params: {
    items: SaleLineItem[];
    discount: number;
    paymentMethod: PaymentMethodBF;
    clientName: string;
    advancePaid?: number;
  }) => void;
  onCancelSale: (saleId: string, reason: string) => void;
  onCreateOrder: (params: {
    clientName: string;
    clientPhone: string;
    productId: string;
    quantity: number;
    paymentMethod: PaymentMethodBF;
  }) => void;
  onUpdateOrderStatus: (orderId: string, status: BoutikaOrder['status']) => void;
  onAddClient: (c: { name: string; phone: string; city: string }) => void;
  onRecordCreditRepayment?: (clientId: string, amount: number) => void;
  onAddExpense: (e: { label: string; category: string; amount: number }) => void;
  onCreateConversation: () => string;
  onRenameConversation: (id: string, title: string) => void;
  onAppendMessages: (
    conversationId: string,
    newMessages: AiMessage[],
    usageLog?: Omit<AiUsageLogEntry, 'id' | 'boutiqueId'>,
  ) => void;
  onResolvePendingAction: (
    conversationId: string,
    messageId: string,
    decision: 'confirmed' | 'cancelled',
    action: AiPendingAction,
  ) => void;
  onAddMemory: (entry: {
    category: BoutiqueMemoryCategory;
    title: string;
    content: string;
    fileName?: string;
    fileType?: 'PDF' | 'Catalogue' | 'Liste de prix' | 'Note fournisseur';
  }) => void;
  onUpdateMemory: (id: string, patch: { title: string; content: string }) => void;
  onToggleArchiveMemory: (id: string) => void;
  onDeleteMemory: (id: string) => void;
  onRevokeOtherSessions: () => void;
  onChangeSubscriptionStatus: (status: SubscriptionStatus) => void;
  onRenewSubscription: (
    planId: PlanId,
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA',
    reference?: string,
  ) => Promise<{ ok: boolean; text: string }> | void;
  activeSection?: MerchantSection;
  onSelectSection?: (section: MerchantSection) => void;
  today: DateKey;
  digestSettings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  digestReadyBanner: DigestReadyBannerData | null;
  digestScheduleOutcome?: SyncScheduleOutcome | null;
  onSyncDigestSchedule?: (next?: DailyDigestSettings) => Promise<SyncScheduleOutcome>;
  onTestDigestNotification?: () => Promise<{
    ok: boolean;
    permission: NormalizedPermissionState;
    message: string;
  }>;
  onDismissDigestBanner: () => void;
  onMarkDigestOpened: () => void;
  onDownloadDigestPdf?: () => { ok: boolean; message: string };
  onShareDigestPdf?: () => Promise<{ message: string }>;
  onChangeDigestSettings: (next: DailyDigestSettings) => void;
  onRecordDigestAction: (params: {
    dateKey: DateKey;
    recipientPhone: string;
    periodsLabel: string;
    message: string;
    status: DigestLogStatus;
  }) => void;
  onResetLocalShop: () => void;
  storageWarning: boolean;
  assistantPrefill: { id: number; text: string } | null;
  onQuickSendToAssistant: (phrase: string) => void;
  ownerProfile: OwnerProfileRecord;
  onSaveOwnerProfile: (nextOwner: OwnerProfileRecord, syncWhatsAppPhone: string) => void;
  onUpdateProfilePhoto?: (photoDataUrl: string | null) => void;
  onRecordUnsupportedQuestion?: (text: string, closestSamples: string[]) => void;
  cloudUserEmail?: string | null;
  onSignOutCloud?: () => Promise<void>;
  localAccount?: LocalMerchantAccount | null;
  onSignOutLocal?: () => Promise<void> | void;
  lastBackupAt?: string | null;
  unsupportedQuestions?: UnsupportedQuestionEntry[];
  onMarkBackupExported?: (exportedAtIso: string) => void;
  onRestoreEncryptedBundle?: (
    bundle: FullEncryptedShopBundle,
    mode: RestoreBackupMode,
  ) => Promise<{ ok: boolean; text: string }>;
  onDirectShopReceived?: DirectTransferPanelProps['onDirectShopReceived'];
  onRequestGoogleReconnect?: () => void;
  onStartBlankShop?: (input: Omit<BlankShopInput, 'today'>) => void;
  onExportBackup?: () => void;
  onRestoreBackup?: (rawJson: string) => ParseBackupResult;
  trialStatus?: TrialAccessStatus;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  onStartAppUpdate?: () => void;
  shopLockConfig?: ShopLockConfig;
  onUpdateShopLock?: (next: ShopLockConfig) => void;
  onLockShopNow?: () => void;
  onRequestExit?: () => void;
  reminderOptedOut?: boolean;
  inAppReminderVisible?: boolean;
  notificationPermission?: NormalizedPermissionState;
  onOptOutReminders?: () => void;
  onEnableReminders?: () => void;
  onRequestNotificationPermission?: () => void;
  onDismissInAppReminder?: () => void;
  supportUnreadCount?: number;
  supportThread?: SupportThreadSummary | null;
  supportMessages?: SupportMessage[];
  supportMessagesLoading?: boolean;
  onSendSupportMessage?: (params: { body: string; topic: SupportMessageTopic }) => Promise<void>;
  onMarkSupportRead?: () => void;
  cloudFallbackNotice?: string | null;
  onDismissCloudFallbackNotice?: () => void;
  publicPaymentConfig?: PublicPaymentConfig | null;
  merchantBillingProfile?: MerchantBillingProfile | null;
  merchantBillingTrial?: MerchantTrialRecord | null;
  billingPaymentRequests?: PaymentRequestRecord[];
  billingAccessStatus?: MerchantAccessStatus | null;
  serverNowMs?: number;
  serverClockSynced?: boolean;
  onSubmitPaymentRequest?: (input: {
    plan: SubscriptionPlan;
    provider: MobileMoneyOperatorLabel;
    declaredAmountFCFA: number;
    transactionReference: string;
    declaredPaymentDate: string;
  }) => Promise<PaymentRequestRecord>;
  onInitializeMerchantProfile?: () => Promise<void>;
  effectiveRemoteConfig?: EffectiveBoutiqueRemoteConfig | null;
  merchantRole?: 'Propriétaire' | 'Employé';
  remoteAnnouncementBanner?: RemoteAnnouncementBannerData | null;
  onDismissRemoteAnnouncement?: () => void;
  appVersion?: string;
  currentDeviceRevokedReason?: string | null;
  licenseSnapshot?: InstallationLicenseSnapshot;
  onRecordOrangeMoneyPayment?: (
    reference: string,
    proofFileName?: string | null,
    paymentMethod?: LifetimePaymentMethod,
  ) => Promise<{ ok: boolean; error?: string }>;
  onActivateLifetimeLicenseWithCode?: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onCheckRemoteActivation?: () => Promise<{ ok: boolean; error?: string }>;
  onRefreshLicense?: () => Promise<void> | void;
  onChangeLocalAccountPin?: (params: {
    currentPin: string;
    newPin: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  localAccountsSummary?: LocalPhoneAccountSummary[];
  onSwitchLocalProfile?: (accountId: string) => void;
}

interface NavItemDef {
  id: MerchantSection;
  label: string;
  icon: React.ReactNode;
  badge?: string;
}

const NAV_GROUPS: {
  id: string;
  title: string;
  items: NavItemDef[];
}[] = [
  {
    id: 'commerce',
    title: 'Commerce',
    items: [
      { id: 'dashboard', label: 'Accueil', icon: <Home className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'sales', label: 'Ventes', icon: <ShoppingCart className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'orders', label: 'Commandes', icon: <ClipboardList className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'products', label: 'Produits', icon: <Package className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'stock', label: 'Stock', icon: <Boxes className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'clients', label: 'Clients', icon: <Users className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'expenses', label: 'Dépenses', icon: <Wallet className="w-[18px] h-[18px] shrink-0" /> },
    ],
  },
  {
    id: 'insights',
    title: 'Pilotage & IA',
    items: [
      { id: 'reports', label: 'Rapports', icon: <BarChart3 className="w-[18px] h-[18px] shrink-0" /> },
      {
        id: 'assistant',
        label: 'Assistant IA',
        icon: <Bot className="w-[18px] h-[18px] shrink-0" />,
        badge: 'Nouveau',
      },
    ],
  },
  {
    id: 'account',
    title: 'Compte & Application',
    items: [
      { id: 'subscription', label: 'Accès à vie', icon: <CreditCard className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'settings', label: 'Paramètres', icon: <Settings className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'help', label: 'Aide & Support', icon: <HelpCircle className="w-[18px] h-[18px] shrink-0" /> },
      { id: 'about', label: 'À propos', icon: <Info className="w-[18px] h-[18px] shrink-0" /> },
    ],
  },
];

const ALL_SIDEBAR_ITEMS: NavItemDef[] = NAV_GROUPS.flatMap((group) => group.items);

const SECTION_TO_FEATURE_FLAG: Partial<Record<MerchantSection, keyof FeatureFlagsConfig>> = {
  sales: 'salesEnabled',
  products: 'productsEnabled',
  stock: 'stockEnabled',
  orders: 'ordersEnabled',
  clients: 'clientsEnabled',
  expenses: 'expensesEnabled',
  reports: 'reportsEnabled',
  assistant: 'assistantEnabled',
  subscription: 'paymentsEnabled',
};

function getOwnerInitials(name?: string): string {
  const clean = (name || 'M').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function formatBackupShortLabel(iso?: string | null, lastSynced?: string | null): string {
  if (lastSynced && lastSynced.trim()) return lastSynced.trim();
  if (!iso) return 'Non effectuée';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const SidebarBrandBlock: React.FC = () => (
  <div className="px-4 py-5 border-b border-[#14305A] flex flex-col items-center text-center gap-2 shrink-0">
    <div className="w-12 h-12 rounded-2xl bg-[#FFD400] flex items-center justify-center shadow-sm">
      <ShoppingBag className="w-6 h-6 text-[#071B3A]" strokeWidth={2.4} />
    </div>
    <div>
      <p className="font-display font-extrabold text-xl tracking-tight text-white leading-none">
        BOUTIKA <span className="text-[#FFD400]">AI</span>
      </p>
      <p className="text-[11px] font-medium italic text-[#C5D6EC] leading-snug mt-1">
        Gestion commerciale
        <br />
        autonome &amp; hors ligne
      </p>
    </div>
  </div>
);

export const MerchantShell: React.FC<Props> = (props) => {
  const [internalSection, setInternalSection] = useState<MerchantSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [digestPdfFeedback, setDigestPdfFeedback] = useState<string | null>(null);
  const [investmentGoal, setInvestmentGoal] = useState<InvestmentGoalRecord | null>(() =>
    loadInvestmentGoal(props.boutique.id),
  );
  const [celebrationNowMs, setCelebrationNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [profileMenuOpen]);

  const totalValidatedSalesFCFA = useMemo(
    () => computeValidatedSalesTotal(props.sales),
    [props.sales],
  );

  useEffect(() => {
    setInvestmentGoal(loadInvestmentGoal(props.boutique.id));
  }, [props.boutique.id]);

  useEffect(() => {
    if (!investmentGoal) return;
    const { nextGoal, justAchieved } = evaluateGoalAchievement(
      investmentGoal,
      totalValidatedSalesFCFA,
      Date.now(),
    );
    if (justAchieved && nextGoal) {
      setInvestmentGoal(nextGoal);
      setCelebrationNowMs(Date.now());
    }
  }, [investmentGoal, totalValidatedSalesFCFA]);

  const celebrationActive = isCelebrationActive(investmentGoal, celebrationNowMs);

  useEffect(() => {
    if (!celebrationActive || !investmentGoal?.celebrationEndsAtMs) return;
    const msLeft = investmentGoal.celebrationEndsAtMs - Date.now();
    const intervalMs = msLeft <= 120_000 ? 1000 : 15_000;
    const timer = window.setInterval(() => {
      setCelebrationNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [celebrationActive, investmentGoal?.celebrationEndsAtMs]);

  const handleCompletePostSignupPrompt = (params: {
    goToProducts: boolean;
    targetAmountFCFA: number | null;
  }) => {
    const next = setInvestmentGoalTarget(
      props.boutique.id,
      params.targetAmountFCFA,
      totalValidatedSalesFCFA,
      { resetBaseline: false, onboardingCompleted: true },
    );
    setInvestmentGoal(next);
    setCelebrationNowMs(Date.now());
    if (params.goToProducts) {
      setSection('products');
    }
  };

  const handleSaveInvestmentGoal = (targetAmountFCFA: number | null) => {
    const next = setInvestmentGoalTarget(
      props.boutique.id,
      targetAmountFCFA,
      totalValidatedSalesFCFA,
      { resetBaseline: false, onboardingCompleted: true },
    );
    setInvestmentGoal(next);
    setCelebrationNowMs(Date.now());
  };

  const handleDismissCelebrationCard = () => {
    if (!investmentGoal) return;
    const updated: InvestmentGoalRecord = { ...investmentGoal, messageDismissed: true };
    saveInvestmentGoal(updated);
    setInvestmentGoal(updated);
  };

  const handleReopenCelebrationCard = () => {
    if (!investmentGoal) return;
    const updated: InvestmentGoalRecord = { ...investmentGoal, messageDismissed: false };
    saveInvestmentGoal(updated);
    setInvestmentGoal(updated);
  };

  const section = props.activeSection ?? internalSection;
  const setSection = (next: MerchantSection) => {
    setInternalSection(next);
    props.onSelectSection?.(next);
  };

  const billingExpiredOrPending =
    !props.licenseSnapshot &&
    props.billingAccessStatus != null &&
    props.billingAccessStatus !== 'ESSAI_ACTIF' &&
    props.billingAccessStatus !== 'ABONNEMENT_ACTIF';
  const isLocked = props.licenseSnapshot
    ? !props.licenseSnapshot.isUnlocked
    : Boolean(props.trialStatus?.expired) ||
      props.subscription.status !== 'Actif' ||
      billingExpiredOrPending;
  const allowReadOnlyDashboard =
    isLocked &&
    (Boolean(props.licenseSnapshot) ||
      props.billingAccessStatus === 'ESSAI_EXPIRE' ||
      props.billingAccessStatus === 'ABONNEMENT_EXPIRE' ||
      Boolean(props.trialStatus?.expired) ||
      props.subscription.status === 'Expiré');
  const currentPlan =
    props.plans.find((p) => p.id === props.subscription.planId) || props.plans[2] || props.plans[0];
  const currentLabel = ALL_SIDEBAR_ITEMS.find((i) => i.id === section)?.label || 'Accueil';
  const creditsUsedThisMonth = props.usageLogs.reduce((sum, u) => sum + u.creditsUsed, 0);
  const quotaStatus = evaluateAiQuotaStatus({
    usageLogs: props.usageLogs,
    plan: currentPlan,
    today: props.today,
  });
  const quotaExhausted = quotaStatus.exhausted;

  const ownerDisplayName =
    props.ownerProfile.fullName || props.boutique.ownerName || 'Commerçant';
  const ownerPhotoUrl = isValidProfilePhotoDataUrl(props.ownerProfile.photoDataUrl)
    ? props.ownerProfile.photoDataUrl
    : null;
  const merchantRole = props.merchantRole ?? 'Propriétaire';
  const accountLabel = props.cloudUserEmail
    ? `Cloud : ${props.cloudUserEmail}`
    : `Compte local : ${props.localAccount?.phoneDisplay || props.boutique.phone || 'Appareil'}`;

  const handleProfilePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !props.onUpdateProfilePhoto) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const processed = await processProfilePhotoFile(file);
      if (!processed.ok) {
        setPhotoError(processed.error);
        return;
      }
      props.onUpdateProfilePhoto(processed.dataUrl);
    } finally {
      setPhotoBusy(false);
    }
  };

  const remoteCfg = props.effectiveRemoteConfig;
  const versionTooOld = Boolean(
    remoteCfg?.minSupportedVersion &&
      props.appVersion &&
      isVersionBelowMinimum(props.appVersion, remoteCfg.minSupportedVersion),
  );

  const activeFeatureFlagKey = SECTION_TO_FEATURE_FLAG[section];
  const isCurrentModuleDisabledByAdmin = Boolean(
    remoteCfg &&
      activeFeatureFlagKey &&
      (remoteCfg.featureFlags?.[activeFeatureFlagKey] === false ||
        (section === 'assistant' && remoteCfg.aiGlobalEnabled === false)),
  );

  const visibleAnnouncement = props.remoteAnnouncementBanner
    ? props.remoteAnnouncementBanner
    : remoteCfg?.announcementActive &&
        (remoteCfg.announcementTitle || remoteCfg.announcementMessage)
      ? {
          title: remoteCfg.announcementTitle,
          message: remoteCfg.announcementMessage,
          severity: remoteCfg.announcementSeverity,
        }
      : null;

  const selectSection = (next: MerchantSection) => {
    setSection(next);
    setMobileNavOpen(false);
    setProfileMenuOpen(false);
  };

  const renderNavButton = (
    item: { id: MerchantSection; label: string; icon: React.ReactNode; badge?: string },
    compactMobile = false,
  ) => {
    const active = section === item.id;
    const unreadSupport =
      item.id === 'help' ? Math.max(0, props.supportUnreadCount ?? 0) : 0;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => selectSection(item.id)}
        className={`w-full flex items-center justify-between gap-2 px-3.5 ${
          compactMobile ? 'py-2.5 min-h-[44px] text-sm' : 'py-2.5 text-[13px]'
        } rounded-xl font-bold transition-colors whitespace-nowrap ${
          active
            ? 'bg-[#FFD400] text-[#071B3A] shadow-sm'
            : 'text-[#DCE6F5] hover:bg-[#102B50] hover:text-white'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className={active ? 'text-[#071B3A]' : 'text-[#E3ECF8]'}>{item.icon}</span>
          <span className="truncate">{item.label}</span>
        </span>
        {item.badge && (
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
              active
                ? 'bg-[#071B3A] text-[#FFD400]'
                : 'bg-[#FFD400] text-[#071B3A]'
            }`}
          >
            {item.badge}
          </span>
        )}
        {unreadSupport > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-[#B83737] text-white text-[10px] font-bold font-mono shrink-0">
            {unreadSupport}
          </span>
        )}
        {item.id === 'assistant' && !props.isOnline && !item.badge && (
          <WifiOff className="w-3.5 h-3.5 text-[#E87500] shrink-0" />
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] flex overflow-x-hidden">
      {/* Desktop Sidebar (#071B3A Navy) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-[#071B3A] text-[#DCE6F5] border-r border-[#122E57] z-30">
        <SidebarBrandBlock />

        <nav
          aria-label="Navigation boutique"
          className="flex-1 px-2.5 py-3 space-y-3 overflow-y-auto"
        >
          {NAV_GROUPS.map((group, idx) => (
            <div
              key={group.id}
              className={idx > 0 ? 'pt-2.5 border-t border-[#14305A] space-y-0.5' : 'space-y-0.5'}
            >
              <p className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8CA8C6]">
                {group.title}
              </p>
              {group.items.map((item) => (
                <div key={item.id}>
                  {renderNavButton(item)}
                  {item.id === 'help' && (
                    <p className="px-3.5 pt-1 pb-1.5 text-[10px] leading-snug text-[#8CA8C6]">
                      Support : {SUPPORT_HOURS_SHORT_HINT}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}
        </nav>

        {/* Bottom Security Badge (from mockup) */}
        <div className="p-3 shrink-0">
          <div className="rounded-xl border border-[#2A4C7D] bg-[#0B2348] p-3 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#078A32]/20 border border-[#078A32]/50 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#22C55E]" />
            </div>
            <div className="min-w-0 leading-tight">
              <p className="text-[11px] font-bold text-white">
                Vos données sont sécurisées
              </p>
              <p className="text-[10px] font-semibold text-[#C5D6EC] mt-0.5">
                BOUTIKA AI
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0"
            style={{ backgroundColor: 'rgba(7, 27, 58, 0.7)' }}
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#071B3A] text-[#DCE6F5] border-r border-[#122E57] flex flex-col h-full z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#14305A] shrink-0">
              <span className="font-display font-extrabold text-lg text-white">
                BOUTIKA <span className="text-[#FFD400]">AI</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Fermer le menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#B8CBE0] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-3 overflow-y-auto overscroll-contain">
              {NAV_GROUPS.map((group, idx) => (
                <div
                  key={group.id}
                  className={idx > 0 ? 'pt-2.5 border-t border-[#14305A] space-y-1' : 'space-y-1'}
                >
                  <p className="px-3.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#8CA8C6]">
                    {group.title}
                  </p>
                  {group.items.map((item) => (
                    <div key={item.id}>
                      {renderNavButton(item, true)}
                      {item.id === 'help' && (
                        <p className="px-3.5 pt-1 pb-1.5 text-[11px] leading-snug text-[#8CA8C6]">
                          Support : {SUPPORT_HOURS_SHORT_HINT}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </nav>
            <div className="p-3 border-t border-[#14305A] text-xs shrink-0 space-y-1.5">
              <p className="px-3 py-1 text-xs font-medium text-[#FFD400] truncate">
                {accountLabel}
              </p>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  (props.onRequestExit ?? props.onBackToPublic)();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#DCE6F5] hover:text-white rounded-lg"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Quitter vers le site public</span>
              </button>
              {props.cloudUserEmail && props.onSignOutCloud && (
                <button
                  type="button"
                  onClick={() => void props.onSignOutCloud?.()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#FFD400] hover:bg-[#102B50] rounded-lg"
                >
                  <span>Déconnexion Cloud</span>
                </button>
              )}
              {!props.cloudUserEmail && props.onSignOutLocal && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void props.onSignOutLocal?.();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#FFD400] hover:bg-[#102B50] rounded-lg"
                >
                  <span>Se déconnecter (garder mes données)</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0 pt-16">
        {/* Top Header (#071B3A Navy matching mockup) */}
        <header className="fixed top-0 left-0 right-0 lg:left-60 z-30 h-16 bg-[#071B3A] border-b border-[#14305A] px-3 sm:px-5 flex items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-[#24466B] bg-[#102B50] text-white hover:bg-[#163A69] shrink-0"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-9 h-9 rounded-xl bg-[#FFD400]/15 border border-[#FFD400]/40 flex items-center justify-center shrink-0">
              <Store className="w-5 h-5 text-[#FFD400]" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-display font-extrabold text-white truncate leading-tight">
                {props.boutique.name}
              </h1>
              <p className="text-[11px] font-bold text-[#FFD400] truncate leading-tight">
                {props.boutique.city || currentLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Online/Offline real status badge */}
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap ${
                props.isOnline
                  ? 'bg-[#078A32] text-white'
                  : 'bg-[#E87500] text-white'
              }`}
            >
              {props.isOnline ? (
                <>
                  <Wifi className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">En ligne</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Hors ligne</span>
                </>
              )}
            </span>

            <span className="hidden md:block w-px h-7 bg-[#24466B]" aria-hidden="true" />

            {/* Profile dropdown */}
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                aria-expanded={profileMenuOpen}
                className="flex items-center gap-2 px-1.5 py-1 rounded-xl hover:bg-[#102B50] transition-colors"
              >
                {ownerPhotoUrl ? (
                  <img
                    src={ownerPhotoUrl}
                    alt={ownerDisplayName}
                    className="w-9 h-9 rounded-full object-cover border-2 border-[#FFD400] shrink-0"
                  />
                ) : (
                  <span className="w-9 h-9 rounded-full bg-[#1261C9] border-2 border-[#FFD400] text-white font-display font-extrabold text-xs flex items-center justify-center shrink-0">
                    {getOwnerInitials(ownerDisplayName)}
                  </span>
                )}
                <span className="hidden md:flex flex-col items-start leading-tight text-left max-w-[140px]">
                  <span className="text-xs font-extrabold text-white truncate w-full">
                    {ownerDisplayName}
                  </span>
                  <span className="text-[11px] font-bold text-[#FFD400] truncate">
                    {merchantRole}
                  </span>
                </span>
                <ChevronDown className="w-4 h-4 text-[#C5D6EC] shrink-0 hidden sm:block" />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-60 rounded-xl bg-white border border-[#DCE4ED] shadow-lg py-1.5 z-50 text-[#172B3A]"
                >
                  <div className="px-3.5 py-2 border-b border-[#E6ECF2]">
                    <p className="text-xs font-extrabold text-[#071B3A] truncate">
                      {ownerDisplayName}
                    </p>
                    <p className="text-[11px] text-[#5A6B7C] truncate">
                      {merchantRole} · {currentPlan.name}
                    </p>
                  </div>
                  {props.onUpdateProfilePhoto && (
                    <div className="px-3 py-2 border-b border-[#E6ECF2] space-y-1.5">
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => void handleProfilePhotoSelected(e)}
                      />
                      <button
                        type="button"
                        role="menuitem"
                        disabled={photoBusy}
                        onClick={() => photoInputRef.current?.click()}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#EFF5FB] text-[#1261C9] hover:bg-[#E2ECF7] disabled:opacity-60 text-left"
                      >
                        <Camera className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {photoBusy
                            ? 'Chargement…'
                            : ownerPhotoUrl
                              ? 'Changer la photo de profil'
                              : 'Ajouter une photo de profil'}
                        </span>
                      </button>
                      {ownerPhotoUrl && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setPhotoError(null);
                            props.onUpdateProfilePhoto?.(null);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#B83737] hover:bg-[#FEF2F2] text-left"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Retirer la photo</span>
                        </button>
                      )}
                      {photoError && (
                        <p className="text-[11px] font-medium text-[#B83737] leading-snug">
                          {photoError}
                        </p>
                      )}
                    </div>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => selectSection('settings')}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold hover:bg-[#F4F7FA] text-left"
                  >
                    <Settings className="w-4 h-4 text-[#1261C9]" />
                    <span>Paramètres boutique</span>
                  </button>
                  {props.onLockShopNow && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        props.onLockShopNow?.();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold hover:bg-[#F4F7FA] text-left"
                    >
                      <Lock className="w-4 h-4 text-[#E87500]" />
                      <span>Verrouiller la boutique</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      (props.onRequestExit ?? props.onBackToPublic)();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold hover:bg-[#F4F7FA] text-left"
                  >
                    <LogOut className="w-4 h-4 text-[#5A6B7C]" />
                    <span>Retour au site public</span>
                  </button>
                  {props.cloudUserEmail && props.onSignOutCloud && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void props.onSignOutCloud?.();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-bold text-[#B83737] hover:bg-[#FEF2F2] text-left border-t border-[#E6ECF2]"
                    >
                      <span>Déconnexion Cloud</span>
                    </button>
                  )}
                  {!props.cloudUserEmail && props.onSignOutLocal && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void props.onSignOutLocal?.();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-bold text-[#B83737] hover:bg-[#FEF2F2] text-left border-t border-[#E6ECF2]"
                    >
                      <span>Déconnexion (garder mes données)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 py-4 sm:py-5 pb-24 lg:pb-16 space-y-4">
          {/* Device Revoked Remote Notice (never deletes local data) */}
          {props.currentDeviceRevokedReason && (
            <div
              role="alert"
              className="rounded-xl border border-[#F5C2C2] bg-[#FEF2F2] px-4 py-3 text-xs text-[#7F1D1D] flex items-start gap-2.5 shadow-xs"
            >
              <AlertTriangle className="w-4 h-4 text-[#B83737] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Session Cloud révoquée à distance par l’administration
                </p>
                <p>
                  Motif : {props.currentDeviceRevokedReason}. Aucune donnée locale n’a été supprimée.
                </p>
              </div>
            </div>
          )}

          {/* Minimum Supported Version Warning */}
          {versionTooOld && remoteCfg && (
            <div
              role="status"
              className="rounded-xl border border-[#F2DAA3] bg-[#FFFBEB] px-4 py-3 text-xs text-[#78350F] flex flex-wrap items-center justify-between gap-2 shadow-xs"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#E87500] shrink-0 mt-0.5" />
                <p>
                  Mise à jour recommandée : version installée{' '}
                  <strong className="font-mono">{props.appVersion}</strong>, version minimale recommandée{' '}
                  <strong className="font-mono">{remoteCfg.minSupportedVersion}</strong>.
                </p>
              </div>
              {props.onStartAppUpdate && (
                <button
                  type="button"
                  onClick={props.onStartAppUpdate}
                  className="px-3 py-1.5 rounded-lg bg-[#E87500] text-white font-bold shrink-0"
                >
                  Mettre à jour
                </button>
              )}
            </div>
          )}

          {/* Maintenance Mode Banner (local sales remain usable) */}
          {remoteCfg?.maintenanceMode && (
            <div
              role="status"
              className="rounded-xl border border-[#F2DAA3] bg-[#FFFBEB] px-4 py-3 text-xs text-[#78350F] flex items-start gap-2.5 shadow-xs"
            >
              <Wrench className="w-4 h-4 text-[#E87500] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">Maintenance des services en ligne</p>
                <p>{remoteCfg.maintenanceMessage || 'Les ventes et stocks locaux restent pleinement utilisables hors ligne.'}</p>
              </div>
            </div>
          )}

          {/* Remote Announcement Banner (plain text sanitized) */}
          {visibleAnnouncement && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-xs flex items-start justify-between gap-3 shadow-xs ${
                visibleAnnouncement.severity === 'critical'
                  ? 'border-[#F5C2C2] bg-[#FEF2F2] text-[#7F1D1D]'
                  : visibleAnnouncement.severity === 'warning'
                    ? 'border-[#F2DAA3] bg-[#FFFBEB] text-[#78350F]'
                    : 'border-[#BFD8FA] bg-[#EFF6FF] text-[#071B3A]'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  {visibleAnnouncement.title && (
                    <p className="font-extrabold">{visibleAnnouncement.title}</p>
                  )}
                  {visibleAnnouncement.message && <p className="leading-relaxed">{visibleAnnouncement.message}</p>}
                </div>
              </div>
              {props.onDismissRemoteAnnouncement && props.remoteAnnouncementBanner && (
                <button
                  type="button"
                  onClick={props.onDismissRemoteAnnouncement}
                  className="px-2 py-1 text-xs font-bold underline shrink-0"
                >
                  Fermer
                </button>
              )}
            </div>
          )}

          {props.licenseSnapshot && (() => {
            const snap = props.licenseSnapshot;
            const isLifetimeSnap = snap.status === 'lifetime_active';
            const isCloneLockedSnap = snap.status === 'clone_locked';
            const isLowTimeSnap =
              snap.status === 'trial_active' &&
              snap.remainingMs > 0 &&
              snap.remainingMs <= 12 * 60 * 60 * 1000;
            return (
              <div
                role="status"
                className={`rounded-xl border px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs ${
                  isLifetimeSnap
                    ? 'border-[#BCE3CE] bg-[#EDF8F2] text-[#172B3A]'
                    : isCloneLockedSnap || !snap.isUnlocked
                      ? 'border-[#EFC2C2] bg-[#FEF2F2] text-[#7F1D1D]'
                      : isLowTimeSnap
                        ? 'border-[#F2DAA3] bg-[#FFFBEB] text-[#78350F]'
                        : 'border-[#C6DAEE] bg-[#EFF5FB] text-[#071B3A]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {isLifetimeSnap ? (
                    <ShieldCheck className="w-4 h-4 text-[#078A32] shrink-0 mt-0.5" />
                  ) : !snap.isUnlocked ? (
                    <Lock className="w-4 h-4 text-[#B83737] shrink-0 mt-0.5" />
                  ) : (
                    <Info className="w-4 h-4 text-[#1261C9] shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5 min-w-0">
                    <p className="font-bold">
                      {isLifetimeSnap
                        ? 'BOUTIKA-Pro — Accès à vie activé'
                        : isCloneLockedSnap
                          ? 'Licence verrouillée (copie détectée sur un autre appareil)'
                          : !snap.isUnlocked
                            ? 'Essai gratuit de 48 heures terminé — données conservées'
                            : isLowTimeSnap
                              ? `Essai gratuit bientôt terminé : ${snap.remainingLabel}`
                              : `Essai gratuit 48 h actif — ${snap.remainingLabel}`}
                    </p>
                    <p className="opacity-90">
                      {isLifetimeSnap
                        ? 'Aucun abonnement mensuel. Toutes les fonctions commerciales sont débloquées sur cet appareil.'
                        : isCloneLockedSnap
                          ? 'Vos données commerciales restent intactes et lisibles. Activez une licence valide pour cet appareil.'
                          : !snap.isUnlocked
                            ? 'Vos produits, ventes et clients restent consultables et exportables. Activez l’accès à vie (3 000 F CFA unique) pour reprendre les opérations.'
                            : 'Activez l’accès à vie en un seul paiement de 3 000 F CFA (Orange Money ou Max it Burkina).'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!isLifetimeSnap && (
                    <button
                      type="button"
                      onClick={() => selectSection('subscription')}
                      className="px-3.5 py-2 min-h-[36px] rounded-lg bg-[#071B3A] hover:bg-[#102B50] text-[#FFD400] font-bold transition-colors whitespace-nowrap"
                    >
                      Activer mon accès à vie
                    </button>
                  )}
                  <a
                    href={buildOwnerWhatsAppUrl(
                      `Bonjour, je découvre BOUTIKA-Pro avec ma boutique "${props.boutique.name}".`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg bg-[#16794B] hover:bg-[#12623D] text-white font-semibold transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>WhatsApp {OFFICIAL_OWNER_PHONE_DISPLAY}</span>
                  </a>
                </div>
              </div>
            );
          })()}

          {!isLocked && (
            <TrustSyncBanner
              isOnline={props.isOnline}
              isSimulatedOffline={props.isSimulatedOffline}
              isCloudMode={false}
              cloudSyncing={false}
              lastSyncedLabel={props.lastSyncedLabel}
              storageWarning={props.storageWarning}
              onOpenSettings={() => selectSection('settings')}
            />
          )}

          {!isLocked && props.cloudFallbackNotice && (
            <div
              role="status"
              className="rounded-xl border border-[#9EC0E5] bg-[#EEF5FC] px-4 py-3.5 text-xs text-[#071B3A] shadow-xs flex flex-col sm:flex-row sm:items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#1261C9] shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">{props.cloudFallbackNotice}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => selectSection('settings')}
                  className="px-3 py-1.5 min-h-[34px] rounded-lg bg-[#1261C9] hover:bg-[#0D4FA6] text-white font-semibold transition-colors"
                >
                  Paramètres
                </button>
                {props.onDismissCloudFallbackNotice && (
                  <button
                    type="button"
                    onClick={props.onDismissCloudFallbackNotice}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#9EC0E5] bg-white hover:bg-[#F4F7FA] text-[#071B3A] font-semibold transition-colors"
                  >
                    Fermer
                  </button>
                )}
              </div>
            </div>
          )}

          {!isLocked && props.digestReadyBanner && (() => {
            const banner = props.digestReadyBanner;
            const { prepared } = banner;
            const hasError = Boolean(banner.errorDetail);
            const cardBg = hasError ? '#FDF1F1' : prepared.pdfOk ? '#EDF8F2' : '#EEF5FC';
            const cardBorder = hasError ? '#EFC2C2' : prepared.pdfOk ? '#BCE3CE' : '#C4D9EE';
            const iconColor = hasError ? '#B83737' : prepared.pdfOk ? '#078A32' : '#1261C9';

            return (
              <div
                className="rounded-xl border px-4 py-3.5 space-y-3 text-xs shadow-xs"
                style={{
                  backgroundColor: cardBg,
                  borderColor: cardBorder,
                  color: '#172B3A',
                }}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <BellRing className="w-4 h-4 shrink-0 mt-0.5" style={{ color: iconColor }} />
                    <div className="space-y-1">
                      <p className="font-bold text-sm text-[#071B3A]">
                        {hasError
                          ? `Bilan quotidien de ${banner.triggeredTime} — échec de génération PDF`
                          : prepared.pdfOk
                            ? `Votre bilan quotidien (${banner.triggeredTime}) est prêt à être partagé`
                            : `Rappel bilan quotidien de ${banner.triggeredTime}`}
                      </p>
                      <p className="text-xs text-[#172B3A]">
                        {banner.errorDetail || banner.statusDetail}
                      </p>
                      {prepared.pdfOk && (
                        <p className="text-xs text-[#5A6B7C] font-mono">
                          PDF prêt : {prepared.pdfFileName} ({Math.max(1, Math.round(prepared.pdfByteLength / 1024))} Ko)
                        </p>
                      )}
                      {prepared.dataStatusNotice && (
                        <p className="mt-1 rounded-lg border border-[#F2DAA3] bg-[#FFFBEB] px-2.5 py-1.5 text-xs font-medium text-[#172B3A]">
                          {prepared.dataStatusNotice}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDigestPdfFeedback(null);
                      props.onDismissDigestBanner();
                    }}
                    className="self-end sm:self-start px-2.5 py-1 text-xs font-semibold text-[#071B3A] hover:underline shrink-0"
                  >
                    Fermer
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {props.onShareDigestPdf && (
                    <button
                      type="button"
                      onClick={() => {
                        void props.onShareDigestPdf?.().then((res) => {
                          setDigestPdfFeedback(res.message);
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-white bg-[#078A32] hover:bg-[#067029] rounded-lg transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Partager PDF sur WhatsApp</span>
                    </button>
                  )}

                  {prepared.whatsappUrl ? (
                    <a
                      href={prepared.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        setDigestPdfFeedback(null);
                        props.onMarkDigestOpened();
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-white bg-[#1261C9] hover:bg-[#0D4FA6] rounded-lg transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Ouvrir WhatsApp</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectSection('settings')}
                      className="px-3.5 py-2 min-h-[42px] text-xs font-semibold text-white bg-[#071B3A] rounded-lg"
                    >
                      Configurer le numéro (+226)
                    </button>
                  )}

                  {props.onDownloadDigestPdf && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = props.onDownloadDigestPdf?.();
                        if (res) setDigestPdfFeedback(res.message);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] text-xs font-semibold text-[#071B3A] bg-white border border-[#DCE4ED] hover:bg-[#F4F7FA] rounded-lg transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Télécharger PDF</span>
                    </button>
                  )}
                </div>

                {digestPdfFeedback && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#172B3A] bg-white border border-[#DCE4ED] rounded-lg px-2.5 py-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#1261C9] shrink-0" />
                    <span>{digestPdfFeedback}</span>
                  </p>
                )}
              </div>
            );
          })()}

          {isLocked && allowReadOnlyDashboard && section === 'dashboard' && (
            <div className="mb-4 rounded-xl border border-[#EFC2C2] bg-[#FEF2F2] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs text-[#7F1D1D]">
                <p className="font-semibold">
                  {props.billingAccessStatus === 'ESSAI_EXPIRE' || props.trialStatus?.expired
                    ? 'Essai gratuit de 48 h expiré — mode lecture seule'
                    : 'Abonnement expiré — mode lecture seule'}
                </p>
                <p>
                  Toutes vos données ({props.products.length} produits, {props.sales.length} ventes)
                  sont conservées. L’ajout de nouvelles opérations est suspendu jusqu’à activation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectSection('subscription')}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#071B3A] hover:bg-[#102B50] text-[#FFD400] text-xs font-bold shrink-0"
              >
                Voir les formules &amp; payer
              </button>
            </div>
          )}

          {isCurrentModuleDisabledByAdmin && section !== 'dashboard' && section !== 'settings' && section !== 'help' ? (
            <div className="max-w-xl mx-auto my-10 rounded-2xl border border-[#F2DAA3] bg-white p-6 sm:p-8 text-center space-y-4 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-[#FFFBEB] border border-[#F2DAA3] text-[#E87500] flex items-center justify-center mx-auto">
                <Wrench className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-display font-bold text-[#090B10]">
                Module temporairement désactivé
              </h2>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                Ce module est momentanément en pause. Toutes vos données locales sont intactes et conservées.
              </p>
              <button
                type="button"
                onClick={() => selectSection('dashboard')}
                className="px-5 py-2.5 rounded-xl bg-[#090B10] text-[#D4AF37] text-xs font-extrabold"
              >
                Revenir à l’accueil
              </button>
            </div>
          ) : isLocked &&
          section !== 'subscription' &&
          section !== 'help' &&
          section !== 'about' &&
          section !== 'settings' &&
          section !== 'reports' &&
          section !== 'products' &&
          section !== 'sales' &&
          section !== 'clients' &&
          section !== 'expenses' &&
          section !== 'orders' &&
          section !== 'stock' &&
          !(allowReadOnlyDashboard && section === 'dashboard') ? (
            <div className="max-w-xl mx-auto my-10 rounded-2xl border border-[#EFC2C2] bg-white p-6 sm:p-8 text-center space-y-4 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-[#FDF1F1] border border-[#EFC2C2] text-[#B83737] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-display font-bold text-[#071B3A]">
                {props.licenseSnapshot?.status === 'clone_locked'
                  ? 'Licence verrouillée sur cet appareil'
                  : 'Essai gratuit de 48 heures terminé'}
              </h2>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                Toutes vos données de <strong>{props.boutique.name}</strong> ({props.products.length}{' '}
                produits, {props.sales.length} ventes) sont conservées en sécurité. Activez votre
                accès à vie (paiement unique 3 000 F CFA) pour réactiver toutes les opérations.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => selectSection('subscription')}
                  className="px-5 py-3 min-h-[44px] text-sm font-bold text-[#FFD400] bg-[#071B3A] hover:bg-[#102B50] rounded-xl"
                >
                  Activer mon accès à vie
                </button>
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="rounded-xl border border-[#DCE4ED] bg-white p-8 flex items-center justify-center gap-3 text-xs text-[#5A6B7C]">
                  <div className="w-5 h-5 rounded-full border-2 border-[#071B3A] border-t-[#FFD400] animate-spin shrink-0" />
                  <span>Chargement de l’espace {currentLabel}…</span>
                </div>
              }
            >
              {section === 'dashboard' && (
                <MerchantDashboardView
                  boutique={props.boutique}
                  products={props.products}
                  sales={props.sales}
                  orders={props.orders}
                  clients={props.clients}
                  expenses={props.expenses}
                  movements={props.movements}
                  today={props.today}
                  isOnline={props.isOnline}
                  effectiveRemoteConfig={props.effectiveRemoteConfig}
                  onAskAssistant={props.onQuickSendToAssistant}
                  subscription={props.subscription}
                  currentPlan={currentPlan}
                  plansCount={props.plans.length}
                  trialStatus={props.trialStatus}
                  reminderOptedOut={props.reminderOptedOut}
                  inAppReminderVisible={props.inAppReminderVisible}
                  notificationPermission={props.notificationPermission}
                  onOptOutReminders={props.onOptOutReminders}
                  onEnableReminders={props.onEnableReminders}
                  onRequestNotificationPermission={props.onRequestNotificationPermission}
                  onDismissInAppReminder={props.onDismissInAppReminder}
                  onNavigate={selectSection}
                  investmentGoal={investmentGoal}
                  totalValidatedSalesFCFA={totalValidatedSalesFCFA}
                  celebrationActive={celebrationActive}
                  celebrationNowMs={celebrationNowMs}
                  onSaveInvestmentGoal={handleSaveInvestmentGoal}
                  onReopenCelebration={handleReopenCelebrationCard}
                  statsSlot={
                    <DashboardStats
                      products={props.products}
                      sales={props.sales}
                      onNavigate={selectSection}
                    />
                  }
                />
              )}
              {section === 'assistant' && (
                <AssistantAiView
                  boutique={props.boutique}
                  currentPlan={currentPlan}
                  isOnline={props.isOnline}
                  isSimulatedOffline={props.isSimulatedOffline}
                  onToggleSimulatedOffline={props.onToggleSimulatedOffline}
                  products={props.products}
                  sales={props.sales}
                  orders={props.orders}
                  clients={props.clients}
                  expenses={props.expenses}
                  movements={props.movements}
                  suppliers={props.suppliers}
                  memories={props.memories}
                  conversations={props.conversations}
                  usageLogs={props.usageLogs}
                  onCreateConversation={props.onCreateConversation}
                  onRenameConversation={props.onRenameConversation}
                  onAppendMessages={props.onAppendMessages}
                  onResolvePendingAction={props.onResolvePendingAction}
                  onAddMemory={props.onAddMemory}
                  onUpdateMemory={props.onUpdateMemory}
                  onToggleArchiveMemory={props.onToggleArchiveMemory}
                  onDeleteMemory={props.onDeleteMemory}
                  prefillQuery={props.assistantPrefill}
                  subscription={props.subscription}
                  payments={props.subscriptionPayments}
                  sessions={props.sessions}
                  ownerProfile={props.ownerProfile}
                  ownerWhatsAppPhone={props.digestSettings.recipientPhone}
                  today={props.today}
                  isLocalMode={!props.cloudUserEmail}
                  onRecordUnsupportedQuestion={props.onRecordUnsupportedQuestion}
                />
              )}
              {section === 'products' && (
                <BoutikaProductsView
                  boutique={props.boutique}
                  products={props.products}
                  onAddProduct={props.onAddProduct}
                  onUpdateProduct={props.onUpdateProduct}
                  onDeleteProduct={props.onDeleteProduct}
                />
              )}
              {section === 'stock' && (
                <StockManagementView
                  products={props.products}
                  movements={props.movements}
                  onRecordMovement={props.onRecordStockMovement}
                />
              )}
              {section === 'sales' && (
                <BoutikaSalesView
                  boutique={props.boutique}
                  products={props.products}
                  sales={props.sales}
                  orders={props.orders}
                  clients={props.clients}
                  trialStatus={props.trialStatus}
                  isOnline={props.isOnline}
                  today={props.today}
                  onGoToSubscription={() => selectSection('subscription')}
                  onNavigate={selectSection}
                  onUpdateOrderStatus={props.onUpdateOrderStatus}
                  onValidateSale={props.onValidateSale}
                  onCancelSale={props.onCancelSale}
                />
              )}
              {section === 'orders' && (
                <OrdersView
                  boutique={props.boutique}
                  orders={props.orders}
                  products={props.products}
                  onCreateOrder={props.onCreateOrder}
                  onUpdateOrderStatus={props.onUpdateOrderStatus}
                />
              )}
              {section === 'clients' && (
                <ClientsView
                  clients={props.clients}
                  onAddClient={props.onAddClient}
                  onRecordCreditRepayment={props.onRecordCreditRepayment}
                />
              )}
              {section === 'expenses' && (
                <ExpensesView expenses={props.expenses} onAddExpense={props.onAddExpense} />
              )}
              {section === 'reports' && (
                <ReportsView
                  boutique={props.boutique}
                  products={props.products}
                  sales={props.sales}
                  expenses={props.expenses}
                  orders={props.orders}
                  movements={props.movements}
                  clients={props.clients}
                  ownerName={props.ownerProfile.fullName || props.boutique.ownerName}
                  today={props.today}
                  digestRecipientPhone={props.digestSettings.recipientPhone}
                  isLocalMode={!props.cloudUserEmail}
                />
              )}
              {section === 'settings' && (
                <BoutiqueSettingsView
                  boutique={props.boutique}
                  sessions={props.sessions}
                  products={props.products}
                  sales={props.sales}
                  expenses={props.expenses}
                  orders={props.orders}
                  movements={props.movements}
                  clients={props.clients}
                  memories={props.memories}
                  today={props.today}
                  digestSettings={props.digestSettings}
                  digestLogs={props.digestLogs}
                  digestScheduleOutcome={props.digestScheduleOutcome}
                  ownerProfile={props.ownerProfile}
                  subscription={props.subscription}
                  currentPlan={currentPlan}
                  subscriptionPayments={props.subscriptionPayments}
                  creditsUsedThisMonth={creditsUsedThisMonth}
                  onSaveOwnerProfile={props.onSaveOwnerProfile}
                  onGoToSubscription={() => selectSection('subscription')}
                  onSaveBoutique={props.onUpdateBoutique}
                  onRevokeOtherSessions={props.onRevokeOtherSessions}
                  onChangeDigestSettings={props.onChangeDigestSettings}
                  onRecordDigestAction={props.onRecordDigestAction}
                  onSyncDigestSchedule={props.onSyncDigestSchedule}
                  onTestDigestNotification={props.onTestDigestNotification}
                  onResetLocalShop={props.onResetLocalShop}
                  isCloudMode={Boolean(props.cloudUserEmail)}
                  cloudUserEmail={props.cloudUserEmail}
                  isOnline={props.isOnline}
                  isSimulatedOffline={props.isSimulatedOffline}
                  onToggleSimulatedOffline={props.onToggleSimulatedOffline}
                  storageWarning={props.storageWarning}
                  onBackupLocalShopToCloud={props.onBackupLocalShopToCloud}
                  latestAppVersion={props.latestAppVersion}
                  apkDownloadUrl={props.apkDownloadUrl}
                  onStartAppUpdate={props.onStartAppUpdate}
                  shopLockConfig={props.shopLockConfig}
                  onUpdateShopLock={props.onUpdateShopLock}
                  onLockShopNow={props.onLockShopNow}
                  onStartBlankShop={props.onStartBlankShop}
                  onExportBackup={props.onExportBackup}
                  onRestoreBackup={props.onRestoreBackup}
                  localAccount={props.localAccount}
                  lastBackupAt={props.lastBackupAt}
                  conversations={props.conversations}
                  usageLogs={props.usageLogs}
                  unsupportedQuestions={props.unsupportedQuestions}
                  onMarkBackupExported={props.onMarkBackupExported}
                  onRestoreEncryptedBundle={props.onRestoreEncryptedBundle}
                  onDirectShopReceived={props.onDirectShopReceived}
                  onRequestGoogleReconnect={props.onRequestGoogleReconnect}
                  notificationPermission={props.notificationPermission}
                  onRequestNotificationPermission={props.onRequestNotificationPermission}
                  onChangeLocalAccountPin={props.onChangeLocalAccountPin}
                  localAccountsSummary={props.localAccountsSummary}
                  onSwitchLocalProfile={props.onSwitchLocalProfile}
                  onOpenAbout={() => selectSection('about')}
                />
              )}
              {section === 'subscription' && (
                <SubscriptionView
                  plans={props.plans}
                  subscription={props.subscription}
                  payments={props.subscriptionPayments}
                  boutique={props.boutique}
                  today={props.today}
                  isCloudMode={false}
                  publicPaymentConfig={props.publicPaymentConfig}
                  merchantProfile={props.merchantBillingProfile}
                  merchantTrial={props.merchantBillingTrial}
                  billingPaymentRequests={props.billingPaymentRequests}
                  serverNowMs={props.serverNowMs}
                  serverClockSynced={props.serverClockSynced}
                  onSubmitPaymentRequest={props.onSubmitPaymentRequest}
                  onInitializeMerchantProfile={props.onInitializeMerchantProfile}
                  reminderOptedOut={props.reminderOptedOut}
                  notificationPermission={props.notificationPermission}
                  onOptOutReminders={props.onOptOutReminders}
                  onEnableReminders={props.onEnableReminders}
                  onRequestNotificationPermission={props.onRequestNotificationPermission}
                  onChangeSubscriptionStatus={props.onChangeSubscriptionStatus}
                  onRenewSubscription={props.onRenewSubscription}
                  licenseSnapshot={props.licenseSnapshot}
                  onRecordOrangeMoneyPayment={props.onRecordOrangeMoneyPayment}
                  onActivateLifetimeLicenseWithCode={props.onActivateLifetimeLicenseWithCode}
                  onCheckRemoteActivation={props.onCheckRemoteActivation}
                  onRefreshLicense={props.onRefreshLicense}
                  onExportBackup={props.onExportBackup}
                />
              )}
              {section === 'help' && (
                <HelpSupportView
                  boutique={props.boutique}
                  isCloudMode={Boolean(props.cloudUserEmail)}
                  isOnline={props.isOnline}
                  subscription={props.subscription}
                  supportThread={props.supportThread}
                  messages={props.supportMessages ?? []}
                  messagesLoading={props.supportMessagesLoading}
                  onSendMessage={
                    props.onSendSupportMessage ??
                    (async () => {
                      throw new Error('Messagerie Cloud indisponible en mode hors ligne.');
                    })
                  }
                  onMarkRead={props.onMarkSupportRead}
                  onGoToSettings={() => selectSection('settings')}
                  onRequestGoogleReconnect={props.onRequestGoogleReconnect}
                />
              )}
              {section === 'about' && (
                <AboutBoutikaView
                  appVersion={props.appVersion}
                  licenseSnapshot={props.licenseSnapshot}
                  onGoToSettings={() => selectSection('settings')}
                  onGoToSubscription={() => selectSection('subscription')}
                />
              )}
            </Suspense>
          )}
        </main>

        {/* Bottom Status Bar (Desktop, matching mockup) */}
        <footer className="hidden lg:flex items-center justify-between gap-4 px-6 py-3 bg-[#071B3A] text-white border-t border-[#14305A] text-xs shrink-0">
          <div className="flex items-center gap-5 min-w-0">
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" />
              <span className="text-[#DCE6F5]">Dernière sauvegarde :</span>
              <strong className="text-[#7EF7B2] font-semibold">
                {formatBackupShortLabel(props.lastBackupAt, props.lastSyncedLabel)}
              </strong>
            </span>
            <span className="w-px h-4 bg-[#24466B]" aria-hidden="true" />
            <span className="inline-flex items-center gap-2 truncate text-[#DCE6F5]">
              <ShieldCheck className="w-4 h-4 text-white shrink-0" />
              <span className="truncate">{accountLabel}</span>
            </span>
          </div>
          <p className="italic font-semibold text-[#E8EEF6] whitespace-nowrap shrink-0">
            BOUTIKA <span className="text-[#FFD400]">AI</span> — Gestion commerciale autonome !
          </p>
        </footer>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      {!isLocked && (
        <nav
          aria-label="Navigation rapide mobile"
          className="fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-[#071B3A] border-t border-[#14305A] shadow-lg grid grid-cols-5"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {[
            { id: 'dashboard' as MerchantSection, label: 'Accueil', icon: <Home className="w-5 h-5" /> },
            { id: 'sales' as MerchantSection, label: 'Ventes', icon: <ShoppingCart className="w-5 h-5" /> },
            { id: 'products' as MerchantSection, label: 'Produits', icon: <Package className="w-5 h-5" /> },
            { id: 'assistant' as MerchantSection, label: 'IA', icon: <Bot className="w-5 h-5" /> },
          ].map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectSection(tab.id)}
                className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors ${
                  active ? 'text-[#FFD400]' : 'text-[#C5D6EC]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold text-[#C5D6EC]"
          >
            <Menu className="w-5 h-5" />
            <span>Menu</span>
          </button>
        </nav>
      )}

      {!isLocked && section !== 'assistant' && (
        <QuickAccessFab
          boutique={props.boutique}
          products={props.products}
          sales={props.sales}
          expenses={props.expenses}
          today={props.today}
          isOnline={props.isOnline}
          quotaExhausted={quotaExhausted}
          isLocalMode={!props.cloudUserEmail}
          onNavigate={selectSection}
          onSendToAssistant={props.onQuickSendToAssistant}
        />
      )}

      {investmentGoal && !investmentGoal.onboardingCompleted && (
        <PostSignupGoalModal
          boutiqueName={props.boutique.name}
          currency={props.boutique.currency}
          onComplete={handleCompletePostSignupPrompt}
        />
      )}

      {celebrationActive &&
        investmentGoal &&
        investmentGoal.targetAmountFCFA &&
        investmentGoal.celebrationEndsAtMs && (
          <InvestmentCelebrationOverlay
            boutiqueName={props.boutique.name}
            targetAmountFCFA={investmentGoal.targetAmountFCFA}
            celebrationEndsAtMs={investmentGoal.celebrationEndsAtMs}
            nowMs={celebrationNowMs}
            messageDismissed={Boolean(investmentGoal.messageDismissed)}
            onDismissCard={handleDismissCelebrationCard}
            onReopenCard={handleReopenCelebrationCard}
          />
        )}
    </div>
  );
};
