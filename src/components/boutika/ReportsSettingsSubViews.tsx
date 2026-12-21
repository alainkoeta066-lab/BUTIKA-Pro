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
  ShieldCheck,
  Smartphone,
  Store,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { formatFCFA, slugifyBoutique } from '../../data/boutikaSeed';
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
  OwnerProfileRecord,
  PaymentMethodBF,
  PlanId,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
  UnsupportedQuestionEntry,
} from '../../types/boutika';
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
        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#617282]">Chiffre d’affaires validé</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#17324D] font-mono tabular-nums">
            {formatFCFA(financials.totalRevenue)}
          </p>
          <p className="text-xs text-[#617282] pt-2 border-t border-[#E1E8EF]">{boutique.name}</p>
        </div>

        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#617282]">Coût d’achat des articles</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#172B3A] font-mono tabular-nums">
            −{formatFCFA(financials.costOfGoodsSold)}
          </p>
          <p className="text-xs text-[#2864A5] font-mono font-semibold tabular-nums pt-2 border-t border-[#E1E8EF]">
            Marge brute : {formatFCFA(financials.grossMargin)}
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#617282]">Autres dépenses</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#C34242] font-mono tabular-nums">
            −{formatFCFA(financials.totalExpenses)}
          </p>
          <p className="text-xs text-[#617282] pt-2 border-t border-[#E1E8EF]">
            {expenses.length} opération{expenses.length > 1 ? 's' : ''}
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-[#617282]">Bénéfice net</p>
          <p
            className={`text-xl sm:text-2xl font-display font-bold font-mono tabular-nums ${
              financials.netProfit >= 0 ? 'text-[#218653]' : 'text-[#C34242]'
            }`}
          >
            {financials.netProfit >= 0 ? '+' : ''}
            {formatFCFA(financials.netProfit)}
          </p>
          <p className="text-xs text-[#617282] font-mono pt-2 border-t border-[#E1E8EF]">
            CA − Coût d’achat − Dépenses
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-base font-display font-bold text-[#17324D]">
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
                    <span className="font-semibold text-[#172B3A]">{method}</span>
                    <span className="font-mono font-semibold text-[#17324D] tabular-nums">
                      {formatFCFA(amount)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F4F7FA] border border-[#E1E8EF] overflow-hidden">
                    <div
                      className="h-full bg-[#2864A5] rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-4">
          <h2 className="text-base font-display font-bold text-[#17324D]">
            Produits les plus vendus
          </h2>
          <div className="divide-y divide-[#E1E8EF]">
            {topProducts.map((item) => (
              <div key={item.name} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-[#172B3A]">{item.name}</p>
                  <p className="text-xs text-[#617282] font-mono tabular-nums">
                    {item.qty} unité{item.qty > 1 ? 's' : ''} vendue{item.qty > 1 ? 's' : ''}
                  </p>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#17324D]">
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

  const paymentOptions: PaymentMethodBF[] = ['Espèces', 'Orange Money', 'Moov Money', 'Carte bancaire'];

  const togglePayment = (m: PaymentMethodBF) => {
    setForm((prev) => ({
      ...prev,
      acceptedPayments: prev.acceptedPayments.includes(m)
        ? prev.acceptedPayments.length > 1
          ? prev.acceptedPayments.filter((x) => x !== m)
          : prev.acceptedPayments
        : [...prev.acceptedPayments, m],
    }));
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
      <section className="lg:col-span-12 rounded-xl border border-[#E1E8EF] bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-4 bg-[#17324D] text-white border-b border-[#E1E8EF] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#087E83] text-white flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-display font-bold truncate">
                Informations &amp; état de la boutique
              </h2>
              <p className="text-xs text-[#E1E8EF] truncate">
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
                className="px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold bg-[#2864A5] hover:bg-[#1F538C] text-white transition-colors"
              >
                Rétablir connexion (Test)
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E1E8EF] text-xs">
          <div className="p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-[#17324D]">
                <Cloud className="w-4 h-4 text-[#2864A5] shrink-0" />
                <span>Sauvegarde Cloud Google</span>
              </div>
              <StatusBadge tone={isCloudMode || cloudUserEmail ? 'success' : 'info'}>
                {isCloudMode || cloudUserEmail ? 'Mode actuel : Cloud' : 'Mode actuel : Local'}
              </StatusBadge>
            </div>
            {cloudUserEmail || isCloudMode ? (
              <>
                <p className="font-semibold text-[#218653] break-all">
                  Active{cloudUserEmail ? ` · ${cloudUserEmail}` : ''}
                </p>
                <p className="text-[#617282] leading-relaxed">
                  {isOnline
                    ? 'Synchronisation automatique en temps réel activée.'
                    : 'Mode hors ligne actif : vos ventes locales seront synchronisées dès reconnexion.'}
                </p>
              </>
            ) : (
              <>
                {localAccount ? (
                  <>
                    <p className="font-semibold text-[#087E83] break-all">
                      Compte téléphone local · {localAccount.phoneDisplay}
                    </p>
                    <p className="text-[#617282] leading-relaxed">
                      Boutique enregistrée sur cet appareil (numéro utilisé comme identifiant local,
                      sans vérification SMS). Sauvegardez régulièrement sur un autre support.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-[#2864A5]">Sauvegarde locale sur l’appareil</p>
                    <p className="text-[#617282] leading-relaxed">
                      Vos données sont enregistrées directement et en sécurité sur cet appareil.
                      Vous pouvez activer la sauvegarde Cloud Google ou exporter une sauvegarde à tout moment.
                    </p>
                  </>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {(onBackupLocalShopToCloud || onRequestGoogleReconnect) && (
                    <button
                      type="button"
                      disabled={isPendingKey('settings-enable-cloud')}
                      onClick={() => {
                        setCloudEnableFeedback(null);
                        if (onBackupLocalShopToCloud) {
                          void runWithMinDelay('settings-enable-cloud', async () => {
                            const res = await onBackupLocalShopToCloud();
                            setCloudEnableFeedback(res);
                          });
                        } else {
                          onRequestGoogleReconnect?.();
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg text-xs font-semibold bg-[#2864A5] hover:bg-[#1F538C] text-white disabled:opacity-75 transition-colors"
                    >
                      {isPendingKey('settings-enable-cloud') ? (
                        <>
                          <ValidationSpinner size="xs" />
                          <span>Connexion Cloud…</span>
                        </>
                      ) : (
                        <>
                          <Cloud className="w-3.5 h-3.5 shrink-0" />
                          <span>Activer la sauvegarde Cloud Google</span>
                        </>
                      )}
                    </button>
                  )}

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
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[36px] rounded-lg text-xs font-semibold border border-[#C6DAEE] bg-[#EEF5FC] hover:bg-[#E1EEF9] text-[#17324D] transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0 text-[#2864A5]" />
                    <span>Exporter une sauvegarde</span>
                  </button>
                </div>

                {cloudEnableFeedback && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                      cloudEnableFeedback.ok
                        ? 'border-[#BCE3CE] bg-[#EDF8F2] text-[#218653]'
                        : 'border-[#9EC0E5] bg-[#EEF5FC] text-[#17324D]'
                    }`}
                  >
                    {cloudEnableFeedback.text}
                  </div>
                )}

                {backupButtonFeedback && (
                  <div className="rounded-lg border border-[#9EC0E5] bg-[#EEF5FC] px-3 py-2 text-xs text-[#17324D] leading-relaxed">
                    {backupButtonFeedback}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#17324D]">
              <Store className="w-4 h-4 text-[#087E83] shrink-0" />
              <span>Données &amp; volume boutique</span>
            </div>
            <p className="font-mono font-bold text-[#172B3A] tabular-nums">
              {products.length} produits · {validatedSalesCount} ventes · {orders.length} commandes
            </p>
            <p className="text-[#617282] leading-relaxed">
              Formule : <strong className="text-[#172B3A]">{currentPlan.name}</strong> ({subscription.status}) · Catégorie :{' '}
              {boutique.category}
            </p>
          </div>

          <div className="p-5 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-[#17324D]">
              <HardDrive className="w-4 h-4 text-[#17324D] shrink-0" />
              <span>Stockage appareil &amp; accès</span>
            </div>
            {storageWarning ? (
              <p className="font-semibold text-[#C34242]">
                Stockage navigateur restreint : utilisez une sauvegarde JSON ou la connexion Cloud.
              </p>
            ) : (
              <p className="font-semibold text-[#218653]">
                Stockage local opérationnel (ventes hors ligne garanties)
              </p>
            )}
            <p className="text-[#617282] font-mono truncate">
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
        className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white p-5 sm:p-6 shadow-xs space-y-5"
      >
        <div className="flex items-center justify-between border-b border-[#E1E8EF] pb-4">
          <div className="flex items-center gap-3">
            <BoutiqueEmblem preset={form.logoPreset} size="md" />
            <div>
              <h2 className="text-base font-display font-bold text-[#17324D]">
                Identité &amp; personnalisation de la boutique
              </h2>
              <p className="text-xs text-[#617282] font-mono">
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
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Nom de la boutique</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Sous-domaine prévu</label>
            <input
              type="text"
              readOnly
              value={`${slugifyBoutique(form.name)}.boutika.ai`}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E1E8EF] bg-[#F4F7FA] text-[#617282]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Propriétaire</label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Téléphone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Ville</label>
            <input
              type="text"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Adresse</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Horaires d’ouverture</label>
            <input
              type="text"
              value={form.openingHours}
              onChange={(e) => setForm({ ...form, openingHours: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B3A] mb-1">Catégorie commerciale</label>
            <input
              type="text"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
            Modes de paiement acceptés en boutique
          </label>
          <div className="flex flex-wrap gap-2">
            {paymentOptions.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => togglePayment(m)}
                className={`px-3 py-2 min-h-[38px] text-xs font-semibold rounded-lg border transition-colors ${
                  form.acceptedPayments.includes(m)
                    ? 'bg-[#17324D] text-white border-[#17324D]'
                    : 'bg-white text-[#617282] border-[#E1E8EF] hover:bg-[#F4F7FA]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-[#E1E8EF]">
          <button
            type="submit"
            disabled={isPendingKey('save-boutique-settings')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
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
      <aside className="lg:col-span-5 rounded-xl border border-[#E1E8EF] bg-white p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2 text-[#17324D]">
          <ShieldCheck className="w-5 h-5 text-[#2864A5]" />
          <h2 className="text-base font-display font-bold">Sécurité &amp; Sessions connectées</h2>
        </div>
        <p className="text-xs text-[#617282] leading-relaxed">
          Contrôle des appareils autorisés (maximum 2 sessions simultanées). Déconnectez tout appareil inconnu en un clic.
        </p>

        <div className="divide-y divide-[#E1E8EF]">
          {sessions.map((s) => (
            <div key={s.id} className="py-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#172B3A]">{s.device}</p>
                {s.current && <StatusBadge tone="success">Actuelle</StatusBadge>}
              </div>
              <p className="text-xs text-[#617282]">
                {s.location} · IP {s.ipMasked} · {s.lastActive}
              </p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onRevokeOtherSessions}
          disabled={sessions.filter((s) => !s.current).length === 0}
          className="w-full py-2.5 min-h-[44px] text-xs font-semibold border border-[#EFC2C2] text-[#C34242] bg-[#FDF1F1] hover:bg-[#FCE6E6] disabled:opacity-40 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Déconnecter les autres appareils</span>
        </button>
      </aside>

      {shopLockConfig && onUpdateShopLock && (
        <section className="lg:col-span-12 rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[#087E83] shrink-0" />
              <div>
                <h2 className="text-sm font-display font-bold text-[#17324D]">
                  Code de fermeture de la boutique (protection des revenus)
                </h2>
                <p className="text-xs text-[#617282]">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold rounded-xl bg-[#17324D] hover:bg-[#1E4163] text-white shrink-0 self-start sm:self-auto transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-[#087E83]" />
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
                className="block text-xs font-medium text-[#172B3A] mb-1"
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
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
              />
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#2864A5] hover:bg-[#1F538C] text-white disabled:opacity-75 transition-colors"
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
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] text-[#C34242] hover:bg-[#FCE6E6] disabled:opacity-75 transition-colors"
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

          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={shopLockConfig.askOnExit}
              onChange={(e) =>
                onUpdateShopLock({ ...shopLockConfig, askOnExit: e.target.checked })
              }
              className="w-4 h-4 accent-[#087E83]"
            />
            <span>Me demander de fermer la boutique à clé lorsque je quitte l&apos;application</span>
          </label>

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
      <section className="lg:col-span-12 rounded-xl border border-[#E1E8EF] bg-white p-5 sm:p-6 shadow-xs space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EFF5FB] border border-[#C6DAEE] text-[#2864A5] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-display font-bold text-[#17324D]">
              Transparence &amp; Protection des Données
            </h2>
            <p className="text-xs text-[#617282] leading-relaxed">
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
  today?: DateKey;
  isCloudMode?: boolean;
  reminderOptedOut?: boolean;
  notificationPermission?: 'granted' | 'denied' | 'default' | 'unsupported';
  onOptOutReminders?: () => void;
  onEnableReminders?: () => void;
  onRequestNotificationPermission?: () => void;
  onChangeSubscriptionStatus: (status: SubscriptionStatus) => void;
  onRenewSubscription: (
    planId: PlanId,
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA',
  ) => Promise<{ ok: boolean; text: string }> | void;
}> = ({
  plans,
  subscription,
  payments,
  today,
  isCloudMode = false,
  reminderOptedOut = false,
  notificationPermission = 'unsupported',
  onOptOutReminders,
  onEnableReminders,
  onRequestNotificationPermission,
  onChangeSubscriptionStatus,
  onRenewSubscription,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    subscription.planId === 'decouverte' ? 'standard' : subscription.planId,
  );
  const [provider, setProvider] = useState<'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA'>(
    'Orange Money',
  );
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
      const result = await onRenewSubscription(selectedPlan, provider);
      if (result) {
        setRenewFeedback(result);
      } else {
        setRenewFeedback({
          ok: true,
          text: isCloudMode
            ? `Demande de paiement (${provider}) enregistrée en attente de validation Admin.`
            : `Renouvellement activé en mode local (${provider}).`,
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
      {isCloudMode ? (
        <TrustCallout tone="info" icon={<Info className="w-4 h-4" />}>
          <p className="text-xs">
            <strong>Activation sécurisée par l’administrateur :</strong> après paiement Mobile Money,
            votre demande passe en statut « En attente » puis votre formule est activée directement
            par l’administrateur BOUTIKA-GESTION.
          </p>
        </TrustCallout>
      ) : (
        <TrustCallout tone="warning" icon={<Info className="w-4 h-4" />}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
            <p className="text-xs">
              <strong>Gestion de formule (Mode local) :</strong> sur cet appareil sans compte Google, vous pouvez gérer l’état local de votre abonnement. Connectez un compte Google pour la synchronisation et l’activation Cloud.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onChangeSubscriptionStatus('Expiré')}
                className="px-3 py-2 min-h-[38px] text-xs font-semibold bg-[#C34242] hover:bg-[#A63535] text-white rounded-lg transition-colors"
              >
                Passer en Expiré
              </button>
              <button
                type="button"
                onClick={() => onChangeSubscriptionStatus('Actif')}
                className="px-3 py-2 min-h-[38px] text-xs font-semibold bg-[#218653] hover:bg-[#1B6E44] text-white rounded-lg transition-colors"
              >
                Activer l’abonnement
              </button>
            </div>
          </div>
        </TrustCallout>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-xl border border-[#E1E8EF] bg-white p-5 sm:p-6 shadow-xs space-y-5">
          <h2 className="text-base font-display font-bold text-[#17324D]">Votre formule actuelle</h2>
          <div className="p-4 rounded-xl bg-[#17324D] text-white space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold">{currentPlan.name}</span>
              <StatusBadge tone={subStatusTone}>{effectiveStatus}</StatusBadge>
            </div>
            <p className="font-mono text-xl font-bold text-white tabular-nums">
              {formatFCFA(currentPlan.priceFCFA)} /{' '}
              {currentPlan.id === 'decouverte'
                ? `${currentPlan.durationDays * 24}h`
                : `${currentPlan.durationDays} jours`}
            </p>
            <p className="text-xs text-[#E1E8EF] font-mono">
              Début : {formatSubscriptionDateTime(subscription.startDate)} · Fin :{' '}
              {formatSubscriptionDateTime(subscription.expirationDate)}
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <h3 className="text-sm font-display font-bold text-[#17324D]">
              Renouveler ou changer de formule
            </h3>
            <select
              value={selectedPlan}
              onChange={(e) => setSelectedPlan(e.target.value as PlanId)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            >
              {plans
                .filter((p) => p.dashboardAccess)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatFCFA(p.priceFCFA)}
                  </option>
                ))}
            </select>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['Orange Money', 'Moov Money', 'Agrégateur UEMOA'] as const).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => setProvider(prov)}
                  className={`p-2.5 min-h-[54px] text-xs font-semibold rounded-lg border transition-colors ${
                    provider === prov
                      ? 'bg-[#2864A5] text-white border-[#2864A5]'
                      : 'bg-white text-[#617282] border-[#E1E8EF] hover:bg-[#F4F7FA]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 mx-auto mb-1" />
                  {prov}
                </button>
              ))}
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
              className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {submitting ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification &amp; envoi…</span>
                </>
              ) : isCloudMode ? (
                `Envoyer demande de paiement (${provider})`
              ) : (
                `Activer le renouvellement (${provider})`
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
          <div className="pt-4 border-t border-[#E1E8EF] space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#17324D]">
                Rappels de renouvellement (dès J-5, toutes les 5 h)
              </span>
              <StatusBadge tone={reminderOptedOut ? 'neutral' : 'success'}>
                {reminderOptedOut ? 'Refusés' : 'Actifs'}
              </StatusBadge>
            </div>
            <p className="text-[#617282] leading-relaxed">
              À partir de 5 jours avant l&apos;échéance, un rappel vous invite à renouveler toutes
              les 5 heures (même hors application si les alertes système sont autorisées).
            </p>
            <div className="flex flex-wrap gap-2">
              {!reminderOptedOut && onOptOutReminders && (
                <button
                  type="button"
                  onClick={onOptOutReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-[#E1E8EF] bg-[#F4F7FA] text-[#172B3A] hover:bg-[#E1E8EF] transition-colors"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Refuser de recevoir d&apos;autres rappels</span>
                </button>
              )}
              {reminderOptedOut && onEnableReminders && (
                <button
                  type="button"
                  onClick={onEnableReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-[#C6DAEE] bg-[#EFF5FB] text-[#2864A5] hover:bg-[#E2ECF7] transition-colors"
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg bg-[#17324D] hover:bg-[#1E4163] text-white transition-colors"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>Autoriser les alertes hors appli</span>
                  </button>
                )}
            </div>
          </div>
        </div>

        <section className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E1E8EF]">
            <h2 className="text-base font-display font-bold text-[#17324D]">
              Historique des paiements d’abonnement
            </h2>
          </div>

          {payments.length === 0 ? (
            <p className="p-6 text-xs text-[#617282] text-center">
              Aucun paiement enregistré pour le moment.
            </p>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-[#E1E8EF]">
                {payments.map((pay) => (
                  <div key={pay.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#172B3A] break-words">
                          {pay.planName}
                        </p>
                        <p className="text-xs text-[#617282]">{pay.provider}</p>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#17324D] shrink-0">
                        {formatFCFA(pay.amountFCFA)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-[#617282]">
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
                    <tr className="border-b border-[#E1E8EF] text-xs text-[#617282] bg-[#F4F7FA]">
                      <th className="py-3 px-4 font-semibold">Date</th>
                      <th className="py-3 px-4 font-semibold">Formule</th>
                      <th className="py-3 px-4 font-semibold">Moyen</th>
                      <th className="py-3 px-4 font-semibold">Référence</th>
                      <th className="py-3 px-4 font-semibold">Statut</th>
                      <th className="py-3 px-4 text-right font-semibold">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E1E8EF]">
                    {payments.map((pay) => (
                      <tr key={pay.id} className="hover:bg-[#F4F7FA] transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-[#617282]">{pay.date}</td>
                        <td className="py-3 px-4 font-medium text-[#172B3A]">{pay.planName}</td>
                        <td className="py-3 px-4 text-xs text-[#617282]">{pay.provider}</td>
                        <td className="py-3 px-4 font-mono text-xs text-[#617282]">
                          {pay.reference}
                        </td>
                        <td className="py-3 px-4">
                          <StatusBadge tone={payStatusTone(pay.status)}>{pay.status}</StatusBadge>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#17324D]">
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
