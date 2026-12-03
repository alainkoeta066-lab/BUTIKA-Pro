import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  PackageCheck,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { BoutikaProduct, BoutikaSale, MerchantSection } from '../../types/boutika';
import { calculateBoutiqueFinancials } from '../../utils/finance';

interface Props {
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  onNavigate?: (section: MerchantSection) => void;
}

export const DashboardStats: React.FC<Props> = ({ products, sales, onNavigate }) => {
  const financials = useMemo(
    () => calculateBoutiqueFinancials(sales, products, []),
    [sales, products],
  );

  const lowStock = useMemo(
    () => products.filter((p) => p.quantity <= p.alertThreshold),
    [products],
  );

  const outOfStockCount = useMemo(
    () => products.filter((p) => p.quantity === 0).length,
    [products],
  );

  return (
    <section
      aria-label="Indicateurs clés de la boutique"
      className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch"
    >
      {/* Carte 1 : Chiffre d'affaires du jour */}
      <button
        type="button"
        onClick={() => onNavigate?.('sales')}
        className="group h-full text-left rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs transition-colors hover:border-[#2864A5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2864A5] flex flex-col justify-between gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#EEF5FC] border border-[#C4D9EE] text-[#2864A5] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#617282] group-hover:text-[#2864A5] transition-colors whitespace-nowrap">
            <span>Caisse</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#617282]">
            Chiffre d’affaires du jour
          </p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#17324D] font-mono tabular-nums tracking-tight">
            {formatFCFA(financials.revenueToday)}
          </p>
        </div>

        <div className="pt-3 border-t border-[#E1E8EF] flex items-center justify-between gap-2 text-xs text-[#617282]">
          <span className="text-[#218653] font-semibold tabular-nums">
            {financials.todaySalesCount} vente{financials.todaySalesCount > 1 ? 's' : ''} validée
            {financials.todaySalesCount > 1 ? 's' : ''} aujourd’hui
          </span>
          <span className="font-mono tabular-nums text-[#617282] shrink-0">F CFA</span>
        </div>
      </button>

      {/* Carte 2 : Nombre de ventes */}
      <button
        type="button"
        onClick={() => onNavigate?.('sales')}
        className="group h-full text-left rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs transition-colors hover:border-[#087E83] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2864A5] flex flex-col justify-between gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#EBF7F7] border border-[#B5E0E1] text-[#087E83] flex items-center justify-center shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#617282] group-hover:text-[#087E83] transition-colors whitespace-nowrap">
            <span>Historique</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#617282]">
            Nombre de ventes
          </p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#17324D] font-mono tabular-nums tracking-tight">
            {financials.validSalesCount}
          </p>
        </div>

        <div className="pt-3 border-t border-[#E1E8EF] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#617282]">
          <span className="font-mono tabular-nums text-[#172B3A]">
            Cumulé : {formatFCFA(financials.totalRevenue)}
          </span>
          {financials.cancelledSalesCount > 0 && (
            <span className="text-[#617282] tabular-nums shrink-0">
              {financials.cancelledSalesCount} annulée
              {financials.cancelledSalesCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
      </button>

      {/* Carte 3 : Alertes de stock (noms complets toujours accessibles) */}
      <button
        type="button"
        onClick={() => onNavigate?.('stock')}
        className={`group h-full text-left rounded-xl border bg-white p-5 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2864A5] flex flex-col justify-between gap-4 ${
          lowStock.length > 0
            ? 'border-[#EDD4A2] hover:border-[#B7791F]'
            : 'border-[#E1E8EF] hover:border-[#218653]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div
            className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
              lowStock.length > 0
                ? 'bg-[#FDF7EC] border-[#EDD4A2] text-[#B7791F]'
                : 'bg-[#EDF8F2] border-[#BCE3CE] text-[#218653]'
            }`}
          >
            {lowStock.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <PackageCheck className="w-5 h-5" />
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#617282] group-hover:text-[#17324D] transition-colors whitespace-nowrap">
            <span>Stock</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#617282]">
            Alertes de stock
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <p
              className={`text-xl sm:text-2xl font-display font-bold font-mono tabular-nums tracking-tight ${
                lowStock.length > 0 ? 'text-[#B7791F]' : 'text-[#218653]'
              }`}
            >
              {lowStock.length}
            </p>
            {outOfStockCount > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-[#C34242] font-semibold tabular-nums">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{outOfStockCount} en rupture</span>
              </span>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-[#E1E8EF] text-xs">
          {lowStock.length === 0 ? (
            <span className="text-[#218653] font-medium">
              Tous les produits sont au-dessus du seuil
            </span>
          ) : (
            <ul className="space-y-1 text-[#172B3A]">
              {lowStock.map((p) => (
                <li
                  key={p.id}
                  className="flex items-baseline justify-between gap-2 leading-snug"
                >
                  <span className="font-medium break-words">{p.name}</span>
                  <span className="font-mono text-xs text-[#B7791F] font-semibold tabular-nums shrink-0">
                    {p.quantity} u
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </button>
    </section>
  );
};
