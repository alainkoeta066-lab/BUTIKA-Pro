import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BellOff,
  BellRing,
  Bot,
  CheckCircle2,
  Clock,
  CreditCard,
  MessageSquare,
  Package,
  PlusSquare,
  Settings,
  ShoppingCart,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  Wifi,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import heroMerchantImg from '../../assets/images/hero_merchant_welcome_1798017364625.jpg';
import robotAssistantImg from '../../assets/images/boutika_ai_robot_1798017364447.jpg';
import { formatFCFA } from '../../data/boutikaSeed';
import { formatPlanDurationLabel } from '../../utils/publicTariffs';
import {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  EffectiveBoutiqueRemoteConfig,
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
  clients?: BoutikaClient[];
  expenses: BoutikaExpense[];
  movements: StockMovement[];
  today: DateKey;
  isOnline?: boolean;
  effectiveRemoteConfig?: EffectiveBoutiqueRemoteConfig | null;
  onAskAssistant?: (question: string) => void;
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

type DashboardPeriod = 'today' | 'week' | 'month';

function parseSaleDateMs(createdAt: string): number | null {
  if (!createdAt) return null;
  const direct = Date.parse(createdAt);
  if (Number.isFinite(direct)) return direct;
  const match = createdAt.match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (match) {
    const [, y, m, d, hh = '00', mm = '00'] = match;
    const ms = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const frMatch = createdAt.match(/(\d{2})\/(\d{2})\/(\d{4})(?:[ à\sT]+(\d{2}):(\d{2}))?/);
  if (frMatch) {
    const [, d, m, y, hh = '00', mm = '00'] = frMatch;
    const ms = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm)).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function getPeriodWindow(period: DashboardPeriod, todayKey: DateKey): {
  startMs: number;
  endMs: number;
  prevStartMs: number;
  prevEndMs: number;
  label: string;
} {
  const parts = todayKey.split('-').map((n) => Number.parseInt(n, 10));
  const baseDate =
    parts.length === 3 && parts.every(Number.isFinite)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date();
  baseDate.setHours(0, 0, 0, 0);
  const startOfToday = baseDate.getTime();
  const dayMs = 86_400_000;
  const endOfToday = startOfToday + dayMs;

  if (period === 'today') {
    return {
      startMs: startOfToday,
      endMs: endOfToday,
      prevStartMs: startOfToday - dayMs,
      prevEndMs: startOfToday,
      label: "Aujourd'hui",
    };
  }
  if (period === 'week') {
    const startMs = startOfToday - 6 * dayMs;
    return {
      startMs,
      endMs: endOfToday,
      prevStartMs: startMs - 7 * dayMs,
      prevEndMs: startMs,
      label: 'Cette semaine',
    };
  }
  const startOfMonth = new Date(baseDate.getFullYear(), baseDate.getMonth(), 1).getTime();
  const prevMonthStart = new Date(baseDate.getFullYear(), baseDate.getMonth() - 1, 1).getTime();
  return {
    startMs: startOfMonth,
    endMs: endOfToday,
    prevStartMs: prevMonthStart,
    prevEndMs: startOfMonth,
    label: 'Ce mois',
  };
}

function computeDeltaPercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function formatCompactMoney(amount: number): string {
  return `${new Intl.NumberFormat('fr-FR').format(Math.round(amount))} F`;
}

function isSafeProductImageUrl(url?: string): boolean {
  if (!url) return false;
  const clean = url.trim();
  return /^https:\/\//i.test(clean) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(clean);
}

const RisingBarsDecor: React.FC<{ color: string }> = ({ color }) => (
  <svg
    viewBox="0 0 64 56"
    className="w-14 h-12 sm:w-16 sm:h-14 shrink-0 pointer-events-none select-none"
    aria-hidden="true"
  >
    <line x1="2" y1="6" x2="2" y2="54" stroke={color} strokeWidth="1" strokeOpacity="0.35" />
    <rect x="8" y="42" width="7" height="12" rx="1.5" fill={color} fillOpacity="0.55" />
    <rect x="19" y="34" width="7" height="20" rx="1.5" fill={color} fillOpacity="0.68" />
    <rect x="30" y="25" width="7" height="29" rx="1.5" fill={color} fillOpacity="0.8" />
    <rect x="41" y="16" width="7" height="38" rx="1.5" fill={color} fillOpacity="0.9" />
    <rect x="52" y="6" width="7" height="48" rx="1.5" fill={color} fillOpacity="1" />
  </svg>
);

export const MerchantDashboardView: React.FC<Props> = ({
  boutique,
  products,
  sales,
  orders,
  clients = [],
  expenses,
  movements,
  today,
  isOnline = true,
  effectiveRemoteConfig,
  onAskAssistant,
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
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const [assistantQuestion, setAssistantQuestion] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [robotImgFailed, setRobotImgFailed] = useState(false);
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

  const periodStats = useMemo(() => {
    const win = getPeriodWindow(period, today);
    let currentSalesCount = 0;
    let currentRevenue = 0;
    let prevSalesCount = 0;
    let prevRevenue = 0;
    const uniqueClientsInSales = new Set<string>();

    for (const s of sales) {
      if (s.status !== 'Validée') continue;
      if (s.clientName && s.clientName.trim()) {
        uniqueClientsInSales.add(s.clientName.trim().toLowerCase());
      }
      const ms = parseSaleDateMs(s.createdAt);
      if (ms === null) {
        if (period === 'month') {
          currentSalesCount += 1;
          currentRevenue += s.total;
        }
        continue;
      }
      if (ms >= win.startMs && ms < win.endMs) {
        currentSalesCount += 1;
        currentRevenue += s.total;
      } else if (ms >= win.prevStartMs && ms < win.prevEndMs) {
        prevSalesCount += 1;
        prevRevenue += s.total;
      }
    }

    return {
      label: win.label,
      salesCount: currentSalesCount,
      revenue: currentRevenue,
      salesDelta: computeDeltaPercent(currentSalesCount, prevSalesCount),
      revenueDelta: computeDeltaPercent(currentRevenue, prevRevenue),
      uniqueClientsFallback: uniqueClientsInSales.size,
    };
  }, [sales, period, today]);

  const productImageById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      if (isSafeProductImageUrl(p.imageUrl)) {
        map.set(p.id, p.imageUrl);
      }
    }
    return map;
  }, [products]);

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

  const clientsCount = clients.length > 0 ? clients.length : periodStats.uniqueClientsFallback;

  const recentSalesRows = useMemo(() => {
    return sales.slice(0, 5).map((s) => {
      const firstItem = s.items[0];
      const totalQty = s.items.reduce((sum, it) => sum + it.quantity, 0);
      const title =
        s.items.length > 1 && firstItem
          ? `${firstItem.productName} (+${s.items.length - 1})`
          : firstItem?.productName || s.clientName || 'Vente boutique';
      const imgUrl = firstItem ? productImageById.get(firstItem.productId) : undefined;
      return {
        id: s.id,
        title,
        qty: totalQty || 1,
        createdAt: s.createdAt,
        total: s.total,
        validated: s.status === 'Validée',
        imgUrl,
      };
    });
  }, [sales, productImageById]);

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

  const welcomeSubtitle =
    effectiveRemoteConfig?.welcomeMessage?.trim() ||
    'Gérez votre boutique simplement, vendez plus et grandissez.';

  const aiEnabledByAdmin = effectiveRemoteConfig?.aiGlobalEnabled !== false &&
    effectiveRemoteConfig?.featureFlags?.assistantEnabled !== false;

  const handleAssistantSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = assistantQuestion.trim();
    if (q && onAskAssistant) {
      onAskAssistant(q);
      setAssistantQuestion('');
    } else {
      onNavigate('assistant');
    }
  };

  return (
    <div className="space-y-5">
      {/* Compte à rebours essai gratuit */}
      {isTrialCountdownVisible && trialCountdown && trialStatus && (
        <section
          aria-label="Compte à rebours essai gratuit"
          className="rounded-xl border p-4 sm:p-5 space-y-3 shadow-xs bg-[#071B3A] border-[#FFD400]/50 text-white"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#FFD400] text-[#071B3A]">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-semibold text-[#FFD400]">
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
                  <p className="text-lg sm:text-xl font-display font-bold text-white">
                    Essai arrivé à échéance
                  </p>
                ) : (
                  <div
                    className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono tabular-nums"
                    aria-label={`Temps restant : ${formatCountdownClock(trialCountdown)}`}
                  >
                    {trialCountdown.days > 0 && (
                      <span className="text-xl sm:text-2xl font-bold text-white">
                        {padTime(trialCountdown.days)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">j</span>
                      </span>
                    )}
                    <span className="text-xl sm:text-2xl font-bold text-white">
                      {padTime(trialCountdown.hours)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">h</span>
                    </span>
                    <span className="text-xl sm:text-2xl font-bold text-white">
                      {padTime(trialCountdown.minutes)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">min</span>
                    </span>
                    <span className="text-xl sm:text-2xl font-bold text-[#FFD400]">
                      {padTime(trialCountdown.seconds)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">s</span>
                    </span>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('subscription')}
              className="px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-bold rounded-xl shrink-0 self-start lg:self-center whitespace-nowrap bg-[#FFD400] hover:bg-[#F5C800] text-[#071B3A] transition-colors"
            >
              Choisir un abonnement
            </button>
          </div>
        </section>
      )}

      {/* Compte à rebours J-5 avant la fin de l'abonnement */}
      {isRenewalCountdownVisible && renewalCountdown && subscription && (
        <section
          aria-label="Compte à rebours de renouvellement"
          className="rounded-xl border p-4 sm:p-5 space-y-3 shadow-xs bg-[#071B3A] border-[#E87500]/70 text-white"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-[#E87500] text-white">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-semibold text-[#FFD400]">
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
                    <span className="text-xl sm:text-2xl font-bold text-white">
                      {padTime(renewalCountdown.days)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">j</span>
                    </span>
                  )}
                  <span className="text-xl sm:text-2xl font-bold text-white">
                    {padTime(renewalCountdown.hours)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">h</span>
                  </span>
                  <span className="text-xl sm:text-2xl font-bold text-white">
                    {padTime(renewalCountdown.minutes)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">min</span>
                  </span>
                  <span className="text-xl sm:text-2xl font-bold text-[#FFD400]">
                    {padTime(renewalCountdown.seconds)}<span className="text-xs font-sans text-[#B8CBE0] ml-1">s</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('subscription')}
                className="px-4 py-2.5 min-h-[42px] text-xs sm:text-sm font-bold rounded-xl whitespace-nowrap bg-[#FFD400] hover:bg-[#F5C800] text-[#071B3A] transition-colors"
              >
                Se réabonner
              </button>
              {!reminderOptedOut && onOptOutReminders && (
                <button
                  type="button"
                  onClick={onOptOutReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] text-xs font-semibold rounded-xl border border-[#25476B] bg-[#102B50] text-[#DCE4ED]"
                >
                  <BellOff className="w-3.5 h-3.5 shrink-0" />
                  <span>Couper rappels</span>
                </button>
              )}
              {reminderOptedOut && onEnableReminders && (
                <button
                  type="button"
                  onClick={onEnableReminders}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] text-xs font-semibold rounded-xl border border-[#25476B] bg-[#102B50] text-[#DCE4ED]"
                >
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                  <span>Réactiver rappels</span>
                </button>
              )}
            </div>
          </div>

          {!reminderOptedOut && (
            <div className="pt-2.5 border-t border-[#17365E] flex flex-wrap items-center justify-between gap-2 text-xs text-[#B8CBE0]">
              <span>
                {notificationPermission === 'granted'
                  ? 'Rappels automatiques actifs toutes les 5 heures.'
                  : 'Activez les alertes pour recevoir un rappel avant échéance.'}
              </span>
              {notificationPermission === 'default' && onRequestNotificationPermission && (
                <button
                  type="button"
                  onClick={onRequestNotificationPermission}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#1261C9] text-white"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  <span>Autoriser les alertes</span>
                </button>
              )}
            </div>
          )}

          {inAppReminderVisible && !reminderOptedOut && (
            <div className="pt-2.5 border-t border-[#17365E] flex flex-wrap items-center justify-between gap-2 text-xs text-[#DCE4ED]">
              <span className="font-semibold text-[#FFD400]">
                Rappel : pensez à renouveler votre abonnement pour cumuler vos jours restants.
              </span>
              <div className="flex items-center gap-2">
                {onDismissInAppReminder && (
                  <button
                    type="button"
                    onClick={onDismissInAppReminder}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[#25476B] bg-[#102B50]"
                  >
                    Compris
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* BANNIÈRE D'ACCUEIL HÉRO (Fidèle à la maquette BOUTIKA AI) */}
      <section
        aria-label="Accueil commerçant BOUTIKA AI"
        className="relative rounded-2xl overflow-hidden shadow-md bg-[#071B3A] min-h-[168px] sm:min-h-[196px] flex items-stretch"
      >
        {/* Photo boutique à droite avec dégradé protecteur */}
        {!heroImgFailed && (
          <img
            src={heroMerchantImg}
            alt="Commerçant souriant dans sa boutique avec BOUTIKA AI"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-y-0 right-0 w-full sm:w-[62%] md:w-[58%] h-full object-cover object-right"
          />
        )}
        {/* Scrim sombre à gauche + bande diagonale jaune signature */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(108deg, #071B3A 0%, #071B3A 44%, #102B50 51%, rgba(7,27,58,0.35) 68%, rgba(7,27,58,0.08) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute inset-y-0 pointer-events-none"
          style={{
            left: '44%',
            width: '44px',
            backgroundColor: '#FFD400',
            transform: 'skewX(-18deg)',
            boxShadow: '0 0 24px rgba(0,0,0,0.22)',
          }}
        />

        {/* Contenu texte à gauche */}
        <div className="relative z-10 w-full sm:w-[52%] px-5 sm:px-7 py-6 sm:py-7 flex flex-col justify-center gap-1.5">
          <h2 className="text-2xl sm:text-3xl font-display font-extrabold italic tracking-tight text-white leading-tight">
            Bienvenue sur
            <span className="block text-[#FFD400] tracking-tight not-italic sm:italic">
              BOUTIKA AI !
            </span>
          </h2>
          <p className="text-xs sm:text-sm font-semibold text-[#E8EEF6] leading-snug max-w-md line-clamp-2">
            {welcomeSubtitle}
          </p>
        </div>
      </section>

      {/* Sélecteur de période réel */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[#172B3A]">
          Indicateurs réels · <span className="text-[#1261C9]">{periodStats.label}</span>
        </p>
        <div
          role="group"
          aria-label="Période des statistiques"
          className="inline-flex rounded-xl bg-white border border-[#D4DFEA] p-1 shadow-xs"
        >
          {(
            [
              { id: 'today', label: "Aujourd'hui" },
              { id: 'week', label: 'Cette semaine' },
              { id: 'month', label: 'Ce mois' },
            ] as const
          ).map((item) => {
            const active = period === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPeriod(item.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#071B3A] text-[#FFD400] shadow-xs'
                    : 'text-[#172B3A] hover:bg-[#F4F7FA]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 CARTES KPI COLORÉES (100 % DONNÉES RÉELLES) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
        {/* KPI 1 : Ventes (Bleu) */}
        <button
          type="button"
          onClick={() => onNavigate('sales')}
          className="text-left rounded-2xl p-4 sm:p-5 text-white shadow-md hover:brightness-105 transition-all flex items-end justify-between gap-2 overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #0B3A7A 0%, #1261C9 100%)',
          }}
        >
          <div className="space-y-1 min-w-0">
            <ShoppingCart className="w-6 h-6 text-white mb-2" strokeWidth={2.2} />
            <p className="text-3xl font-display font-extrabold font-mono tabular-nums leading-none">
              {periodStats.salesCount}
            </p>
            <p className="text-xs font-semibold text-[#DCEBFF]">
              Ventes ({periodStats.label.toLowerCase()})
            </p>
            <p className="text-[11px] font-bold flex items-center gap-1 text-[#7EF7B2]">
              {periodStats.salesDelta !== null ? (
                <>
                  {periodStats.salesDelta >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5 text-[#FFD400]" />
                  )}
                  <span className={periodStats.salesDelta >= 0 ? 'text-[#7EF7B2]' : 'text-[#FFD400]'}>
                    {periodStats.salesDelta >= 0 ? '+' : ''}
                    {periodStats.salesDelta}% vs période préc.
                  </span>
                </>
              ) : (
                <span className="text-[#CFE0FA]">Total : {sales.filter((s) => s.status === 'Validée').length} validée(s)</span>
              )}
            </p>
          </div>
          <RisingBarsDecor color="#38A3FF" />
        </button>

        {/* KPI 2 : Chiffre d'affaires (Vert) */}
        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left rounded-2xl p-4 sm:p-5 text-white shadow-md hover:brightness-105 transition-all flex items-end justify-between gap-2 overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #056122 0%, #078A32 100%)',
          }}
        >
          <div className="space-y-1 min-w-0">
            <CreditCard className="w-6 h-6 text-[#FFD400] mb-2" strokeWidth={2.2} />
            <p className="text-2xl sm:text-[26px] font-display font-extrabold font-mono tabular-nums leading-none truncate">
              {formatCompactMoney(periodStats.revenue)}
            </p>
            <p className="text-xs font-semibold text-[#D6F7E0]">
              Chiffre d&apos;affaires
            </p>
            <p className="text-[11px] font-bold flex items-center gap-1 text-[#A7F7C1]">
              {periodStats.revenueDelta !== null ? (
                <>
                  {periodStats.revenueDelta >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5 text-[#FFD400]" />
                  )}
                  <span className={periodStats.revenueDelta >= 0 ? 'text-[#A7F7C1]' : 'text-[#FFD400]'}>
                    {periodStats.revenueDelta >= 0 ? '+' : ''}
                    {periodStats.revenueDelta}% vs période préc.
                  </span>
                </>
              ) : (
                <span className="text-[#D6F7E0]">Aujourd&apos;hui : {formatCompactMoney(financials.revenueToday)}</span>
              )}
            </p>
          </div>
          <RisingBarsDecor color="#3FE06D" />
        </button>

        {/* KPI 3 : Produits en stock (Violet) */}
        <button
          type="button"
          onClick={() => onNavigate('stock')}
          className="text-left rounded-2xl p-4 sm:p-5 text-white shadow-md hover:brightness-105 transition-all flex items-end justify-between gap-2 overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #4B1580 0%, #7023B8 100%)',
          }}
        >
          <div className="space-y-1 min-w-0">
            <Package className="w-6 h-6 text-white mb-2" strokeWidth={2.2} />
            <p className="text-3xl font-display font-extrabold font-mono tabular-nums leading-none">
              {totalUnitsInStock}
            </p>
            <p className="text-xs font-semibold text-[#EBDBFF]">
              Produits en stock
            </p>
            <p className="text-[11px] font-bold text-[#E1C7FF]">
              {products.length} référence{products.length > 1 ? 's' : ''} · {lowStock.length} alerte{lowStock.length > 1 ? 's' : ''}
            </p>
          </div>
          <RisingBarsDecor color="#B86BFF" />
        </button>

        {/* KPI 4 : Clients (Orange) */}
        <button
          type="button"
          onClick={() => onNavigate('clients')}
          className="text-left rounded-2xl p-4 sm:p-5 text-white shadow-md hover:brightness-105 transition-all flex items-end justify-between gap-2 overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #B55200 0%, #E87500 100%)',
          }}
        >
          <div className="space-y-1 min-w-0">
            <Users className="w-6 h-6 text-white mb-2" strokeWidth={2.2} />
            <p className="text-3xl font-display font-extrabold font-mono tabular-nums leading-none">
              {clientsCount}
            </p>
            <p className="text-xs font-semibold text-[#FFE8D1]">
              Clients
            </p>
            <p className="text-[11px] font-bold text-[#FFD400]">
              {activeOrders.length} commande{activeOrders.length > 1 ? 's' : ''} active{activeOrders.length > 1 ? 's' : ''}
            </p>
          </div>
          <RisingBarsDecor color="#FFB444" />
        </button>
      </div>

      {/* SECTION CENTRALE : Ventes récentes (gauche) + Assistant BOUTIKA AI & Actions rapides (droite) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* VENTES RÉCENTES */}
        <section
          aria-label="Ventes récentes"
          className="xl:col-span-7 rounded-2xl bg-white border border-[#D4DFEA] shadow-sm overflow-hidden flex flex-col"
        >
          <div className="bg-[#071B3A] px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <BarChart3 className="w-5 h-5 text-[#FFD400] shrink-0" />
              <h2 className="text-base font-display font-bold text-white">
                Ventes récentes
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#FFD400] hover:bg-[#F5C800] text-[#071B3A] text-xs font-extrabold transition-colors whitespace-nowrap"
            >
              <span>Voir tout</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 divide-y divide-[#E6EDF4]">
            {recentSalesRows.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#172B3A] font-medium">
                  Aucune vente enregistrée pour le moment.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('sales')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#078A32] hover:bg-[#067029] text-white text-xs font-bold"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>Enregistrer ma première vente</span>
                </button>
              </div>
            ) : (
              recentSalesRows.map((row) => (
                <div
                  key={row.id}
                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#F4F7FA] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl border border-[#DCE4ED] bg-[#F4F7FA] overflow-hidden flex items-center justify-center shrink-0">
                      {row.imgUrl ? (
                        <img
                          src={row.imgUrl}
                          alt={row.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Package className="w-5 h-5 text-[#1261C9]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#172B3A] truncate">
                        {row.title}
                      </p>
                      <p className="text-xs font-semibold text-[#5A6B7C] font-mono">
                        × {row.qty}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 sm:gap-5 shrink-0">
                    <span className="hidden sm:inline text-xs font-medium text-[#5A6B7C] whitespace-nowrap">
                      {row.createdAt}
                    </span>
                    <span className="text-sm sm:text-base font-display font-extrabold font-mono tabular-nums text-[#071B3A] whitespace-nowrap">
                      {formatCompactMoney(row.total)}
                    </span>
                    {row.validated ? (
                      <CheckCircle2 className="w-5 h-5 text-[#078A32] shrink-0" aria-label="Validée" />
                    ) : (
                      <XCircle className="w-5 h-5 text-[#B83737] shrink-0" aria-label="Annulée" />
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* ASSISTANT BOUTIKA AI + ACTIONS RAPIDES */}
        <div className="xl:col-span-5 flex flex-col gap-4">
          {/* ASSISTANT IA CARD */}
          <section
            aria-label="Assistant BOUTIKA AI"
            className="relative rounded-2xl border border-[#BFD8FA] shadow-sm overflow-hidden flex-1 flex flex-col justify-between p-4 sm:p-5"
            style={{
              background: 'linear-gradient(135deg, #DCEBFF 0%, #EFF6FF 55%, #C8E1FF 100%)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              {/* Mascotte Robot */}
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden bg-[#DBEAFE] border border-white/80 shadow-xs shrink-0 flex items-center justify-center">
                {!robotImgFailed ? (
                  <img
                    src={robotAssistantImg}
                    alt="Mascotte Assistant BOUTIKA AI"
                    referrerPolicy="no-referrer"
                    onError={() => setRobotImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Bot className="w-12 h-12 text-[#1261C9]" />
                )}
              </div>

              {/* Bulle de dialogue */}
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex items-center justify-end">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      !aiEnabledByAdmin
                        ? 'bg-[#FDF1F1] text-[#991B1B] border border-[#F5C2C2]'
                        : isOnline
                          ? 'bg-[#078A32] text-white'
                          : 'bg-[#E87500] text-white'
                    }`}
                  >
                    {!aiEnabledByAdmin ? (
                      <>
                        <WifiOff className="w-3 h-3" />
                        <span>Désactivé</span>
                      </>
                    ) : isOnline ? (
                      <>
                        <Wifi className="w-3 h-3" />
                        <span>En ligne</span>
                      </>
                    ) : (
                      <>
                        <WifiOff className="w-3 h-3" />
                        <span>Internet requis</span>
                      </>
                    )}
                  </span>
                </div>

                <div className="rounded-2xl bg-white px-3.5 py-2.5 shadow-xs border border-[#DCEBFF]">
                  <p className="text-sm font-display font-extrabold text-[#071B3A]">
                    Bonjour !
                  </p>
                  <p className="text-xs font-medium text-[#172B3A] leading-snug">
                    {!aiEnabledByAdmin
                      ? 'L’assistant IA est temporairement mis en pause par l’administration.'
                      : isOnline
                        ? 'Je suis votre assistant BOUTIKA AI. Comment puis-je vous aider ?'
                        : 'Mode hors ligne : vos ventes continuent. Reconnectez-vous pour interroger l’IA.'}
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleAssistantSubmit} className="mt-3 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={assistantQuestion}
                onChange={(e) => setAssistantQuestion(e.target.value)}
                disabled={!aiEnabledByAdmin}
                placeholder="Ex. Quel produit me rapporte le plus ?"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white border border-[#BBD4F5] text-xs font-medium text-[#172B3A] placeholder:text-[#6B8098] focus:outline-none focus:ring-2 focus:ring-[#1261C9]"
              />
              <button
                type="submit"
                disabled={!aiEnabledByAdmin}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#1261C9] hover:bg-[#0D4FA6] disabled:opacity-50 text-white text-xs font-extrabold shadow-xs whitespace-nowrap shrink-0 transition-colors"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>Poser une question</span>
              </button>
            </form>
          </section>

          {/* ACTIONS RAPIDES */}
          <section
            aria-label="Actions rapides"
            className="rounded-2xl bg-[#071B3A] p-3.5 sm:p-4 shadow-md space-y-3"
          >
            <div className="flex items-center gap-2 px-1">
              <Zap className="w-4 h-4 text-[#FFD400] shrink-0" />
              <h2 className="text-sm font-display font-bold text-white">
                Actions rapides
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className="rounded-xl bg-[#078A32] hover:brightness-110 text-white p-3 flex flex-col items-center justify-center gap-1.5 min-h-[78px] text-center transition-all shadow-xs"
              >
                <ShoppingCart className="w-5 h-5" />
                <span className="text-[11px] font-bold leading-tight">Nouvelle vente</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('products')}
                className="rounded-xl bg-[#1261C9] hover:brightness-110 text-white p-3 flex flex-col items-center justify-center gap-1.5 min-h-[78px] text-center transition-all shadow-xs"
              >
                <PlusSquare className="w-5 h-5" />
                <span className="text-[11px] font-bold leading-tight">Ajouter un produit</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="rounded-xl bg-[#7023B8] hover:brightness-110 text-white p-3 flex flex-col items-center justify-center gap-1.5 min-h-[78px] text-center transition-all shadow-xs"
              >
                <BarChart3 className="w-5 h-5" />
                <span className="text-[11px] font-bold leading-tight">Voir mes rapports</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="rounded-xl bg-[#E87500] hover:brightness-110 text-white p-3 flex flex-col items-center justify-center gap-1.5 min-h-[78px] text-center transition-all shadow-xs"
              >
                <Settings className="w-5 h-5" />
                <span className="text-[11px] font-bold leading-tight">Paramètres</span>
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* SYNTHÈSE FINANCIÈRE CUMULÉE (conservée intégralement) */}
      <section
        aria-label="Synthèse financière principale"
        className="rounded-2xl bg-[#102B50] text-white p-5 sm:p-6 border border-[#1E4474] shadow-sm space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-[#FFD400]">
              {boutique.name} · {boutique.city} · {boutique.category}
            </p>
            <p className="text-xs font-medium text-[#B8CBE0]">
              Solde de caisse cumulé (ventes encaissées − dépenses)
            </p>
            <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums tracking-tight text-white">
              {formatFCFA(financials.totalRevenue - financials.totalExpenses)}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 shrink-0">
            <div>
              <p className="text-[11px] text-[#B8CBE0]">Total ventes</p>
              <p className="text-sm font-mono font-bold tabular-nums text-white">
                {formatFCFA(financials.totalRevenue)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#B8CBE0]">Aujourd&apos;hui</p>
              <p className="text-sm font-mono font-bold tabular-nums text-[#6FE3B2]">
                +{formatFCFA(financials.revenueToday)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#B8CBE0]">Dépenses</p>
              <p className="text-sm font-mono font-bold tabular-nums text-[#F29C9C]">
                -{formatFCFA(financials.totalExpenses)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#B8CBE0]">Bénéfice net</p>
              <p
                className={`text-sm font-mono font-bold tabular-nums ${
                  financials.netProfit >= 0 ? 'text-[#6FE3B2]' : 'text-[#F29C9C]'
                }`}
              >
                {financials.netProfit >= 0 ? '+' : ''}
                {formatFCFA(financials.netProfit)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {statsSlot}

      {/* Résumé de la formule active */}
      {currentPlan && (
        <section
          aria-label="Formule et tarif actif"
          className="rounded-xl border border-[#DCE4ED] bg-white px-4 sm:px-5 py-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EFF5FB] border border-[#C6DAEE] text-[#1261C9] flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs sm:text-sm font-display font-bold text-[#071B3A]">
                  {currentPlan.name}
                </p>
                <span className="text-xs sm:text-sm font-mono font-bold text-[#1261C9] tabular-nums">
                  {currentPlan.priceFCFA === 0
                    ? `Gratuit (${formatPlanDurationLabel(currentPlan.durationDays)})`
                    : `${formatFCFA(currentPlan.priceFCFA)} / ${formatPlanDurationLabel(currentPlan.durationDays)}`}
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
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-[#071B3A] bg-[#F4F7FA] hover:bg-[#DCE4ED] border border-[#DCE4ED] rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
          >
            <span>Voir les tarifs</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#1261C9] shrink-0" />
          </button>
        </section>
      )}

      {/* Suivi de la somme investie en marchandises */}
      {onSaveInvestmentGoal && (
        <section
          aria-label="Objectif d'investissement marchandises"
          className={`rounded-xl border px-4 sm:px-5 py-4 shadow-xs space-y-3 ${
            celebrationActive
              ? 'border-[#FFD400] bg-[#FFFDF4]'
              : 'border-[#DCE4ED] bg-white'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                  celebrationActive || investmentGoal?.achieved
                    ? 'bg-[#EDF8F2] border-[#BCE3CE] text-[#078A32]'
                    : 'bg-[#FFF9E6] border-[#F4DF9B] text-[#E87500]'
                }`}
              >
                {celebrationActive || investmentGoal?.achieved ? (
                  <Sparkles className="w-4 h-4" />
                ) : (
                  <Target className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs sm:text-sm font-display font-bold text-[#071B3A]">
                  {investmentGoal?.targetAmountFCFA
                    ? `Somme investie en marchandises : ${formatFCFA(investmentGoal.targetAmountFCFA)}`
                    : 'Suivi de votre somme investie en marchandises'}
                </p>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  {celebrationActive && investmentGoal?.celebrationEndsAtMs
                    ? `Objectif atteint ! Célébration active encore ${formatCelebrationRemaining(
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
                      : 'Indiquez la somme approximative de vos marchandises pour suivre votre retour sur investissement.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
              {celebrationActive && onReopenCelebration && (
                <button
                  type="button"
                  onClick={onReopenCelebration}
                  className="px-3 py-2 min-h-[38px] rounded-lg bg-[#078A32] hover:bg-[#067029] text-white text-xs font-semibold whitespace-nowrap"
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
                className="px-3 py-2 min-h-[38px] rounded-lg border border-[#DCE4ED] bg-[#F4F7FA] hover:bg-[#DCE4ED] text-xs font-semibold text-[#071B3A] whitespace-nowrap"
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
                      pct >= 100 ? 'bg-[#078A32]' : 'bg-[#1261C9]'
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
                className="flex-1 px-3 py-2 min-h-[40px] text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#172B3A]"
              />
              <button
                type="submit"
                className="px-4 py-2 min-h-[40px] rounded-lg bg-[#1261C9] hover:bg-[#0E4FA5] text-white text-xs font-bold shrink-0"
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

      {/* Courbe d'évolution */}
      <BoutiqueTrendChart
        sales={sales}
        expenses={expenses}
        products={products}
        today={today}
      />

      {/* Graphique des ventes réelles (7 jours) + Alertes de stock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <section className="lg:col-span-7 rounded-2xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold text-[#071B3A]">
                Tendance des ventes (7 derniers jours)
              </h2>
              <p className="text-xs text-[#5A6B7C]">
                Encaissements validés réels en F CFA · Total :{' '}
                <span className="font-mono font-semibold text-[#071B3A] tabular-nums">
                  {formatFCFA(financials.totalRevenue)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-semibold text-[#1261C9] hover:underline whitespace-nowrap"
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
                          d.total === 0 ? '#E4EBF3' : d.isToday ? '#071B3A' : '#1261C9',
                      }}
                    />
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      d.isToday ? 'text-[#071B3A] font-bold' : 'text-[#5A6B7C]'
                    }`}
                  >
                    {d.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-[#DCE4ED] bg-white p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-[#071B3A]">Alertes de stock</h2>
              <p className="text-xs text-[#5A6B7C]">
                {lowStock.length} article{lowStock.length > 1 ? 's' : ''} proche
                {lowStock.length > 1 ? 's' : ''} de la rupture
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="text-xs font-semibold text-[#1261C9] hover:underline whitespace-nowrap shrink-0"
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
                    <Package className="w-4 h-4 text-[#E87500] shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-[#172B3A] break-words leading-snug">
                        {p.name}
                      </p>
                      <p className="text-xs text-[#E87500] font-mono font-semibold tabular-nums">
                        {p.quantity} restant{p.quantity > 1 ? 's' : ''} · Seuil {p.alertThreshold}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('stock')}
                    className="self-start sm:self-center px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[#071B3A] bg-white border border-[#DCE4ED] rounded-lg hover:bg-[#F4F7FA] shrink-0 whitespace-nowrap"
                  >
                    Réassort
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Journal complet des transactions et mouvements */}
      <section className="rounded-2xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[#071B3A]">
            Transactions et mouvements récents
          </h2>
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
                  <p className="font-semibold text-[#172B3A] break-words">{act.title}</p>
                  <p className="text-xs text-[#5A6B7C] break-words">{act.meta}</p>
                </div>
                <span
                  className={`font-mono font-bold tabular-nums whitespace-nowrap self-start sm:self-center ${
                    act.positive ? 'text-[#078A32]' : 'text-[#B83737]'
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
