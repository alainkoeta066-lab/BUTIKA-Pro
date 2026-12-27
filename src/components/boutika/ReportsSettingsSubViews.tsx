import React, { useEffect, useMemo, useState } from 'react';
import {
  BellOff,
  BellRing,
  Check,
  Cloud,
  Download,
  HardDrive,
  Info,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
  Smartphone,
  Store,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { formatFCFA, slugifyBoutique } from '../../data/boutikaSeed';
import { formatPlanDurationLabel } from '../../utils/publicTariffs';
import type {
  AiConversationThread,
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  DigestLogEntry,
  DigestLogStatus,
  LocalMerchantAccount,
  MerchantBillingProfile,
  MerchantTrialRecord,
  MobileMoneyOperatorLabel,
  OwnerProfileRecord,
  PaymentMethodBF,
  PaymentRequestRecord,
  PlanId,
  PublicPaymentConfig,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  UnsupportedQuestionEntry,
} from '../../types/boutika';
import { MerchantBillingPanel } from './MerchantBillingPanel';
import { BoutiqueEmblem } from './BoutikaLogo';
import { BilanCenter } from './BilanCenter';
import { DailyDigestPanel } from './DailyDigestPanel';
import { LocalBackupRestorePanel, type RestoreBackupMode } from './LocalBackupRestorePanel';
import {
  DirectShopTransferPanel,
  type DirectTransferPanelProps,
} from './DirectShopTransferPanel';
import { OwnerSecurityPanel } from './OwnerSecurityPanel';
import { DateKey } from '../../utils/bilan';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import type { FullEncryptedShopBundle } from '../../utils/encryptedBackup';
import { DailyDigestSettings } from '../../utils/digestSchedule';
import { calculateBoutiqueFinancials } from '../../utils/finance';
import {
  createShopLockConfig,
  INACTIVITY_LOCK_OPTIONS,
  validateClosingPin,
  type ShopLockConfig,
} from '../../utils/shopLock';
import { subscriptionDaysRemaining } from '../../utils/ownerSecurity';
import {
  formatSubscriptionDateTime,
  isSubscriptionPeriodExpired,
} from '../../utils/trialLimits';
import { computeCumulativeExpirationDate } from '../../utils/subscriptionReminders';
import type {
  NormalizedPermissionState,
  SyncScheduleOutcome,
} from '../../services/localDigestNotifications';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

/* ── 9. RAPPORTS ── */
export const ReportsView: React.FC<{
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  orders?: BoutikaOrder[];
  movements?: StockMovement[];
  clients?: BoutikaClient[];
  ownerName?: string;
  today: DateKey;
  digestRecipientPhone?: string;
  isLocalMode?: boolean;
}> = ({
  boutique,
  products,
  sales,
  expenses,
  orders,
  movements,
  clients = [],
  ownerName,
  today,
  digestRecipientPhone,
  isLocalMode = false,
}) => {
  const validSales = useMemo(() => sales.filter((s) => s.status === 'Validée'), [sales]);
  const financials = useMemo(
    () => calculateBoutiqueFinancials(sales, products, expenses),
    [sales, products, expenses],
  );

  const byPaymentMethod = useMemo(() => {
    const map = new Map<string, number>();
    validSales.forEach((s) => {
      map.set(s.paymentMethod, (map.get(s.paymentMethod) || 0) + s.total);
    });
    return Array.from(map.entries());
  }, [validSales]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; rev: number }>();
    validSales.forEach((s) => {
      s.items.forEach((item) => {
        const prev = map.get(item.productId) || { name: item.productName, qty: 0, rev: 0 };
        map.set(item.productId, {
          name: item.productName,
          qty: prev.qty + item.quantity,
          rev: prev.rev + item.lineTotal,
        });
      });
    });
    return Array.from(map.values()).sort((a, b) => b.rev - a.rev);
  }, [validSales]);

  return (
    <div className="space-y-6">
      <BilanCenter
        boutique={boutique}
        products={products}
        sales={sales}
        expenses={expenses}
        orders={orders}
        movements={movements}
        clients={clients}
        ownerName={ownerName}
        today={today}
        recipientPhone={digestRecipientPhone}
        isLocalMode={isLocalMode}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#5A6B7C]">Chiffre d’affaires validé</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#0B1F33] font-mono tabular-nums">
            {formatFCFA(financials.totalRevenue)}
          </p>
          <p className="text-xs text-[#5A6B7C] pt-2 border-t border-[#DCE4ED]">{boutique.name}</p>
        </div>

        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#5A6B7C]">Coût d’achat des articles</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#0F2336] font-mono tabular-nums">
            −{formatFCFA(financials.costOfGoodsSold)}
          </p>
          <p className="text-xs text-[#1D5CA4] font-mono font-semibold tabular-nums pt-2 border-t border-[#DCE4ED]">
            Marge brute : {formatFCFA(financials.grossMargin)}
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#5A6B7C]">Autres dépenses</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#B83737] font-mono tabular-nums">
            −{formatFCFA(financials.totalExpenses)}
          </p>
          <p className="text-xs text-[#5A6B7C] pt-2 border-t border-[#DCE4ED]">
            {expenses.length} opération{expenses.length > 1 ? 's' : ''}
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#5A6B7C]">Bénéfice net</p>
          <p
            className={`text-xl sm:text-2xl font-display font-bold font-mono tabular-nums ${
              financials.netProfit >= 0 ? 'text-[#16794B]' : 'text-[#B83737]'
            }`}
          >
            {financials.netProfit >= 0 ? '+' : ''}
            {formatFCFA(financials.netProfit)}
          </p>
          <p className="text-xs text-[#5A6B7C] font-mono pt-2 border-t border-[#DCE4ED]">
            CA − Coût d’achat − Dépenses
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-base font-display font-bold text-[#0B1F33]">
            Répartition par moyen de paiement
          </h2>
          <div className="space-y-3">
            {byPaymentMethod.map(([method, amount]) => {
              const pct =
                financials.totalRevenue > 0
                  ? Math.round((amount / financials.totalRevenue) * 100)
                  : 0;
              return (
                <div key={method} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#0F2336]">{method}</span>
                    <span className="font-mono font-semibold text-[#0B1F33] tabular-nums">
                      {formatFCFA(amount)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F1F5F9] border border-[#DCE4ED] overflow-hidden">
                    <div
                      className="h-full bg-[#1D5CA4] rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-base font-display font-bold text-[#0B1F33]">
            Produits les plus vendus
          </h2>
          <div className="divide-y divide-[#DCE4ED]">
            {topProducts.map((item) => (
              <div key={item.name} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-[#0F2336]">{item.name}</p>
                  <p className="text-xs text-[#5A6B7C] font-mono tabular-nums">
                    {item.qty} unité{item.qty > 1 ? 's' : ''} vendue{item.qty > 1 ? 's' : ''}
                  </p>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#0B1F33]">
                  {formatFCFA(item.rev)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

/* ── 10. PARAMÈTRES DE LA BOUTIQUE & SÉCURITÉ DES SESSIONS ── */
export const BoutiqueSettingsView: React.FC<{
  boutique: BoutiqueProfile;
  sessions: SessionRecord[];
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  orders?: BoutikaOrder[];
  movements?: StockMovement[];
  clients?: BoutikaClient[];
  memories?: BoutiqueMemoryEntry[];
  today: DateKey;
  digestSettings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  digestScheduleOutcome?: SyncScheduleOutcome | null;
  ownerProfile: OwnerProfileRecord;
  subscription: SubscriptionRecord;
  currentPlan: SubscriptionPlan;
  subscriptionPayments: SubscriptionPayment[];
  creditsUsedThisMonth: number;
  onSaveOwnerProfile: (nextOwner: OwnerProfileRecord, syncWhatsAppPhone: string) => void;
  onGoToSubscription: () => void;
  onSaveBoutique: (next: BoutiqueProfile) => void;
  onRevokeOtherSessions: () => void;
  onChangeDigestSettings: (next: DailyDigestSettings) => void;
  onRecordDigestAction: (params: {
    dateKey: DateKey;
    recipientPhone: string;
    periodsLabel: string;
    message: string;
    status: DigestLogStatus;
  }) => void;
  onSyncDigestSchedule?: (next?: DailyDigestSettings) => Promise<SyncScheduleOutcome>;
  onTestDigestNotification?: () => Promise<{
    ok: boolean;
    permission: NormalizedPermissionState;
    message: string;
  }>;
  onResetLocalShop: () => void;
  isCloudMode?: boolean;
  cloudUserEmail?: string | null;
  isOnline?: boolean;
  isSimulatedOffline?: boolean;
  onToggleSimulatedOffline?: () => void;
  storageWarning?: boolean;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  onStartAppUpdate?: () => void;
  shopLockConfig?: ShopLockConfig;
  onUpdateShopLock?: (next: ShopLockConfig) => void;
  onLockShopNow?: () => void;
  onStartBlankShop?: (input: Omit<BlankShopInput, 'today'>) => void;
  onExportBackup?: () => void;
  onRestoreBackup?: (rawJson: string) => ParseBackupResult;
  localAccount?: LocalMerchantAccount | null;
  lastBackupAt?: string | null;
  conversations?: AiConversationThread[];
  usageLogs?: AiUsageLogEntry[];
  unsupportedQuestions?: UnsupportedQuestionEntry[];
  onMarkBackupExported?: (exportedAtIso: string) => void;
  onRestoreEncryptedBundle?: (
    bundle: FullEncryptedShopBundle,
    mode: RestoreBackupMode,
  ) => Promise<{ ok: boolean; text: string }>;
  onDirectShopReceived?: DirectTransferPanelProps['onDirectShopReceived'];
  onRequestGoogleReconnect?: () => void;
  notificationPermission?: NormalizedPermissionState;
  onRequestNotificationPermission?: () => void;
}> = ({
  boutique,
  sessions,
  products,
  sales,
  expenses,
  orders = [],
  movements = [],
  clients = [],
  memories = [],
  today,
  digestSettings,
  digestLogs,
  digestScheduleOutcome,
  ownerProfile,
  subscription,
  currentPlan,
  subscriptionPayments,
  creditsUsedThisMonth,
  onSaveOwnerProfile,
  onGoToSubscription,
  onSaveBoutique,
  onRevokeOtherSessions,
  onChangeDigestSettings,
  onRecordDigestAction,
  onSyncDigestSchedule,
  onTestDigestNotification,
  onResetLocalShop,
  isCloudMode = false,
  cloudUserEmail = null,
  isOnline = true,
  isSimulatedOffline = false,
  onToggleSimulatedOffline,
  storageWarning = false,
  onBackupLocalShopToCloud,
  latestAppVersion,
  apkDownloadUrl,
  onStartAppUpdate,
  shopLockConfig,
  onUpdateShopLock,
  onLockShopNow,
  onStartBlankShop,
  onExportBackup,
  onRestoreBackup,
  localAccount = null,
  lastBackupAt = null,
  conversations = [],
  usageLogs = [],
  unsupportedQuestions = [],
  onMarkBackupExported,
  onRestoreEncryptedBundle,
  onDirectShopReceived,
  onRequestGoogleReconnect,
  notificationPermission,
  onRequestNotificationPermission,
}) => {
  const [form, setForm] = useState<BoutiqueProfile>(boutique);
  const [saved, setSaved] = useState(false);
  const [closingPin, setClosingPin] = useState('');
  const [closingPinFeedback, setClosingPinFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [cloudEnableFeedback, setCloudEnableFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [backupButtonFeedback, setBackupButtonFeedback] = useState<string | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();

  useEffect(() => {
    setForm(boutique);
  }, [boutique]);

  const defaultPaymentOptions: PaymentMethodBF[] = [
    'Espèces',
    'Orange Money',
    'Moov Money',
    'Carte bancaire',
  ];
  const [showAddPayment, setShowAddPayment] = useState(false);
  const [newPaymentLabel, setNewPaymentLabel] = useState('');
  const [paymentFeedback, setPaymentFeedback] = useState<string | null>(null);

  const paymentOptions: PaymentMethodBF[] = useMemo(() => {
    const merged: PaymentMethodBF[] = [...defaultPaymentOptions];
    const seen = new Set(merged.map((m) => m.trim().toLowerCase()));
    for (const m of form.acceptedPayments) {
      const clean = m.trim();
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) {
        seen.add(key);
        merged.push(clean);
      }
    }
    return merged;
  }, [form.acceptedPayments]);

  const maxAcceptedPayments = 6;
  const maxDevicesAllowed = currentPlan.maxDevices ?? 2;

  const togglePayment = (m: PaymentMethodBF) => {
    setPaymentFeedback(null);
    setForm((prev) => {
      const isActive = prev.acceptedPayments.includes(m);
      if (isActive) {
        if (prev.acceptedPayments.length <= 1) {
          setPaymentFeedback('Conservez au moins un mode de paiement actif.');
          return prev;
        }
        return {
          ...prev,
          acceptedPayments: prev.acceptedPayments.filter((x) => x !== m),
        };
      }
      if (prev.acceptedPayments.length >= maxAcceptedPayments) {
        setPaymentFeedback(
          `Maximum ${maxAcceptedPayments} modes actifs simultanément pour rester compatible avec la sauvegarde cloud.`,
        );
        return prev;
      }
      return {
        ...prev,
        acceptedPayments: [...prev.acceptedPayments, m],
      };
    });
  };

  const handleAddCustomPayment = () => {
    const clean = newPaymentLabel.trim().replace(/\s+/g, ' ');
    if (clean.length < 2 || clean.length > 32) {
      setPaymentFeedback('Le nom du mode de paiement doit contenir entre 2 et 32 caractères.');
      return;
    }
    const exists = paymentOptions.some((m) => m.trim().toLowerCase() === clean.toLowerCase());
    if (exists) {
      setPaymentFeedback(`« ${clean} » existe déjà dans votre liste.`);
      return;
    }
    if (form.acceptedPayments.length >= maxAcceptedPayments) {
      setPaymentFeedback(
        `Maximum ${maxAcceptedPayments} modes actifs simultanément. Désactivez-en un avant d’en ajouter un nouveau.`,
      );
      return;
    }
    setForm((prev) => ({
      ...prev,
      acceptedPayments: [...prev.acceptedPayments, clean],
    }));
    setNewPaymentLabel('');
    setShowAddPayment(false);
    setPaymentFeedback(`Mode « ${clean} » ajouté. Cliquez sur « Enregistrer les paramètres » pour valider.`);
  };

  const handleRemoveCustomPayment = (m: PaymentMethodBF) => {
    setPaymentFeedback(null);
    setForm((prev) => {
      if (prev.acceptedPayments.length <= 1 && prev.acceptedPayments.includes(m)) {
        setPaymentFeedback('Conservez au moins un mode de paiement actif.');
        return prev;
      }
      return {
        ...prev,
        acceptedPayments: prev.acceptedPayments.filter((x) => x !== m),
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    const nextProfile = { ...form, subdomainSlug: slugifyBoutique(form.name) };
    setSaved(false);
    runDelayed('save-boutique-settings', () => {
      onSaveBoutique(nextProfile);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  };

  const validatedSalesCount = useMemo(
    () => sales.filter((s) => s.status === 'Validée').length,
    [sales],
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Infos complètes & état de synchronisation centralisés ici */}
      <section className="lg:col-span-12 rounded-xl border border-[#DCE4ED] bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-4 bg-[#0B1F33] text-white border-b border-[#DCE4ED] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#1D5CA4] text-white flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-display font-bold truncate">
                Informations &amp; état de la boutique
              </h2>
              <p className="text-xs text-[#DCE4ED] truncate">
                {boutique.name} · ID {boutique.id} · {boutique.city}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <StatusBadge
              tone={isOnline ? 'success' : 'warning'}
              icon={isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            >
              {isOnline ? 'En ligne' : 'Hors ligne'}
            </StatusBadge>
            {isSimulatedOffline && onToggleSimulatedOffline && (
              <button
                type="button"
                onClick={onToggleSimulatedOffline}
                className="px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold bg-[#1D5CA4] hover:bg-[#1F538C] text-white transition-colors"
              >
                Rétablir connexion (Test)
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#DCE4ED] text-xs">
          <div className="p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#0B1F33]">
                <Cloud className="w-4 h-4 text-[#1D5CA4] shrink-0" />
                <span>Sauvegarde Cloud Google</span>
              </div>
              <StatusBadge tone={isCloudMode || cloudUserEmail ? 'success' : 'info'}>
                {isCloudMode || cloudUserEmail ? 'Mode actuel : Cloud' : 'Mode actuel : Local'}
              </StatusBadge>
            </div>
            {cloudUserEmail || isCloudMode ? (
              <>
                <p className="font-semibold text-[#16794B] break-all">
                  Active{cloudUserEmail ? ` · ${cloudUserEmail}` : ''}
                </p>
                <p className="text-[#5A6B7C] leading-relaxed">
                  {isOnline
                    ? 'Synchronisation automatique en temps réel activée.'
                    : 'Mode hors ligne actif : vos ventes locales seront synchronisées dès reconnexion.'}
                </p>
              </>
            ) : (
              <>
                {localAccount ? (
                  <>
                    <p className="font-semibold text-[#1D5CA4] break-all">
                      Compte téléphone local · {localAccount.phoneDisplay}
                    </p>
                    <p className="text-[#5A6B7C] leading-relaxed">
                      Boutique enregistrée sur cet appareil (numéro utilisé comme identifiant local,
                      sans vérification SMS). Pour synchroniser plusieurs téléphones de gérants sur
                      cette même boutique en temps réel, la liaison Google native devra être activée.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-[#1D5CA4]">Sauvegarde locale sur l’appareil</p>
                    <p className="text-[#5A6B7C] leading-relaxed">
                      Vos données sont enregistrées directement sur cet appareil avec votre numéro
                      de téléphone et votre code PIN personnel. Le numéro et le code PIN ne suffisent
                      pas à synchroniser ou récupérer une boutique perdue sans sauvegarde chiffrée (.boutika).
                    </p>
                  </>
                )}

                <div className="rounded-lg border border-[#DCE4ED] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#475569] leading-relaxed">
                  <strong className="text-[#0B1F33]">Multi-appareils (plusieurs gérants) :</strong>{' '}
                  Google Sign-In natif Android peut relier plusieurs téléphones à la même boutique
                  sans ouvrir de navigateur externe. Ce mode est volontairement en attente dans
                  cette version APK (en attendant l’activation de la clé Release SHA-1 côté Google).
                  En attendant, utilisez la sauvegarde chiffrée (.boutika) ou le transfert direct.
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onExportBackup?.();
                      const exportSection = document.getElementById('local-backup-export-section');
                      if (exportSection) {
                        exportSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        const passInput = exportSection.querySelector<HTMLInputElement>('input[type="password"]');
                        passInput?.focus();
                      }
                      setBackupButtonFeedback(
                        onExportBackup
                          ? 'Sauvegarde JSON exportée. Vous pouvez aussi créer une sauvegarde chiffrée (.boutika) ci-dessous.'
                          : 'Utilisez la section Sauvegarde chiffrée (.boutika) ci-dessous pour exporter votre fichier.',
                      );
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg text-xs font-semibold border border-[#C6DAEE] bg-[#EDF4FC] hover:bg-[#E1EEF9] text-[#0B1F33] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0 text-[#1D5CA4]" />
                    <span>Exporter une sauvegarde</span>
                  </button>
                </div>

                {cloudEnableFeedback && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                      cloudEnableFeedback.ok
                        ? 'border-[#B6DFCA] bg-[#ECF7F1] text-[#16794B]'
                        : 'border-[#9EC0E5] bg-[#EDF4FC] text-[#0B1F33]'
                    }`}
                  >
                    {cloudEnableFeedback.text}
                  </div>
                )}

                {backupButtonFeedback && (
                  <div className="rounded-lg border border-[#9EC0E5] bg-[#EDF4FC] px-3 py-2 text-xs text-[#0B1F33] leading-relaxed">
                    {backupButtonFeedback}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#0B1F33]">
              <Store className="w-4 h-4 text-[#1D5CA4] shrink-0" />
              <span>Données &amp; volume boutique</span>
            </div>
            <p className="font-mono font-bold text-[#0F2336] tabular-nums">
              {products.length} produits · {validatedSalesCount} ventes · {orders.length} commandes
            </p>
            <p className="text-[#5A6B7C] leading-relaxed">
              Formule : <strong className="text-[#0F2336]">{currentPlan.name}</strong> ({subscription.status}) · Catégorie :{' '}
              {boutique.category}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#0B1F33]">
              <HardDrive className="w-4 h-4 text-[#0B1F33] shrink-0" />
              <span>Stockage appareil &amp; accès</span>
            </div>
            {storageWarning ? (
              <p className="font-semibold text-[#B83737]">
                Stockage navigateur restreint : utilisez une sauvegarde JSON ou la connexion Cloud.
              </p>
            ) : (
              <p className="font-semibold text-[#16794B]">
                Stockage local opérationnel (ventes hors ligne garanties)
              </p>
            )}
            <p className="text-[#5A6B7C] font-mono truncate">
              {slugifyBoutique(boutique.name)}.boutika.ai · {boutique.openingHours}
            </p>
          </div>
        </div>
      </section>

      <div className="lg:col-span-12">
        <OwnerSecurityPanel
          boutique={boutique}
          ownerProfile={ownerProfile}
          subscription={subscription}
          currentPlan={currentPlan}
          subscriptionPayments={subscriptionPayments}
          creditsUsedThisMonth={creditsUsedThisMonth}
          today={today}
          digestSettings={digestSettings}
          onSaveOwnerProfile={onSaveOwnerProfile}
          onChangeDigestSettings={onChangeDigestSettings}
          onGoToSubscription={onGoToSubscription}
        />
      </div>

      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div className="flex items-center justify-between border-b border-[#DCE4ED] pb-4">
          <div className="flex items-center gap-3">
            <BoutiqueEmblem preset={form.logoPreset} size="md" />
            <div>
              <h2 className="text-base font-display font-bold text-[#0B1F33]">
                Identité &amp; personnalisation de la boutique
              </h2>
              <p className="text-xs text-[#5A6B7C] font-mono">
                ID unique non modifiable : {boutique.id}
              </p>
            </div>
          </div>
          {saved && (
            <StatusBadge tone="success" icon={<Check className="w-3.5 h-3.5" />}>
              Enregistré
            </StatusBadge>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Nom de la boutique</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Sous-domaine prévu</label>
            <input
              type="text"
              readOnly
              value={`${slugifyBoutique(form.name)}.boutika.ai`}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] bg-[#F1F5F9] text-[#5A6B7C]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Propriétaire</label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Téléphone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Ville</label>
            <input
              type="text"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Adresse</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Horaires d’ouverture</label>
            <input
              type="text"
              value={form.openingHours}
              onChange={(e) => setForm({ ...form, openingHours: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#0F2336] mb-1">Catégorie commerciale</label>
            <input
              type="text"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-medium text-[#0F2336]">
              Modes de paiement acceptés en boutique
            </label>
            <span className="text-[11px] text-[#5A6B7C]">
              {form.acceptedPayments.length}/{maxAcceptedPayments} actifs
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {paymentOptions.map((m) => {
              const isCustom = !defaultPaymentOptions.includes(m);
              const isActive = form.acceptedPayments.includes(m);
              return (
                <div key={m} className="inline-flex items-stretch">
                  <button
                    type="button"
                    onClick={() => togglePayment(m)}
                    className={`px-3 py-2 min-h-[38px] text-xs font-semibold border transition-colors ${
                      isCustom ? 'rounded-l-lg border-r-0' : 'rounded-lg'
                    } ${
                      isActive
                        ? 'bg-[#0B1F33] text-white border-[#0B1F33]'
                        : 'bg-white text-[#5A6B7C] border-[#DCE4ED] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    {m}
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomPayment(m)}
                      title={`Supprimer ${m}`}
                      aria-label={`Supprimer ${m}`}
                      className={`px-2 min-h-[38px] rounded-r-lg border transition-colors flex items-center justify-center ${
                        isActive
                          ? 'bg-[#163452] text-white border-[#0B1F33] hover:bg-[#B83737] hover:border-[#B83737]'
                          : 'bg-[#F8FAFC] text-[#5A6B7C] border-[#DCE4ED] hover:bg-[#FDF1F1] hover:text-[#B83737]'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setPaymentFeedback(null);
                setShowAddPayment((v) => !v);
              }}
              aria-label="Ajouter un nouveau mode de paiement"
              title="Ajouter un nouveau mode de paiement"
              className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[38px] text-xs font-semibold rounded-lg border border-dashed border-[#1D5CA4] bg-[#EFF5FB] text-[#1D5CA4] hover:bg-[#E1EEF9] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter</span>
            </button>
          </div>

          {showAddPayment && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#C6DAEE] bg-[#F8FBFF] p-2.5">
              <input
                type="text"
                value={newPaymentLabel}
                onChange={(e) => setNewPaymentLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomPayment();
                  }
                }}
                maxLength={32}
                placeholder="Ex : Wave, Coris Money, Chèque…"
                className="flex-1 min-w-[180px] px-3 py-2 text-xs rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                autoFocus
              />
              <button
                type="button"
                onClick={handleAddCustomPayment}
                className="px-3 py-2 min-h-[36px] text-xs font-semibold rounded-lg bg-[#1D5CA4] hover:bg-[#174A85] text-white transition-colors"
              >
                Ajouter
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddPayment(false);
                  setNewPaymentLabel('');
                }}
                className="px-2.5 py-2 min-h-[36px] text-xs font-semibold rounded-lg border border-[#DCE4ED] bg-white text-[#5A6B7C] hover:bg-[#F1F5F9] transition-colors"
              >
                Annuler
              </button>
            </div>
          )}

          {paymentFeedback && (
            <p className="text-[11px] font-medium text-[#1D5CA4] leading-relaxed">
              {paymentFeedback}
            </p>
          )}
        </div>

        <div className="flex justify-end pt-3 border-t border-[#DCE4ED]">
          <button
            type="submit"
            disabled={isPendingKey('save-boutique-settings')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
          >
            {isPendingKey('save-boutique-settings') ? (
              <>
                <ValidationSpinner size="sm" />
                <span>Vérification &amp; enregistrement…</span>
              </>
            ) : (
              <span>Enregistrer les paramètres</span>
            )}
          </button>
        </div>
      </form>

      {/* Sécurité & sessions */}
      <aside className="lg:col-span-5 rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2 text-[#0B1F33]">
          <ShieldCheck className="w-5 h-5 text-[#1D5CA4]" />
          <h2 className="text-base font-display font-bold">Sécurité &amp; Sessions connectées</h2>
        </div>
        <p className="text-xs text-[#5A6B7C] leading-relaxed">
          Votre formule <strong className="text-[#0F2336]">{currentPlan.name}</strong> autorise{' '}
          <strong className="text-[#0F2336]">
            {maxDevicesAllowed} {maxDevicesAllowed > 1 ? 'téléphones' : 'téléphone'}
          </strong>{' '}
          sur cette même boutique (sans payer un 2e abonnement). Déconnectez tout appareil inconnu en un clic.
        </p>
        <div className="rounded-lg border border-[#C6DAEE] bg-[#F8FBFF] px-3 py-2.5 text-[11px] text-[#334155] leading-relaxed">
          <strong className="text-[#0B1F33]">Comment relier plusieurs gérants ?</strong>{' '}
          L’enregistrement APK rattache déjà plusieurs téléphones à la même boutique (même numéro
          propriétaire) pour le suivi de l’abonnement. Pour partager <strong>les ventes, produits et stocks en temps réel</strong> entre
          les téléphones de vos gérants, il faudra activer la synchronisation Google native (voir carte « Sauvegarde Cloud Google » ci-dessus).
        </div>

        <div className="divide-y divide-[#DCE4ED]">
          {sessions.map((s) => (
            <div key={s.id} className="py-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#0F2336]">{s.device}</p>
                {s.current && <StatusBadge tone="success">Actuelle</StatusBadge>}
              </div>
              <p className="text-xs text-[#5A6B7C]">
                {s.location} · IP {s.ipMasked} · {s.lastActive}
              </p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onRevokeOtherSessions}
          disabled={sessions.filter((s) => !s.current).length === 0}
          className="w-full py-2.5 min-h-[44px] text-xs font-semibold border border-[#EFC2C2] text-[#B83737] bg-[#FDF1F1] hover:bg-[#FCE6E6] disabled:opacity-40 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Déconnecter les autres appareils</span>
        </button>
      </aside>

      {shopLockConfig && onUpdateShopLock && (
        <section className="lg:col-span-12 rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[#1D5CA4] shrink-0" />
              <div>
                <h2 className="text-sm font-display font-bold text-[#0B1F33]">
                  Code de fermeture de la boutique (protection des revenus)
                </h2>
                <p className="text-xs text-[#5A6B7C]">
                  {shopLockConfig.enabled
                    ? 'Code actif : les ventes et bénéfices peuvent être cachés à clé lorsque vous quittez l’application.'
                    : 'Définissez un code secret pour fermer votre boutique à clé avant de prêter votre téléphone ou quitter l’application.'}
                </p>
              </div>
            </div>

            {shopLockConfig.enabled && onLockShopNow && (
              <button
                type="button"
                onClick={onLockShopNow}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white shrink-0 self-start sm:self-auto transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-[#1D5CA4]" />
                <span>Fermer à clé maintenant</span>
              </button>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (isPending) return;
              const candidatePin = closingPin;
              setClosingPinFeedback(null);
              void runWithMinDelay('save-closing-pin', async () => {
                const check = validateClosingPin(candidatePin);
                if (!check.valid) {
                  setClosingPinFeedback({ ok: false, text: check.reason || 'Code invalide.' });
                  return;
                }
                const next = await createShopLockConfig(candidatePin, {
                  today,
                  locked: false,
                  askOnExit: shopLockConfig.askOnExit,
                  autoLockMinutes: shopLockConfig.autoLockMinutes ?? 0,
                });
                onUpdateShopLock(next);
                setClosingPin('');
                setClosingPinFeedback({
                  ok: true,
                  text: 'Code de fermeture enregistré. Vous pourrez fermer votre boutique à clé en quittant.',
                });
              });
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
          >
            <div className="flex-1 max-w-xs">
              <label
                htmlFor="settings-closing-pin"
                className="block text-xs font-medium text-[#0F2336] mb-1"
              >
                {shopLockConfig.enabled ? 'Nouveau code de fermeture' : 'Créer un code (min. 4 car.)'}
              </label>
              <input
                id="settings-closing-pin"
                type="password"
                inputMode="numeric"
                value={closingPin}
                onChange={(e) => setClosingPin(e.target.value)}
                placeholder="Ex. 2468"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#1D5CA4] hover:bg-[#1F538C] text-white disabled:opacity-75 transition-colors"
            >
              {isPendingKey('save-closing-pin') ? (
                <>
                  <ValidationSpinner size="xs" />
                  <span>Vérification…</span>
                </>
              ) : (
                <span>
                  {shopLockConfig.enabled ? 'Mettre à jour le code' : 'Activer le code de fermeture'}
                </span>
              )}
            </button>

            {shopLockConfig.enabled && (
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setClosingPinFeedback(null);
                  runDelayed('disable-closing-pin', () => {
                    onUpdateShopLock({
                      ...shopLockConfig,
                      enabled: false,
                      locked: false,
                      pinHash: null,
                      pinSalt: null,
                      updatedAt: today,
                    });
                    setClosingPinFeedback({ ok: true, text: 'Code de fermeture désactivé.' });
                  });
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] text-[#B83737] hover:bg-[#FCE6E6] disabled:opacity-75 transition-colors"
              >
                {isPendingKey('disable-closing-pin') ? (
                  <>
                    <ValidationSpinner size="xs" />
                    <span>Désactivation…</span>
                  </>
                ) : (
                  <span>Désactiver</span>
                )}
              </button>
            )}
          </form>

          <label className="flex items-center gap-2 text-xs text-[#0F2336] cursor-pointer">
            <input
              type="checkbox"
              checked={shopLockConfig.askOnExit}
              onChange={(e) =>
                onUpdateShopLock({ ...shopLockConfig, askOnExit: e.target.checked })
              }
              className="w-4 h-4 accent-[#1D5CA4]"
            />
            <span>Me demander de fermer la boutique à clé lorsque je quitte l&apos;application</span>
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
            <label
              htmlFor="auto-lock-minutes"
              className="text-xs font-medium text-[#0F2336] shrink-0"
            >
              Verrouillage automatique après inactivité :
            </label>
            <select
              id="auto-lock-minutes"
              value={shopLockConfig.autoLockMinutes ?? 0}
              onChange={(e) =>
                onUpdateShopLock({
                  ...shopLockConfig,
                  autoLockMinutes: Number(e.target.value) || 0,
                })
              }
              className="px-3 py-2 min-h-[40px] text-xs rounded-lg border border-[#D4DFE9] bg-white text-[#0F2336]"
            >
              {INACTIVITY_LOCK_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {closingPinFeedback && (
            <TrustCallout tone={closingPinFeedback.ok ? 'success' : 'danger'}>
              <p className="text-xs font-medium">{closingPinFeedback.text}</p>
            </TrustCallout>
          )}
        </section>
      )}

      {onDirectShopReceived && (
        <div className="lg:col-span-12">
          <DirectShopTransferPanel
            context="settings"
            activeShop={{
              boutiqueId: boutique.id,
              accountId: localAccount?.accountId ?? null,
              accountMode: boutique.accountMode ?? (isCloudMode ? 'google' : 'local'),
              boutique,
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
              shopLock: shopLockConfig ?? {
                enabled: false,
                locked: false,
                askOnExit: false,
                pinHash: null,
                pinSalt: null,
                updatedAt: today,
              },
              lastBackupAt,
              updatedAt: new Date().toISOString(),
            }}
            localAccount={localAccount}
            shopLockConfig={shopLockConfig}
            isCloudMode={isCloudMode}
            isOnline={isOnline}
            onDirectShopReceived={onDirectShopReceived}
            onRequestGoogleReconnect={onRequestGoogleReconnect}
          />
        </div>
      )}

      {onMarkBackupExported && onRestoreEncryptedBundle && (
        <div className="lg:col-span-12">
          <LocalBackupRestorePanel
            bundleForExport={{
              boutique,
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
              accountMeta: localAccount
                ? {
                    phoneDisplay: localAccount.phoneDisplay,
                    phoneE164: localAccount.phoneE164,
                    countryDialCode: localAccount.countryDialCode,
                    ownerName: localAccount.ownerName,
                    boutiqueName: localAccount.boutiqueName,
                    city: localAccount.city,
                    createdAt: localAccount.createdAt,
                    accountMode: 'local',
                  }
                : undefined,
              exportedAt: new Date().toISOString(),
            }}
            lastBackupAt={lastBackupAt}
            isCloudMode={isCloudMode}
            cloudUserEmail={cloudUserEmail}
            isOnline={isOnline}
            onMarkBackupExported={onMarkBackupExported}
            onRestoreEncryptedBundle={onRestoreEncryptedBundle}
            onRestoreLegacyJson={onRestoreBackup}
            onBackupLocalShopToCloud={onBackupLocalShopToCloud}
          />
        </div>
      )}

      <div className="lg:col-span-12">
        <DailyDigestPanel
          boutique={boutique}
          products={products}
          sales={sales}
          expenses={expenses}
          orders={orders}
          movements={movements}
          clients={clients}
          today={today}
          settings={digestSettings}
          digestLogs={digestLogs}
          digestScheduleOutcome={digestScheduleOutcome}
          onChangeSettings={onChangeDigestSettings}
          onRecordDigestAction={onRecordDigestAction}
          onSyncDigestSchedule={onSyncDigestSchedule}
          onTestDigestNotification={onTestDigestNotification}
          onResetLocalShop={onResetLocalShop}
          shopLockConfig={shopLockConfig}
          isCloudMode={isCloudMode}
          cloudUserEmail={cloudUserEmail}
          isOnline={isOnline}
          onBackupLocalShopToCloud={onBackupLocalShopToCloud}
          latestAppVersion={latestAppVersion}
          apkDownloadUrl={apkDownloadUrl}
          onStartAppUpdate={onStartAppUpdate}
          onStartBlankShop={onStartBlankShop}
          onExportBackup={onExportBackup}
          onRestoreBackup={onRestoreBackup}
          hideLegacyBackupSection={Boolean(onMarkBackupExported && onRestoreEncryptedBundle)}
          notificationPermission={notificationPermission}
          onRequestNotificationPermission={onRequestNotificationPermission}
        />
      </div>

      {/* Transparence & Protection des Données (visible à chaque commerçant) */}
      <section className="lg:col-span-12 rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EFF5FB] border border-[#C6DAEE] text-[#1D5CA4] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-display font-bold text-[#0B1F33]">
              Transparence &amp; Protection des Données
            </h2>
            <p className="text-xs text-[#5A6B7C] leading-relaxed">
              Votre boutique fonctionne en isolation stricte : l’annuaire de vos clients (noms, téléphones, commandes détaillées) reste exclusivement accessible à votre compte. La supervision technique de la plateforme porte uniquement sur l’état du service, les incidents de synchronisation, les alertes de sécurité et la conformité des abonnements, sans accès aux données personnelles de vos clients ni suppression de vos ventes.
            </p>
          </div>
        </div>
      </section>

    </div>
  );
};

/* ── 11. MON ABONNEMENT ── */
export const SubscriptionView: React.FC<{
  plans: SubscriptionPlan[];
  subscription: SubscriptionRecord;
  payments: SubscriptionPayment[];
  boutique?: BoutiqueProfile;
  today?: DateKey;
  isCloudMode?: boolean;
  publicPaymentConfig?: PublicPaymentConfig | null;
  merchantProfile?: MerchantBillingProfile | null;
  merchantTrial?: MerchantTrialRecord | null;
  billingPaymentRequests?: PaymentRequestRecord[];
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
  reminderOptedOut?: boolean;
  notificationPermission?: 'granted' | 'denied' | 'default' | 'unsupported';
  onOptOutReminders?: () => void;
  onEnableReminders?: () => void;
  onRequestNotificationPermission?: () => void;
  onChangeSubscriptionStatus: (status: SubscriptionStatus) => void;
  onRenewSubscription: (
    planId: PlanId,
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA',
    reference?: string,
  ) => Promise<{ ok: boolean; text: string }> | void;
}> = ({
  plans,
  subscription,
  payments,
  boutique,
  today,
  isCloudMode = false,
  publicPaymentConfig = null,
  merchantProfile = null,
  merchantTrial = null,
  billingPaymentRequests = [],
  serverNowMs,
  serverClockSynced = false,
  onSubmitPaymentRequest,
  onInitializeMerchantProfile,
  reminderOptedOut = false,
  notificationPermission = 'unsupported',
  onOptOutReminders,
  onEnableReminders,
  onRequestNotificationPermission,
  onRenewSubscription,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    subscription.planId === 'decouverte' ? 'standard' : subscription.planId,
  );
  const [provider, setProvider] = useState<'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA'>(
    'Orange Money',
  );
  const [paymentReference, setPaymentReference] = useState('');
  const [renewFeedback, setRenewFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const { isPendingKey, runWithMinDelay } = useDelayedValidation();
  const submitting = isPendingKey('renew-plan');

  const currentPlan =
    plans.find((p) => p.id === subscription.planId) || plans[2] || plans[0];
  const selectedPlanObj = plans.find((p) => p.id === selectedPlan) || currentPlan;
  const nowMs = Date.now();
  const isPeriodExpired =
    subscription.status === 'Actif' &&
    isSubscriptionPeriodExpired({
      planId: subscription.planId,
      startDate: subscription.startDate,
      expirationDate: subscription.expirationDate,
      nowMs,
    });
  const effectiveStatus = isPeriodExpired ? 'Expiré' : subscription.status;
  const remainingDays = today
    ? subscriptionDaysRemaining(subscription.expirationDate, today, nowMs)
    : null;
  const cumulativePreviewDate = today
    ? computeCumulativeExpirationDate({
        currentExpirationDate: subscription.expirationDate,
        currentStatus: effectiveStatus,
        currentPlanId: subscription.planId,
        newPlanId: selectedPlan,
        durationDays: selectedPlanObj.durationDays || 30,
        today,
        nowMs,
      })
    : null;

  const handleRenewSubmit = async () => {
    if (submitting) return;
    setRenewFeedback(null);
    await runWithMinDelay('renew-plan', async () => {
      const result = await onRenewSubscription(selectedPlan, provider, paymentReference.trim() || undefined);
      if (result) {
        setRenewFeedback(result);
        if (result.ok) {
          setPaymentReference('');
        }
      } else {
        setRenewFeedback({
          ok: true,
          text: `Demande de paiement (${provider}) enregistrée en attente de validation Admin.`,
        });
      }
    });
  };

  const payStatusTone = (status: SubscriptionPayment['status']) => {
    if (status === 'Confirmé' || status === 'Confirmé (Démo)') return 'success' as const;
    if (status === 'Échoué') return 'danger' as const;
    return 'warning' as const;
  };

  const subStatusTone =
    effectiveStatus === 'Actif'
      ? ('success' as const)
      : effectiveStatus === 'En attente de paiement'
        ? ('warning' as const)
        : ('danger' as const);

  return (
    <div className="space-y-6">
      {boutique && (
        <MerchantBillingPanel
          isCloudMode={isCloudMode}
          boutique={boutique}
          subscription={subscription}
          plans={plans}
          publicPaymentConfig={publicPaymentConfig}
          merchantProfile={merchantProfile}
          merchantTrial={merchantTrial}
          paymentRequests={billingPaymentRequests}
          serverNowMs={serverNowMs ?? nowMs}
          serverClockSynced={serverClockSynced}
          onSubmitPaymentRequest={onSubmitPaymentRequest}
          onInitializeMerchantProfile={onInitializeMerchantProfile}
        />
      )}

      {!boutique && isCloudMode && (
        <TrustCallout tone="info" icon={<Info className="w-4 h-4" />}>
          <p className="text-xs">
            <strong>Activation sécurisée par l’administrateur :</strong> après paiement Mobile Money,
            votre demande passe en statut « En attente » puis votre formule est activée directement
            par l’administrateur BOUTIKA-GESTION.
          </p>
        </TrustCallout>
      )}
      {!boutique && !isCloudMode && (
        <TrustCallout tone="warning" icon={<Info className="w-4 h-4" />}>
          <p className="text-xs">
            <strong>Mode local hors ligne :</strong> vos données commerciales restent intactes sur
            cet appareil. Pour soumettre et faire valider un abonnement, connectez-vous à votre
            compte en ligne avec une connexion Internet.
          </p>
        </TrustCallout>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-5">
          <h2 className="text-base font-display font-bold text-[#0B1F33]">Votre formule actuelle</h2>
          <div className="p-4 rounded-xl bg-[#0B1F33] text-white space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold">{currentPlan.name}</span>
              <StatusBadge tone={subStatusTone}>{effectiveStatus}</StatusBadge>
            </div>
            <p className="font-mono text-xl font-bold text-white tabular-nums">
              {formatFCFA(currentPlan.priceFCFA)} /{' '}
              {currentPlan.id === 'decouverte'
                ? `${currentPlan.durationDays * 24}h (1 seule fois)`
                : formatPlanDurationLabel(currentPlan.durationDays)}
            </p>
            <p className="text-xs text-[#DCE4ED] font-mono">
              Début : {formatSubscriptionDateTime(subscription.startDate)} · Fin :{' '}
              {formatSubscriptionDateTime(subscription.expirationDate)}
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <h3 className="text-sm font-display font-bold text-[#0B1F33]">
              Renouveler ou changer de formule
            </h3>
            <select
              value={selectedPlan}
              onChange={(e) => setSelectedPlan(e.target.value as PlanId)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            >
              {plans
                .filter((p) => p.dashboardAccess && p.id !== 'decouverte' && p.priceFCFA > 0)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatFCFA(p.priceFCFA)} / {formatPlanDurationLabel(p.durationDays)}
                  </option>
                ))}
            </select>
            <p className="text-[11px] text-[#5A6B7C]">
              L’essai gratuit de 2 jours est réservé à la première inscription et valable une seule fois par boutique.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['Orange Money', 'Moov Money', 'Agrégateur UEMOA'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => setProvider(prov)}
                  className={`p-2.5 min-h-[54px] text-xs font-semibold rounded-lg border transition-colors ${
                    provider === prov
                      ? 'bg-[#1D5CA4] text-white border-[#1D5CA4]'
                      : 'bg-white text-[#5A6B7C] border-[#DCE4ED] hover:bg-[#F1F5F9]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 mx-auto mb-1" />
                  {prov}
                </button>
              ))}
            </div>
            <div className="space-y-1">
              <label
                htmlFor="renew-payment-ref"
                className="block text-xs font-medium text-[#5A6B7C]"
              >
                Référence de transaction {provider} (optionnel)
              </label>
              <input
                id="renew-payment-ref"
                type="text"
                maxLength={80}
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="Ex : OM-2026-845920"
                className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>
            {renewFeedback && (
              <TrustCallout tone={renewFeedback.ok ? 'success' : 'danger'}>
                <p className="text-xs font-medium">{renewFeedback.text}</p>
              </TrustCallout>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleRenewSubmit()}
              className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {submitting ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification &amp; envoi…</span>
                </>
              ) : (
                `Envoyer demande de paiement (${provider})`
              )}
            </button>

            {remainingDays !== null &&
              remainingDays > 0 &&
              effectiveStatus === 'Actif' &&
              subscription.planId !== 'decouverte' &&
              cumulativePreviewDate && (
                <TrustCallout tone="success">
                  <p className="text-xs">
                    Renouvellement cumulatif : vos <strong>{remainingDays} jour(s) restant(s)</strong>{' '}
                    s&apos;ajouteront automatiquement (nouvelle échéance estimée :{' '}
                    <strong className="font-mono">
                      {formatSubscriptionDateTime(cumulativePreviewDate)}
                    </strong>
                    ).
                  </p>
                </TrustCallout>
              )}
          </div>

          {/* Préférences des rappels toutes les 5 heures (dès J-5) */}
          <div className="pt-4 border-t border-[#DCE4ED] space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0B1F33]">
                Rappels de renouvellement (dès J-5, toutes les 5 h)
              </span>
              <StatusBadge tone={reminderOptedOut ? 'neutral' : 'success'}>
                {reminderOptedOut ? 'Refusés' : 'Actifs'}
              </StatusBadge>
            </div>
            <p className="text-[#5A6B7C] leading-relaxed">
              À partir de 5 jours avant l&apos;échéance, un rappel vous invite à renouveler toutes
              les 5 heures (même hors application si les alertes système sont autorisées).
            </p>
            <div className="flex flex-wrap gap-2">
              {!reminderOptedOut && onOptOutReminders && (
                <button
                  type="button"
                  onClick={onOptOutReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-[#DCE4ED] bg-[#F1F5F9] text-[#0F2336] hover:bg-[#DCE4ED] transition-colors"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Refuser de recevoir d&apos;autres rappels</span>
                </button>
              )}
              {reminderOptedOut && onEnableReminders && (
                <button
                  type="button"
                  onClick={onEnableReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-[#C6DAEE] bg-[#EFF5FB] text-[#1D5CA4] hover:bg-[#E2ECF7] transition-colors"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Réactiver les rappels</span>
                </button>
              )}
              {!reminderOptedOut &&
                notificationPermission === 'default' &&
                onRequestNotificationPermission && (
                  <button
                    type="button"
                    onClick={onRequestNotificationPermission}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg bg-[#0B1F33] hover:bg-[#1E4163] text-white transition-colors"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>Autoriser les alertes hors appli</span>
                  </button>
                )}
            </div>
          </div>
        </div>

        <section className="lg:col-span-7 rounded-xl border border-[#DCE4ED] bg-white shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCE4ED]">
            <h2 className="text-base font-display font-bold text-[#0B1F33]">
              Historique des paiements d’abonnement
            </h2>
          </div>

          {payments.length === 0 ? (
            <p className="p-6 text-xs text-[#5A6B7C] text-center">
              Aucun paiement enregistré pour le moment.
            </p>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-[#DCE4ED]">
                {payments.map((pay) => (
                  <div key={pay.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0F2336] break-words">
                          {pay.planName}
                        </p>
                        <p className="text-xs text-[#5A6B7C]">{pay.provider}</p>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#0B1F33] shrink-0">
                        {formatFCFA(pay.amountFCFA)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-[#5A6B7C]">
                        {pay.date} · {pay.reference}
                      </span>
                      <StatusBadge tone={payStatusTone(pay.status)}>{pay.status}</StatusBadge>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-[#DCE4ED] text-xs text-[#5A6B7C] bg-[#F1F5F9]">
                      <th className="py-3 px-4 font-semibold">Date</th>
                      <th className="py-3 px-4 font-semibold">Formule</th>
                      <th className="py-3 px-4 font-semibold">Moyen</th>
                      <th className="py-3 px-4 font-semibold">Référence</th>
                      <th className="py-3 px-4 font-semibold">Statut</th>
                      <th className="py-3 px-4 text-right font-semibold">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE4ED]">
                    {payments.map((pay) => (
                      <tr key={pay.id} className="hover:bg-[#F1F5F9] transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-[#5A6B7C]">{pay.date}</td>
                        <td className="py-3 px-4 font-medium text-[#0F2336]">{pay.planName}</td>
                        <td className="py-3 px-4 text-xs text-[#5A6B7C]">{pay.provider}</td>
                        <td className="py-3 px-4 font-mono text-xs text-[#5A6B7C]">
                          {pay.reference}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge tone={payStatusTone(pay.status)}>{pay.status}</StatusBadge>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0B1F33]">
                          {formatFCFA(pay.amountFCFA)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
