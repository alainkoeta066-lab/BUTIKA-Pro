import React, { useState } from 'react';
import {
  BarChart3,
  BellRing,
  Bot,
  Boxes,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { evaluateAiQuotaStatus } from '../../utils/aiQuotas';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import type { DateKey } from '../../utils/bilan';
import type { DailyDigestSettings } from '../../utils/digestSchedule';
import type { ShopLockConfig } from '../../utils/shopLock';
import type { TrialAccessStatus } from '../../utils/trialLimits';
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
  MerchantSection,
  OwnerProfileRecord,
  PaymentMethodBF,
  PlanId,
  SaleLineItem,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
} from '../../types/boutika';
import { BoutikaLogo, BoutiqueEmblem } from './BoutikaLogo';
import { DashboardStats } from './DashboardStats';
import { MerchantDashboardView } from './MerchantDashboardView';
import { AssistantAiView } from './AssistantAiView';
import { BoutikaProductsView } from './BoutikaProductsView';
import { StockManagementView } from './StockManagementView';
import { BoutikaSalesView } from './BoutikaSalesView';
import { ClientsView, ExpensesView, OrdersView } from './OrdersClientsExpensesViews';
import {
  BoutiqueSettingsView,
  ReportsView,
  SubscriptionView,
} from './ReportsSettingsSubViews';
import { QuickAccessFab } from './QuickAccessFab';

interface Props {
  boutique: BoutiqueProfile;
  plans: SubscriptionPlan[];
  subscription: SubscriptionRecord;
  subscriptionPayments: SubscriptionPayment[];
  isOnline: boolean;
  isSimulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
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
  digestReadyBanner: { message: string; whatsappUrl: string | null } | null;
  onDismissDigestBanner: () => void;
  onMarkDigestOpened: () => void;
  onChangeDigestSettings: (next: DailyDigestSettings) => void;
  onRecordDigestAction: (params: {
    dateKey: DateKey;
    recipientPhone: string;
    periodsLabel: string;
    message: string;
    status: DigestLogStatus;
  }) => void;
  onResetDemo: () => void;
  storageWarning: boolean;
  assistantPrefill: { id: number; text: string } | null;
  onQuickSendToAssistant: (phrase: string) => void;
  ownerProfile: OwnerProfileRecord;
  onSaveOwnerProfile: (nextOwner: OwnerProfileRecord, syncWhatsAppPhone: string) => void;
  onRecordUnsupportedQuestion?: (text: string, closestSamples: string[]) => void;
  cloudUserEmail?: string | null;
  onSignOutCloud?: () => Promise<void>;
  onStartBlankShop?: (input: Omit<BlankShopInput, 'today'>) => void;
  onExportBackup?: () => void;
  onRestoreBackup?: (rawJson: string) => ParseBackupResult;
  trialStatus?: TrialAccessStatus;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  shopLockConfig?: ShopLockConfig;
  onUpdateShopLock?: (next: ShopLockConfig) => void;
  onLockShopNow?: () => void;
  onRequestExit?: () => void;
  reminderOptedOut?: boolean;
  inAppReminderVisible?: boolean;
  notificationPermission?: 'granted' | 'denied' | 'default' | 'unsupported';
  onOptOutReminders?: () => void;
  onEnableReminders?: () => void;
  onRequestNotificationPermission?: () => void;
  onDismissInAppReminder?: () => void;
}

const OPERATIONS_ITEMS: { id: MerchantSection; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
  { id: 'assistant', label: 'Assistant IA', icon: <Bot className="w-4 h-4 shrink-0" /> },
  { id: 'products', label: 'Produits', icon: <Package className="w-4 h-4 shrink-0" /> },
  { id: 'stock', label: 'Gestion du stock', icon: <Boxes className="w-4 h-4 shrink-0" /> },
  { id: 'sales', label: 'Ventes', icon: <ShoppingCart className="w-4 h-4 shrink-0" /> },
  { id: 'orders', label: 'Commandes', icon: <ClipboardList className="w-4 h-4 shrink-0" /> },
  { id: 'clients', label: 'Clients', icon: <Users className="w-4 h-4 shrink-0" /> },
  { id: 'expenses', label: 'Dépenses', icon: <Receipt className="w-4 h-4 shrink-0" /> },
];

const MANAGEMENT_ITEMS: { id: MerchantSection; label: string; icon: React.ReactNode }[] = [
  { id: 'reports', label: 'Rapports', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
  { id: 'settings', label: 'Paramètres de la boutique', icon: <Settings className="w-4 h-4 shrink-0" /> },
  { id: 'subscription', label: 'Mon abonnement', icon: <CreditCard className="w-4 h-4 shrink-0" /> },
];

const ALL_SIDEBAR_ITEMS = [...OPERATIONS_ITEMS, ...MANAGEMENT_ITEMS];

export const MerchantShell: React.FC<Props> = (props) => {
  const [internalSection, setInternalSection] = useState<MerchantSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const section = props.activeSection ?? internalSection;
  const setSection = (next: MerchantSection) => {
    setInternalSection(next);
    props.onSelectSection?.(next);
  };

  const isLocked = Boolean(props.trialStatus?.expired) || props.subscription.status !== 'Actif';
  const currentPlan =
    props.plans.find((p) => p.id === props.subscription.planId) || props.plans[2];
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex overflow-x-hidden">
      {/* Desktop Sidebar optimisé sans défilement inconfortable (11 modules groupés) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#080E1E] text-slate-200 border-r border-slate-800 z-30">
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-800 shrink-0">
          <BoutikaLogo dark />
        </div>

        <div className="px-4 py-3 border-b border-slate-800 flex items-center gap-3 shrink-0">
          <BoutiqueEmblem preset={props.boutique.logoPreset} size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">{props.boutique.name}</p>
            <p className="text-[11px] text-slate-400 truncate">
              {currentPlan.name} · {props.subscription.status}
            </p>
          </div>
        </div>

        <nav
          aria-label="Navigation boutique"
          className="flex-1 px-3 py-2.5 flex flex-col justify-between overflow-y-auto"
        >
          <div className="space-y-0.5">
            {OPERATIONS_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'assistant' && !props.isOnline && (
                    <WifiOff className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  )}
                </button>
              );
            })}

            <div className="my-2 border-t border-slate-800/90" />

            {MANAGEMENT_ITEMS.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-3 border-t border-slate-800 shrink-0 text-xs space-y-1.5">
          {props.cloudUserEmail && (
            <p className="px-3 py-1 text-[11px] font-medium text-emerald-400 truncate">
              Cloud : {props.cloudUserEmail}
            </p>
          )}
          <button
            type="button"
            onClick={props.onRequestExit ?? props.onBackToPublic}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Quitter vers le site public</span>
          </button>
          {props.cloudUserEmail && props.onSignOutCloud && (
            <button
              type="button"
              onClick={() => void props.onSignOutCloud?.()}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-amber-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <span>Déconnexion Cloud</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#080E1E] text-slate-200 flex flex-col h-full z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800 shrink-0">
              <BoutikaLogo dark />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Fermer le menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto overscroll-contain">
              {ALL_SIDEBAR_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] rounded-lg text-sm font-medium ${
                    section === item.id ? 'bg-blue-600 text-white' : 'text-slate-300'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'assistant' && !props.isOnline && (
                    <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
                  )}
                </button>
              ))}
            </nav>
            <div className="p-3 border-t border-slate-800 text-xs shrink-0 space-y-1.5">
              {props.cloudUserEmail && (
                <p className="px-3 py-1 text-[11px] font-medium text-[#34D399] truncate">
                  Cloud : {props.cloudUserEmail}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  (props.onRequestExit ?? props.onBackToPublic)();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-slate-300 hover:text-white rounded-lg"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Quitter vers le site public</span>
              </button>
              {props.cloudUserEmail && props.onSignOutCloud && (
                <button
                  type="button"
                  onClick={() => void props.onSignOutCloud?.()}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] text-left text-[#FCD34D] hover:text-white hover:bg-[#1E293B] rounded-lg"
                >
                  <span>Déconnexion Cloud</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Content column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 shrink-0"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                {props.boutique.name} · Espace commerçant
              </p>
              <h1 className="text-sm sm:text-base font-display font-bold text-[#080E1E] truncate">
                {currentLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {props.onLockShopNow && (
              <button
                type="button"
                onClick={props.onLockShopNow}
                title="Fermer la boutique à clé"
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg whitespace-nowrap"
              >
                <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="hidden sm:inline">Fermer à clé</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => selectSection('assistant')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#080E1E] hover:bg-slate-800 rounded-lg whitespace-nowrap"
            >
              {props.isOnline ? (
                <Bot className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-red-400 shrink-0" />
              )}
              <span>Assistant IA</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-28 space-y-5">
          {props.cloudUserEmail ? (
            <div className="rounded-lg border border-[#10B981] bg-[#ECFDF5] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#065F46]">
              <span className="font-semibold text-[#065F46]">
                {props.isOnline
                  ? `SAUVEGARDE CLOUD AUTO ACTIVE (${props.cloudUserEmail}) : synchronisé`
                  : `HORS LIGNE · Enregistré localement (synchro auto vers ${props.cloudUserEmail} dès reconnexion)`}
              </span>
              <span className="font-medium text-[#047857]">
                Boutique ID : {props.boutique.id}
              </span>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <span className="font-semibold">
                Compte Google non connecté · Connectez un compte Google pour activer la sauvegarde Cloud automatique
              </span>
              {props.storageWarning && (
                <span className="text-amber-800">
                  Sauvegarde locale indisponible : données conservées uniquement pour cette session.
                </span>
              )}
            </div>
          )}


          {!isLocked && props.digestReadyBanner && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="font-semibold">Votre bilan du jour est prêt</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {props.digestReadyBanner.whatsappUrl ? (
                  <a
                    href={props.digestReadyBanner.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={props.onMarkDigestOpened}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Envoyer sur WhatsApp</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => selectSection('settings')}
                    className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-white bg-[#080E1E] rounded-lg"
                  >
                    Régler le numéro WhatsApp
                  </button>
                )}
                <button
                  type="button"
                  onClick={props.onDismissDigestBanner}
                  className="px-2.5 py-1.5 text-xs font-medium text-emerald-900 hover:underline"
                >
                  Fermer
                </button>
              </div>
            </div>
          )}

          {!isLocked && !props.isOnline && section !== 'assistant' && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  <strong>Mode hors ligne :</strong> la gestion commerciale (ventes, produits, stocks, dépenses) continue de fonctionner localement. L’assistant IA est désactivé sans Internet.
                </span>
              </div>
              <button
                type="button"
                onClick={props.onToggleSimulatedOffline}
                className="text-xs font-semibold text-blue-700 hover:underline shrink-0 self-start sm:self-auto"
              >
                Rétablir connexion (Test)
              </button>
            </div>
          )}

          {isLocked && section !== 'subscription' ? (
            <div className="max-w-xl mx-auto my-10 rounded-2xl border border-red-200 bg-white p-6 sm:p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-display font-bold text-[#080E1E]">
                {props.subscription.status === 'En attente de paiement'
                  ? 'Abonnement en attente de validation Admin'
                  : props.trialStatus?.isTrial && props.trialStatus?.expired
                    ? 'Essai gratuit de 2 jours terminé'
                    : `Accès bloqué · Abonnement ${props.subscription.status.toLowerCase()}`}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {props.subscription.status === 'En attente de paiement' ? (
                  <>
                    Votre demande pour <strong>{props.boutique.name}</strong> ({currentPlan.name})
                    est bien enregistrée en attente de confirmation. L’administrateur débloquera
                    l’accès automatiquement dès vérification de votre règlement Mobile Money.
                  </>
                ) : props.trialStatus?.isTrial && props.trialStatus?.expired ? (
                  <>
                    Essai gratuit de 2 jours terminé — toutes vos données de{' '}
                    <strong>{props.boutique.name}</strong> ({props.products.length} produits,{' '}
                    {props.sales.length} ventes) sont conservées en sécurité. Activez une formule
                    payante pour débloquer votre tableau de bord.
                  </>
                ) : (
                  <>
                    Les données de <strong>{props.boutique.name}</strong> ({props.products.length}{' '}
                    produits, {props.sales.length} ventes) sont intactes et conservées. Renouvelez
                    votre formule ({formatFCFA(currentPlan.priceFCFA)}/mois) pour débloquer votre
                    tableau de bord.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => selectSection('subscription')}
                className="px-5 py-3 min-h-[46px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                {props.subscription.status === 'En attente de paiement'
                  ? 'Voir mon abonnement & paiements'
                  : props.trialStatus?.isTrial && props.trialStatus?.expired
                    ? 'Choisir un abonnement'
                    : 'Renouveler mon abonnement'}
              </button>
            </div>
          ) : (
            <>
              {section === 'dashboard' && (
                <div className="space-y-6">
                  <DashboardStats
                    products={props.products}
                    sales={props.sales}
                    onNavigate={selectSection}
                  />
                  <MerchantDashboardView
                    boutique={props.boutique}
                    products={props.products}
                    sales={props.sales}
                    orders={props.orders}
                    expenses={props.expenses}
                    movements={props.movements}
                    today={props.today}
                    subscription={props.subscription}
                    trialStatus={props.trialStatus}
                    reminderOptedOut={props.reminderOptedOut}
                    inAppReminderVisible={props.inAppReminderVisible}
                    notificationPermission={props.notificationPermission}
                    onOptOutReminders={props.onOptOutReminders}
                    onEnableReminders={props.onEnableReminders}
                    onRequestNotificationPermission={props.onRequestNotificationPermission}
                    onDismissInAppReminder={props.onDismissInAppReminder}
                    onNavigate={selectSection}
                  />
                </div>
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
                  isDemo={!props.cloudUserEmail}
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
                  ownerName={props.ownerProfile.fullName || props.boutique.ownerName}
                  today={props.today}
                  digestRecipientPhone={props.digestSettings.recipientPhone}
                  isDemo={!props.cloudUserEmail}
                />
              )}
              {section === 'settings' && (
                <BoutiqueSettingsView
                  boutique={props.boutique}
                  sessions={props.sessions}
                  products={props.products}
                  sales={props.sales}
                  expenses={props.expenses}
                  today={props.today}
                  digestSettings={props.digestSettings}
                  digestLogs={props.digestLogs}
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
                  onResetDemo={props.onResetDemo}
                  isCloudMode={Boolean(props.cloudUserEmail)}
                  cloudUserEmail={props.cloudUserEmail}
                  onBackupLocalShopToCloud={props.onBackupLocalShopToCloud}
                  latestAppVersion={props.latestAppVersion}
                  apkDownloadUrl={props.apkDownloadUrl}
                  shopLockConfig={props.shopLockConfig}
                  onUpdateShopLock={props.onUpdateShopLock}
                  onLockShopNow={props.onLockShopNow}
                  onStartBlankShop={props.onStartBlankShop}
                  onExportBackup={props.onExportBackup}
                  onRestoreBackup={props.onRestoreBackup}
                />
              )}
              {section === 'subscription' && (
                <SubscriptionView
                  plans={props.plans}
                  subscription={props.subscription}
                  payments={props.subscriptionPayments}
                  today={props.today}
                  isCloudMode={Boolean(props.cloudUserEmail)}
                  reminderOptedOut={props.reminderOptedOut}
                  notificationPermission={props.notificationPermission}
                  onOptOutReminders={props.onOptOutReminders}
                  onEnableReminders={props.onEnableReminders}
                  onRequestNotificationPermission={props.onRequestNotificationPermission}
                  onChangeStatusDemo={props.onChangeSubscriptionStatus}
                  onRenewPlanDemo={props.onRenewSubscription}
                />
              )}
            </>
          )}
        </main>
      </div>

      {!isLocked && section !== 'assistant' && (
        <QuickAccessFab
          boutique={props.boutique}
          products={props.products}
          sales={props.sales}
          expenses={props.expenses}
          today={props.today}
          isOnline={props.isOnline}
          quotaExhausted={quotaExhausted}
          isDemo={!props.cloudUserEmail}
          onNavigate={selectSection}
          onSendToAssistant={props.onQuickSendToAssistant}
        />
      )}
    </div>
  );
};
