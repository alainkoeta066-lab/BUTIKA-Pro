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
        className="group h-full text-left rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 transition-colors hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex flex-col justify-between gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 group-hover:text-blue-600 transition-colors whitespace-nowrap">
            <span>Caisse</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">CA du jour</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#080E1E] font-mono tabular-nums tracking-tight">
            {formatFCFA(financials.revenueToday)}
          </p>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="text-emerald-700 font-medium tabular-nums">
            {financials.todaySalesCount} vente{financials.todaySalesCount > 1 ? 's' : ''} validée
            {financials.todaySalesCount > 1 ? 's' : ''} aujourd’hui
          </span>
          <span className="font-mono tabular-nums text-slate-400 shrink-0">F CFA</span>
        </div>
      </button>

      {/* Carte 2 : Nombre de ventes */}
      <button
        type="button"
        onClick={() => onNavigate?.('sales')}
        className="group h-full text-left rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 transition-colors hover:border-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex flex-col justify-between gap-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <ShoppingCart className="w-5 h-5" />
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 group-hover:text-emerald-700 transition-colors whitespace-nowrap">
            <span>Historique</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">Nombre de ventes</p>
          <p className="text-xl sm:text-2xl font-display font-bold text-[#080E1E] font-mono tabular-nums tracking-tight">
            {financials.validSalesCount}
          </p>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="font-mono tabular-nums">
            Cumulé : {formatFCFA(financials.totalRevenue)}
          </span>
          {financials.cancelledSalesCount > 0 && (
            <span className="text-slate-400 tabular-nums shrink-0">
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
        className={`group h-full text-left rounded-2xl border bg-white p-4 sm:p-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex flex-col justify-between gap-4 ${
          lowStock.length > 0
            ? 'border-amber-200 hover:border-amber-400'
            : 'border-slate-200 hover:border-emerald-300'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
              lowStock.length > 0
                ? 'bg-amber-50 border-amber-200 text-amber-600'
                : 'bg-emerald-50 border-emerald-100 text-emerald-700'
            }`}
          >
            {lowStock.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <PackageCheck className="w-5 h-5" />
            )}
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 group-hover:text-[#080E1E] transition-colors whitespace-nowrap">
            <span>Stock</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">Alertes de stock</p>
          <div className="flex items-baseline justify-between gap-2">
            <p
              className={`text-xl sm:text-2xl font-display font-bold font-mono tabular-nums tracking-tight ${
                lowStock.length > 0 ? 'text-amber-600' : 'text-emerald-700'
              }`}
            >
              {lowStock.length}
            </p>
            {outOfStockCount > 0 && (
              <span className="text-xs text-red-600 font-semibold tabular-nums">
                {outOfStockCount} en rupture
              </span>
            )}
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 text-xs">
          {lowStock.length === 0 ? (
            <span className="text-emerald-700 font-medium">
              Tous les produits sont au-dessus du seuil
            </span>
          ) : (
            <ul className="space-y-1 text-amber-900">
              {lowStock.map((p) => (
                <li
                  key={p.id}
                  className="flex items-baseline justify-between gap-2 leading-snug"
                >
                  <span className="font-medium break-words">{p.name}</span>
                  <span className="font-mono text-[11px] text-amber-700 tabular-nums shrink-0">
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
