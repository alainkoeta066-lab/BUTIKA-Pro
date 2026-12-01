import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ClipboardList,
  LayoutGrid,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Table2,
  Trash2,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { VALIDATION_DELAY_MS, useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  BoutikaClient,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  MerchantSection,
  PaymentMethodBF,
  SaleLineItem,
} from '../../types/boutika';
import { todayKey } from '../../utils/digestSchedule';
import { calculateCreditSaleAmounts } from '../../utils/credits';
import {
  filterProductsForSale,
  hasWholesalePrice,
  resolveUnitPrice,
  type PriceTierMode,
} from '../../utils/pricing';
import { safeLoad, safeSave } from '../../utils/safeStorage';
import {
  buildCartLineItems,
  buildNotebookLineItems,
  computeCashbookSummary,
  extractRecentNotebookPresets,
  formatSaleItemsCompact,
  mergeOrderIntoSaleDraft,
  prepareSaleDraftSubmission,
  rankQuickRushProducts,
  suggestClientMatches,
  type NotebookDraftRow,
  type NotebookPresetItem,
} from '../../utils/salesViewHelpers';
import type { TrialAccessStatus } from '../../utils/trialLimits';

const INITIAL_VISIBLE_PRODUCTS = 30;
const NOTEBOOK_PRESETS_STORAGE_KEY = 'boutika-notebook-presets-v1';
const SALE_VALIDATION_DELAY_MS = VALIDATION_DELAY_MS;

function makeNotebookRow(seed?: Partial<NotebookDraftRow>): NotebookDraftRow {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: seed?.name ?? '',
    quantity: seed?.quantity ?? '1',
    unitPrice: seed?.unitPrice ?? '',
  };
}

function isNotebookPresetsArray(val: unknown): val is NotebookPresetItem[] {
  return (
    Array.isArray(val) &&
    val.every(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof (item as NotebookPresetItem).name === 'string' &&
        typeof (item as NotebookPresetItem).unitPrice === 'number',
    )
  );
}

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  orders?: BoutikaOrder[];
  clients?: BoutikaClient[];
  trialStatus?: TrialAccessStatus;
  isOnline?: boolean;
  today?: string;
  onGoToSubscription?: () => void;
  onNavigate?: (section: MerchantSection) => void;
  onUpdateOrderStatus?: (orderId: string, status: BoutikaOrder['status']) => void;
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
  orders = [],
  clients = [],
  trialStatus,
  isOnline = true,
  today,
  onNavigate,
  onUpdateOrderStatus,
  onValidateSale,
  onCancelSale,
}) => {
  const activeToday = today || todayKey(new Date());

  const [cart, setCart] = useState<Record<string, number>>({});
  const [lineTierOverride, setLineTierOverride] = useState<Record<string, 'detail' | 'gros'>>({});
  const [globalTierMode, setGlobalTierMode] = useState<PriceTierMode>('auto');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [showAllFiltered, setShowAllFiltered] = useState(false);

  // Carnet de notes pour produits non encore enregistrés
  const [notebookRows, setNotebookRows] = useState<NotebookDraftRow[]>(() => [
    makeNotebookRow(),
    makeNotebookRow(),
  ]);
  const [recentNotebookPresets, setRecentNotebookPresets] = useState<NotebookPresetItem[]>(
    () => safeLoad(NOTEBOOK_PRESETS_STORAGE_KEY, isNotebookPresetsArray) ?? [],
  );
  const [activeTab, setActiveTab] = useState<'notebook' | 'catalog' | 'orders'>('notebook');
  const [isValidatingSale, setIsValidatingSale] = useState(false);
  const [validatingOrigin, setValidatingOrigin] = useState<
    'carnet' | 'checkout' | 'sticky' | null
  >(null);
  const validationTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const {
    isPending: isRowActionPending,
    isPendingKey: isRowActionPendingKey,
    runDelayed: runRowActionDelayed,
  } = useDelayedValidation();

  const [discount, setDiscount] = useState('0');
  const [advancePaid, setAdvancePaid] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodBF>(
    boutique.acceptedPayments[0] || 'Espèces',
  );
  const [clientName, setClientName] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Tous');
  const [ledgerFilter, setLedgerFilter] = useState<'today' | 'all'>('today');
  const [notice, setNotice] = useState<string | null>(null);
  const [creditError, setCreditError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (validationTimerRef.current !== null) {
        window.clearTimeout(validationTimerRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const dailySalesBlocked = Boolean(trialStatus?.salesLimitReached);

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status === 'En attente' || o.status === 'En préparation'),
    [orders],
  );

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

  const quickRushProducts = useMemo(
    () => rankQuickRushProducts(products, sales, 6),
    [products, sales],
  );

  const catalogCartLines = useMemo<SaleLineItem[]>(
    () =>
      buildCartLineItems({
        products,
        cart,
        globalTierMode,
        lineTierOverride,
      }),
    [products, cart, globalTierMode, lineTierOverride],
  );

  const notebookLines = useMemo<SaleLineItem[]>(
    () => buildNotebookLineItems(notebookRows),
    [notebookRows],
  );

  const cartLines = useMemo<SaleLineItem[]>(
    () => [...catalogCartLines, ...notebookLines],
    [catalogCartLines, notebookLines],
  );

  const notebookSubtotal = useMemo(
    () => notebookLines.reduce((acc, l) => acc + l.lineTotal, 0),
    [notebookLines],
  );

  const totalUnits = useMemo(
    () => cartLines.reduce((acc, l) => acc + l.quantity, 0),
    [cartLines],
  );

  const subtotal = useMemo(
    () => cartLines.reduce((acc, l) => acc + l.lineTotal, 0),
    [cartLines],
  );
  const numericDiscount = Math.max(0, Math.min(subtotal, Math.round(Number(discount) || 0)));
  const total = Math.max(0, subtotal - numericDiscount);
  const numericAdvance = Math.max(0, Math.min(total, Math.round(Number(advancePaid) || 0)));
  const creditBreakdown = calculateCreditSaleAmounts(total, paymentMethod, numericAdvance);

  const suggestedClients = useMemo(
    () => suggestClientMatches(clients, clientName, 5),
    [clients, clientName],
  );

  const todaySummary = useMemo(
    () => computeCashbookSummary(sales, activeToday),
    [sales, activeToday],
  );

  const allSummary = useMemo(
    () => computeCashbookSummary(sales, 'all'),
    [sales],
  );

  const displayedCashbookSummary = ledgerFilter === 'today' ? todaySummary : allSummary;

  const displayedSales = useMemo(() => {
    if (ledgerFilter === 'all') return sales;
    return sales.filter((s) => s.createdAt.startsWith(activeToday));
  }, [sales, ledgerFilter, activeToday]);

  const setCartQty = (product: BoutikaProduct, exactQty: number) => {
    const safeNumber = Number.isFinite(exactQty) ? exactQty : 0;
    const clamped = Math.max(0, Math.min(product.quantity, Math.floor(safeNumber)));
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

  const updateNotebookRow = (
    rowId: string,
    patch: Partial<Pick<NotebookDraftRow, 'name' | 'quantity' | 'unitPrice'>>,
  ) => {
    setNotebookRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const addNotebookRow = (seed?: Partial<NotebookDraftRow>) => {
    setNotebookRows((prev) => [...prev, makeNotebookRow(seed)]);
  };

  const addPresetToNotebook = (preset: NotebookPresetItem) => {
    setNotebookRows((prev) => {
      const existingEmptyIdx = prev.findIndex(
        (r) => !r.name.trim() && !r.unitPrice.trim(),
      );
      if (existingEmptyIdx >= 0) {
        return prev.map((r, idx) =>
          idx === existingEmptyIdx
            ? { ...r, name: preset.name, quantity: r.quantity || '1', unitPrice: String(preset.unitPrice) }
            : r,
        );
      }
      return [
        ...prev,
        makeNotebookRow({
          name: preset.name,
          quantity: '1',
          unitPrice: String(preset.unitPrice),
        }),
      ];
    });
  };

  const removeNotebookRow = (rowId: string) => {
    setNotebookRows((prev) => {
      const remaining = prev.filter((r) => r.id !== rowId);
      return remaining.length > 0 ? remaining : [makeNotebookRow()];
    });
  };

  const clearNotebook = () => {
    setNotebookRows([makeNotebookRow(), makeNotebookRow()]);
  };

  const showTimedNotice = (message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3500);
  };

  const clearCart = () => {
    if (isValidatingSale) return;
    setCart({});
    setLineTierOverride({});
    clearNotebook();
    setDiscount('0');
    setAdvancePaid('0');
    setCreditError(null);
  };

  const scrollToCheckout = () => {
    const el = document.getElementById('boutika-checkout-panel');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleLoadOrderIntoSale = (order: BoutikaOrder) => {
    if (isValidatingSale) return;
    const merged = mergeOrderIntoSaleDraft({
      order,
      products,
      currentCart: cart,
      currentNotebookRows: notebookRows,
    });
    setCart(merged.nextCart);
    setNotebookRows(
      merged.nextNotebookRows.length > 0
        ? merged.nextNotebookRows
        : [makeNotebookRow(), makeNotebookRow()],
    );
    setClientName(merged.clientName);
    if (paymentOptions.includes(merged.paymentMethod)) {
      setPaymentMethod(merged.paymentMethod);
    }
    setActiveTab(merged.notebookFallbackCount > 0 ? 'notebook' : 'catalog');
    showTimedNotice(`Commande #${order.id} (${order.clientName}) chargée dans le ticket.`);
    window.setTimeout(scrollToCheckout, 80);
  };

  const handleSubmit = (origin: 'carnet' | 'checkout' | 'sticky' = 'checkout') => {
    if (isValidatingSale || dailySalesBlocked) return;

    const preCheck = prepareSaleDraftSubmission({
      items: cartLines,
      discountInput: discount,
      advanceInput: advancePaid,
      paymentMethod,
      clientName,
      dailySalesBlocked,
    });

    setCreditError(null);
    setIsValidatingSale(true);
    setValidatingOrigin(origin);

    if (validationTimerRef.current !== null) {
      window.clearTimeout(validationTimerRef.current);
    }

    validationTimerRef.current = window.setTimeout(() => {
      validationTimerRef.current = null;

      const result = prepareSaleDraftSubmission({
        items: cartLines,
        discountInput: discount,
        advanceInput: advancePaid,
        paymentMethod,
        clientName,
        dailySalesBlocked,
      });

      setIsValidatingSale(false);
      setValidatingOrigin(null);

      if (!result.ok || !preCheck.ok) {
        const errorMsg = !result.ok ? result.error : !preCheck.ok ? preCheck.error : 'Erreur de validation.';
        setCreditError(errorMsg);
        scrollToCheckout();
        return;
      }

      const updatedPresets = extractRecentNotebookPresets(
        notebookRows,
        recentNotebookPresets,
        6,
      );
      if (updatedPresets.length > 0) {
        setRecentNotebookPresets(updatedPresets);
        safeSave(NOTEBOOK_PRESETS_STORAGE_KEY, updatedPresets);
      }

      setCreditError(null);
      onValidateSale(result.payload);
      setCart({});
      setLineTierOverride({});
      clearNotebook();
      setDiscount('0');
      setAdvancePaid('0');
      setClientName('');
      showTimedNotice(
        paymentMethod === 'Crédit client' && result.creditBreakdown.creditRemaining > 0
          ? `Vente à crédit vérifiée et enregistrée (dette client : ${formatFCFA(result.creditBreakdown.creditRemaining)}).`
          : 'Vente vérifiée et enregistrée · stock mis à jour.',
      );
    }, SALE_VALIDATION_DELAY_MS);
  };

  return (
    <div className="space-y-5">
      {!isOnline && (
        <div
          className="rounded-xl border px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium"
          style={{ backgroundColor: '#FFFBEB', borderColor: '#F59E0B', color: '#78350F' }}
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Mode hors ligne actif — vos ventes et saisies du carnet sont enregistrées sur
            l&apos;appareil et synchronisées dès le retour du réseau.
          </span>
        </div>
      )}

      {/* Sélecteur épuré : Carnet (ouvert par défaut) | Catalogue | Commandes */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-3">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Mode de saisie des ventes"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'notebook'}
            onClick={() => setActiveTab('notebook')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-bold rounded-lg border transition-colors"
            style={
              activeTab === 'notebook'
                ? {
                    backgroundColor: '#D97706',
                    borderColor: '#B45309',
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: '#FFFBEB',
                    borderColor: '#FDE68A',
                    color: '#92400E',
                  }
            }
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Carnet</span>
            {notebookLines.length > 0 && (
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                style={
                  activeTab === 'notebook'
                    ? { backgroundColor: '#FFFFFF', color: '#92400E' }
                    : { backgroundColor: '#D97706', color: '#FFFFFF' }
                }
              >
                {notebookLines.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'catalog'}
            onClick={() => setActiveTab('catalog')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-bold rounded-lg border transition-colors"
            style={
              activeTab === 'catalog'
                ? {
                    backgroundColor: '#1D4ED8',
                    borderColor: '#1E40AF',
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: '#F8FAFC',
                    borderColor: '#CBD5E1',
                    color: '#334155',
                  }
            }
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>Catalogue ({products.length})</span>
            {catalogCartLines.length > 0 && (
              <span
                className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                style={
                  activeTab === 'catalog'
                    ? { backgroundColor: '#FFFFFF', color: '#1D4ED8' }
                    : { backgroundColor: '#1D4ED8', color: '#FFFFFF' }
                }
              >
                {catalogCartLines.length}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'orders'}
            onClick={() => setActiveTab('orders')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-bold rounded-lg border transition-colors"
            style={
              activeTab === 'orders'
                ? {
                    backgroundColor: '#080E1E',
                    borderColor: '#080E1E',
                    color: '#FFFFFF',
                  }
                : activeOrders.length > 0
                  ? {
                      backgroundColor: '#EFF6FF',
                      borderColor: '#93C5FD',
                      color: '#1E3A8A',
                    }
                  : {
                      backgroundColor: '#F8FAFC',
                      borderColor: '#CBD5E1',
                      color: '#334155',
                    }
            }
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Commandes ({activeOrders.length})</span>
          </button>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap"
          >
            <span>Gérer toutes les commandes</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Sticky mobile rush bar */}
      {(cartLines.length > 0 || notice) && (
        <div
          className="lg:hidden sticky top-2 z-20 rounded-xl border px-3.5 py-2.5 shadow-md flex items-center justify-between gap-2"
          style={{
            backgroundColor: cartLines.length > 0 ? '#080E1E' : '#ECFDF5',
            borderColor: cartLines.length > 0 ? '#1E293B' : '#10B981',
            color: cartLines.length > 0 ? '#FFFFFF' : '#065F46',
          }}
        >
          {cartLines.length > 0 ? (
            <>
              <button
                type="button"
                onClick={scrollToCheckout}
                className="min-w-0 text-left flex-1"
              >
                <p className="text-[11px] uppercase tracking-wide text-slate-300 font-semibold">
                  {totalUnits} article{totalUnits > 1 ? 's' : ''} · {paymentMethod}
                </p>
                <p className="text-base font-mono font-bold tabular-nums text-white truncate">
                  {formatFCFA(total)}
                </p>
              </button>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isValidatingSale}
                  onClick={scrollToCheckout}
                  className="px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-slate-600 text-slate-100 bg-slate-800 disabled:opacity-50"
                >
                  Ticket
                </button>
                <button
                  type="button"
                  disabled={dailySalesBlocked || isValidatingSale}
                  onClick={() => handleSubmit('sticky')}
                  className="px-3.5 py-2 min-h-[40px] text-xs font-bold rounded-lg inline-flex items-center gap-1.5 disabled:opacity-75"
                  style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
                >
                  {isValidatingSale && validatingOrigin === 'sticky' ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification…</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Encaisser</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          {/* ── ONGLET 1 : CARNET DE NOTES (ouvert par défaut) + VALIDATION IMMÉDIATE ── */}
          {activeTab === 'notebook' && (
            <div className="space-y-4">
              <section
                aria-label="Carnet de notes — Produits hors catalogue"
                className="rounded-2xl border-2 shadow-sm overflow-hidden"
                style={{
                  backgroundColor: '#FFFDF6',
                  borderColor: '#E5CE99',
                  color: '#080E1E',
                }}
              >
                <div
                  className="px-4 sm:px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
                  style={{
                    backgroundColor: '#FEF7E0',
                    borderColor: '#EAD49B',
                    borderLeft: '5px solid #D97706',
                  }}
                >
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                  style={{ backgroundColor: '#D97706', color: '#FFFFFF' }}
                >
                  <BookOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-display font-bold text-[#080E1E]">
                    Carnet de notes · Articles non enregistrés
                  </h2>
                  <p className="text-xs" style={{ color: '#78350F' }}>
                    Notez plusieurs produits à la volée comme sur votre cahier — ajoutés
                    directement au ticket.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {notebookSubtotal > 0 && (
                  <span
                    className="px-2.5 py-1 rounded-md text-xs font-mono font-bold tabular-nums"
                    style={{ backgroundColor: '#FFFFFF', color: '#92400E', border: '1px solid #F59E0B' }}
                  >
                    {formatFCFA(notebookSubtotal)}
                  </span>
                )}
                {notebookRows.some((r) => r.name.trim() || r.unitPrice.trim()) && (
                  <button
                    type="button"
                    disabled={isValidatingSale}
                    onClick={clearNotebook}
                    className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border bg-white text-slate-600 hover:text-red-600 disabled:opacity-50"
                    style={{ borderColor: '#E5CE99' }}
                  >
                    Effacer
                  </button>
                )}
              </div>
            </div>

            <div className="p-3.5 sm:p-4 space-y-3" style={{ borderLeft: '5px solid #FDE68A' }}>
              {recentNotebookPresets.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: '#92400E' }}>
                    Déjà notés récemment (+1 en un clic)
                  </p>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {recentNotebookPresets.map((preset) => (
                      <button
                        key={`${preset.name}-${preset.unitPrice}`}
                        type="button"
                        disabled={isValidatingSale}
                        onClick={() => addPresetToNotebook(preset)}
                        className="px-2.5 py-1.5 rounded-lg border text-xs font-medium shrink-0 whitespace-nowrap hover:bg-amber-50 disabled:opacity-50"
                        style={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E5CE99',
                          color: '#080E1E',
                        }}
                      >
                        + {preset.name}{' '}
                        <span className="font-mono font-bold" style={{ color: '#B45309' }}>
                          ({formatFCFA(preset.unitPrice)})
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Lignes lignées style carnet de notes */}
              <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#EAD9AE' }}>
                <div
                  className="hidden sm:grid sm:grid-cols-12 gap-2 px-3 py-2 text-[11px] font-bold uppercase tracking-wide border-b"
                  style={{
                    backgroundColor: '#FEF9EA',
                    borderColor: '#EAD9AE',
                    color: '#78350F',
                  }}
                >
                  <div className="col-span-5">Article / Libellé</div>
                  <div className="col-span-2 text-center">Qté</div>
                  <div className="col-span-3 text-right">Prix U. (F CFA)</div>
                  <div className="col-span-2 text-right">Total</div>
                </div>

                <div className="divide-y" style={{ borderColor: '#F3E8C8' }}>
                  {notebookRows.map((row, idx) => {
                    const qty = Math.max(0, Math.floor(Number(row.quantity) || 0));
                    const price = Math.max(0, Math.round(Number(row.unitPrice) || 0));
                    const rowTotal = row.name.trim() && qty > 0 && price > 0 ? qty * price : 0;

                    return (
                      <div
                        key={row.id}
                        className="p-2.5 sm:px-3 sm:py-2 grid grid-cols-12 gap-2 items-center"
                        style={{
                          backgroundColor: rowTotal > 0 ? '#FEFCE8' : '#FFFFFF',
                        }}
                      >
                        <div className="col-span-12 sm:col-span-5">
                          <input
                            type="text"
                            disabled={isValidatingSale}
                            value={row.name}
                            onChange={(e) => updateNotebookRow(row.id, { name: e.target.value })}
                            placeholder={`Ligne ${idx + 1} : ex. Sucre, piles, tissu…`}
                            aria-label={`Article carnet ligne ${idx + 1}`}
                            className="w-full px-2.5 py-2 min-h-[40px] text-sm rounded-lg border bg-white text-[#080E1E] disabled:opacity-60"
                            style={{ borderColor: '#E5CE99' }}
                          />
                        </div>

                        <div className="col-span-4 sm:col-span-2">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            disabled={isValidatingSale}
                            value={row.quantity}
                            onChange={(e) => updateNotebookRow(row.id, { quantity: e.target.value })}
                            placeholder="Qté"
                            aria-label={`Quantité carnet ligne ${idx + 1}`}
                            className="w-full px-2 py-2 min-h-[40px] text-center text-sm font-mono font-bold rounded-lg border bg-white text-[#080E1E] disabled:opacity-60"
                            style={{ borderColor: '#E5CE99' }}
                          />
                        </div>

                        <div className="col-span-5 sm:col-span-3">
                          <input
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={50}
                            disabled={isValidatingSale}
                            value={row.unitPrice}
                            onChange={(e) =>
                              updateNotebookRow(row.id, { unitPrice: e.target.value })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && idx === notebookRows.length - 1) {
                                e.preventDefault();
                                addNotebookRow();
                              }
                            }}
                            placeholder="Prix (F)"
                            aria-label={`Prix unitaire carnet ligne ${idx + 1}`}
                            className="w-full px-2.5 py-2 min-h-[40px] text-right text-sm font-mono font-bold rounded-lg border bg-white text-[#080E1E] disabled:opacity-60"
                            style={{ borderColor: '#E5CE99' }}
                          />
                        </div>

                        <div className="col-span-3 sm:col-span-2 flex items-center justify-end gap-1.5">
                          <span
                            className="text-xs font-mono font-bold tabular-nums truncate"
                            style={{ color: rowTotal > 0 ? '#047857' : '#94A3B8' }}
                          >
                            {rowTotal > 0 ? formatFCFA(rowTotal).replace(' F CFA', '') : '—'}
                          </span>
                          <button
                            type="button"
                            disabled={isValidatingSale}
                            onClick={() => removeNotebookRow(row.id)}
                            aria-label={`Supprimer ligne ${idx + 1} du carnet`}
                            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0 disabled:opacity-40"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isValidatingSale}
                  onClick={() => addNotebookRow()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-bold rounded-lg border disabled:opacity-50"
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#D97706',
                    color: '#92400E',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter une ligne au carnet</span>
                </button>
                <span className="text-[11px]" style={{ color: '#78350F' }}>
                  Appuyez sur Entrée dans le prix pour ouvrir la ligne suivante
                </span>
              </div>
            </div>
          </section>

          {/* Option Valider la vente immédiatement après le Carnet (zéro défilement) */}
          <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 sm:p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-600">
                  Validation directe · {paymentMethod}
                  {catalogCartLines.length > 0
                    ? ` (${notebookLines.length} carnet + ${catalogCartLines.length} catalogue)`
                    : ''}
                </p>
                <p className="text-lg font-mono font-bold text-[#080E1E] tabular-nums">
                  Total net : <span className="text-blue-600">{formatFCFA(total)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={scrollToCheckout}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
              >
                Client / Crédit / Réduction
              </button>
            </div>

            {creditError && (
              <div
                className="rounded-lg border px-3 py-2 text-xs font-semibold"
                style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', color: '#B91C1C' }}
              >
                {creditError}
              </div>
            )}

            {notice && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
                {notice}
              </div>
            )}

            <button
              type="button"
              disabled={cartLines.length === 0 || dailySalesBlocked || isValidatingSale}
              onClick={() => handleSubmit('carnet')}
              className="w-full py-3 min-h-[48px] text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isValidatingSale && validatingOrigin === 'carnet' ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification des erreurs &amp; enregistrement…</span>
                </>
              ) : isValidatingSale ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Enregistrement en cours…</span>
                </>
              ) : dailySalesBlocked ? (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Limite 100 ventes/jour atteinte</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>
                    {cartLines.length > 0
                      ? `Valider la vente (${formatFCFA(total)})`
                      : 'Valider la vente'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
          )}

          {/* ── ONGLET 2 : CATALOGUE EXCEL + VENTES RAPIDES (visible uniquement au clic) ── */}
          {activeTab === 'catalog' && (
          <section
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold text-[#080E1E]">
                  Catalogue enregistré (Gros &amp; Détail)
                </h2>
                <p className="text-xs text-slate-500">
                  {filteredProducts.length} / {products.length} article(s) · Stock déduit après
                  validation
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* View mode toggle: Tableau Excel vs Cartes */}
                <div
                  className="inline-flex items-center rounded-lg border p-0.5 text-xs"
                  style={{ borderColor: '#CBD5E1', backgroundColor: '#F8FAFC' }}
                  role="group"
                  aria-label="Affichage des produits"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className="px-2.5 py-1.5 font-semibold rounded-md inline-flex items-center gap-1 transition-colors"
                    style={
                      viewMode === 'table'
                        ? { backgroundColor: '#1D4ED8', color: '#FFFFFF' }
                        : { backgroundColor: 'transparent', color: '#334155' }
                    }
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    <span>Tableau</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className="px-2.5 py-1.5 font-semibold rounded-md inline-flex items-center gap-1 transition-colors"
                    style={
                      viewMode === 'cards'
                        ? { backgroundColor: '#1D4ED8', color: '#FFFFFF' }
                        : { backgroundColor: 'transparent', color: '#334155' }
                    }
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Cartes</span>
                  </button>
                </div>

                {/* Price tier toggle */}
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
            </div>

            {/* 1-tap rush bar for top-selling / stocked items */}
            {quickRushProducts.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                  <span className="inline-flex items-center gap-1 text-[#080E1E]">
                    <Zap className="w-3.5 h-3.5 text-amber-600" />
                    Ventes rapides (+1 en un clic)
                  </span>
                  <span className="text-slate-400 font-normal normal-case">
                    Idéal heure d&apos;affluence
                  </span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  {quickRushProducts.map((p) => {
                    const inCart = cart[p.id] || 0;
                    const disabled = p.quantity <= 0 || inCart >= p.quantity;
                    const price = resolveUnitPrice(p, Math.max(1, inCart + 1), globalTierMode);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => adjustCart(p, 1)}
                        className="px-3 py-2 min-h-[42px] rounded-lg border text-left shrink-0 transition-colors disabled:opacity-45"
                        style={
                          inCart > 0
                            ? {
                                backgroundColor: '#ECFDF5',
                                borderColor: '#059669',
                                color: '#065F46',
                              }
                            : {
                                backgroundColor: '#FFFFFF',
                                borderColor: '#CBD5E1',
                                color: '#080E1E',
                              }
                        }
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold whitespace-nowrap max-w-[140px] truncate">
                            {p.name}
                          </span>
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                            style={
                              inCart > 0
                                ? { backgroundColor: '#059669', color: '#FFFFFF' }
                                : { backgroundColor: '#E2E8F0', color: '#080E1E' }
                            }
                          >
                            {inCart > 0 ? `×${inCart}` : '+1'}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-slate-600 tabular-nums mt-0.5">
                          {formatFCFA(price.unitPrice)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Search & categories */}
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
              <p className="py-6 text-center text-xs text-[#64748B] border border-dashed border-[#CBD5E1] rounded-xl">
                Aucun produit enregistré dans le catalogue. Utilisez le{' '}
                <strong>Carnet de notes</strong> ci-dessus pour encaisser immédiatement, ou
                ajoutez vos articles dans « Produits ».
              </p>
            ) : filteredProducts.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#64748B]">
                Aucun produit du catalogue ne correspond à « {productSearch} ». Vous pouvez le
                noter directement dans le <strong>Carnet de notes</strong> ci-dessus.
              </p>
            ) : viewMode === 'table' ? (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-300">
                  <table className="w-full border-collapse text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 border-b border-slate-300 text-[11px] uppercase tracking-wide">
                        <th className="py-2.5 px-2.5 sm:px-3 font-bold border-r border-slate-200">
                          Article
                        </th>
                        <th className="py-2.5 px-2 sm:px-3 font-bold border-r border-slate-200 text-right whitespace-nowrap">
                          Prix U.
                        </th>
                        <th className="py-2.5 px-2 sm:px-3 font-bold border-r border-slate-200 text-center whitespace-nowrap">
                          Qté
                        </th>
                        <th className="py-2.5 px-2.5 sm:px-3 font-bold text-right whitespace-nowrap">
                          Sous-total
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleProducts.map((p, idx) => {
                        const inCart = cart[p.id] || 0;
                        const outOfStock = p.quantity <= 0;
                        const hasWholesale = hasWholesalePrice(p);
                        const effectiveMode: PriceTierMode =
                          lineTierOverride[p.id] ?? globalTierMode;
                        const resolved = resolveUnitPrice(p, Math.max(1, inCart), effectiveMode);
                        const rowSubtotal = inCart > 0 ? resolved.unitPrice * inCart : 0;

                        return (
                          <tr
                            key={p.id}
                            className="border-b border-slate-200 transition-colors"
                            style={{
                              backgroundColor:
                                inCart > 0
                                  ? '#ECFDF5'
                                  : idx % 2 === 1
                                    ? '#F8FAFC'
                                    : '#FFFFFF',
                              opacity: outOfStock ? 0.55 : 1,
                            }}
                          >
                            <td className="py-2 px-2.5 sm:px-3 border-r border-slate-200 align-middle">
                              <button
                                type="button"
                                disabled={outOfStock || inCart >= p.quantity}
                                onClick={() => adjustCart(p, 1)}
                                className="text-left w-full group disabled:cursor-not-allowed"
                              >
                                <p className="font-semibold text-[#080E1E] leading-snug break-words">
                                  {p.name}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px]">
                                  <span
                                    className="font-mono tabular-nums"
                                    style={{
                                      color:
                                        p.quantity <= p.alertThreshold ? '#B45309' : '#64748B',
                                    }}
                                  >
                                    Stock : {p.quantity}
                                  </span>
                                  {hasWholesale && (
                                    <span className="font-mono text-emerald-700 tabular-nums">
                                      Gros {formatFCFA(p.wholesalePrice ?? p.sellingPrice)}
                                      {typeof p.wholesaleMinQty === 'number' &&
                                      p.wholesaleMinQty > 0
                                        ? ` (≥${p.wholesaleMinQty})`
                                        : ''}
                                    </span>
                                  )}
                                </div>
                              </button>
                            </td>

                            <td className="py-2 px-2 sm:px-3 border-r border-slate-200 align-middle text-right whitespace-nowrap">
                              <div className="font-mono font-bold text-[#1D4ED8] tabular-nums">
                                {formatFCFA(resolved.unitPrice)}
                              </div>
                              {hasWholesale && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLineTierOverride((prev) => ({
                                      ...prev,
                                      [p.id]: resolved.priceTier === 'gros' ? 'detail' : 'gros',
                                    }))
                                  }
                                  className="mt-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold"
                                  style={
                                    resolved.priceTier === 'gros'
                                      ? {
                                          backgroundColor: '#D1FAE5',
                                          borderColor: '#059669',
                                          color: '#065F46',
                                        }
                                      : {
                                          backgroundColor: '#F1F5F9',
                                          borderColor: '#CBD5E1',
                                          color: '#334155',
                                        }
                                  }
                                >
                                  {resolved.priceTier === 'gros' ? 'Gros' : 'Détail'}
                                </button>
                              )}
                            </td>

                            <td className="py-2 px-1.5 sm:px-2.5 border-r border-slate-200 align-middle">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  disabled={inCart <= 0}
                                  onClick={() => adjustCart(p, -1)}
                                  aria-label={`Retirer 1 ${p.name}`}
                                  className="w-8 h-9 sm:w-9 rounded-md border border-slate-300 bg-white flex items-center justify-center text-[#080E1E] disabled:opacity-35"
                                >
                                  {inCart === 1 ? (
                                    <Trash2 className="w-3.5 h-3.5 text-red-600" />
                                  ) : (
                                    <Minus className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  max={p.quantity}
                                  disabled={outOfStock}
                                  value={inCart === 0 ? '' : inCart}
                                  placeholder="0"
                                  onChange={(e) =>
                                    setCartQty(
                                      p,
                                      e.target.value === '' ? 0 : Number(e.target.value),
                                    )
                                  }
                                  aria-label={`Quantité tableau ${p.name}`}
                                  className="w-11 sm:w-12 h-9 text-center font-mono text-xs sm:text-sm font-bold border border-slate-300 rounded-md bg-white text-[#080E1E]"
                                />
                                <button
                                  type="button"
                                  disabled={outOfStock || inCart >= p.quantity}
                                  onClick={() => adjustCart(p, 1)}
                                  aria-label={`Ajouter 1 ${p.name}`}
                                  className="w-8 h-9 sm:w-9 rounded-md border border-slate-300 bg-white flex items-center justify-center text-[#080E1E] disabled:opacity-35"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>

                            <td className="py-2 px-2.5 sm:px-3 align-middle text-right font-mono font-bold tabular-nums whitespace-nowrap">
                              {rowSubtotal > 0 ? (
                                <span className="text-[#047857]">{formatFCFA(rowSubtotal)}</span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-100 border-t-2 border-slate-300 text-xs font-bold text-[#080E1E]">
                        <td colSpan={2} className="py-2.5 px-3 border-r border-slate-200">
                          TOTAL TICKET ({cartLines.length} ligne{cartLines.length > 1 ? 's' : ''})
                        </td>
                        <td className="py-2.5 px-2 border-r border-slate-200 text-center font-mono tabular-nums">
                          {totalUnits} u.
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-sm text-[#1D4ED8] tabular-nums whitespace-nowrap">
                          {formatFCFA(subtotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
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
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {visibleProducts.map((p) => {
                    const inCart = cart[p.id] || 0;
                    const hasWholesale = hasWholesalePrice(p);
                    const previewPrice = resolveUnitPrice(
                      p,
                      Math.max(1, inCart),
                      lineTierOverride[p.id] ?? globalTierMode,
                    );
                    return (
                      <div
                        key={p.id}
                        className="p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-colors"
                        style={
                          inCart > 0
                            ? { borderColor: '#059669', backgroundColor: '#ECFDF5' }
                            : { borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' }
                        }
                      >
                        <button
                          type="button"
                          disabled={p.quantity <= 0 || inCart >= p.quantity}
                          onClick={() => adjustCart(p, 1)}
                          className="text-left min-w-0 flex-1 disabled:opacity-50"
                        >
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
                        </button>

                        {inCart > 0 ? (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => adjustCart(p, -1)}
                              className="w-9 h-9 rounded-lg border border-slate-300 bg-white flex items-center justify-center"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center font-mono text-xs font-bold tabular-nums">
                              {inCart}
                            </span>
                            <button
                              type="button"
                              disabled={inCart >= p.quantity}
                              onClick={() => adjustCart(p, 1)}
                              className="w-9 h-9 rounded-lg border border-slate-300 bg-white flex items-center justify-center disabled:opacity-40"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={p.quantity <= 0}
                            onClick={() => adjustCart(p, 1)}
                            aria-label={`Ajouter ${p.name}`}
                            className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0 disabled:opacity-40"
                          >
                            <Plus className="w-4 h-4 text-[#080E1E]" />
                          </button>
                        )}
                      </div>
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
          )}

          {/* ── ONGLET 3 : COMMANDES EN COURS (visible uniquement au clic) ── */}
          {activeTab === 'orders' && (
            <section
              aria-label="Commandes en cours"
              className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-display font-bold text-[#080E1E]">
                    Commandes à encaisser ou préparer ({activeOrders.length})
                  </h2>
                  <p className="text-xs text-slate-600">
                    Chargez une commande en un clic dans le ticket pour la vérifier et
                    l&apos;encaisser.
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#080E1E] text-white"
                  >
                    Toutes les commandes
                  </button>
                )}
              </div>

              {activeOrders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-blue-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                  <span>Aucune commande en attente ou en préparation pour le moment.</span>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('orders')}
                      className="px-3 py-1.5 font-semibold rounded-lg bg-[#080E1E] text-white self-start sm:self-auto"
                    >
                      Créer une commande
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {activeOrders.map((order) => (
                    <div
                      key={order.id}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#080E1E] truncate">
                            {order.clientName}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {order.id} · {order.status} · {order.paymentMethod}
                          </p>
                          <p className="text-xs text-slate-700 mt-1 break-words">
                            {formatSaleItemsCompact(order.items, 3)}
                          </p>
                        </div>
                        <span className="font-mono text-sm font-bold text-blue-700 tabular-nums shrink-0">
                          {formatFCFA(order.total)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={isValidatingSale}
                          onClick={() => handleLoadOrderIntoSale(order)}
                          className="flex-1 px-3 py-2 min-h-[38px] text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                        >
                          Charger au ticket
                        </button>
                        {onUpdateOrderStatus && (
                          <button
                            type="button"
                            disabled={isValidatingSale || isRowActionPending}
                            onClick={() =>
                              runRowActionDelayed(`deliver-${order.id}`, () => {
                                onUpdateOrderStatus(order.id, 'Livrée');
                                showTimedNotice(`Commande #${order.id} marquée livrée.`);
                              })
                            }
                            className="px-3 py-2 min-h-[38px] text-xs font-semibold rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 inline-flex items-center gap-1.5 disabled:opacity-60"
                          >
                            {isRowActionPendingKey(`deliver-${order.id}`) ? (
                              <>
                                <ValidationSpinner size="xs" />
                                <span>Validation…</span>
                              </>
                            ) : (
                              <span>Marquer livrée</span>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Checkout summary */}
        <aside
          id="boutika-checkout-panel"
          className="lg:col-span-5 lg:sticky lg:top-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold text-[#080E1E]">Ticket de vente</h3>
              {cartLines.length > 0 && (
                <p className="text-xs text-slate-500">
                  {cartLines.length} ligne(s) · {totalUnits} unité(s)
                </p>
              )}
            </div>
            {cartLines.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Vider</span>
              </button>
            )}
          </div>

          {notice && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
              {notice}
            </div>
          )}

          {creditError && (
            <div
              className="rounded-lg border px-3 py-2 text-xs font-semibold"
              style={{ backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', color: '#B91C1C' }}
            >
              {creditError}
            </div>
          )}

          {cartLines.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              Ajoutez des articles depuis le <strong>Carnet de notes</strong> ou le{' '}
              <strong>Catalogue</strong> pour préparer le ticket.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[280px] overflow-y-auto pr-1">
              {cartLines.map((line) => {
                const isNotebookLine = line.productId.startsWith('LIBRE-');
                const prod = isNotebookLine
                  ? undefined
                  : products.find((p) => p.id === line.productId);
                const canWholesale = prod ? hasWholesalePrice(prod) : false;

                return (
                  <div
                    key={line.productId}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-medium text-[#080E1E] break-words">
                          {line.productName}
                        </p>
                        {isNotebookLine && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                            style={{ backgroundColor: '#FEF3C7', color: '#92400E' }}
                          >
                            Carnet
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        <p className="text-xs font-mono text-slate-500 tabular-nums">
                          {formatFCFA(line.unitPrice)} / u ·{' '}
                          <span
                            className="font-semibold"
                            style={{
                              color: isNotebookLine
                                ? '#B45309'
                                : line.priceTier === 'gros'
                                  ? '#047857'
                                  : '#1D4ED8',
                            }}
                          >
                            {isNotebookLine
                              ? 'Saisie libre'
                              : line.priceTier === 'gros'
                                ? 'Gros'
                                : 'Détail'}
                          </span>
                        </p>
                        {prod && canWholesale && (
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

                    {prod ? (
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
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-slate-600 tabular-nums">
                          ×{line.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeNotebookRow(line.productId.replace(/^LIBRE-/, ''))}
                          aria-label={`Retirer ${line.productName}`}
                          className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    <span className="font-mono text-xs font-bold tabular-nums sm:w-24 text-right ml-auto">
                      {formatFCFA(line.lineTotal)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

            {(suggestedClients.length > 0 || clientName.trim().length > 0) && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {clientName.trim().length > 0 && paymentMethod !== 'Crédit client' && (
                  <button
                    type="button"
                    onClick={() => setClientName('')}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 bg-slate-50 text-slate-700 shrink-0"
                  >
                    Client comptoir
                  </button>
                )}
                {suggestedClients.map((c) => {
                  const selected = clientName.trim().toLowerCase() === c.name.trim().toLowerCase();
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setClientName(c.name);
                        if (creditError) setCreditError(null);
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border shrink-0 whitespace-nowrap"
                      style={
                        selected
                          ? {
                              backgroundColor: '#080E1E',
                              color: '#FFFFFF',
                              borderColor: '#080E1E',
                            }
                          : {
                              backgroundColor: '#F8FAFC',
                              color: '#334155',
                              borderColor: '#CBD5E1',
                            }
                      }
                    >
                      {c.name}
                      {(c.creditBalance ?? 0) > 0
                        ? ` · Dû ${formatFCFA(c.creditBalance ?? 0)}`
                        : ''}
                    </button>
                  );
                })}
              </div>
            )}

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
                      className="px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border"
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
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-base font-display font-bold">
              <span>Total net</span>
              <span className="font-mono text-blue-600 tabular-nums">{formatFCFA(total)}</span>
            </div>

            <button
              type="button"
              disabled={cartLines.length === 0 || dailySalesBlocked || isValidatingSale}
              onClick={() => handleSubmit('checkout')}
              className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isValidatingSale && validatingOrigin === 'checkout' ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification des erreurs &amp; enregistrement…</span>
                </>
              ) : isValidatingSale ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Enregistrement en cours…</span>
                </>
              ) : dailySalesBlocked ? (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Limite 100 ventes/jour atteinte</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>
                    {cartLines.length > 0
                      ? `Valider la vente (${formatFCFA(total)})`
                      : 'Valider la vente'}
                  </span>
                </>
              )}
            </button>
          </div>
        </aside>
      </div>

      {/* Daily Excel Cashbook & Ledger */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-[#080E1E]">
              Cahier des ventes &amp; traçabilité
            </h2>
            <p className="text-xs text-slate-500">
              {ledgerFilter === 'today'
                ? `Journal du ${activeToday}`
                : 'Toutes les ventes enregistrées'}
            </p>
          </div>

          <div
            className="inline-flex items-center rounded-lg border p-0.5 text-xs"
            style={{ borderColor: '#CBD5E1', backgroundColor: '#F8FAFC' }}
            role="group"
            aria-label="Filtre du cahier des ventes"
          >
            <button
              type="button"
              onClick={() => setLedgerFilter('today')}
              className="px-3 py-1.5 font-semibold rounded-md transition-colors"
              style={
                ledgerFilter === 'today'
                  ? { backgroundColor: '#080E1E', color: '#FFFFFF' }
                  : { backgroundColor: 'transparent', color: '#334155' }
              }
            >
              Aujourd&apos;hui ({todaySummary.count})
            </button>
            <button
              type="button"
              onClick={() => setLedgerFilter('all')}
              className="px-3 py-1.5 font-semibold rounded-md transition-colors"
              style={
                ledgerFilter === 'all'
                  ? { backgroundColor: '#080E1E', color: '#FFFFFF' }
                  : { backgroundColor: 'transparent', color: '#334155' }
              }
            >
              Toutes ({sales.length})
            </button>
          </div>
        </div>

        {/* Excel-style cashbook KPI strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 border-b border-slate-200 bg-slate-50/70 divide-y sm:divide-y-0 divide-x divide-slate-200">
          <div className="p-3 sm:px-4">
            <p className="text-[11px] font-medium text-slate-500">Ventes validées</p>
            <p className="text-base font-mono font-bold text-[#080E1E] tabular-nums mt-0.5">
              {displayedCashbookSummary.count}
            </p>
          </div>
          <div className="p-3 sm:px-4">
            <p className="text-[11px] font-medium text-slate-500">Total vendu</p>
            <p className="text-base font-mono font-bold text-[#1D4ED8] tabular-nums mt-0.5">
              {formatFCFA(displayedCashbookSummary.totalAmount)}
            </p>
          </div>
          <div className="p-3 sm:px-4">
            <p className="text-[11px] font-medium text-slate-500">Encaissé</p>
            <p className="text-base font-mono font-bold text-[#047857] tabular-nums mt-0.5">
              {formatFCFA(displayedCashbookSummary.collectedAmount)}
            </p>
          </div>
          <div className="p-3 sm:px-4">
            <p className="text-[11px] font-medium text-slate-500">Crédits accordés</p>
            <p
              className="text-base font-mono font-bold tabular-nums mt-0.5"
              style={{ color: '#B45309' }}
            >
              {formatFCFA(displayedCashbookSummary.creditAmount)}
            </p>
          </div>
        </div>

        {displayedSales.length === 0 ? (
          <p className="py-8 px-4 text-center text-xs text-slate-500">
            {ledgerFilter === 'today'
              ? "Aucune vente enregistrée aujourd'hui pour le moment."
              : 'Aucune vente enregistrée.'}
          </p>
        ) : (
          <>
            <div className="sm:hidden divide-y divide-slate-100">
              {displayedSales.map((s) => (
                <div key={s.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#080E1E] break-words">
                        {s.clientName}
                      </p>
                      <p className="text-xs text-slate-600 break-words mt-0.5">
                        {formatSaleItemsCompact(s.items)}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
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
                        disabled={isRowActionPending}
                        onClick={() =>
                          runRowActionDelayed(`cancel-${s.id}`, () =>
                            onCancelSale(s.id, 'Annulation commerçant avec retour stock'),
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 bg-red-50 hover:bg-red-100 rounded-lg disabled:opacity-65"
                      >
                        {isRowActionPendingKey(`cancel-${s.id}`) ? (
                          <>
                            <ValidationSpinner size="xs" />
                            <span>Vérification…</span>
                          </>
                        ) : (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Annuler</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Tracée</span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full border-collapse text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-300 text-xs text-slate-600 bg-slate-100">
                    <th className="py-2.5 px-4 font-semibold border-r border-slate-200">
                      Référence
                    </th>
                    <th className="py-2.5 px-4 font-semibold border-r border-slate-200">Date</th>
                    <th className="py-2.5 px-4 font-semibold border-r border-slate-200">
                      Articles
                    </th>
                    <th className="py-2.5 px-4 font-semibold border-r border-slate-200">Client</th>
                    <th className="py-2.5 px-4 font-semibold border-r border-slate-200">
                      Paiement
                    </th>
                    <th className="py-2.5 px-4 font-semibold border-r border-slate-200">Statut</th>
                    <th className="py-2.5 px-4 text-right font-semibold border-r border-slate-200">
                      Montant
                    </th>
                    <th className="py-2.5 px-4 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {displayedSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600 border-r border-slate-100">
                        {s.id}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap border-r border-slate-100">
                        {s.createdAt}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 border-r border-slate-100 max-w-[220px] truncate">
                        {formatSaleItemsCompact(s.items)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-[#080E1E] border-r border-slate-100">
                        {s.clientName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 border-r border-slate-100">
                        <span>{s.paymentMethod}</span>
                        {s.paymentMethod === 'Crédit client' && s.status === 'Validée' && (
                          <span
                            className="block font-mono font-semibold"
                            style={{ color: '#B45309' }}
                          >
                            Crédit dû : {formatFCFA(s.creditRemaining ?? s.total)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 border-r border-slate-100">
                        <span
                          className={`text-xs font-semibold ${
                            s.status === 'Validée' ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-[#080E1E] whitespace-nowrap border-r border-slate-100">
                        {formatFCFA(s.total)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {s.status === 'Validée' ? (
                          <button
                            type="button"
                            disabled={isRowActionPending}
                            onClick={() =>
                              runRowActionDelayed(`cancel-${s.id}`, () =>
                                onCancelSale(s.id, 'Annulation commerçant avec retour stock'),
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg disabled:opacity-65"
                          >
                            {isRowActionPendingKey(`cancel-${s.id}`) ? (
                              <>
                                <ValidationSpinner size="xs" />
                                <span>Vérification…</span>
                              </>
                            ) : (
                              <>
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Annuler</span>
                              </>
                            )}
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
          </>
        )}
      </section>
    </div>
  );
};
