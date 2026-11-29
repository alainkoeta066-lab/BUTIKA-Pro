import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  MessageCircle,
  Share2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  StockMovement,
} from '../../types/boutika';
import {
  addDays,
  assertNever,
  BilanPeriod,
  computeBilan,
  DateKey,
  formatFCFA,
  previousPeriod,
} from '../../utils/bilan';
import { collectDailyActions } from '../../utils/boutiqueKnowledge';
import { formatDailyActionsWhatsAppText } from '../../utils/pdfDailyActions';
import { downloadDailyActionsPdf, shareDailyActionsPdf } from '../../utils/pdfDownloadShare';
import { buildWhatsAppLink, formatBilanMessage } from '../../utils/whatsapp';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  orders?: BoutikaOrder[];
  movements?: StockMovement[];
  ownerName?: string;
  today: DateKey;
  recipientPhone?: string;
  isDemo?: boolean;
}

type PeriodKind = BilanPeriod['kind'];

function parseTodayParts(today: DateKey): { year: number; month: number; day: number } {
  const [y, m, d] = today.split('-').map(Number);
  return {
    year: Number.isSafeInteger(y) ? y : 2026,
    month: Number.isSafeInteger(m) ? m : 1,
    day: Number.isSafeInteger(d) ? d : 1,
  };
}

function nextPeriod(p: BilanPeriod): BilanPeriod {
  switch (p.kind) {
    case 'day':
      return { kind: 'day', date: addDays(p.date, 1) };
    case 'month':
      if (p.month >= 12) {
        return { kind: 'month', year: p.year + 1, month: 1 };
      }
      return { kind: 'month', year: p.year, month: p.month + 1 };
    case 'year':
      return { kind: 'year', year: p.year + 1 };
    default:
      return assertNever(p);
  }
}

function isAtOrAfterToday(p: BilanPeriod, today: DateKey): boolean {
  const t = parseTodayParts(today);
  switch (p.kind) {
    case 'day':
      return p.date >= today;
    case 'month':
      return p.year > t.year || (p.year === t.year && p.month >= t.month);
    case 'year':
      return p.year >= t.year;
    default:
      return assertNever(p);
  }
}

export const BilanCenter: React.FC<Props> = ({
  boutique,
  products,
  sales,
  expenses,
  orders = [],
  movements = [],
  ownerName,
  today,
  recipientPhone,
  isDemo = false,
}) => {
  const [period, setPeriod] = useState<BilanPeriod>({ kind: 'day', date: today });
  const [copied, setCopied] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);

  const report = useMemo(() => {
    const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
    const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
    const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
    return computeBilan(period, {
      sales: scopedSales,
      expenses: scopedExpenses,
      products: scopedProducts,
    });
  }, [period, sales, expenses, products, boutique.id]);

  const message = useMemo(
    () =>
      formatBilanMessage([report], {
        boutiqueName: boutique.name,
        isDemo,
      }),
    [report, boutique.name, isDemo],
  );

  const targetPhone = (recipientPhone ?? boutique.phone).trim();
  const whatsappUrl = useMemo(() => buildWhatsAppLink(targetPhone, message), [targetPhone, message]);

  const canGoNext = !isAtOrAfterToday(period, today);

  const switchKind = (kind: PeriodKind) => {
    const t = parseTodayParts(today);
    switch (kind) {
      case 'day':
        setPeriod({ kind: 'day', date: today });
        break;
      case 'month':
        setPeriod({ kind: 'month', year: t.year, month: t.month });
        break;
      case 'year':
        setPeriod({ kind: 'year', year: t.year });
        break;
      default:
        assertNever(kind);
    }
    setPhoneError(null);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard indisponible
    }
  };

  const maxSeriesRevenue = useMemo(
    () => Math.max(1, ...report.series.map((pt) => pt.revenue)),
    [report.series],
  );

  return (
    <section
      aria-label="Bilans de la boutique"
      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-[#080E1E]">
            Bilans détaillés ({boutique.name})
          </h2>
          <p className="text-xs text-slate-500 capitalize">{report.label}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
            {(
              [
                { id: 'day', label: 'Jour' },
                { id: 'month', label: 'Mois' },
                { id: 'year', label: 'Année' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchKind(tab.id)}
                className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition-colors ${
                  period.kind === tab.id
                    ? 'bg-[#080E1E] text-white'
                    : 'text-slate-600 hover:text-[#080E1E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPeriod((prev) => previousPeriod(prev))}
              aria-label="Période précédente"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canGoNext}
              onClick={() => {
                if (canGoNext) setPeriod((prev) => nextPeriod(prev));
              }}
              aria-label="Période suivante"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {report.unknownCostLines > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>Bénéfice partiel :</strong> {report.unknownCostLines} ligne(s) de vente sans
            prix d’achat connu (comptées à 0 F CFA en coût).
          </span>
        </div>
      )}

      {report.salesCount === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[#080E1E]">Aucune vente sur cette période</p>
          <p className="text-xs text-slate-500">
            Dépenses enregistrées : {formatFCFA(report.expenses)} · Annulations :{' '}
            {report.cancelledCount} ({formatFCFA(report.cancelledAmount)})
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1">
            <p className="text-xs text-slate-500">Chiffre d’affaires</p>
            <p className="text-lg font-display font-bold text-[#080E1E] font-mono tabular-nums">
              {formatFCFA(report.revenue)}
            </p>
            <p className="text-[11px] text-slate-500">
              Panier moyen : {formatFCFA(report.averageBasket)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1">
            <p className="text-xs text-slate-500">Ventes validées</p>
            <p className="text-lg font-display font-bold text-[#080E1E] font-mono tabular-nums">
              {report.salesCount}
            </p>
            <p className="text-[11px] text-slate-500">
              Annulées : {report.cancelledCount} ({formatFCFA(report.cancelledAmount)})
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1">
            <p className="text-xs text-slate-500">
              Marge brute {report.unknownCostLines > 0 ? '(partielle)' : ''}
            </p>
            <p className="text-lg font-display font-bold text-blue-700 font-mono tabular-nums">
              {formatFCFA(report.grossMargin)}
            </p>
            <p className="text-[11px] text-slate-500">Coût : {formatFCFA(report.costOfGoods)}</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1">
            <p className="text-xs text-slate-500">Dépenses</p>
            <p className="text-lg font-display font-bold text-red-600 font-mono tabular-nums">
              {formatFCFA(report.expenses)}
            </p>
            <p className="text-[11px] text-slate-500">Sur la période</p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1">
            <p className="text-xs text-slate-500">
              Bénéfice estimé {report.unknownCostLines > 0 ? '(bénéfice partiel)' : ''}
            </p>
            <p
              className={`text-lg font-display font-bold font-mono tabular-nums ${
                report.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
              }`}
            >
              {report.netProfit > 0 ? '+' : ''}
              {formatFCFA(report.netProfit)}
            </p>
            <p className="text-[11px] text-slate-500 flex items-center gap-1">
              {report.comparison.deltaPct === null ? (
                <span>Comparaison : n/a</span>
              ) : report.comparison.deltaPct >= 0 ? (
                <>
                  <TrendingUp className="w-3 h-3 text-emerald-600 shrink-0" />
                  <span className="text-emerald-700 font-semibold">
                    +{report.comparison.deltaPct} %
                  </span>
                </>
              ) : (
                <>
                  <TrendingDown className="w-3 h-3 text-red-600 shrink-0" />
                  <span className="text-red-600 font-semibold">{report.comparison.deltaPct} %</span>
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {report.series.length > 0 && (
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#080E1E]">
              Évolution du chiffre d’affaires ({report.label})
            </span>
            <span className="text-slate-500 font-mono">
              Précédent : {formatFCFA(report.comparison.previousRevenue)}
            </span>
          </div>
          <div className="flex items-end gap-1 h-24 pt-2 overflow-x-auto">
            {report.series.map((pt) => {
              const heightPct =
                pt.revenue > 0 ? Math.max(8, Math.round((pt.revenue / maxSeriesRevenue) * 100)) : 2;
              return (
                <div
                  key={pt.key}
                  className="flex-1 min-w-[10px] flex flex-col items-center justify-end gap-1 h-full"
                  title={`${pt.label} : ${formatFCFA(pt.revenue)}`}
                >
                  <div
                    className={`w-full rounded-t ${
                      pt.revenue > 0 ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[9px] text-slate-500 font-mono leading-none">
                    {pt.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Top produits (période)
          </h3>
          {report.topProducts.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun produit vendu sur cette période.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {report.topProducts.map((tp) => (
                <li key={tp.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#080E1E]">
                    {tp.name} ({tp.quantity})
                  </span>
                  <span className="font-mono font-semibold text-slate-700 tabular-nums">
                    {formatFCFA(tp.revenue)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Stock bas actuel
          </h3>
          {report.lowStock.length === 0 ? (
            <p className="text-xs text-emerald-700 font-medium">
              Tous les articles sont au-dessus du seuil d’alerte.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {report.lowStock.map((ls) => (
                <li key={ls.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#080E1E]">{ls.name}</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      ls.isOut ? 'text-red-600' : 'text-amber-700'
                    }`}
                  >
                    {ls.isOut ? 'Rupture (0)' : `${ls.quantity} restant(s)`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {phoneError && (
        <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {phoneError}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setPhoneError(null)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Envoyer sur WhatsApp</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={() =>
              setPhoneError(
                'Numéro WhatsApp invalide : renseignez un numéro burkinabè à 8 chiffres (ex. +226 70 12 34 56) dans les Paramètres.',
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Envoyer sur WhatsApp</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-[#080E1E] bg-slate-100 hover:bg-slate-200 rounded-xl"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'Copié' : 'Copier le message'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
            const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
            const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
            const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
            const daily = collectDailyActions(today, {
              boutiqueName: boutique.name,
              sales: scopedSales,
              orders: scopedOrders,
              movements: scopedMovements,
              expenses: scopedExpenses,
            });
            const res = downloadDailyActionsPdf(daily, {
              boutiqueName: boutique.name,
              ownerName: ownerName || boutique.ownerName,
              city: boutique.city,
              whatsappPhone: targetPhone,
              generatedAtStamp: today,
              isDemo,
            });
            setPdfFeedback(res.message);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#080E1E] hover:bg-slate-800 rounded-xl"
        >
          <Download className="w-4 h-4" />
          <span>PDF actions du jour</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
            const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
            const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
            const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
            const daily = collectDailyActions(today, {
              boutiqueName: boutique.name,
              sales: scopedSales,
              orders: scopedOrders,
              movements: scopedMovements,
              expenses: scopedExpenses,
            });
            const waSummary = formatDailyActionsWhatsAppText(daily, { isDemo });
            void shareDailyActionsPdf(
              daily,
              {
                boutiqueName: boutique.name,
                ownerName: ownerName || boutique.ownerName,
                city: boutique.city,
                whatsappPhone: targetPhone,
                generatedAtStamp: today,
                isDemo,
              },
              waSummary,
            ).then((res) => setPdfFeedback(res.message));
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
        >
          <Share2 className="w-4 h-4" />
          <span>Partager PDF WhatsApp</span>
        </button>
      </div>

      {pdfFeedback && (
        <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          {pdfFeedback}
        </p>
      )}
    </section>
  );
};
