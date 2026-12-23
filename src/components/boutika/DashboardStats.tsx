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
        className="group h-full text-left rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs transition-colors hover:border-[#1D5CA4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5CA4] flex flex-col justify-between gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#EDF4FC] border border-[#C1D7EE] text-[#1D5CA4] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6B7C] group-hover:text-[#1D5CA4] transition-colors whitespace-nowrap">
            <span>Caisse</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#5A6B7C]">
            Recettes du jour
          </p>
          <p className="text-2xl sm:text-[26px] font-display font-bold text-[#0B1F33] font-mono tabular-nums tracking-tight leading-tight">
            {formatFCFA(financials.revenueToday)}
          </p>
        </div>

        <div className="pt-3 border-t border-[#E6ECF2] flex items-center justify-between gap-2 text-xs text-[#5A6B7C]">
          <span className="text-[#16794B] font-semibold tabular-nums">
            {financials.todaySalesCount} vente{financials.todaySalesCount > 1 ? 's' : ''} validée
            {financials.todaySalesCount > 1 ? 's' : ''} aujourd’hui
          </span>
          <span className="font-mono font-medium tabular-nums text-[#5A6B7C] shrink-0">F CFA</span>
        </div>
      </button>

      {/* Carte 2 : Nombre de ventes */}
      <button
        type="button"
        onClick={() => onNavigate?.('sales')}
        className="group h-full text-left rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs transition-colors hover:border-[#16794B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5CA4] flex flex-col justify-between gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#ECF7F1] border border-[#B6DFCA] text-[#16794B] flex items-center justify-center shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6B7C] group-hover:text-[#16794B] transition-colors whitespace-nowrap">
            <span>Historique</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#5A6B7C]">
            Transactions validées
          </p>
          <p className="text-2xl sm:text-[26px] font-display font-bold text-[#0B1F33] font-mono tabular-nums tracking-tight leading-tight">
            {financials.validSalesCount}
          </p>
        </div>

        <div className="pt-3 border-t border-[#E6ECF2] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#5A6B7C]">
          <span className="font-mono tabular-nums text-[#0F2336] font-medium">
            Cumulé : {formatFCFA(financials.totalRevenue)}
          </span>
          {financials.cancelledSalesCount > 0 && (
            <span className="text-[#B83737] tabular-nums shrink-0 font-medium">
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
        className={`group h-full text-left rounded-xl border bg-white p-5 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5CA4] flex flex-col justify-between gap-4 ${
          lowStock.length > 0
            ? 'border-[#EAD3A1] hover:border-[#B98E2F]'
            : 'border-[#DCE4ED] hover:border-[#16794B]'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div
            className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
              lowStock.length > 0
                ? 'bg-[#FCF6EA] border-[#EAD3A1] text-[#A67617]'
                : 'bg-[#ECF7F1] border-[#B6DFCA] text-[#16794B]'
            }`}
          >
            {lowStock.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <PackageCheck className="w-5 h-5" />
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6B7C] group-hover:text-[#0B1F33] transition-colors whitespace-nowrap">
            <span>Stock</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#5A6B7C]">
            Alertes de stock
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <p
              className={`text-2xl sm:text-[26px] font-display font-bold font-mono tabular-nums tracking-tight leading-tight ${
                lowStock.length > 0 ? 'text-[#A67617]' : 'text-[#16794B]'
              }`}
            >
              {lowStock.length}
            </p>
            {outOfStockCount > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-[#B83737] font-semibold tabular-nums">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{outOfStockCount} en rupture</span>
              </span>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-[#E6ECF2] text-xs">
          {lowStock.length === 0 ? (
            <span className="text-[#16794B] font-medium">
              Tous les produits sont au-dessus du seuil
            </span>
          ) : (
            <ul className="space-y-1 text-[#0F2336]">
              {lowStock.map((p) => (
                <li
                  key={p.id}
                  className="flex items-baseline justify-between gap-2 leading-snug"
                >
                  <span className="font-medium break-words">{p.name}</span>
                  <span className="font-mono text-xs text-[#A67617] font-semibold tabular-nums shrink-0">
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
