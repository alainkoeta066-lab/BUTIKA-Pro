import React, { useMemo, useState } from 'react';
import { Check, Lock, Minus, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  BoutikaClient,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  PaymentMethodBF,
  SaleLineItem,
} from '../../types/boutika';
import { calculateCreditSaleAmounts } from '../../utils/credits';
import {
  calculateLineTotal,
  filterProductsForSale,
  hasWholesalePrice,
  resolveUnitPrice,
  type PriceTierMode,
} from '../../utils/pricing';
import type { TrialAccessStatus } from '../../utils/trialLimits';

const INITIAL_VISIBLE_PRODUCTS = 30;

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  clients?: BoutikaClient[];
  trialStatus?: TrialAccessStatus;
  onGoToSubscription?: () => void;
  onValidateSale: (params: {
    items: SaleLineItem[];
    discount: number;
    paymentMethod: PaymentMethodBF;
    clientName: string;
    advancePaid?: number;
  }) => void;
  onCancelSale: (saleId: string, reason: string) => void;
}

export const BoutikaSalesView: React.FC<Props> = ({
  boutique,
  products,
  sales,
  clients = [],
  trialStatus,
  onGoToSubscription,
  onValidateSale,
  onCancelSale,
}) => {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [lineTierOverride, setLineTierOverride] = useState<Record<string, 'detail' | 'gros'>>({});
  const [globalTierMode, setGlobalTierMode] = useState<PriceTierMode>('auto');
  const [showAllFiltered, setShowAllFiltered] = useState(false);

  const [discount, setDiscount] = useState('0');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodBF>(
    boutique.acceptedPayments[0] || 'Orange Money',
  );
  const [clientName, setClientName] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Tous');
  const [notice, setNotice] = useState<string | null>(null);
  const [creditError, setCreditError] = useState<string | null>(null);

  const dailySalesBlocked = Boolean(trialStatus?.salesLimitReached);

  const paymentOptions = useMemo<PaymentMethodBF[]>(() => {
    const base =
      boutique.acceptedPayments.length > 0
        ? boutique.acceptedPayments
        : (['Espèces', 'Orange Money'] as PaymentMethodBF[]);
    return base.includes('Crédit client') ? base : [...base, 'Crédit client'];
  }, [boutique.acceptedPayments]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category.trim()) set.add(p.category.trim());
    });
    return ['Tous', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(
    () => filterProductsForSale(products, productSearch, categoryFilter),
    [products, productSearch, categoryFilter],
  );

  const visibleProducts = useMemo(
    () =>
      showAllFiltered
        ? filteredProducts
        : filteredProducts.slice(0, INITIAL_VISIBLE_PRODUCTS),
    [filteredProducts, showAllFiltered],
  );

  const cartLines = useMemo<SaleLineItem[]>(() => {
    return Object.entries(cart)
      .map<SaleLineItem | null>(([productId, quantity]) => {
        const prod = products.find((p) => p.id === productId);
        if (!prod || quantity <= 0) return null;
        const mode: PriceTierMode = lineTierOverride[productId] ?? globalTierMode;
        const { unitPrice, priceTier } = resolveUnitPrice(prod, quantity, mode);
        return {
          productId: prod.id,
          productName: prod.name,
          quantity,
          unitPrice,
          unitCost: prod.costPrice,
          priceTier,
          lineTotal: calculateLineTotal(unitPrice, quantity),
        };
      })
      .filter((x): x is SaleLineItem => x !== null);
  }, [cart, lineTierOverride, globalTierMode, products]);

  const subtotal = useMemo(
    () => cartLines.reduce((acc, l) => acc + l.lineTotal, 0),
    [cartLines],
  );
  const numericDiscount = Math.max(0, Math.min(subtotal, Math.round(Number(discount) || 0)));
  const total = Math.max(0, subtotal - numericDiscount);
  const numericAdvance = Math.max(0, Math.min(total, Math.round(Number(advancePaid) || 0)));
  const creditBreakdown = calculateCreditSaleAmounts(total, paymentMethod, numericAdvance);

  const setCartQty = (product: BoutikaProduct, exactQty: number) => {
    const clamped = Math.max(0, Math.min(product.quantity, Math.floor(exactQty || 0)));
    setCart((prev) => {
      if (clamped <= 0) {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      }
      return { ...prev, [product.id]: clamped };
    });
  };

  const adjustCart = (product: BoutikaProduct, delta: number) => {
    const current = cart[product.id] || 0;
    setCartQty(product, current + delta);
  };

  const handleSubmit = () => {
    if (cartLines.length === 0 || dailySalesBlocked) return;
    const trimmedClient = clientName.trim();
    if (
      paymentMethod === 'Crédit client' &&
      (!trimmedClient || trimmedClient.toLowerCase() === 'client comptoir')
    ) {
      setCreditError('Indiquez le nom réel du client pour enregistrer une vente à crédit.');
      return;
    }
    setCreditError(null);
    onValidateSale({
      items: cartLines,
      discount: numericDiscount,
      paymentMethod,
      clientName: trimmedClient || 'Client comptoir',
      advancePaid: paymentMethod === 'Crédit client' ? creditBreakdown.paidAmount : total,
    });
    setCart({});
    setLineTierOverride({});
    setDiscount('0');
    setAdvancePaid('0');
    setClientName('');
    setNotice(
      paymentMethod === 'Crédit client' && creditBreakdown.creditRemaining > 0
        ? `Vente à crédit enregistrée (dette client : ${formatFCFA(creditBreakdown.creditRemaining)}).`
        : 'Vente validée et stock mis à jour.',
    );
    setTimeout(() => setNotice(null), 3500);
  };

  return (
    <div className="space-y-6">
      {trialStatus?.isTrial && (
        <div
          className="rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
          style={
            dailySalesBlocked
              ? { backgroundColor: '#FEF2F2', borderColor: '#EF4444', color: '#7F1D1D' }
              : { backgroundColor: '#EFF6FF', borderColor: '#93C5FD', color: '#1E3A8A' }
          }
        >
          <div className="space-y-0.5">
            <p className="font-bold">
              Essai gratuit (max 2 jours) · {trialStatus.todaySalesCount} /{' '}
              {trialStatus.dailySalesLimit ?? 100} ventes aujourd&apos;hui
              {trialStatus.daysRemaining !== null
                ? ` · ${Math.max(0, trialStatus.daysRemaining)} jour(s) restant(s)`
                : ''}
            </p>
            {dailySalesBlocked && (
              <p>
                Plafond quotidien de 100 ventes atteint pour la version gratuite. Passez à une
                formule payante pour encaisser sans limite.
              </p>
            )}
          </div>
          {onGoToSubscription && (
            <button
              type="button"
              onClick={onGoToSubscription}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg shrink-0 self-start sm:self-auto"
              style={{ backgroundColor: '#080E1E', color: '#FFFFFF' }}
            >
              Passer en illimité
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Product picker */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Nouvelle vente (Gros &amp; Détail)
              </h2>
              <p className="text-xs text-slate-500">
                {filteredProducts.length} / {products.length} article(s) · Stock déduit après validation
              </p>
            </div>

            <div
              className="inline-flex items-center rounded-lg border p-0.5 text-xs"
              style={{ borderColor: '#CBD5E1', backgroundColor: '#F8FAFC' }}
              role="group"
              aria-label="Mode tarifaire de la caisse"
            >
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'detail', label: 'Détail' },
                  { id: 'gros', label: 'Gros' },
                ] as const
              ).map((mode) => {
                const active = globalTierMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setGlobalTierMode(mode.id)}
                    className="px-2.5 py-1.5 font-semibold rounded-md transition-colors"
                    style={
                      active
                        ? { backgroundColor: '#080E1E', color: '#FFFFFF' }
                        : { backgroundColor: 'transparent', color: '#334155' }
                    }
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={productSearch}
              onChange={(e) => {
                setProductSearch(e.target.value);
                setShowAllFiltered(false);
              }}
              placeholder="Rechercher par nom, catégorie, code ou prix…"
              className="w-full pl-9 pr-9 py-2.5 text-sm rounded-lg border border-[#CBD5E1] bg-white text-[#080E1E]"
            />
            {productSearch.length > 0 && (
              <button
                type="button"
                onClick={() => setProductSearch('')}
                aria-label="Effacer la recherche"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {categories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {categories.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setCategoryFilter(cat);
                      setShowAllFiltered(false);
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0"
                    style={
                      active
                        ? { backgroundColor: '#080E1E', color: '#FFFFFF', borderColor: '#080E1E' }
                        : { backgroundColor: '#F8FAFC', color: '#334155', borderColor: '#E2E8F0' }
                    }
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          )}

          {products.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-xl">
              Aucun produit enregistré pour le moment. Ajoutez vos articles dans l’onglet « Produits » pour encaisser ici.
            </p>
          ) : filteredProducts.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#64748B]">
              Aucun produit ne correspond à « {productSearch} ».
            </p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleProducts.map((p) => {
                  const inCart = cart[p.id] || 0;
                  const hasWholesale = hasWholesalePrice(p);
                  const previewPrice = resolveUnitPrice(
                    p,
                    Math.max(1, inCart),
                    globalTierMode,
                  );
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={p.quantity <= 0 || inCart >= p.quantity}
                      onClick={() => adjustCart(p, 1)}
                      className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-600 disabled:opacity-50 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#080E1E] truncate">{p.name}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {p.quantity} en stock{inCart > 0 ? ` · ${inCart} choisi(s)` : ''}
                        </p>
                        <div className="flex flex-wrap items-baseline gap-x-2 mt-1">
                          <span className="text-sm font-mono font-bold text-blue-600 tabular-nums">
                            {formatFCFA(previewPrice.unitPrice)}
                          </span>
                          {hasWholesale && (
                            <span className="text-[11px] font-mono text-emerald-700 tabular-nums">
                              Gros : {formatFCFA(p.wholesalePrice ?? p.sellingPrice)}
                              {typeof p.wholesaleMinQty === 'number' && p.wholesaleMinQty > 0
                                ? ` (≥${p.wholesaleMinQty})`
                                : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                        <Plus className="w-4 h-4 text-[#080E1E]" />
                      </span>
                    </button>
                  );
                })}
              </div>

              {filteredProducts.length > INITIAL_VISIBLE_PRODUCTS && !showAllFiltered && (
                <button
                  type="button"
                  onClick={() => setShowAllFiltered(true)}
                  className="w-full py-2.5 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[#080E1E]"
                >
                  Afficher tous les {filteredProducts.length} résultats
                </button>
              )}
            </div>
          )}
        </section>

        {/* Checkout summary */}
        <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-base font-display font-bold text-[#080E1E]">Ticket de vente</h3>

          {notice && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
              {notice}
            </div>
          )}

          {cartLines.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Sélectionnez un ou plusieurs articles pour constituer la vente.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {cartLines.map((line) => {
                const prod = products.find((p) => p.id === line.productId)!;
                const canWholesale = hasWholesalePrice(prod);
                return (
                  <div
                    key={line.productId}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <p className="font-medium text-[#080E1E] break-words">{line.productName}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <p className="text-xs font-mono text-slate-500 tabular-nums">
                          {formatFCFA(line.unitPrice)} / u ·{' '}
                          <span
                            className="font-semibold"
                            style={{
                              color: line.priceTier === 'gros' ? '#047857' : '#1D4ED8',
                            }}
                          >
                            {line.priceTier === 'gros' ? 'Gros' : 'Détail'}
                          </span>
                        </p>
                        {canWholesale && (
                          <button
                            type="button"
                            onClick={() =>
                              setLineTierOverride((prev) => ({
                                ...prev,
                                [prod.id]: line.priceTier === 'gros' ? 'detail' : 'gros',
                              }))
                            }
                            className="px-2 py-0.5 text-[11px] font-semibold rounded border border-slate-300 bg-slate-50 text-[#080E1E]"
                          >
                            {line.priceTier === 'gros' ? 'Passer Détail' : 'Passer Gros'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => adjustCart(prod, -1)}
                        className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center"
                      >
                        {line.quantity === 1 ? (
                          <Trash2 className="w-3.5 h-3.5" />
                        ) : (
                          <Minus className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={prod.quantity}
                        value={line.quantity}
                        onChange={(e) => setCartQty(prod, Number(e.target.value))}
                        aria-label={`Quantité ${line.productName}`}
                        className="w-12 h-8 text-center font-mono text-xs font-bold border border-slate-200 rounded bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => adjustCart(prod, 1)}
                        disabled={line.quantity >= prod.quantity}
                        className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums sm:w-24 text-right ml-auto">
                      {formatFCFA(line.lineTotal)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Nom du client {paymentMethod === 'Crédit client' ? '*' : ''}
                </label>
                <input
                  type="text"
                  list="boutika-sales-clients"
                  value={clientName}
                  onChange={(e) => {
                    setClientName(e.target.value);
                    if (creditError) setCreditError(null);
                  }}
                  placeholder={
                    paymentMethod === 'Crédit client' ? 'Nom obligatoire…' : 'Client comptoir'
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-[#080E1E]"
                />
                {clients.length > 0 && (
                  <datalist id="boutika-sales-clients">
                    {clients.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Réduction (F CFA)
                </label>
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  step={500}
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 bg-white text-[#080E1E]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Moyen de paiement
              </label>
              <div className="flex flex-wrap gap-2">
                {paymentOptions.map((m) => {
                  const active = paymentMethod === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setPaymentMethod(m);
                        setCreditError(null);
                      }}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border"
                      style={
                        active
                          ? {
                              backgroundColor: m === 'Crédit client' ? '#B45309' : '#080E1E',
                              color: '#FFFFFF',
                              borderColor: m === 'Crédit client' ? '#B45309' : '#080E1E',
                            }
                          : {
                              backgroundColor: '#FFFFFF',
                              color: '#334155',
                              borderColor: '#CBD5E1',
                            }
                      }
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>

            {paymentMethod === 'Crédit client' && (
              <div
                className="rounded-xl border p-3 space-y-2.5 text-xs"
                style={{ backgroundColor: '#FFFBEB', borderColor: '#F59E0B', color: '#78350F' }}
              >
                <div>
                  <label className="block font-semibold mb-1" style={{ color: '#78350F' }}>
                    Avance versée aujourd&apos;hui (F CFA)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={total}
                    step={500}
                    value={advancePaid}
                    onChange={(e) => setAdvancePaid(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border"
                    style={{ backgroundColor: '#FFFFFF', borderColor: '#F59E0B', color: '#080E1E' }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono font-bold tabular-nums">
                  <span>Encaissé : {formatFCFA(creditBreakdown.paidAmount)}</span>
                  <span style={{ color: '#B45309' }}>
                    Crédit dû : {formatFCFA(creditBreakdown.creditRemaining)}
                  </span>
                </div>
                {creditError && (
                  <p className="font-semibold" style={{ color: '#DC2626' }}>
                    {creditError}
                  </p>
                )}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-base font-display font-bold">
              <span>Total net</span>
              <span className="font-mono text-blue-600 tabular-nums">{formatFCFA(total)}</span>
            </div>

            <button
              type="button"
              disabled={cartLines.length === 0 || dailySalesBlocked}
              onClick={handleSubmit}
              className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 rounded-lg inline-flex items-center justify-center gap-2"
            >
              {dailySalesBlocked ? <Lock className="w-4 h-4" /> : <Check className="w-4 h-4" />}
              <span>
                {dailySalesBlocked ? 'Limite 100 ventes/jour atteinte' : 'Valider la vente'}
              </span>
            </button>
          </div>
        </aside>
      </div>

      {/* Past sales ledger */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-display font-bold text-[#080E1E]">
            Historique des ventes &amp; traçabilité
          </h2>
        </div>

        <div className="sm:hidden divide-y divide-slate-100">
          {sales.map((s) => (
            <div key={s.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#080E1E] break-words">{s.clientName}</p>
                  <p className="text-[11px] font-mono text-slate-500">
                    {s.id} · {s.createdAt}
                  </p>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums text-[#080E1E] shrink-0">
                  {formatFCFA(s.total)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-600">{s.paymentMethod}</span>
                  {s.paymentMethod === 'Crédit client' && s.status === 'Validée' && (
                    <span className="font-mono font-semibold" style={{ color: '#B45309' }}>
                      (Dû : {formatFCFA(s.creditRemaining ?? s.total)})
                    </span>
                  )}
                  <span
                    className={`font-semibold ${
                      s.status === 'Validée' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                {s.status === 'Validée' ? (
                  <button
                    type="button"
                    onClick={() => onCancelSale(s.id, 'Annulation commerçant avec retour stock')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 bg-red-50 hover:bg-red-100 rounded-lg"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Annuler</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">Tracée</span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                <th className="py-3 px-4 font-medium">Référence</th>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Client</th>
                <th className="py-3 px-4 font-medium">Paiement</th>
                <th className="py-3 px-4 font-medium">Statut</th>
                <th className="py-3 px-4 text-right font-medium">Montant</th>
                <th className="py-3 px-4 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{s.id}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {s.createdAt}
                  </td>
                  <td className="py-3 px-4 font-medium text-[#080E1E]">{s.clientName}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    <span>{s.paymentMethod}</span>
                    {s.paymentMethod === 'Crédit client' && s.status === 'Validée' && (
                      <span className="block font-mono font-semibold" style={{ color: '#B45309' }}>
                        Crédit dû : {formatFCFA(s.creditRemaining ?? s.total)}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-semibold ${
                        s.status === 'Validée' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#080E1E] whitespace-nowrap">
                    {formatFCFA(s.total)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {s.status === 'Validée' ? (
                      <button
                        type="button"
                        onClick={() => onCancelSale(s.id, 'Annulation commerçant avec retour stock')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Annuler</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Tracée</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
