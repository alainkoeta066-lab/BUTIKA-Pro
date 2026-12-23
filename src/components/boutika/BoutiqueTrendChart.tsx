import React, { useMemo, useState } from 'react';
import { BoutikaExpense, BoutikaProduct, BoutikaSale } from '../../types/boutika';
import { assertNever, DateKey, formatFCFA } from '../../utils/bilan';
import { buildTrend, niceMax, toSvgPoints, TrendPoint, TrendRange } from '../../utils/trend';

interface Props {
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  products: BoutikaProduct[];
  today: DateKey;
}

const RANGE_OPTIONS: { id: TrendRange; label: string }[] = [
  { id: '7d', label: '7 jours' },
  { id: '30d', label: '30 jours' },
  { id: '12m', label: '12 mois' },
];

const SVG_WIDTH = 560;
const SVG_HEIGHT = 220;
const PAD_LEFT = 48;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 28;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

function formatYTick(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const m = abs / 1_000_000;
    const rounded = Math.round(m * 10) / 10;
    return `${sign}${Number.isInteger(rounded) ? rounded : String(rounded).replace('.', ',')}M`;
  }
  if (abs >= 1000) {
    const k = abs / 1000;
    const rounded = Math.round(k * 10) / 10;
    return `${sign}${Number.isInteger(rounded) ? rounded : String(rounded).replace('.', ',')}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

function shouldShowXLabel(range: TrendRange, index: number, total: number): boolean {
  if (total <= 1) return true;
  switch (range) {
    case '7d':
      return true;
    case '30d':
      return index === 0 || index === 7 || index === 14 || index === 21 || index === total - 1;
    case '12m':
      return index === 0 || index === 2 || index === 4 || index === 6 || index === 8 || index === total - 1;
    default:
      return assertNever(range);
  }
}

export const BoutiqueTrendChart: React.FC<Props> = ({
  sales,
  expenses,
  products,
  today,
}) => {
  const [range, setRange] = useState<TrendRange>('7d');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const points = useMemo<TrendPoint[]>(
    () => buildTrend(range, today, { sales, expenses, products }),
    [range, today, sales, expenses, products],
  );

  const hasData = useMemo(
    () => points.some((p) => p.sales !== 0 || p.expenses !== 0 || p.netIncome !== 0),
    [points],
  );

  const totals = useMemo(() => {
    let totalSales = 0;
    let totalExpenses = 0;
    let totalNet = 0;
    for (const p of points) {
      totalSales += p.sales;
      totalExpenses += p.expenses;
      totalNet += p.netIncome;
    }
    return { totalSales, totalExpenses, totalNet };
  }, [points]);

  const selectedPoint = useMemo(
    () => points.find((p) => p.key === selectedKey) ?? null,
    [points, selectedKey],
  );

  const chartGeometry = useMemo(() => {
    const salesVals = points.map((p) => p.sales);
    const expensesVals = points.map((p) => p.expenses);
    const netVals = points.map((p) => p.netIncome);

    const rawMin = Math.min(0, ...netVals);
    const rawMax = Math.max(0, ...salesVals, ...expensesVals, ...netVals);

    const yMax = niceMax(rawMax);
    const yMin = rawMin < 0 ? -niceMax(Math.abs(rawMin)) : 0;
    const span = Math.max(1, yMax - yMin);

    const toY = (val: number) => Math.round((PLOT_H - ((val - yMin) / span) * PLOT_H) * 10) / 10;
    const yZero = toY(0);

    const salesLine = toSvgPoints(salesVals, PLOT_W, PLOT_H, yMin, yMax);
    const expensesLine = toSvgPoints(expensesVals, PLOT_W, PLOT_H, yMin, yMax);
    const netLine = toSvgPoints(netVals, PLOT_W, PLOT_H, yMin, yMax);

    const netArea =
      points.length > 1
        ? `0,${yZero} ${netLine} ${PLOT_W},${yZero}`
        : '';

    const ticks: number[] =
      yMin < 0 ? [yMax, Math.round(yMax / 2), 0, yMin] : [yMax, Math.round(yMax / 2), 0];

    const coords = points.map((p, idx) => {
      const x = points.length === 1 ? PLOT_W / 2 : Math.round(((idx / (points.length - 1)) * PLOT_W) * 10) / 10;
      return {
        point: p,
        idx,
        x,
        ySales: toY(p.sales),
        yNet: toY(p.netIncome),
        yExpenses: toY(p.expenses),
      };
    });

    return { yMin, yMax, yZero, salesLine, expensesLine, netLine, netArea, ticks, coords, toY };
  }, [points]);

  const handleRangeChange = (next: TrendRange) => {
    setRange(next);
    setSelectedKey(null);
  };

  return (
    <section
      className="rounded-xl border p-4 sm:p-5 space-y-4 shadow-xs"
      style={{ backgroundColor: '#FFFFFF', borderColor: '#DCE4ED' }}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-bold" style={{ color: '#0B1F33' }}>
            Évolution financière de la boutique
          </h2>
          <p className="text-xs" style={{ color: '#5A6B7C' }}>
            Ventes, revenu net et dépenses sur la période choisie
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 rounded-xl border self-start sm:self-auto"
          style={{ backgroundColor: '#F1F5F9', borderColor: '#DCE4ED' }}
          role="tablist"
          aria-label="Période du graphique"
        >
          {RANGE_OPTIONS.map((opt) => {
            const active = range === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleRangeChange(opt.id)}
                className="px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                style={
                  active
                    ? { backgroundColor: '#0B1F33', color: '#FFFFFF' }
                    : { backgroundColor: 'transparent', color: '#0F2336' }
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Légende avec pastille et style de ligne */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium" style={{ color: '#0F2336' }}>
        <div className="inline-flex items-center gap-2">
          <span
            className="inline-block w-3 h-3 rounded-full shrink-0"
            style={{ backgroundColor: '#1D5CA4' }}
          />
          <span>Ventes (CA)</span>
        </div>
        <div className="inline-flex items-center gap-2">
          <span
            className="inline-block w-3 h-3 rounded-full shrink-0"
            style={{ backgroundColor: '#16794B' }}
          />
          <span>Revenu net (trait épais)</span>
        </div>
        <div className="inline-flex items-center gap-2">
          <span
            className="inline-block w-4 h-0 border-t-2 border-dashed shrink-0"
            style={{ borderColor: '#B83737' }}
          />
          <span>Dépenses (pointillés)</span>
        </div>
      </div>

      {!hasData ? (
        <div
          className="h-[220px] rounded-xl border flex items-center justify-center px-4 text-center text-sm font-medium"
          style={{ backgroundColor: '#F1F5F9', borderColor: '#DCE4ED', color: '#5A6B7C' }}
        >
          Pas encore de ventes sur cette période
        </div>
      ) : (
        <div className="space-y-3">
          <div className="w-full overflow-hidden">
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              className="w-full h-[220px] select-none block"
              role="img"
              aria-label="Courbe d'évolution des ventes, du revenu net et des dépenses"
            >
              <g transform={`translate(${PAD_LEFT}, ${PAD_TOP})`}>
                {/* Grille horizontale + libellés Y abrégés */}
                {chartGeometry.ticks.map((tickVal) => {
                  const y = chartGeometry.toY(tickVal);
                  const isZero = tickVal === 0;
                  return (
                    <g key={tickVal}>
                      <line
                        x1={0}
                        y1={y}
                        x2={PLOT_W}
                        y2={y}
                        stroke={isZero ? '#C4D2E0' : '#DCE4ED'}
                        strokeWidth={isZero ? 1.2 : 1}
                      />
                      <text
                        x={-8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="11"
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                        fill="#5A6B7C"
                      >
                        {formatYTick(tickVal)}
                      </text>
                    </g>
                  );
                })}

                {/* Zone remplie légère sous Revenu net */}
                {chartGeometry.netArea && (
                  <polygon points={chartGeometry.netArea} fill="#16794B" fillOpacity="0.10" />
                )}

                {/* Courbe 1 : Ventes (#1D5CA4) */}
                {chartGeometry.salesLine && (
                  <polyline
                    fill="none"
                    stroke="#1D5CA4"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chartGeometry.salesLine}
                  />
                )}

                {/* Courbe 2 : Revenu net (#16794B, trait épais) */}
                {chartGeometry.netLine && (
                  <polyline
                    fill="none"
                    stroke="#16794B"
                    strokeWidth={3.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chartGeometry.netLine}
                  />
                )}

                {/* Courbe 3 : Dépenses (#B83737, pointillés) */}
                {chartGeometry.expensesLine && (
                  <polyline
                    fill="none"
                    stroke="#B83737"
                    strokeWidth={2.2}
                    strokeDasharray="6 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={chartGeometry.expensesLine}
                  />
                )}

                {/* Points et zones cliquables */}
                {chartGeometry.coords.map((c) => {
                  const isSelected = selectedKey === c.point.key;
                  const stripW = points.length <= 1 ? PLOT_W : PLOT_W / points.length;
                  const showDots = range !== '30d' || isSelected;
                  const showLabel = shouldShowXLabel(range, c.idx, points.length);
                  return (
                    <g key={c.point.key}>
                      {isSelected && (
                        <line
                          x1={c.x}
                          y1={0}
                          x2={c.x}
                          y2={PLOT_H}
                          stroke="#5A6B7C"
                          strokeWidth={1.2}
                          strokeDasharray="3 3"
                        />
                      )}

                      {showDots && (
                        <>
                          <circle
                            cx={c.x}
                            cy={c.ySales}
                            r={isSelected ? 4.5 : 3}
                            fill="#1D5CA4"
                            stroke="#FFFFFF"
                            strokeWidth={1.2}
                          />
                          <circle
                            cx={c.x}
                            cy={c.yNet}
                            r={isSelected ? 5 : 3.4}
                            fill="#16794B"
                            stroke="#FFFFFF"
                            strokeWidth={1.2}
                          />
                          <circle
                            cx={c.x}
                            cy={c.yExpenses}
                            r={isSelected ? 4.5 : 3}
                            fill="#B83737"
                            stroke="#FFFFFF"
                            strokeWidth={1.2}
                          />
                        </>
                      )}

                      {showLabel && (
                        <text
                          x={c.x}
                          y={PLOT_H + 18}
                          textAnchor={
                            c.idx === 0
                              ? 'start'
                              : c.idx === points.length - 1
                                ? 'end'
                                : 'middle'
                          }
                          fontSize="11"
                          fontWeight={isSelected ? '700' : '500'}
                          fill={isSelected ? '#0B1F33' : '#5A6B7C'}
                        >
                          {c.point.label}
                        </text>
                      )}

                      <rect
                        x={Math.max(0, c.x - stripW / 2)}
                        y={0}
                        width={stripW}
                        height={PLOT_H + 22}
                        fill="transparent"
                        className="cursor-pointer"
                        role="button"
                        tabIndex={0}
                        aria-label={`${c.point.label} (${c.point.key}) : ventes ${formatFCFA(c.point.sales)}`}
                        onClick={() =>
                          setSelectedKey((prev) => (prev === c.point.key ? null : c.point.key))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedKey((prev) => (prev === c.point.key ? null : c.point.key));
                          }
                        }}
                      />
                    </g>
                  );
                })}
              </g>
            </svg>
          </div>

          {selectedPoint ? (
            <div
              className="rounded-xl border px-3.5 py-2.5 text-xs space-y-1.5"
              style={{ backgroundColor: '#F1F5F9', borderColor: '#DCE4ED', color: '#0F2336' }}
            >
              <p className="font-bold text-[#0B1F33]">
                Détail — {selectedPoint.label} ({selectedPoint.key})
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums font-semibold">
                <span style={{ color: '#1D5CA4' }}>
                  Ventes : {formatFCFA(selectedPoint.sales)}
                </span>
                <span style={{ color: selectedPoint.netIncome >= 0 ? '#16794B' : '#B83737' }}>
                  Revenu net : {selectedPoint.netIncome >= 0 ? '+' : ''}
                  {formatFCFA(selectedPoint.netIncome)}
                </span>
                <span style={{ color: '#B83737' }}>
                  Dépenses : {formatFCFA(selectedPoint.expenses)}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs" style={{ color: '#5A6B7C' }}>
              Touchez un point sur la courbe pour voir la date et les 3 montants exacts.
            </p>
          )}
        </div>
      )}

      {/* Ligne récapitulative des totaux sur la période */}
      <div
        className="pt-3 border-t flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-mono tabular-nums"
        style={{ borderColor: '#DCE4ED', color: '#0F2336' }}
      >
        <span>
          Total ventes :{' '}
          <strong style={{ color: '#1D5CA4' }}>{formatFCFA(totals.totalSales)}</strong>
        </span>
        <span>
          Revenu net :{' '}
          <strong style={{ color: totals.totalNet >= 0 ? '#16794B' : '#B83737' }}>
            {totals.totalNet >= 0 ? '+' : ''}
            {formatFCFA(totals.totalNet)}
          </strong>
        </span>
        <span>
          Dépenses :{' '}
          <strong style={{ color: '#B83737' }}>{formatFCFA(totals.totalExpenses)}</strong>
        </span>
      </div>
    </section>
  );
};
