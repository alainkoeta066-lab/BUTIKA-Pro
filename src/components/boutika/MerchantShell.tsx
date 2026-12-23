import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import {
  BarChart3,
  BellRing,
  Bot,
  Boxes,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  Info,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Receipt,
  Settings,
  Share2,
  ShoppingCart,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { evaluateAiQuotaStatus } from '../../utils/aiQuotas';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import type { DateKey } from '../../utils/bilan';
import type { DailyActionsReport } from '../../utils/boutiqueKnowledge';
import type { DailyDigestSettings } from '../../utils/digestSchedule';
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
import { SUPPORT_HOURS_SHORT_HINT } from '../../utils/supportSchedule';
import type { FullEncryptedShopBundle } from '../../utils/encryptedBackup';
import type { DirectTransferPanelProps } from './DirectShopTransferPanel';
import type { RestoreBackupMode } from './LocalBackupRestorePanel';
import { BoutikaLogo, BoutiqueEmblem } from './BoutikaLogo';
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

export interface DigestReadyBannerData {
  prepared: PreparedDigestBundle;
  triggeredTime: string;
  statusDetail: string;
  errorDetail?: string;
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
}

const OPERATIONS_ITEMS: { id: MerchantSection; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
  { id: 'sales', label: 'Ventes', icon: <ShoppingCart className="w-4 h-4 shrink-0" /> },
  { id: 'assistant', label: 'Assistant IA', icon: <Bot className="w-4 h-4 shrink-0" /> },
  { id: 'products', label: 'Produits', icon: <Package className="w-4 h-4 shrink-0" /> },
  { id: 'stock', label: 'Gestion du stock', icon: <Boxes className="w-4 h-4 shrink-0" /> },
  { id: 'orders', label: 'Commandes', icon: <ClipboardList className="w-4 h-4 shrink-0" /> },
  { id: 'clients', label: 'Clients', icon: <Users className="w-4 h-4 shrink-0" /> },
  { id: 'expenses', label: 'Dépenses', icon: <Receipt className="w-4 h-4 shrink-0" /> },
];

const MANAGEMENT_ITEMS: { id: MerchantSection; label: string; icon: React.ReactNode }[] = [
  { id: 'reports', label: 'Rapports', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
  { id: 'settings', label: 'Paramètres & infos boutique', icon: <Settings className="w-4 h-4 shrink-0" /> },
  { id: 'subscription', label: 'Mon abonnement', icon: <CreditCard className="w-4 h-4 shrink-0" /> },
  { id: 'help', label: 'Aide / Contacter l’Admin', icon: <LifeBuoy className="w-4 h-4 shrink-0" /> },
];

const ALL_SIDEBAR_ITEMS = [...OPERATIONS_ITEMS, ...MANAGEMENT_ITEMS];

export const MerchantShell: React.FC<Props> = (props) => {
  const [internalSection, setInternalSection] = useState<MerchantSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [digestPdfFeedback, setDigestPdfFeedback] = useState<string | null>(null);
  const [investmentGoal, setInvestmentGoal] = useState<InvestmentGoalRecord | null>(() =>
    loadInvestmentGoal(props.boutique.id),
  );
  const [celebrationNowMs, setCelebrationNowMs] = useState<number>(() => Date.now());

  const totalValidatedSalesFCFA = useMemo(
    () => computeValidatedSalesTotal(props.sales),
    [props.sales],
  );

  // Charger l'objectif d'investissement lors d'un changement de boutique
  useEffect(() => {
    setInvestmentGoal(loadInvestmentGoal(props.boutique.id));
  }, [props.boutique.id]);

  // Déclencher la célébration fleurie (5h) dès que la somme investie est atteinte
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

  // Actualiser le compte à rebours des 5h sans surcharger la batterie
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
    props.billingAccessStatus != null &&
    props.billingAccessStatus !== 'ESSAI_ACTIF' &&
    props.billingAccessStatus !== 'ABONNEMENT_ACTIF';
  const isLocked =
    Boolean(props.trialStatus?.expired) ||
    props.subscription.status !== 'Actif' ||
    billingExpiredOrPending;
  const allowReadOnlyDashboard =
    isLocked &&
    (props.billingAccessStatus === 'ESSAI_EXPIRE' ||
      props.billingAccessStatus === 'ABONNEMENT_EXPIRE' ||
      Boolean(props.trialStatus?.expired) ||
      props.subscription.status === 'Expiré');
  const currentPlan =
    props.plans.find((p) => p.id === props.subscription.planId) || props.plans[2] || props.plans[0];
  const currentLabel = ALL_SIDEBAR_ITEMS.find((i) => i.id === section)?.label || 'Tableau de bord';
  const creditsUsedThisMonth = props.usageLogs.reduce((sum, u) => sum + u.creditsUsed, 0);
  const quotaStatus = evaluateAiQuotaStatus({
    usageLogs: props.usageLogs,
    plan: currentPlan,
    today: props.today,
  });
  const quotaExhausted = quotaStatus.exhausted;

  const selectSection = (next: MerchantSection) => {
    setSection(next);
    setMobileNavOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-[#0F2336] flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0B1F33] text-[#DCE6F2] border-r border-[#16314E] z-30">
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#16314E] shrink-0">
          <BoutikaLogo dark />
        </div>

        <div className="mx-3 mt-3.5 mb-2 px-3.5 py-3 rounded-xl bg-[#102944] border border-[#24466B] flex items-center gap-3 shrink-0">
          <BoutiqueEmblem preset={props.boutique.logoPreset} size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-display font-bold text-white truncate">
              {props.boutique.name}
            </p>
            <p className="text-[11px] text-[#B8CBE0] truncate mt-0.5">
              {currentPlan.name} ·{' '}
              <span
                className={
                  props.subscription.status === 'Actif'
                    ? 'text-[#6FE3B2] font-semibold'
                    : 'text-[#E7C675] font-semibold'
                }
              >
                {props.subscription.status}
              </span>
            </p>
          </div>
        </div>

        <nav
          aria-label="Navigation boutique"
          className="flex-1 px-3 py-2 flex flex-col justify-between overflow-y-auto"
        >
          <div className="space-y-0.5">
            <p className="px-3 pt-2 pb-1.5 text-[11px] font-semibold tracking-wide text-[#8CA8C6]">
              Opérations
            </p>
            {OPERATIONS_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1D5CA4] text-white font-semibold shadow-xs'
                      : 'text-[#CFE0F0] hover:bg-[#132E4A] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? 'text-[#DFBE6D]' : 'text-[#8FAAC6]'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'assistant' && !props.isOnline && (
                    <WifiOff className="w-3.5 h-3.5 text-[#E7C675] shrink-0" />
                  )}
                </button>
              );
            })}

            <div className="pt-3 pb-1.5 mt-2 border-t border-[#16314E]">
              <p className="px-3 text-[11px] font-semibold tracking-wide text-[#8CA8C6]">
                Gestion &amp; Pilotage
              </p>
            </div>

            {MANAGEMENT_ITEMS.map((item) => {
              const active = section === item.id;
              const unreadSupport =
                item.id === 'help' ? Math.max(0, props.supportUnreadCount ?? 0) : 0;
              return (
                <div key={item.id}>
                  <button
                    type="button"
                    onClick={() => selectSection(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#1D5CA4] text-white font-semibold shadow-xs'
                        : 'text-[#CFE0F0] hover:bg-[#132E4A] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className={active ? 'text-[#DFBE6D]' : 'text-[#8FAAC6]'}>{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    {unreadSupport > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-[#B83737] text-white text-[11px] font-bold font-mono shrink-0">
                        {unreadSupport}
                      </span>
                    )}
                  </button>
                  {item.id === 'help' && (
                    <p className="px-3 pt-0.5 pb-1 text-[11px] text-[#8CA8C6]">
                      Indice : {SUPPORT_HOURS_SHORT_HINT}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </nav>

        <div className="p-3 border-t border-[#16314E] shrink-0 text-xs space-y-1.5">
          {props.cloudUserEmail ? (
            <p className="px-3 py-1 text-xs font-medium text-[#6FE3B2] truncate">
              Cloud : {props.cloudUserEmail}
            </p>
          ) : (
            <p className="px-3 py-1 text-xs font-medium text-[#DFBE6D] truncate">
              Compte local · {props.localAccount?.phoneDisplay || props.boutique.phone || 'Appareil'}
            </p>
          )}
          <button
            type="button"
            onClick={props.onRequestExit ?? props.onBackToPublic}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[#B8CBE0] hover:text-white hover:bg-[#16314E] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Quitter vers le site public</span>
          </button>
          {props.cloudUserEmail && props.onSignOutCloud && (
            <button
              type="button"
              onClick={() => void props.onSignOutCloud?.()}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[#E7C675] hover:text-white hover:bg-[#16314E] transition-colors whitespace-nowrap"
            >
              <span>Déconnexion Cloud</span>
            </button>
          )}
          {!props.cloudUserEmail && props.onSignOutLocal && (
            <button
              type="button"
              onClick={() => void props.onSignOutLocal?.()}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[#E7C675] hover:text-white hover:bg-[#16314E] transition-colors whitespace-nowrap"
            >
              <span>Se déconnecter (garder mes données)</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0"
            style={{ backgroundColor: 'rgba(11, 31, 51, 0.65)' }}
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0B1F33] text-[#DCE4ED] border-r border-[#16314E] flex flex-col h-full z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#16314E] shrink-0">
              <BoutikaLogo dark />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Fermer le menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#B8CBE0] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto overscroll-contain">
              <p className="px-3 pt-1 pb-1 text-xs font-semibold text-[#8CA8C6]">
                Opérations
              </p>
              {OPERATIONS_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium ${
                    section === item.id
                      ? 'bg-[#1D5CA4] text-white font-semibold'
                      : 'text-[#CFE0F0] hover:bg-[#16314E]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'assistant' && !props.isOnline && (
                    <WifiOff className="w-4 h-4 text-[#E7C675] shrink-0" />
                  )}
                </button>
              ))}
              <div className="pt-3 pb-1 mt-2 border-t border-[#16314E]">
                <p className="px-3 text-xs font-semibold text-[#8CA8C6]">
                  Gestion &amp; Pilotage
                </p>
              </div>
              {MANAGEMENT_ITEMS.map((item) => {
                const unreadSupport =
                  item.id === 'help' ? Math.max(0, props.supportUnreadCount ?? 0) : 0;
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectSection(item.id)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium ${
                        section === item.id
                          ? 'bg-[#1D5CA4] text-white font-semibold'
                          : 'text-[#CFE0F0] hover:bg-[#16314E]'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {unreadSupport > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#B83737] text-white text-xs font-bold font-mono shrink-0">
                          {unreadSupport}
                        </span>
                      )}
                    </button>
                    {item.id === 'help' && (
                      <p className="px-3 pt-0.5 pb-1 text-xs text-[#8CA8C6]">
                        Indice : {SUPPORT_HOURS_SHORT_HINT}
                      </p>
                    )}
                  </div>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#16314E] text-xs shrink-0 space-y-1.5">
              {props.cloudUserEmail ? (
                <p className="px-3 py-1 text-xs font-medium text-[#6FE3B2] truncate">
                  Cloud : {props.cloudUserEmail}
                </p>
              ) : (
                <p className="px-3 py-1 text-xs font-medium text-[#DFBE6D] truncate">
                  Compte local · {props.localAccount?.phoneDisplay || props.boutique.phone || 'Appareil'}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  (props.onRequestExit ?? props.onBackToPublic)();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#CFE0F0] hover:text-white rounded-lg"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Quitter vers le site public</span>
              </button>
              {props.cloudUserEmail && props.onSignOutCloud && (
                <button
                  type="button"
                  onClick={() => void props.onSignOutCloud?.()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#E7C675] hover:text-white hover:bg-[#16314E] rounded-lg"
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
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#E7C675] hover:text-white hover:bg-[#16314E] rounded-lg"
                >
                  <span>Se déconnecter (garder mes données)</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Content column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pt-14 sm:pt-16">
        <header className="fixed top-0 left-0 right-0 lg:left-64 z-30 h-14 sm:h-16 bg-white border-b border-[#DCE4ED] px-3 sm:px-6 flex items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-[#DCE4ED] bg-white text-[#0B1F33] hover:bg-[#F1F5F9] shrink-0"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#5A6B7C] truncate">
                {props.boutique.name}
              </p>
              <h1 className="text-sm sm:text-base font-display font-bold text-[#0B1F33] truncate">
                {currentLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isLocked && section !== 'sales' && (
              <button
                type="button"
                onClick={() => selectSection('sales')}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                <span>Vente</span>
              </button>
            )}
            {props.onLockShopNow && (
              <button
                type="button"
                onClick={props.onLockShopNow}
                title="Fermer la boutique à clé"
                aria-label="Fermer la boutique à clé"
                className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-[#0F2336] bg-[#F1F5F9] hover:bg-[#E4EBF3] border border-[#DCE4ED] rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-[#B98E2F] shrink-0" />
                <span className="hidden sm:inline">Verrouiller</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => selectSection('assistant')}
              aria-label="Assistant IA"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 min-h-[44px] sm:min-h-[40px] text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#132E4A] rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              {props.isOnline ? (
                <Bot className="w-3.5 h-3.5 text-[#DFBE6D] shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-[#E7C675] shrink-0" />
              )}
              <span className="hidden sm:inline">Assistant IA</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-28 lg:pb-16 space-y-5">
          {!isLocked && (
            <TrustSyncBanner
              isOnline={props.isOnline}
              isSimulatedOffline={props.isSimulatedOffline}
              isCloudMode={Boolean(props.cloudUserEmail)}
              cloudSyncing={props.cloudSyncing}
              lastSyncedLabel={props.lastSyncedLabel}
              storageWarning={props.storageWarning}
              onOpenSettings={() => selectSection('settings')}
            />
          )}

          {!isLocked && props.cloudFallbackNotice && (
            <div
              role="status"
              className="rounded-xl border border-[#9EC0E5] bg-[#EEF5FC] px-4 py-3.5 text-xs text-[#0B1F33] shadow-xs flex flex-col sm:flex-row sm:items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#1D5CA4] shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">{props.cloudFallbackNotice}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => selectSection('settings')}
                  className="px-3 py-1.5 min-h-[34px] rounded-lg bg-[#1D5CA4] hover:bg-[#174B87] text-white font-semibold transition-colors"
                >
                  Paramètres
                </button>
                {props.onDismissCloudFallbackNotice && (
                  <button
                    type="button"
                    onClick={props.onDismissCloudFallbackNotice}
                    className="px-2.5 py-1.5 min-h-[34px] rounded-lg border border-[#9EC0E5] bg-white hover:bg-[#F1F5F9] text-[#0B1F33] font-semibold transition-colors"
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
            const iconColor = hasError ? '#B83737' : prepared.pdfOk ? '#16794B' : '#1D5CA4';

            return (
              <div
                className="rounded-xl border px-4 py-3.5 space-y-3 text-xs shadow-xs"
                style={{
                  backgroundColor: cardBg,
                  borderColor: cardBorder,
                  color: '#0F2336',
                }}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <BellRing
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: iconColor }}
                    />
                    <div className="space-y-1">
                      <p className="font-bold text-sm text-[#0B1F33]">
                        {hasError
                          ? `Bilan quotidien de ${banner.triggeredTime} — échec de génération PDF`
                          : prepared.pdfOk
                            ? `Votre bilan quotidien (${banner.triggeredTime}) est prêt à être partagé`
                            : `Rappel bilan quotidien de ${banner.triggeredTime}`}
                      </p>
                      <p className="text-xs text-[#0F2336]">
                        {banner.errorDetail || banner.statusDetail}
                      </p>
                      {prepared.pdfOk && (
                        <p className="text-xs text-[#5A6B7C] font-mono">
                          PDF prêt : {prepared.pdfFileName} ({Math.max(1, Math.round(prepared.pdfByteLength / 1024))} Ko)
                        </p>
                      )}
                      {prepared.dataStatusNotice && (
                        <p className="mt-1 rounded-lg border border-[#F2DAA3] bg-[#FFFBEB] px-2.5 py-1.5 text-xs font-medium text-[#0F2336]">
                          {prepared.dataStatusNotice}
                        </p>
                      )}
                      <p className="text-xs text-[#5A6B7C]">
                        Aucun envoi automatique sans votre accord : touchez « Partager PDF sur WhatsApp », choisissez le destinataire et confirmez vous-même l’envoi.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDigestPdfFeedback(null);
                      props.onDismissDigestBanner();
                    }}
                    className="self-end sm:self-start px-2.5 py-1 text-xs font-semibold text-[#0B1F33] hover:underline shrink-0"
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
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-lg transition-colors"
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
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#1D5CA4] hover:bg-[#174B87] rounded-lg transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>Ouvrir WhatsApp (message texte)</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectSection('settings')}
                      className="px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#081726] rounded-lg transition-colors"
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
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] text-xs font-semibold text-[#0B1F33] bg-white border border-[#DCE4ED] hover:bg-[#F1F5F9] rounded-lg transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Télécharger PDF</span>
                    </button>
                  )}
                </div>

                {digestPdfFeedback && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F2336] bg-white border border-[#DCE4ED] rounded-lg px-2.5 py-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#1D5CA4] shrink-0" />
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
                  sont conservées. L’ajout de nouvelles ventes, produits, commandes et dépenses est
                  suspendu jusqu’à activation d’un abonnement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => selectSection('subscription')}
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#0B1F33] hover:bg-[#081726] text-white text-xs font-semibold shrink-0"
              >
                Voir les formules &amp; payer
              </button>
            </div>
          )}

          {isLocked &&
          section !== 'subscription' &&
          section !== 'help' &&
          !(allowReadOnlyDashboard && section === 'dashboard') ? (
            <div className="max-w-xl mx-auto my-10 rounded-xl border border-[#EFC2C2] bg-white p-6 sm:p-8 text-center space-y-4 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-[#FDF1F1] border border-[#EFC2C2] text-[#B83737] flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-display font-bold text-[#0B1F33]">
                {props.billingAccessStatus === 'ESSAI_EN_ATTENTE'
                  ? 'Demande d’essai gratuit (48 h) en attente d’autorisation'
                  : props.billingAccessStatus === 'INSCRIPTION_EN_ATTENTE'
                    ? 'Inscription en attente de validation Admin'
                    : props.billingAccessStatus === 'COMPTE_REFUSE'
                      ? 'Accès refusé par l’administration'
                      : props.billingAccessStatus === 'COMPTE_SUSPENDU' ||
                          props.subscription.status === 'Suspendu'
                        ? 'Compte suspendu temporairement'
                        : props.subscription.status === 'En attente de paiement'
                          ? 'Abonnement en attente de validation Admin'
                          : props.billingAccessStatus === 'ESSAI_EXPIRE' ||
                              (props.trialStatus?.isTrial && props.trialStatus?.expired)
                            ? 'Essai gratuit de 48 heures terminé'
                            : `Accès restreint · Abonnement ${props.subscription.status.toLowerCase()}`}
              </h2>
              <p className="text-sm text-[#5A6B7C] leading-relaxed">
                {props.billingAccessStatus === 'ESSAI_EN_ATTENTE' ? (
                  <>
                    Votre demande d’essai gratuit pour <strong>{props.boutique.name}</strong> est
                    bien enregistrée. Un administrateur BOUTIKA doit autoriser votre période
                    d’essai de 48 h avant l’activation de votre espace de vente.
                  </>
                ) : props.subscription.status === 'En attente de paiement' ? (
                  <>
                    Votre demande pour <strong>{props.boutique.name}</strong> ({currentPlan.name})
                    est bien enregistrée en attente de confirmation. L’administrateur débloquera
                    l’accès automatiquement dès vérification de votre règlement Mobile Money.
                  </>
                ) : props.billingAccessStatus === 'ESSAI_EXPIRE' ||
                  (props.trialStatus?.isTrial && props.trialStatus?.expired) ? (
                  <>
                    Essai gratuit de 48 h terminé — toutes vos données de{' '}
                    <strong>{props.boutique.name}</strong> ({props.products.length} produits,{' '}
                    {props.sales.length} ventes) sont conservées en sécurité. Activez une formule
                    payante pour enregistrer de nouvelles ventes, produits, commandes ou dépenses.
                  </>
                ) : (
                  <>
                    Les données de <strong>{props.boutique.name}</strong> ({props.products.length}{' '}
                    produits, {props.sales.length} ventes) sont intactes et conservées. Renouvelez
                    votre formule ({formatFCFA(currentPlan.priceFCFA)}/mois) pour débloquer votre
                    espace opérationnel.
                  </>
                )}
              </p>
              {(props.supportUnreadCount ?? 0) > 0 && (
                <div className="rounded-lg border border-[#F2DAA3] bg-[#FFFBEB] px-3.5 py-2 text-xs font-semibold text-[#0B1F33]">
                  Vous avez {props.supportUnreadCount} message(s) privé(s) de l’Administration BOUTIKA.
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => selectSection('subscription')}
                  className="px-5 py-3 min-h-[46px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#081726] rounded-lg"
                >
                  {props.subscription.status === 'En attente de paiement' ||
                  props.billingAccessStatus === 'ESSAI_EN_ATTENTE'
                    ? 'Voir mon abonnement & paiements'
                    : props.billingAccessStatus === 'ESSAI_EXPIRE' ||
                        (props.trialStatus?.isTrial && props.trialStatus?.expired)
                      ? 'Choisir un abonnement'
                      : 'Renouveler mon abonnement'}
                </button>
                <button
                  type="button"
                  onClick={() => selectSection('help')}
                  className="inline-flex items-center gap-2 px-4 py-3 min-h-[46px] text-sm font-semibold text-[#0B1F33] bg-[#F1F5F9] hover:bg-[#DCE4ED] border border-[#DCE4ED] rounded-lg"
                >
                  <LifeBuoy className="w-4 h-4 text-[#1D5CA4]" />
                  <span>Contacter l’Admin ({SUPPORT_HOURS_SHORT_HINT})</span>
                </button>
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="rounded-xl border border-[#DCE4ED] bg-white p-8 flex items-center justify-center gap-3 text-xs text-[#5A6B7C]">
                  <div className="w-5 h-5 rounded-full border-2 border-[#0B1F33] border-t-[#1D5CA4] animate-spin shrink-0" />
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
                  expenses={props.expenses}
                  movements={props.movements}
                  today={props.today}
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
                />
              )}
              {section === 'subscription' && (
                <SubscriptionView
                  plans={props.plans}
                  subscription={props.subscription}
                  payments={props.subscriptionPayments}
                  boutique={props.boutique}
                  today={props.today}
                  isCloudMode={Boolean(props.cloudUserEmail)}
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
            </Suspense>
          )}
        </main>
      </div>

      {/* Barre de navigation mobile basse (ergonomie à une main Android) */}
      {!isLocked && (
        <nav
          aria-label="Navigation rapide mobile"
          className="fixed bottom-0 left-0 right-0 z-30 lg:hidden bg-white border-t border-[#DCE4ED] shadow-md grid grid-cols-5"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          {[
            { id: 'dashboard' as MerchantSection, label: 'Accueil', icon: <LayoutDashboard className="w-5 h-5" /> },
            { id: 'sales' as MerchantSection, label: 'Ventes', icon: <ShoppingCart className="w-5 h-5" /> },
            { id: 'products' as MerchantSection, label: 'Produits', icon: <Package className="w-5 h-5" /> },
            { id: 'stock' as MerchantSection, label: 'Stock', icon: <Boxes className="w-5 h-5" /> },
          ].map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectSection(tab.id)}
                className={`min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#0B1F33] font-bold' : 'text-[#5A6B7C]'
                }`}
              >
                <span className={active ? 'text-[#1D5CA4]' : 'text-[#738699]'}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="min-h-[54px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-[#5A6B7C]"
          >
            <Menu className="w-5 h-5 text-[#738699]" />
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
