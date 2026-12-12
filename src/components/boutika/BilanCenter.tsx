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
      className="rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E1E8EF] pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-[#17324D]">
            Bilans détaillés ({boutique.name})
          </h2>
          <p className="text-xs text-[#617282] capitalize">{report.label}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F4F7FA] rounded-xl border border-[#E1E8EF]">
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
                    ? 'bg-[#17324D] text-white shadow-xs'
                    : 'text-[#617282] hover:text-[#17324D]'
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
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[#E1E8EF] text-[#172B3A] hover:bg-[#F4F7FA] transition-colors"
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
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-[#E1E8EF] text-[#172B3A] hover:bg-[#F4F7FA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
        <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[#172B3A]">Aucune vente sur cette période</p>
          <p className="text-xs text-[#617282]">
            Dépenses enregistrées : {formatFCFA(report.expenses)} · Annulations :{' '}
            {report.cancelledCount} ({formatFCFA(report.cancelledAmount)})
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-1">
            <p className="text-xs font-medium text-[#617282]">Chiffre d’affaires</p>
            <p className="text-lg font-display font-bold text-[#17324D] font-mono tabular-nums">
              {formatFCFA(report.revenue)}
            </p>
            <p className="text-xs text-[#617282]">
              Panier moyen : {formatFCFA(report.averageBasket)}
            </p>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-1">
            <p className="text-xs font-medium text-[#617282]">Ventes validées</p>
            <p className="text-lg font-display font-bold text-[#172B3A] font-mono tabular-nums">
              {report.salesCount}
            </p>
            <p className="text-xs text-[#617282]">
              Annulées : {report.cancelledCount} ({formatFCFA(report.cancelledAmount)})
            </p>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-1">
            <p className="text-xs font-medium text-[#617282]">
              Marge brute {report.unknownCostLines > 0 ? '(partielle)' : ''}
            </p>
            <p className="text-lg font-display font-bold text-[#2864A5] font-mono tabular-nums">
              {formatFCFA(report.grossMargin)}
            </p>
            <p className="text-xs text-[#617282]">Coût d’achat : {formatFCFA(report.costOfGoods)}</p>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-1">
            <p className="text-xs font-medium text-[#617282]">Dépenses</p>
            <p className="text-lg font-display font-bold text-[#C34242] font-mono tabular-nums">
              {formatFCFA(report.expenses)}
            </p>
            <p className="text-xs text-[#617282]">Sur la période</p>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-1">
            <p className="text-xs font-medium text-[#617282]">
              Bénéfice estimé {report.unknownCostLines > 0 ? '(bénéfice partiel)' : ''}
            </p>
            <p
              className="text-lg font-display font-bold font-mono tabular-nums"
              style={{ color: report.netProfit >= 0 ? '#218653' : '#C34242' }}
            >
              {report.netProfit > 0 ? '+' : ''}
              {formatFCFA(report.netProfit)}
            </p>
            <p className="text-xs text-[#617282] flex items-center gap-1">
              {report.comparison.deltaPct === null ? (
                <span>Comparaison : n/a</span>
              ) : report.comparison.deltaPct >= 0 ? (
                <>
                  <TrendingUp className="w-3.5 h-3.5 text-[#218653] shrink-0" />
                  <span className="text-[#218653] font-semibold">
                    +{report.comparison.deltaPct} %
                  </span>
                </>
              ) : (
                <>
                  <TrendingDown className="w-3.5 h-3.5 text-[#C34242] shrink-0" />
                  <span className="text-[#C34242] font-semibold">{report.comparison.deltaPct} %</span>
                </>
              )}
            </p>
          </div>
        </div>
      )}

      {report.series.length > 0 && (
        <div className="rounded-xl border border-[#E1E8EF] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#17324D]">
              Évolution du chiffre d’affaires ({report.label})
            </span>
            <span className="text-[#617282] font-mono tabular-nums">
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
                      pt.revenue > 0 ? 'bg-[#2864A5]' : 'bg-[#E1E8EF]'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[11px] text-[#617282] font-mono leading-none">
                    {pt.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-[#17324D]">Top produits (période)</h3>
          {report.topProducts.length === 0 ? (
            <p className="text-xs text-[#617282]">Aucun produit vendu sur cette période.</p>
          ) : (
            <ul className="divide-y divide-[#E1E8EF] text-xs">
              {report.topProducts.map((tp) => (
                <li key={tp.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172B3A]">
                    {tp.name} ({tp.quantity})
                  </span>
                  <span className="font-mono font-semibold text-[#17324D] tabular-nums">
                    {formatFCFA(tp.revenue)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-[#17324D]">Stock bas actuel</h3>
          {report.lowStock.length === 0 ? (
            <p className="text-xs text-[#218653] font-semibold">
              Tous les articles sont au-dessus du seuil d’alerte.
            </p>
          ) : (
            <ul className="divide-y divide-[#E1E8EF] text-xs">
              {report.lowStock.map((ls) => (
                <li key={ls.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#172B3A]">{ls.name}</span>
                  <span
                    className="font-mono font-semibold tabular-nums"
                    style={{ color: ls.isOut ? '#C34242' : '#B7791F' }}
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

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#E1E8EF]">
        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setPhoneError(null)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-xl transition-colors"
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
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-xl transition-colors"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Envoyer sur WhatsApp</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-[#17324D] bg-[#F4F7FA] hover:bg-[#E1E8EF] border border-[#E1E8EF] rounded-xl transition-colors"
        >
          {copied ? <Check className="w-4 h-4 text-[#218653]" /> : <Copy className="w-4 h-4" />}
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
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl transition-colors"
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
          className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#2864A5] hover:bg-[#1F538C] rounded-xl transition-colors"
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
