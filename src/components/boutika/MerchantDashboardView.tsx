import React, { useMemo } from 'react';
import { ArrowUpRight, Bot, Package, ShoppingCart } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  MerchantSection,
  StockMovement,
} from '../../types/boutika';
import {
  buildLast7DaysSalesSeries,
  calculateBoutiqueFinancials,
} from '../../utils/finance';
import type { DateKey } from '../../utils/bilan';
import { BoutiqueTrendChart } from './BoutiqueTrendChart';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  expenses: BoutikaExpense[];
  movements: StockMovement[];
  today: DateKey;
  onNavigate: (section: MerchantSection) => void;
}

export const MerchantDashboardView: React.FC<Props> = ({
  boutique,
  products,
  sales,
  orders,
  expenses,
  movements,
  today,
  onNavigate,
}) => {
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

  return (
    <div className="space-y-6">
      {/* Bandeau de bienvenue personnalisé */}
      <div className="rounded-2xl bg-[#080E1E] text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-800">
        <div className="space-y-1 min-w-0">
          <p className="text-xs text-amber-400 font-medium break-words">
            {boutique.city} · {boutique.category} · ID {boutique.id}
          </p>
          <h1 className="text-xl sm:text-2xl font-display font-bold [text-wrap:balance]">
            Bienvenue chez {boutique.name}
          </h1>
          <p className="text-xs text-slate-300">
            {boutique.openingHours} · Espace commerçant isolé propulsé par BOUTIKA AI
          </p>
        </div>

        <div className="flex flex-col xs:flex-row sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#080E1E] bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors whitespace-nowrap"
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span>Parler à Boutika AI</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <ShoppingCart className="w-4 h-4 shrink-0" />
            <span>Nouvelle vente</span>
          </button>
        </div>
      </div>

      {/* 4 cartes de pilotage harmonisées */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-slate-500">Commandes actives</p>
          <p className="text-xl font-display font-bold text-[#080E1E] font-mono tabular-nums">
            {activeOrders.length}
          </p>
          <p className="text-xs text-slate-500 tabular-nums pt-2 border-t border-slate-100">
            {orders.length} commande{orders.length > 1 ? 's' : ''} au total
          </p>
        </div>

        <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-slate-500">Produits enregistrés</p>
          <p className="text-xl font-display font-bold text-[#080E1E] font-mono tabular-nums">
            {products.length}
          </p>
          <p className="text-xs text-slate-500 tabular-nums pt-2 border-t border-slate-100">
            {totalUnitsInStock} unité{totalUnitsInStock > 1 ? 's' : ''} en rayon
          </p>
        </div>

        <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col justify-between gap-2">
          <p className="text-xs font-medium text-slate-500">Autres dépenses</p>
          <p className="text-xl font-display font-bold text-[#080E1E] font-mono tabular-nums">
            {formatFCFA(financials.totalExpenses)}
          </p>
          <p className="text-xs text-slate-500 tabular-nums pt-2 border-t border-slate-100">
            {expenses.length} opération{expenses.length > 1 ? 's' : ''} · CMV {formatFCFA(financials.costOfGoodsSold)}
          </p>
        </div>

        <div className="h-full rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Bénéfice net</p>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline shrink-0"
            >
              <span>Rapports</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <p
            className={`text-xl font-display font-bold font-mono tabular-nums ${
              financials.netProfit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {financials.netProfit >= 0 ? '+' : ''}
            {formatFCFA(financials.netProfit)}
          </p>
          <p className="text-[11px] text-slate-500 font-mono tabular-nums pt-2 border-t border-slate-100">
            CA − Coût marchandises − Dépenses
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
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Tendance des ventes (7 derniers jours)
              </h2>
              <p className="text-xs text-slate-500">
                Encaissements validés réels en F CFA · Total :{' '}
                <span className="font-mono font-semibold text-[#080E1E] tabular-nums">
                  {formatFCFA(financials.totalRevenue)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap"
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
                  <span className="text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 text-center">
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
                          d.total === 0 ? '#E2E8F0' : d.isToday ? '#080E1E' : '#2563EB',
                      }}
                    />
                  </div>
                  <span
                    className={`text-[11px] sm:text-xs font-medium ${
                      d.isToday ? 'text-[#080E1E] font-bold' : 'text-slate-600'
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
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-display font-bold text-[#080E1E]">Alertes de stock</h2>
              <p className="text-xs text-slate-500">
                {lowStock.length} article{lowStock.length > 1 ? 's' : ''} proche
                {lowStock.length > 1 ? 's' : ''} de la rupture
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0"
            >
              Gérer le stock
            </button>
          </div>

          {lowStock.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 flex-1 flex items-center justify-center">
              Tous les produits sont au-dessus de leur seuil d’alerte.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 flex-1">
              {lowStock.map((p) => (
                <div
                  key={p.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Package className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-[#080E1E] break-words leading-snug">
                        {p.name}
                      </p>
                      <p className="text-xs text-amber-700 font-mono tabular-nums">
                        {p.quantity} restant{p.quantity > 1 ? 's' : ''} · Seuil {p.alertThreshold}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('stock')}
                    className="self-start sm:self-center px-3 py-1.5 min-h-[36px] text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 shrink-0 whitespace-nowrap"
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
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[#080E1E]">Activités récentes</h2>
          <span className="text-xs text-slate-500 tabular-nums">
            {recentActivities.length} dernières opérations
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {recentActivities.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              Aucune activité enregistrée pour le moment. Commencez par ajouter vos produits ou enregistrer une première vente.
            </p>
          ) : (
            recentActivities.map((act) => (
              <div
                key={act.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#080E1E] break-words">{act.title}</p>
                  <p className="text-xs text-slate-500 break-words">{act.meta}</p>
                </div>
                <span
                  className={`font-mono font-semibold tabular-nums whitespace-nowrap self-start sm:self-center ${
                    act.positive ? 'text-emerald-700' : 'text-slate-700'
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
