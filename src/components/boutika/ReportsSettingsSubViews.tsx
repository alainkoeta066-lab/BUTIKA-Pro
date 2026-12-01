import React, { useEffect, useMemo, useState } from 'react';
import {
  BellOff,
  BellRing,
  Check,
  Info,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { formatFCFA, slugifyBoutique } from '../../data/boutikaSeed';
import {
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  DigestLogEntry,
  DigestLogStatus,
  OwnerProfileRecord,
  PaymentMethodBF,
  PlanId,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
} from '../../types/boutika';
import { BoutiqueEmblem } from './BoutikaLogo';
import { BilanCenter } from './BilanCenter';
import { DailyDigestPanel } from './DailyDigestPanel';
import { OwnerSecurityPanel } from './OwnerSecurityPanel';
import { DateKey } from '../../utils/bilan';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import { DailyDigestSettings } from '../../utils/digestSchedule';
import { calculateBoutiqueFinancials } from '../../utils/finance';
import {
  createShopLockConfig,
  validateClosingPin,
  type ShopLockConfig,
} from '../../utils/shopLock';
import { subscriptionDaysRemaining } from '../../utils/ownerSecurity';
import { computeCumulativeExpirationDate } from '../../utils/subscriptionReminders';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

/* ── 9. RAPPORTS ── */
export const ReportsView: React.FC<{
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  orders?: BoutikaOrder[];
  movements?: StockMovement[];
  ownerName?: string;
  today: DateKey;
  digestRecipientPhone?: string;
  isDemo?: boolean;
}> = ({
  boutique,
  products,
  sales,
  expenses,
  orders,
  movements,
  ownerName,
  today,
  digestRecipientPhone,
  isDemo = false,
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
        ownerName={ownerName}
        today={today}
        recipientPhone={digestRecipientPhone}
        isDemo={isDemo}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="h-full rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-2">
          <p className="text-xs text-slate-500">Chiffre d’affaires validé</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#080E1E] font-mono tabular-nums">
            {formatFCFA(financials.totalRevenue)}
          </p>
          <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">{boutique.name}</p>
        </div>

        <div className="h-full rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-2">
          <p className="text-xs text-slate-500">Coût des marchandises vendues</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-slate-800 font-mono tabular-nums">
            −{formatFCFA(financials.costOfGoodsSold)}
          </p>
          <p className="text-xs text-blue-600 font-mono tabular-nums pt-2 border-t border-slate-100">
            Marge brute : {formatFCFA(financials.grossMargin)}
          </p>
        </div>

        <div className="h-full rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-2">
          <p className="text-xs text-slate-500">Autres dépenses</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-red-600 font-mono tabular-nums">
            −{formatFCFA(financials.totalExpenses)}
          </p>
          <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
            {expenses.length} opération{expenses.length > 1 ? 's' : ''}
          </p>
        </div>

        <div className="h-full rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-2">
          <p className="text-xs text-slate-500">Bénéfice net</p>
          <p
            className={`text-xl sm:text-2xl font-display font-bold font-mono tabular-nums ${
              financials.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {financials.netProfit >= 0 ? '+' : ''}
            {formatFCFA(financials.netProfit)}
          </p>
          <p className="text-[11px] text-slate-500 font-mono pt-2 border-t border-slate-100">
            CA − CMV − Dépenses
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-display font-bold text-[#080E1E]">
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
                    <span className="font-medium text-[#080E1E]">{method}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatFCFA(amount)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-base font-display font-bold text-[#080E1E]">
            Produits les plus vendus
          </h2>
          <div className="divide-y divide-slate-100">
            {topProducts.map((item) => (
              <div key={item.name} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-[#080E1E]">{item.name}</p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {item.qty} unité{item.qty > 1 ? 's' : ''} vendue{item.qty > 1 ? 's' : ''}
                  </p>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#080E1E]">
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
  today: DateKey;
  digestSettings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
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
  onResetDemo: () => void;
  isCloudMode?: boolean;
  cloudUserEmail?: string | null;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  shopLockConfig?: ShopLockConfig;
  onUpdateShopLock?: (next: ShopLockConfig) => void;
  onLockShopNow?: () => void;
  onStartBlankShop?: (input: Omit<BlankShopInput, 'today'>) => void;
  onExportBackup?: () => void;
  onRestoreBackup?: (rawJson: string) => ParseBackupResult;
}> = ({
  boutique,
  sessions,
  products,
  sales,
  expenses,
  today,
  digestSettings,
  digestLogs,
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
  onResetDemo,
  isCloudMode = false,
  cloudUserEmail = null,
  onBackupLocalShopToCloud,
  latestAppVersion,
  apkDownloadUrl,
  shopLockConfig,
  onUpdateShopLock,
  onLockShopNow,
  onStartBlankShop,
  onExportBackup,
  onRestoreBackup,
}) => {
  const [form, setForm] = useState<BoutiqueProfile>(boutique);
  const [saved, setSaved] = useState(false);
  const [closingPin, setClosingPin] = useState('');
  const [closingPinFeedback, setClosingPinFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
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
        className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <BoutiqueEmblem preset={form.logoPreset} size="md" />
            <div>
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Identité &amp; personnalisation de la boutique
              </h2>
              <p className="text-xs text-slate-500 font-mono">
                ID unique non modifiable : {boutique.id}
              </p>
            </div>
          </div>
          {saved && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <Check className="w-4 h-4" />
              Enregistré
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nom de la boutique</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Sous-domaine prévu</label>
            <input
              type="text"
              readOnly
              value={`${slugifyBoutique(form.name)}.boutika.ai`}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 bg-slate-50 text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Propriétaire</label>
            <input
              type="text"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Ville</label>
            <input
              type="text"
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Adresse</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Horaires d’ouverture</label>
            <input
              type="text"
              value={form.openingHours}
              onChange={(e) => setForm({ ...form, openingHours: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie commerciale</label>
            <input
              type="text"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Modes de paiement acceptés en boutique
          </label>
          <div className="flex flex-wrap gap-2">
            {paymentOptions.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => togglePayment(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                  form.acceptedPayments.includes(m)
                    ? 'bg-[#080E1E] text-white border-[#080E1E]'
                    : 'bg-white text-slate-600 border-slate-300'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-slate-200">
          <button
            type="submit"
            disabled={isPendingKey('save-boutique-settings')}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg"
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
      <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#080E1E]">
          <ShieldCheck className="w-5 h-5 text-blue-600" />
          <h2 className="text-base font-display font-bold">Sécurité &amp; Sessions connectées</h2>
        </div>
        <p className="text-xs text-slate-500">
          Contrôle des appareils autorisés (maximum 2 sessions simultanées). Déconnectez tout appareil inconnu en un clic.
        </p>

        <div className="divide-y divide-slate-100">
          {sessions.map((s) => (
            <div key={s.id} className="py-3 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#080E1E]">{s.device}</p>
                {s.current && (
                  <span className="text-[11px] font-semibold text-emerald-700">Actuelle</span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {s.location} · IP {s.ipMasked} · {s.lastActive}
              </p>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onRevokeOtherSessions}
          disabled={sessions.filter((s) => !s.current).length === 0}
          className="w-full py-2.5 min-h-[42px] text-xs font-semibold border border-red-200 text-red-700 bg-red-50 hover:bg-red-100 disabled:opacity-40 rounded-lg inline-flex items-center justify-center gap-2"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Déconnecter les autres appareils</span>
        </button>
      </aside>

      {shopLockConfig && onUpdateShopLock && (
        <section
          className="lg:col-span-12 rounded-2xl border p-5 space-y-4"
          style={{ backgroundColor: '#FFFFFF', borderColor: '#CBD5E1' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 shrink-0" style={{ color: '#080E1E' }} />
              <div>
                <h2 className="text-sm font-display font-bold" style={{ color: '#080E1E' }}>
                  Code de fermeture de la boutique (protection des revenus)
                </h2>
                <p className="text-xs" style={{ color: '#475569' }}>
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg shrink-0 self-start sm:self-auto"
                style={{ backgroundColor: '#080E1E', color: '#FFFFFF' }}
              >
                <Lock className="w-3.5 h-3.5 text-amber-400" />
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
                className="block text-xs font-medium mb-1"
                style={{ color: '#334155' }}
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
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border"
                style={{ backgroundColor: '#FFFFFF', borderColor: '#CBD5E1', color: '#080E1E' }}
              />
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-semibold rounded-lg disabled:opacity-75"
              style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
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
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[42px] text-xs font-semibold rounded-lg border disabled:opacity-75"
                style={{ backgroundColor: '#FEF2F2', borderColor: '#FECACA', color: '#B91C1C' }}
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

          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: '#334155' }}>
            <input
              type="checkbox"
              checked={shopLockConfig.askOnExit}
              onChange={(e) =>
                onUpdateShopLock({ ...shopLockConfig, askOnExit: e.target.checked })
              }
              className="w-4 h-4 accent-blue-600"
            />
            <span>Me demander de fermer la boutique à clé lorsque je quitte l&apos;application</span>
          </label>

          {closingPinFeedback && (
            <p
              className="text-xs font-medium rounded-lg border px-3 py-2"
              style={
                closingPinFeedback.ok
                  ? { backgroundColor: '#ECFDF5', borderColor: '#10B981', color: '#065F46' }
                  : { backgroundColor: '#FEF2F2', borderColor: '#EF4444', color: '#991B1B' }
              }
            >
              {closingPinFeedback.text}
            </p>
          )}
        </section>
      )}

      <div className="lg:col-span-12">
        <DailyDigestPanel
          boutique={boutique}
          products={products}
          sales={sales}
          expenses={expenses}
          today={today}
          settings={digestSettings}
          digestLogs={digestLogs}
          onChangeSettings={onChangeDigestSettings}
          onRecordDigestAction={onRecordDigestAction}
          onResetDemo={onResetDemo}
          isCloudMode={isCloudMode}
          cloudUserEmail={cloudUserEmail}
          onBackupLocalShopToCloud={onBackupLocalShopToCloud}
          latestAppVersion={latestAppVersion}
          apkDownloadUrl={apkDownloadUrl}
          onStartBlankShop={onStartBlankShop}
          onExportBackup={onExportBackup}
          onRestoreBackup={onRestoreBackup}
        />
      </div>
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
  onChangeStatusDemo: (status: SubscriptionStatus) => void;
  onRenewPlanDemo: (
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
  onChangeStatusDemo,
  onRenewPlanDemo,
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

  const currentPlan = plans.find((p) => p.id === subscription.planId) || plans[2];
  const selectedPlanObj = plans.find((p) => p.id === selectedPlan) || currentPlan;
  const remainingDays = today
    ? subscriptionDaysRemaining(subscription.expirationDate, today)
    : null;
  const cumulativePreviewDate = today
    ? computeCumulativeExpirationDate({
        currentExpirationDate: subscription.expirationDate,
        currentStatus: subscription.status,
        currentPlanId: subscription.planId,
        newPlanId: selectedPlan,
        durationDays: selectedPlanObj.durationDays || 30,
        today,
      })
    : null;

  const handleRenewSubmit = async () => {
    if (submitting) return;
    setRenewFeedback(null);
    await runWithMinDelay('renew-plan', async () => {
      const result = await onRenewPlanDemo(selectedPlan, provider);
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

  const payStatusColor = (status: SubscriptionPayment['status']): string => {
    if (status === 'Confirmé' || status === 'Confirmé (Démo)') return '#15803D';
    if (status === 'Échoué') return '#DC2626';
    return '#B45309';
  };

  return (
    <div className="space-y-6">
      {isCloudMode ? (
        <div
          className="rounded-xl border px-4 py-3 flex items-start gap-2.5 text-xs"
          style={{
            backgroundColor: '#EFF6FF',
            borderColor: '#BFDBFE',
            color: '#1E3A8A',
          }}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: '#1D4ED8' }} />
          <p>
            <strong>Activation sécurisée par l’administrateur :</strong> après paiement Mobile Money,
            votre demande passe en statut « En attente » puis votre formule est activée directement
            par l’administrateur Boutika AI.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p>
              <strong>Contrôle d’abonnement (Mode local) :</strong> vous pouvez simuler ici l’expiration de l’abonnement pour vérifier que l’accès aux pages privées est bloqué tout en conservant vos données.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onChangeStatusDemo('Expiré')}
              className="px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700"
            >
              Simuler expiration
            </button>
            <button
              type="button"
              onClick={() => onChangeStatusDemo('Actif')}
              className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700"
            >
              Rétablir Actif
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-base font-display font-bold text-[#080E1E]">Votre formule actuelle</h2>
          <div className="p-4 rounded-xl bg-[#080E1E] text-white space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display font-bold">{currentPlan.name}</span>
              <span
                className="text-xs font-semibold"
                style={{
                  color:
                    subscription.status === 'Actif'
                      ? '#34D399'
                      : subscription.status === 'En attente de paiement'
                        ? '#FBBF24'
                        : '#F87171',
                }}
              >
                {subscription.status}
              </span>
            </div>
            <p className="font-mono text-xl font-bold text-amber-400 tabular-nums">
              {formatFCFA(currentPlan.priceFCFA)} / mois
            </p>
            <p className="text-xs text-slate-300 font-mono">
              Début : {subscription.startDate} · Expiration : {subscription.expirationDate}
            </p>
          </div>

          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-display font-bold text-[#080E1E]">
              Renouveler ou changer de formule
            </h3>
            <select
              value={selectedPlan}
              onChange={(e) => setSelectedPlan(e.target.value as PlanId)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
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
                  className={`p-2 text-[11px] font-semibold rounded-lg border ${
                    provider === prov
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 mx-auto mb-1" />
                  {prov}
                </button>
              ))}
            </div>
            {renewFeedback && (
              <p
                className="text-xs font-medium rounded-lg border px-3 py-2"
                style={
                  renewFeedback.ok
                    ? { backgroundColor: '#ECFDF5', borderColor: '#10B981', color: '#065F46' }
                    : { backgroundColor: '#FEF2F2', borderColor: '#EF4444', color: '#991B1B' }
                }
              >
                {renewFeedback.text}
              </p>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleRenewSubmit()}
              className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2"
            >
              {submitting ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification &amp; envoi…</span>
                </>
              ) : isCloudMode ? (
                `Envoyer demande de paiement (${provider})`
              ) : (
                `Simuler renouvellement (${provider})`
              )}
            </button>

            {remainingDays !== null &&
              remainingDays > 0 &&
              subscription.status === 'Actif' &&
              subscription.planId !== 'decouverte' &&
              cumulativePreviewDate && (
                <p
                  className="text-xs rounded-lg border px-3 py-2"
                  style={{
                    backgroundColor: '#ECFDF5',
                    borderColor: '#A7F3D0',
                    color: '#065F46',
                  }}
                >
                  Renouvellement cumulatif : vos <strong>{remainingDays} jour(s) restant(s)</strong>{' '}
                  s&apos;ajouteront automatiquement (nouvelle échéance estimée :{' '}
                  <strong className="font-mono">{cumulativePreviewDate}</strong>).
                </p>
              )}
          </div>

          {/* Préférences des rappels toutes les 5 heures (dès J-5) */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#080E1E]">
                Rappels de renouvellement (dès J-5, toutes les 5 h)
              </span>
              <span
                className="font-semibold"
                style={{ color: reminderOptedOut ? '#64748B' : '#047857' }}
              >
                {reminderOptedOut ? 'Refusés' : 'Actifs'}
              </span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              À partir de 5 jours avant l&apos;échéance, un rappel vous invite à renouveler toutes
              les 5 heures (même hors application si les alertes système sont autorisées).
            </p>
            <div className="flex flex-wrap gap-2">
              {!reminderOptedOut && onOptOutReminders && (
                <button
                  type="button"
                  onClick={onOptOutReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-50 text-slate-700"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  <span>Refuser de recevoir d&apos;autres rappels</span>
                </button>
              )}
              {reminderOptedOut && onEnableReminders && (
                <button
                  type="button"
                  onClick={onEnableReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-300 bg-blue-50 text-blue-800"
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
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#080E1E] text-white"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>Autoriser les alertes hors appli</span>
                  </button>
                )}
            </div>
          </div>
        </div>

        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-display font-bold text-[#080E1E]">
              Historique des paiements d’abonnement
            </h2>
          </div>

          {payments.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">
              Aucun paiement enregistré pour le moment.
            </p>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-slate-100">
                {payments.map((pay) => (
                  <div key={pay.id} className="p-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#080E1E] break-words">
                          {pay.planName}
                        </p>
                        <p className="text-xs text-slate-600">{pay.provider}</p>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#080E1E] shrink-0">
                        {formatFCFA(pay.amountFCFA)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-500">
                        {pay.date} · {pay.reference}
                      </span>
                      <span
                        className="font-semibold shrink-0"
                        style={{ color: payStatusColor(pay.status) }}
                      >
                        {pay.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                      <th className="py-3 px-4 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium">Formule</th>
                      <th className="py-3 px-4 font-medium">Moyen</th>
                      <th className="py-3 px-4 font-medium">Référence</th>
                      <th className="py-3 px-4 font-medium">Statut</th>
                      <th className="py-3 px-4 text-right font-medium">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((pay) => (
                      <tr key={pay.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-xs text-slate-500">{pay.date}</td>
                        <td className="py-3 px-4 font-medium text-[#080E1E]">{pay.planName}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{pay.provider}</td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-500">
                          {pay.reference}
                        </td>
                        <td
                          className="py-3 px-4 text-xs font-semibold"
                          style={{ color: payStatusColor(pay.status) }}
                        >
                          {pay.status}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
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
