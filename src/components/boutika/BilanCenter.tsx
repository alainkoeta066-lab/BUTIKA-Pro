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
  BoutikaClient,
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
import { analyzeStockStatus, collectDailyActions } from '../../utils/boutiqueKnowledge';
import { summarizeClientDebts } from '../../utils/credits';
import { formatDailyActionsWhatsAppText } from '../../utils/pdfDailyActions';
import { downloadDailyActionsPdf, shareDailyActionsPdf } from '../../utils/pdfDownloadShare';
import { buildWhatsAppLink, formatBilanMessage } from '../../utils/whatsapp';
import { TrustCallout } from './ui/TrustPrimitives';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  orders?: BoutikaOrder[];
  movements?: StockMovement[];
  clients?: BoutikaClient[];
  ownerName?: string;
  today: DateKey;
  recipientPhone?: string;
  isLocalMode?: boolean;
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
  clients = [],
  ownerName,
  today,
  recipientPhone,
  isLocalMode = false,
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
        isLocalMode,
      }),
    [report, boutique.name, isLocalMode],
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
      className="rounded-xl border border-[#DCE4ED] bg-white p-4 sm:p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCE4ED] pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-[#0B1F33]">
            Bilans détaillés ({boutique.name})
          </h2>
          <p className="text-xs text-[#5A6B7C] capitalize">{report.label}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-xl border border-[#DCE4ED]">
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
                className={`px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg transition-colors ${
                  period.kind === tab.id
                    ? 'bg-[#0B1F33] text-white shadow-xs'
                    : 'text-[#5A6B7C] hover:text-[#0B1F33]'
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
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[#DCE4ED] text-[#0F2336] hover:bg-[#F1F5F9] transition-colors"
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
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[#DCE4ED] text-[#0F2336] hover:bg-[#F1F5F9] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {report.unknownCostLines > 0 && (
        <TrustCallout tone="warning" icon={<AlertTriangle className="w-4 h-4" />}>
          <p className="text-xs">
            <strong>Bénéfice partiel :</strong> {report.unknownCostLines} ligne(s) de vente sans
            prix d’achat connu (comptées à 0 F CFA en coût).
          </p>
        </TrustCallout>
      )}

      {report.salesCount === 0 ? (
        <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[#0F2336]">Aucune vente sur cette période</p>
          <p className="text-xs text-[#5A6B7C]">
            Dépenses enregistrées : {formatFCFA(report.expenses)} · Annulations :{' '}
            {report.cancelledCount} ({formatFCFA(report.cancelledAmount)})
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-1">
            <p className="text-xs font-medium text-[#5A6B7C]">Chiffre d’affaires</p>
            <p className="text-lg font-display font-bold text-[#0B1F33] font-mono tabular-nums">
              {formatFCFA(report.revenue)}
            </p>
            <p className="text-xs text-[#5A6B7C]">
              Panier moyen : {formatFCFA(report.averageBasket)}
            </p>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-1">
            <p className="text-xs font-medium text-[#5A6B7C]">Ventes validées</p>
            <p className="text-lg font-display font-bold text-[#0F2336] font-mono tabular-nums">
              {report.salesCount}
            </p>
            <p className="text-xs text-[#5A6B7C]">
              Annulées : {report.cancelledCount} ({formatFCFA(report.cancelledAmount)})
            </p>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-1">
            <p className="text-xs font-medium text-[#5A6B7C]">
              Marge brute {report.unknownCostLines > 0 ? '(partielle)' : ''}
            </p>
            <p className="text-lg font-display font-bold text-[#1D5CA4] font-mono tabular-nums">
              {formatFCFA(report.grossMargin)}
            </p>
            <p className="text-xs text-[#5A6B7C]">Coût d’achat : {formatFCFA(report.costOfGoods)}</p>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-1">
            <p className="text-xs font-medium text-[#5A6B7C]">Dépenses</p>
            <p className="text-lg font-display font-bold text-[#B83737] font-mono tabular-nums">
              {formatFCFA(report.expenses)}
            </p>
            <p className="text-xs text-[#5A6B7C]">Sur la période</p>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-1">
            <p className="text-xs font-medium text-[#5A6B7C]">
              Bénéfice estimé {report.unknownCostLines > 0 ? '(bénéfice partiel)' : ''}
            </p>
            <p
              className="text-lg font-display font-bold font-mono tabular-nums"
              style={{ color: report.netProfit >= 0 ? '#16794B' : '#B83737' }}
            >
              {report.netProfit > 0 ? '+' : ''}
              {formatFCFA(report.netProfit)}
            </p>
            <p className="text-xs text-[#5A6B7C] flex items-center gap-1">
              {report.comparison.deltaPct === null ? (
                <span>Comparaison : n/a</span>
              ) : report.comparison.deltaPct >= 0 ? (
                <>
                  <TrendingUp className="w-3.5 h-3.5 text-[#16794B] shrink-0" />
                  <span className="text-[#16794B] font-semibold">
                    +{report.comparison.deltaPct} %
                  </span>
                </>
              ) : (
                <>
                  <TrendingDown className="w-3.5 h-3.5 text-[#B83737] shrink-0" />
                  <span className="text-[#B83737] font-semibold">{report.comparison.deltaPct} %</span>
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {report.series.length > 0 && (
        <div className="rounded-xl border border-[#DCE4ED] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#0B1F33]">
              Évolution du chiffre d’affaires ({report.label})
            </span>
            <span className="text-[#5A6B7C] font-mono tabular-nums">
              Précédent : {formatFCFA(report.comparison.previousRevenue)}
            </span>
          </div>
          <div className="flex items-end gap-1 h-24 pt-2 overflow-x-auto">
            {report.series.map((pt) => {
              const heightPct =
                pt.revenue > 0 ? Math.max(8, Math.round((pt.revenue / maxSeriesRevenue) * 100)) : 4;
              return (
                <div
                  key={pt.key}
                  className="flex-1 min-w-[12px] flex flex-col items-center justify-end gap-1 h-full"
                  title={`${pt.label} : ${formatFCFA(pt.revenue)}`}
                >
                  <div
                    className={`w-full rounded-t ${
                      pt.revenue > 0 ? 'bg-[#1D5CA4]' : 'bg-[#DCE4ED]'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[11px] text-[#5A6B7C] font-mono leading-none">
                    {pt.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-[#0B1F33]">Top produits (période)</h3>
          {report.topProducts.length === 0 ? (
            <p className="text-xs text-[#5A6B7C]">Aucun produit vendu sur cette période.</p>
          ) : (
            <ul className="divide-y divide-[#DCE4ED] text-xs">
              {report.topProducts.map((tp) => (
                <li key={tp.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#0F2336]">
                    {tp.name} ({tp.quantity})
                  </span>
                  <span className="font-mono font-semibold text-[#0B1F33] tabular-nums">
                    {formatFCFA(tp.revenue)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-[#0B1F33]">Stock bas actuel</h3>
          {report.lowStock.length === 0 ? (
            <p className="text-xs text-[#16794B] font-semibold">
              Tous les articles sont au-dessus du seuil d’alerte.
            </p>
          ) : (
            <ul className="divide-y divide-[#DCE4ED] text-xs">
              {report.lowStock.map((ls) => (
                <li key={ls.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#0F2336]">{ls.name}</span>
                  <span
                    className="font-mono font-semibold tabular-nums"
                    style={{ color: ls.isOut ? '#B83737' : '#A67617' }}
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
        <TrustCallout tone="danger">
          <p role="alert" className="text-xs font-medium">
            {phoneError}
          </p>
        </TrustCallout>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#DCE4ED]">
        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setPhoneError(null)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-xl transition-colors"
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
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-xl transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Envoyer sur WhatsApp</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-[#0B1F33] bg-[#F1F5F9] hover:bg-[#DCE4ED] border border-[#DCE4ED] rounded-xl transition-colors"
        >
          {copied ? <Check className="w-4 h-4 text-[#16794B]" /> : <Copy className="w-4 h-4" />}
          <span>{copied ? 'Copié' : 'Copier le message'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
            const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
            const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
            const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
            const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
            const scopedClients = clients.filter((c) => c.boutiqueId === boutique.id);
            const daily = collectDailyActions(today, {
              boutiqueName: boutique.name,
              sales: scopedSales,
              orders: scopedOrders,
              movements: scopedMovements,
              expenses: scopedExpenses,
            });
            const dayBilan = computeBilan(
              { kind: 'day', date: today },
              { sales: scopedSales, expenses: scopedExpenses, products: scopedProducts },
            );
            const stockStatus = analyzeStockStatus(scopedProducts);
            const creditsSummary = summarizeClientDebts(scopedClients, scopedSales);
            const res = downloadDailyActionsPdf(daily, {
              boutiqueName: boutique.name,
              ownerName: ownerName || boutique.ownerName,
              city: boutique.city,
              whatsappPhone: targetPhone,
              generatedAtStamp: today,
              isLocalMode,
              bilan: dayBilan,
              stockSummary: {
                totalProductsCount: stockStatus.totalProductsCount,
                outOfStock: stockStatus.outOfStock.map((p) => ({ name: p.name, quantity: p.quantity })),
                lowStockOnly: stockStatus.lowStockOnly.map((p) => ({
                  name: p.name,
                  quantity: p.quantity,
                  alertThreshold: p.alertThreshold,
                })),
              },
              creditsSummary,
            });
            setPdfFeedback(res.message);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-xl transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>PDF actions du jour</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
            const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
            const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
            const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
            const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
            const scopedClients = clients.filter((c) => c.boutiqueId === boutique.id);
            const daily = collectDailyActions(today, {
              boutiqueName: boutique.name,
              sales: scopedSales,
              orders: scopedOrders,
              movements: scopedMovements,
              expenses: scopedExpenses,
            });
            const dayBilan = computeBilan(
              { kind: 'day', date: today },
              { sales: scopedSales, expenses: scopedExpenses, products: scopedProducts },
            );
            const stockStatus = analyzeStockStatus(scopedProducts);
            const creditsSummary = summarizeClientDebts(scopedClients, scopedSales);
            const waSummary = formatDailyActionsWhatsAppText(daily, { isLocalMode });
            void shareDailyActionsPdf(
              daily,
              {
                boutiqueName: boutique.name,
                ownerName: ownerName || boutique.ownerName,
                city: boutique.city,
                whatsappPhone: targetPhone,
                generatedAtStamp: today,
                isLocalMode,
                bilan: dayBilan,
                stockSummary: {
                  totalProductsCount: stockStatus.totalProductsCount,
                  outOfStock: stockStatus.outOfStock.map((p) => ({ name: p.name, quantity: p.quantity })),
                  lowStockOnly: stockStatus.lowStockOnly.map((p) => ({
                    name: p.name,
                    quantity: p.quantity,
                    alertThreshold: p.alertThreshold,
                  })),
                },
                creditsSummary,
              },
              waSummary,
            ).then((res) => setPdfFeedback(res.message));
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#1D5CA4] hover:bg-[#1F538C] rounded-xl transition-colors"
        >
          <Share2 className="w-4 h-4" />
          <span>Partager PDF WhatsApp</span>
        </button>
      </div>

      {pdfFeedback && (
        <TrustCallout tone="info">
          <p className="text-xs">{pdfFeedback}</p>
        </TrustCallout>
      )}
    </section>
  );
};
