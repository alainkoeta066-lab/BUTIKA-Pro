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
            backgroundColor: '#17324D',
            borderColor: '#2864A5',
            color: '#FFFFFF',
          }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: '#2864A5', color: '#FFFFFF' }}
              >
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-2 min-w-0">
                <p className="text-xs font-semibold" style={{ color: '#A5D6E8' }}>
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
                        <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                          j
                        </span>
                      </div>
                    )}
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                        {padTime(trialCountdown.hours)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                        h
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                        {padTime(trialCountdown.minutes)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                        min
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: '#5EC9CD' }}>
                        {padTime(trialCountdown.seconds)}
                      </span>
                      <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                        s
                      </span>
                    </div>
                  </div>
                )}

                <p className="text-xs leading-relaxed" style={{ color: '#E1E8EF' }}>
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
              style={{ backgroundColor: '#087E83', color: '#FFFFFF' }}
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
            backgroundColor: '#17324D',
            borderColor: '#B7791F',
            color: '#FFFFFF',
          }}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: '#B7791F', color: '#FFFFFF' }}
              >
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-2 min-w-0">
                <p className="text-xs font-semibold" style={{ color: '#F5C77E' }}>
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
                      <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                        j
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {padTime(renewalCountdown.hours)}
                    </span>
                    <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                      h
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                      {padTime(renewalCountdown.minutes)}
                    </span>
                    <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                      min
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: '#F5C77E' }}>
                      {padTime(renewalCountdown.seconds)}
                    </span>
                    <span className="text-xs font-sans font-medium" style={{ color: '#C6D6E6' }}>
                      s
                    </span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: '#E1E8EF' }}>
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
                style={{ backgroundColor: '#087E83', color: '#FFFFFF' }}
              >
                Se réabonner (+ jours restants)
              </button>
              {!reminderOptedOut && onOptOutReminders && (
                <button
                  type="button"
                  onClick={onOptOutReminders}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border whitespace-nowrap shrink-0 transition-colors"
                  style={{ backgroundColor: '#1E3F61', borderColor: '#2864A5', color: '#E1E8EF' }}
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
                  style={{ backgroundColor: '#1E3F61', borderColor: '#2864A5', color: '#E1E8EF' }}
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
              style={{ borderColor: '#1E3F61', color: '#C6D6E6' }}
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
                  style={{ backgroundColor: '#2864A5', color: '#FFFFFF' }}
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
              style={{ borderColor: '#1E3F61', color: '#E1E8EF' }}
            >
              <span className="font-semibold" style={{ color: '#F5C77E' }}>
                Rappel (5h) : pensez à renouveler votre abonnement pour cumuler vos jours restants.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {onDismissInAppReminder && (
                  <button
                    type="button"
                    onClick={onDismissInAppReminder}
                    className="px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border whitespace-nowrap"
                    style={{ borderColor: '#2864A5', color: '#E1E8EF', backgroundColor: '#1E3F61' }}
                  >
                    Compris
                  </button>
                )}
                {onOptOutReminders && (
                  <button
                    type="button"
                    onClick={onOptOutReminders}
                    className="px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg border whitespace-nowrap"
                    style={{ borderColor: '#EFC2C2', color: '#FDF1F1', backgroundColor: '#C34242' }}
                  >
                    Ne plus rappeler
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {statsSlot}

      {/* Bandeau de bienvenue personnalisé */}
      <div className="rounded-xl bg-[#17324D] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-[#1E3F61] shadow-xs">
        <div className="space-y-1.5 min-w-0">
          <p className="text-xs font-semibold text-[#5EC9CD] break-words">
            {boutique.city} · {boutique.category} · ID {boutique.id}
          </p>
          <h1 className="text-xl sm:text-2xl font-display font-bold [text-wrap:balance]">
            Bienvenue chez {boutique.name}
          </h1>
          <p className="text-xs text-[#C6D6E6]">
            {boutique.openingHours} · Espace commerçant sécurisé propulsé par BOUTIKA-GESTION
          </p>
        </div>

        <div className="flex flex-col xs:flex-row sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#17324D] bg-white hover:bg-[#F4F7FA] rounded-lg transition-colors whitespace-nowrap"
          >
            <Bot className="w-4 h-4 text-[#087E83] shrink-0" />
            <span>Parler à BOUTIKA-GESTION</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-[#087E83] hover:bg-[#06666A] rounded-lg transition-colors whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4 shrink-0" />
            <span>Nouvelle vente</span>
          </button>
        </div>
      </div>

      {/* Résumé de la formule active (synchronisé en direct avec la Console Admin) */}
      {currentPlan && (
        <section
          aria-label="Formule et tarif actif"
          className="rounded-xl border border-[#E1E8EF] bg-white px-4 sm:px-5 py-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EFF5FB] border border-[#C6DAEE] text-[#2864A5] flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs sm:text-sm font-display font-bold text-[#17324D]">
                  {currentPlan.name}
                </p>
                <span className="text-xs sm:text-sm font-mono font-bold text-[#087E83] tabular-nums">
                  {currentPlan.priceFCFA === 0
                    ? `Gratuit (${currentPlan.durationDays} j)`
                    : `${formatFCFA(currentPlan.priceFCFA)} / ${currentPlan.durationDays} j`}
                </span>
              </div>
              <p className="text-xs text-[#617282]">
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
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-[#17324D] bg-[#F4F7FA] hover:bg-[#E1E8EF] border border-[#E1E8EF] rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
          >
            <span>Voir les tarifs</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#2864A5] shrink-0" />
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
              : 'border-[#E1E8EF] bg-white'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                  celebrationActive || investmentGoal?.achieved
                    ? 'bg-[#EDF8F2] border-[#BCE3CE] text-[#218653]'
                    : 'bg-[#FDF7EC] border-[#EDD4A2] text-[#B7791F]'
                }`}
              >
                {celebrationActive || investmentGoal?.achieved ? (
                  <Sparkles className="w-4 h-4" />
                ) : (
                  <Target className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs sm:text-sm font-display font-bold text-[#17324D]">
                  {investmentGoal?.targetAmountFCFA
                    ? `Somme investie en marchandises : ${formatFCFA(investmentGoal.targetAmountFCFA)}`
                    : 'Suivi de votre somme investie en marchandises'}
                </p>
                <p className="text-xs text-[#617282] leading-relaxed">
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
                  className="px-3 py-2 min-h-[38px] rounded-lg bg-[#218653] hover:bg-[#1B6E44] text-white text-xs font-semibold whitespace-nowrap"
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
                className="px-3 py-2 min-h-[38px] rounded-lg border border-[#E1E8EF] bg-[#F4F7FA] hover:bg-[#E1E8EF] text-xs font-semibold text-[#17324D] whitespace-nowrap"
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
                      pct >= 100 ? 'bg-[#218653]' : 'bg-[#087E83]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono text-[#617282] tabular-nums">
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
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[#E1E8EF]"
            >
              <input
                type="text"
                inputMode="numeric"
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value.replace(/[^0-9\s]/g, ''))}
                placeholder={`Somme approximative (${boutique.currency || 'F CFA'})`}
                className="flex-1 px-3 py-2 min-h-[40px] text-sm font-mono rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A]"
              />
              <button
                type="submit"
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#087E83] hover:bg-[#06666A] text-white text-xs font-bold shrink-0"
              >
                Enregistrer
              </button>
              <button
                type="button"
                onClick={() => setEditingGoal(false)}
                className="px-3 py-2 min-h-[40px] rounded-lg border border-[#E1E8EF] bg-white text-xs font-semibold text-[#617282] shrink-0"
              >
                Annuler
              </button>
            </form>
          )}
        </section>
      )}

      {/* 4 cartes de pilotage harmonisées */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-semibold text-[#617282]">
            Commandes actives
          </p>
          <p className="text-xl font-display font-bold text-[#17324D] font-mono tabular-nums">
            {activeOrders.length}
          </p>
          <p className="text-xs text-[#617282] tabular-nums pt-2 border-t border-[#E1E8EF]">
            {orders.length} commande{orders.length > 1 ? 's' : ''} au total
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-semibold text-[#617282]">
            Produits enregistrés
          </p>
          <p className="text-xl font-display font-bold text-[#17324D] font-mono tabular-nums">
            {products.length}
          </p>
          <p className="text-xs text-[#617282] tabular-nums pt-2 border-t border-[#E1E8EF]">
            {totalUnitsInStock} unité{totalUnitsInStock > 1 ? 's' : ''} en rayon
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <p className="text-xs font-semibold text-[#617282]">
            Autres dépenses
          </p>
          <p className="text-xl font-display font-bold text-[#17324D] font-mono tabular-nums">
            {formatFCFA(financials.totalExpenses)}
          </p>
          <p className="text-xs text-[#617282] tabular-nums pt-2 border-t border-[#E1E8EF]">
            {expenses.length} opération{expenses.length > 1 ? 's' : ''} · Coût d’achat articles{' '}
            {formatFCFA(financials.costOfGoodsSold)}
          </p>
        </div>

        <div className="h-full rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#617282]">
              Bénéfice net
            </p>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#2864A5] hover:underline shrink-0"
            >
              <span>Rapports</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p
            className={`text-xl font-display font-bold font-mono tabular-nums ${
              financials.netProfit >= 0 ? 'text-[#218653]' : 'text-[#C34242]'
            }`}
          >
            {financials.netProfit >= 0 ? '+' : ''}
            {formatFCFA(financials.netProfit)}
          </p>
          <p className="text-xs text-[#617282] font-mono tabular-nums pt-2 border-t border-[#E1E8EF]">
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
        <section className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold text-[#17324D]">
                Tendance des ventes (7 derniers jours)
              </h2>
              <p className="text-xs text-[#617282]">
                Encaissements validés réels en F CFA · Total :{' '}
                <span className="font-mono font-semibold text-[#17324D] tabular-nums">
                  {formatFCFA(financials.totalRevenue)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-semibold text-[#2864A5] hover:underline whitespace-nowrap"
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
                  <span className="text-xs font-mono tabular-nums text-[#617282] text-center">
                    <span className="sm:hidden">{compactLabel}</span>
                    <span className="hidden sm:inline">
                      {new Intl.NumberFormat('fr-FR').format(d.total)}
                    </span>
                  </span>
                  <div className="w-full max-w-[44px] flex-1 flex items-end">
                    <div
                      className="w-full rounded-t-lg transition-all"
                      style={{
                        height: `${h}%`,
                        backgroundColor:
                          d.total === 0 ? '#E1E8EF' : d.isToday ? '#17324D' : '#2864A5',
                      }}
                    />
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      d.isToday ? 'text-[#17324D] font-bold' : 'text-[#617282]'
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
        <section className="lg:col-span-5 rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-[#17324D]">Alertes de stock</h2>
              <p className="text-xs text-[#617282]">
                {lowStock.length} article{lowStock.length > 1 ? 's' : ''} proche
                {lowStock.length > 1 ? 's' : ''} de la rupture
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="text-xs font-semibold text-[#2864A5] hover:underline whitespace-nowrap shrink-0"
            >
              Gérer le stock
            </button>
          </div>

          {lowStock.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#617282] flex-1 flex items-center justify-center">
              Tous les produits sont au-dessus de leur seuil d’alerte.
            </div>
          ) : (
            <div className="divide-y divide-[#E1E8EF] flex-1">
              {lowStock.map((p) => (
                <div
                  key={p.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Package className="w-4 h-4 text-[#B7791F] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-[#172B3A] break-words leading-snug">
                        {p.name}
                      </p>
                      <p className="text-xs text-[#B7791F] font-mono font-semibold tabular-nums">
                        {p.quantity} restant{p.quantity > 1 ? 's' : ''} · Seuil {p.alertThreshold}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('stock')}
                    className="self-start sm:self-center px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[#17324D] bg-white border border-[#E1E8EF] rounded-lg hover:bg-[#F4F7FA] shrink-0 whitespace-nowrap"
                  >
                    Réassort
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Activités récentes */}
      <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[#17324D]">Activités récentes</h2>
          <span className="text-xs text-[#617282] tabular-nums">
            {recentActivities.length} dernières opérations
          </span>
        </div>
        <div className="divide-y divide-[#E1E8EF]">
          {recentActivities.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#617282]">
              Aucune activité enregistrée pour le moment. Commencez par ajouter vos produits ou enregistrer une première vente.
            </p>
          ) : (
            recentActivities.map((act) => (
              <div
                key={act.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#172B3A] break-words">{act.title}</p>
                  <p className="text-xs text-[#617282] break-words">{act.meta}</p>
                </div>
                <span
                  className={`font-mono font-semibold tabular-nums whitespace-nowrap self-start sm:self-center ${
                    act.positive ? 'text-[#218653]' : 'text-[#617282]'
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
