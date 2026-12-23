import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BellOff,
  BellRing,
  Bot,
  Clock,
  CreditCard,
  Package,
  ShoppingCart,
  Sparkles,
  Target,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  MerchantSection,
  StockMovement,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../../types/boutika';
import {
  buildLast7DaysSalesSeries,
  calculateBoutiqueFinancials,
} from '../../utils/finance';
import type { DateKey } from '../../utils/bilan';
import { subscriptionDaysRemaining } from '../../utils/ownerSecurity';
import {
  computeSubscriptionCountdown,
  formatCountdownClock,
  SUBSCRIPTION_REMINDER_WINDOW_DAYS,
} from '../../utils/subscriptionReminders';
import {
  clampTrialExpirationDate,
  formatSubscriptionDateTime,
  type TrialAccessStatus,
} from '../../utils/trialLimits';
import {
  formatCelebrationRemaining,
  type InvestmentGoalRecord,
} from '../../utils/investmentGoal';
import { BoutiqueTrendChart } from './BoutiqueTrendChart';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  expenses: BoutikaExpense[];
  movements: StockMovement[];
  today: DateKey;
  subscription?: SubscriptionRecord;
  currentPlan?: SubscriptionPlan;
  plansCount?: number;
  trialStatus?: TrialAccessStatus;
  reminderOptedOut?: boolean;
  inAppReminderVisible?: boolean;
  notificationPermission?: 'granted' | 'denied' | 'default' | 'unsupported';
  onOptOutReminders?: () => void;
  onEnableReminders?: () => void;
  onRequestNotificationPermission?: () => void;
  onDismissInAppReminder?: () => void;
  onNavigate: (section: MerchantSection) => void;
  investmentGoal?: InvestmentGoalRecord | null;
  totalValidatedSalesFCFA?: number;
  celebrationActive?: boolean;
  celebrationNowMs?: number;
  onSaveInvestmentGoal?: (targetAmountFCFA: number | null) => void;
  onReopenCelebration?: () => void;
  statsSlot?: React.ReactNode;
}

export const MerchantDashboardView: React.FC<Props> = ({
  boutique,
  products,
  sales,
  orders,
  expenses,
  movements,
  today,
  subscription,
  currentPlan,
  plansCount,
  trialStatus,
  reminderOptedOut = false,
  inAppReminderVisible = false,
  notificationPermission = 'unsupported',
  onOptOutReminders,
  onEnableReminders,
  onRequestNotificationPermission,
  onDismissInAppReminder,
  onNavigate,
  investmentGoal = null,
  totalValidatedSalesFCFA = 0,
  celebrationActive = false,
  celebrationNowMs = Date.now(),
  onSaveInvestmentGoal,
  onReopenCelebration,
  statsSlot,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState('');

  const isTrialCountdownVisible = Boolean(trialStatus?.isTrial && !trialStatus.expired);
  const subDaysRemaining = subscription
    ? subscriptionDaysRemaining(subscription.expirationDate, today, now.getTime())
    : null;
  const isRenewalCountdownVisible = Boolean(
    !trialStatus?.isTrial &&
      !trialStatus?.expired &&
      subscription &&
      subscription.status === 'Actif' &&
      subDaysRemaining !== null &&
      subDaysRemaining >= 0 &&
      subDaysRemaining <= SUBSCRIPTION_REMINDER_WINDOW_DAYS,
  );

  useEffect(() => {
    if (!isTrialCountdownVisible && !isRenewalCountdownVisible) return;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [isTrialCountdownVisible, isRenewalCountdownVisible]);

  const trialExpirationDate = useMemo(() => {
    if (!subscription) return '';
    return clampTrialExpirationDate(subscription.startDate, subscription.expirationDate);
  }, [subscription]);

  const trialCountdown = useMemo(
    () =>
      isTrialCountdownVisible && trialExpirationDate
        ? computeSubscriptionCountdown(trialExpirationDate, now)
        : null,
    [isTrialCountdownVisible, trialExpirationDate, now],
  );

  const renewalCountdown = useMemo(
    () =>
      isRenewalCountdownVisible && subscription
        ? computeSubscriptionCountdown(subscription.expirationDate, now)
        : null,
    [isRenewalCountdownVisible, subscription, now],
  );

  const financials = useMemo(
    () => calculateBoutiqueFinancials(sales, products, expenses),
    [sales, products, expenses],
  );

  const lowStock = useMemo(
    () => products.filter((p) => p.quantity <= p.alertThreshold),
    [products],
  );

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status === 'En attente' || o.status === 'En préparation'),
    [orders],
  );

  const totalUnitsInStock = useMemo(
    () => products.reduce((a, p) => a + p.quantity, 0),
    [products],
  );

  const chartDays = useMemo(() => buildLast7DaysSalesSeries(sales), [sales]);
  const maxChart = Math.max(1, ...chartDays.map((d) => d.total));

  const recentActivities = useMemo(() => {
    const saleEvents = sales.slice(0, 4).map((s) => ({
      id: s.id,
      title: `${s.status === 'Annulée' ? 'Vente annulée' : 'Vente'} · ${s.clientName}`,
      meta: `${s.paymentMethod} · ${s.createdAt}`,
      amount: s.status === 'Validée' ? `+${formatFCFA(s.total)}` : formatFCFA(s.total),
      positive: s.status === 'Validée',
    }));
    const mvtEvents = movements.slice(0, 3).map((m) => ({
      id: m.id,
      title: `${m.type} · ${m.productName}`,
      meta: `${m.reason} · ${m.createdAt}`,
      amount: `${m.quantityDelta > 0 ? '+' : ''}${m.quantityDelta} u`,
      positive: m.quantityDelta > 0,
    }));
    return [...saleEvents, ...mvtEvents].slice(0, 6);
  }, [sales, movements]);

  const padTime = (n: number) => String(Math.max(0, n)).padStart(2, '0');

  return (
    <div className="space-y-6">
      {/* Compte à rebours essai gratuit (positionné tout en haut du Tableau de bord) */}
      {isTrialCountdownVisible && trialCountdown && trialStatus && (
        <section
          aria-label="Compte à rebours essai gratuit"
          className="rounded-xl border p-5 sm:p-6 space-y-4 shadow-xs"
          style={{
            backgroundColor: '#0B1F33',
            borderColor: '#1D5CA4',
            color: '#FFFFFF',
          }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
              >
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-2 min-w-0">
                <p className="text-xs font-semibold" style={{ color: '#DFBE6D' }}>
                  Essai gratuit (48h max) · Fin le{' '}
                  <span className="font-mono tabular-nums">
                    {formatSubscriptionDateTime(trialExpirationDate)}
                  </span>{' '}
                  ·{' '}
                  <span className="font-mono tabular-nums">
                    {trialStatus.todaySalesCount} / {trialStatus.dailySalesLimit ?? 100} ventes aujourd&apos;hui
                  </span>
                </p>

                {trialCountdown.expired ? (
                  <p className="text-xl sm:text-2xl font-display font-bold text-white">
                    Essai arrivé à échéance
                  </p>
                ) : (
                  <div
                    className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono tabular-nums"
                    aria-label={`Temps restant : ${formatCountdownClock(trialCountdown)}`}
                  >
                    {trialCountdown.days > 0 && (
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                          {padTime(trialCountdown.days)}
                        </span>
                        <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                          j
                        </span>
                      </div>
                    )}
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                        {padTime(trialCountdown.hours)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                        h
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                        {padTime(trialCountdown.minutes)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                        min
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: '#DFBE6D' }}>
                        {padTime(trialCountdown.seconds)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                        s
                      </span>
                    </div>
                  </div>
                )}

                <p className="text-xs leading-relaxed" style={{ color: '#DCE4ED' }}>
                  {trialStatus.salesLimitReached
                    ? 'Plafond de 100 ventes atteint pour aujourd’hui. Passez à une formule payante pour encaisser sans limite.'
                    : 'Toutes vos données restent sauvegardées lors du passage vers un abonnement mensuel.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('subscription')}
              className="px-5 py-2.5 min-h-[44px] text-xs sm:text-sm font-bold rounded-xl shrink-0 self-start lg:self-center whitespace-nowrap transition-colors"
              style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
            >
              Choisir un abonnement
            </button>
          </div>
        </section>
      )}

      {/* Compte à rebours J-5 avant la fin de l'abonnement (positionné tout en haut du Tableau de bord) */}
      {isRenewalCountdownVisible && renewalCountdown && subscription && (
        <section
          aria-label="Compte à rebours de renouvellement"
          className="rounded-xl border p-5 sm:p-6 space-y-4 shadow-xs"
          style={{
            backgroundColor: '#0B1F33',
            borderColor: '#B98E2F',
            color: '#FFFFFF',
          }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: '#B98E2F', color: '#FFFFFF' }}
              >
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-2 min-w-0">
                <p className="text-xs font-semibold" style={{ color: '#E7C675' }}>
                  Échéance proche ·{' '}
                  {subDaysRemaining === 0 ? "Expire aujourd'hui" : `J-${subDaysRemaining}`} · Fin le{' '}
                  <span className="font-mono tabular-nums">
                    {formatSubscriptionDateTime(subscription.expirationDate)}
                  </span>
                </p>

                <div
                  className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono tabular-nums"
                  aria-label={`Temps restant : ${formatCountdownClock(renewalCountdown)}`}
                >
                  {renewalCountdown.days > 0 && (
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                        {padTime(renewalCountdown.days)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                        j
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {padTime(renewalCountdown.hours)}
                    </span>
                    <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                      h
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {padTime(renewalCountdown.minutes)}
                    </span>
                    <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                      min
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: '#E7C675' }}>
                      {padTime(renewalCountdown.seconds)}
                    </span>
                    <span className="text-xs font-sans font-medium" style={{ color: '#B8CBE0' }}>
                      s
                    </span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: '#DCE4ED' }}>
                  Renouvelez dès maintenant : vos{' '}
                  <strong className="text-white tabular-nums">
                    {Math.max(1, subDaysRemaining ?? 0)} jour(s) restant(s)
                  </strong>{' '}
                  seront automatiquement ajoutés à votre nouvelle durée d&apos;abonnement.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('subscription')}
                className="px-5 py-2.5 min-h-[44px] text-xs sm:text-sm font-bold rounded-xl whitespace-nowrap shrink-0 transition-colors"
                style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
              >
                Se réabonner (+ jours restants)
              </button>
              {!reminderOptedOut && onOptOutReminders && (
                <button
                  type="button"
                  onClick={onOptOutReminders}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border whitespace-nowrap shrink-0 transition-colors"
                  style={{ backgroundColor: '#16314E', borderColor: '#1D5CA4', color: '#DCE4ED' }}
                >
                  <BellOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Refuser les rappels</span>
                </button>
              )}
              {reminderOptedOut && onEnableReminders && (
                <button
                  type="button"
                  onClick={onEnableReminders}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border whitespace-nowrap shrink-0 transition-colors"
                  style={{ backgroundColor: '#16314E', borderColor: '#1D5CA4', color: '#DCE4ED' }}
                >
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                  <span>Réactiver rappels (5h)</span>
                </button>
              )}
            </div>
          </div>

          {!reminderOptedOut && (
            <div
              className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ borderColor: '#16314E', color: '#B8CBE0' }}
            >
              <span>
                {notificationPermission === 'granted'
                  ? 'Rappels automatiques actifs toutes les 5 heures (même hors de l’application lorsque le navigateur l’autorise).'
                  : notificationPermission === 'denied'
                    ? 'Notifications système bloquées sur cet appareil : les rappels s’afficheront ici toutes les 5 heures.'
                    : 'Activez les alertes système pour recevoir le rappel toutes les 5 heures même si vous n’êtes pas dans l’application.'}
              </span>
              {notificationPermission === 'default' && onRequestNotificationPermission && (
                <button
                  type="button"
                  onClick={onRequestNotificationPermission}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
                  style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
                >
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                  <span>Autoriser les alertes</span>
                </button>
              )}
            </div>
          )}

          {inAppReminderVisible && !reminderOptedOut && (
            <div
              className="pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              style={{ borderColor: '#16314E', color: '#DCE4ED' }}
            >
              <span className="font-semibold" style={{ color: '#E7C675' }}>
                Rappel (5h) : pensez à renouveler votre abonnement pour cumuler vos jours restants.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {onDismissInAppReminder && (
                  <button
                    type="button"
                    onClick={onDismissInAppReminder}
                    className="px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border whitespace-nowrap"
                    style={{ borderColor: '#1D5CA4', color: '#DCE4ED', backgroundColor: '#16314E' }}
                  >
                    Compris
                  </button>
                )}
                {onOptOutReminders && (
                  <button
                    type="button"
                    onClick={onOptOutReminders}
                    className="px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg border whitespace-nowrap"
                    style={{ borderColor: '#EFC2C2', color: '#FDF1F1', backgroundColor: '#B83737' }}
                  >
                    Ne plus rappeler
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Carte financière principale (style application bancaire / FinTech) */}
      <section
        aria-label="Synthèse financière principale"
        className="rounded-xl bg-[#0B1F33] text-white p-5 sm:p-6 border border-[#1B3A5A] shadow-sm space-y-5"
      >
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <p className="text-xs font-medium text-[#DFBE6D]">
              {boutique.name} · {boutique.city} · {boutique.category}
            </p>
            <div className="space-y-1">
              <p className="text-xs font-medium text-[#9EB8D4]">
                Solde de caisse cumulé (ventes encaissées − dépenses)
              </p>
              <p className="text-3xl sm:text-4xl font-display font-bold font-mono tabular-nums tracking-tight text-white">
                {formatFCFA(financials.totalRevenue - financials.totalExpenses)}
              </p>
            </div>
            <p className="text-[11px] text-[#9EB8D4] font-mono tabular-nums">
              Compte boutique {boutique.id} · {boutique.openingHours}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-lg transition-colors whitespace-nowrap"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span>Nouvelle vente</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#0B1F33] bg-white hover:bg-[#EDF2F7] rounded-lg transition-colors whitespace-nowrap"
            >
              <Bot className="w-4 h-4 text-[#1D5CA4] shrink-0" />
              <span>Parler à BOUTIKA AI</span>
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-[#1D3B5B] grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium text-[#9EB8D4]">Total des ventes</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-white">
              {formatFCFA(financials.totalRevenue)}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium text-[#9EB8D4]">Recettes du jour</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#6FE3B2]">
              +{formatFCFA(financials.revenueToday)}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium text-[#9EB8D4]">Dépenses</p>
            <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-[#F29C9C]">
              -{formatFCFA(financials.totalExpenses)}
            </p>
          </div>
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium text-[#9EB8D4]">Bénéfice net</p>
            <p
              className={`text-sm sm:text-base font-mono font-bold tabular-nums ${
                financials.netProfit >= 0 ? 'text-[#6FE3B2]' : 'text-[#F29C9C]'
              }`}
            >
              {financials.netProfit >= 0 ? '+' : ''}
              {formatFCFA(financials.netProfit)}
            </p>
          </div>
        </div>
      </section>

      {statsSlot}

      {/* Résumé de la formule active (synchronisé en direct avec la Console Admin) */}
      {currentPlan && (
        <section
          aria-label="Formule et tarif actif"
          className="rounded-xl border border-[#DCE4ED] bg-white px-4 sm:px-5 py-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EFF5FB] border border-[#C6DAEE] text-[#1D5CA4] flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs sm:text-sm font-display font-bold text-[#0B1F33]">
                  {currentPlan.name}
                </p>
                <span className="text-xs sm:text-sm font-mono font-bold text-[#1D5CA4] tabular-nums">
                  {currentPlan.priceFCFA === 0
                    ? `Gratuit (${currentPlan.durationDays} j)`
                    : `${formatFCFA(currentPlan.priceFCFA)} / ${currentPlan.durationDays} j`}
                </span>
              </div>
              <p className="text-xs text-[#5A6B7C]">
                {currentPlan.maxBoutiques} btq · {currentPlan.maxProducts} prod · IA{' '}
                {currentPlan.aiDailyQuota ?? 15}/j
                {subscription ? ` · Statut : ${subscription.status}` : ''}
                {typeof plansCount === 'number' && plansCount > 0
                  ? ` · ${plansCount} formule(s) disponible(s)`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('subscription')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-[#0B1F33] bg-[#F1F5F9] hover:bg-[#DCE4ED] border border-[#DCE4ED] rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
          >
            <span>Voir les tarifs</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#1D5CA4] shrink-0" />
          </button>
        </section>
      )}

      {/* Suivi de la somme investie en marchandises (+ célébration fleurie de 5h) */}
      {onSaveInvestmentGoal && (
        <section
          aria-label="Objectif d'investissement marchandises"
          className={`rounded-xl border px-4 sm:px-5 py-4 shadow-xs space-y-3 ${
            celebrationActive
              ? 'border-[#E6B33E] bg-[#FFFDF7]'
              : 'border-[#DCE4ED] bg-white'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                  celebrationActive || investmentGoal?.achieved
                    ? 'bg-[#EDF8F2] border-[#BCE3CE] text-[#16794B]'
                    : 'bg-[#FDF7EC] border-[#EDD4A2] text-[#B98E2F]'
                }`}
              >
                {celebrationActive || investmentGoal?.achieved ? (
                  <Sparkles className="w-4 h-4" />
                ) : (
                  <Target className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs sm:text-sm font-display font-bold text-[#0B1F33]">
                  {investmentGoal?.targetAmountFCFA
                    ? `Somme investie en marchandises : ${formatFCFA(investmentGoal.targetAmountFCFA)}`
                    : 'Suivi de votre somme investie en marchandises'}
                </p>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  {celebrationActive && investmentGoal?.celebrationEndsAtMs
                    ? `Objectif atteint ! Célébration fleurie active encore ${formatCelebrationRemaining(
                        investmentGoal.celebrationEndsAtMs,
                        celebrationNowMs,
                      )}.`
                    : investmentGoal?.targetAmountFCFA
                      ? investmentGoal.achieved
                        ? 'Félicitations ! Vous avez déjà atteint votre somme investie.'
                        : `${formatFCFA(
                            Math.max(0, totalValidatedSalesFCFA - investmentGoal.baselineRevenueFCFA),
                          )} vendus sur ${formatFCFA(investmentGoal.targetAmountFCFA)} — il reste ${formatFCFA(
                            Math.max(
                              0,
                              investmentGoal.targetAmountFCFA -
                                Math.max(0, totalValidatedSalesFCFA - investmentGoal.baselineRevenueFCFA),
                            ),
                          )}.`
                      : 'Indiquez la somme approximative de vos marchandises pour recevoir des félicitations fleuries (5h) le jour où vous l’atteignez.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
              {celebrationActive && onReopenCelebration && (
                <button
                  type="button"
                  onClick={onReopenCelebration}
                  className="px-3 py-2 min-h-[38px] rounded-lg bg-[#16794B] hover:bg-[#12623D] text-white text-xs font-semibold whitespace-nowrap"
                >
                  Voir les félicitations
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setGoalInput(
                    investmentGoal?.targetAmountFCFA
                      ? String(investmentGoal.targetAmountFCFA)
                      : '',
                  );
                  setEditingGoal((prev) => !prev);
                }}
                className="px-3 py-2 min-h-[38px] rounded-lg border border-[#DCE4ED] bg-[#F1F5F9] hover:bg-[#DCE4ED] text-xs font-semibold text-[#0B1F33] whitespace-nowrap"
              >
                {investmentGoal?.targetAmountFCFA ? 'Modifier le montant' : 'Définir ma somme'}
              </button>
            </div>
          </div>

          {investmentGoal?.targetAmountFCFA && investmentGoal.targetAmountFCFA > 0 && (() => {
            const progressed = Math.max(
              0,
              totalValidatedSalesFCFA - investmentGoal.baselineRevenueFCFA,
            );
            const pct = Math.min(
              100,
              Math.round((progressed / investmentGoal.targetAmountFCFA) * 100),
            );
            return (
              <div className="space-y-1">
                <div className="w-full h-2.5 rounded-full bg-[#EBF1F6] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      pct >= 100 ? 'bg-[#16794B]' : 'bg-[#1D5CA4]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-[#5A6B7C] tabular-nums">
                  <span>{pct} % atteint</span>
                  <span>{formatFCFA(progressed)} / {formatFCFA(investmentGoal.targetAmountFCFA)}</span>
                </div>
              </div>
            );
          })()}

          {editingGoal && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cleaned = goalInput.replace(/[^0-9]/g, '');
                const parsed = Number(cleaned);
                if (!cleaned || !Number.isFinite(parsed) || parsed <= 0) {
                  onSaveInvestmentGoal(null);
                } else {
                  onSaveInvestmentGoal(Math.round(parsed));
                }
                setEditingGoal(false);
              }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[#DCE4ED]"
            >
              <input
                type="text"
                inputMode="numeric"
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value.replace(/[^0-9\s]/g, ''))}
                placeholder={`Somme approximative (${boutique.currency || 'F CFA'})`}
                className="flex-1 px-3 py-2 min-h-[40px] text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
              />
              <button
                type="submit"
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#1D5CA4] hover:bg-[#174B87] text-white text-xs font-bold shrink-0"
              >
                Enregistrer
              </button>
              <button
                type="button"
                onClick={() => setEditingGoal(false)}
                className="px-3 py-2 min-h-[40px] rounded-lg border border-[#DCE4ED] bg-white text-xs font-semibold text-[#5A6B7C] shrink-0"
              >
                Annuler
              </button>
            </form>
          )}
        </section>
      )}

      {/* 4 cartes de pilotage harmonisées */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-semibold text-[#5A6B7C]">
            Commandes actives
          </p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#0B1F33] font-mono tabular-nums">
            {activeOrders.length}
          </p>
          <p className="text-xs text-[#5A6B7C] tabular-nums pt-2 border-t border-[#E6ECF2]">
            {orders.length} commande{orders.length > 1 ? 's' : ''} au total
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-semibold text-[#5A6B7C]">
            Produits enregistrés
          </p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#0B1F33] font-mono tabular-nums">
            {products.length}
          </p>
          <p className="text-xs text-[#5A6B7C] tabular-nums pt-2 border-t border-[#E6ECF2]">
            {totalUnitsInStock} unité{totalUnitsInStock > 1 ? 's' : ''} en rayon
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-semibold text-[#5A6B7C]">
            Autres dépenses
          </p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#B83737] font-mono tabular-nums">
            {formatFCFA(financials.totalExpenses)}
          </p>
          <p className="text-xs text-[#5A6B7C] tabular-nums pt-2 border-t border-[#E6ECF2]">
            {expenses.length} opération{expenses.length > 1 ? 's' : ''} · Coût articles{' '}
            {formatFCFA(financials.costOfGoodsSold)}
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#DCE4ED] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#5A6B7C]">
              Bénéfice net
            </p>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D5CA4] hover:underline shrink-0"
            >
              <span>Rapports</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p
            className={`text-xl sm:text-2xl font-display font-bold font-mono tabular-nums ${
              financials.netProfit >= 0 ? 'text-[#16794B]' : 'text-[#B83737]'
            }`}
          >
            {financials.netProfit >= 0 ? '+' : ''}
            {formatFCFA(financials.netProfit)}
          </p>
          <p className="text-xs text-[#5A6B7C] font-mono tabular-nums pt-2 border-t border-[#E6ECF2]">
            Ventes − Coût d’achat − Dépenses
          </p>
        </div>
      </div>

      {/* Courbe d'évolution sur le tableau de bord */}
      <BoutiqueTrendChart
        sales={sales}
        expenses={expenses}
        products={products}
        today={today}
      />

      {/* Graphique des ventes réelles (7 jours) + Alertes de stock complètes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold text-[#0B1F33]">
                Tendance des ventes (7 derniers jours)
              </h2>
              <p className="text-xs text-[#5A6B7C]">
                Encaissements validés réels en F CFA · Total :{' '}
                <span className="font-mono font-semibold text-[#0B1F33] tabular-nums">
                  {formatFCFA(financials.totalRevenue)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-semibold text-[#1D5CA4] hover:underline whitespace-nowrap"
            >
              Ouvrir les ventes
            </button>
          </div>

          <div className="h-48 flex items-end gap-1.5 sm:gap-3 pt-4">
            {chartDays.map((d) => {
              const h = d.total > 0 ? Math.max(12, Math.round((d.total / maxChart) * 100)) : 4;
              const compactLabel =
                d.total >= 1000
                  ? `${Math.round(d.total / 1000)}k`
                  : d.total > 0
                    ? String(d.total)
                    : '0';
              return (
                <div
                  key={d.dateIso}
                  className="flex-1 min-w-0 flex flex-col items-center gap-1.5 h-full justify-end"
                >
                  <span className="text-[11px] font-mono tabular-nums text-[#5A6B7C] text-center">
                    <span className="sm:hidden">{compactLabel}</span>
                    <span className="hidden sm:inline">
                      {new Intl.NumberFormat('fr-FR').format(d.total)}
                    </span>
                  </span>
                  <div className="w-full max-w-[44px] flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-md transition-all"
                      style={{
                        height: `${h}%`,
                        backgroundColor:
                          d.total === 0 ? '#E4EBF3' : d.isToday ? '#0B1F33' : '#1D5CA4',
                      }}
                    />
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      d.isToday ? 'text-[#0B1F33] font-bold' : 'text-[#5A6B7C]'
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Alertes de stock : affichage complet des noms de produits */}
        <section className="lg:col-span-5 rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-[#0B1F33]">Alertes de stock</h2>
              <p className="text-xs text-[#5A6B7C]">
                {lowStock.length} article{lowStock.length > 1 ? 's' : ''} proche
                {lowStock.length > 1 ? 's' : ''} de la rupture
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="text-xs font-semibold text-[#1D5CA4] hover:underline whitespace-nowrap shrink-0"
            >
              Gérer le stock
            </button>
          </div>

          {lowStock.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#5A6B7C] flex-1 flex items-center justify-center">
              Tous les produits sont au-dessus de leur seuil d’alerte.
            </div>
          ) : (
            <div className="divide-y divide-[#DCE4ED] flex-1">
              {lowStock.map((p) => (
                <div
                  key={p.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Package className="w-4 h-4 text-[#B98E2F] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-[#0F2336] break-words leading-snug">
                        {p.name}
                      </p>
                      <p className="text-xs text-[#B98E2F] font-mono font-semibold tabular-nums">
                        {p.quantity} restant{p.quantity > 1 ? 's' : ''} · Seuil {p.alertThreshold}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('stock')}
                    className="self-start sm:self-center px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[#0B1F33] bg-white border border-[#DCE4ED] rounded-lg hover:bg-[#F1F5F9] shrink-0 whitespace-nowrap"
                  >
                    Réassort
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Activités récentes (présentation journal bancaire) */}
      <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[#0B1F33]">Transactions et mouvements récents</h2>
          <span className="text-xs text-[#5A6B7C] tabular-nums">
            {recentActivities.length} dernières opérations
          </span>
        </div>
        <div className="divide-y divide-[#E6ECF2]">
          {recentActivities.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#5A6B7C]">
              Aucune opération enregistrée pour le moment. Commencez par ajouter vos produits ou enregistrer une première vente.
            </p>
          ) : (
            recentActivities.map((act) => (
              <div
                key={act.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#0F2336] break-words">{act.title}</p>
                  <p className="text-xs text-[#5A6B7C] break-words">{act.meta}</p>
                </div>
                <span
                  className={`font-mono font-bold tabular-nums whitespace-nowrap self-start sm:self-center ${
                    act.positive ? 'text-[#16794B]' : 'text-[#B83737]'
                  }`}
                >
                  {act.amount}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
