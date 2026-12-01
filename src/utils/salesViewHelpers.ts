import type {
  BoutikaClient,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  PaymentMethodBF,
  SaleLineItem,
} from '../types/boutika';
import type { DateKey } from './bilan';
import { calculateCreditSaleAmounts } from './credits';
import { calculateLineTotal, resolveUnitPrice, type PriceTierMode } from './pricing';

export interface CashbookSummary {
  count: number;
  cancelledCount: number;
  totalAmount: number;
  collectedAmount: number;
  creditAmount: number;
  cashAmount: number;
  mobileMoneyAmount: number;
}

export interface SaleSubmissionPayload {
  items: SaleLineItem[];
  discount: number;
  paymentMethod: PaymentMethodBF;
  clientName: string;
  advancePaid: number;
}

export type PrepareSaleDraftResult =
  | {
      ok: true;
      payload: SaleSubmissionPayload;
      subtotal: number;
      total: number;
      creditBreakdown: { paidAmount: number; creditRemaining: number };
    }
  | {
      ok: false;
      error: string;
    };

function toSafeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : 0;
}

export function rankQuickRushProducts(
  products: BoutikaProduct[],
  sales: BoutikaSale[],
  limit = 6,
): BoutikaProduct[] {
  if (limit <= 0) return [];
  const soldQtyByProduct = new Map<string, number>();

  for (const sale of sales) {
    if (sale.status !== 'Validée') continue;
    for (const item of sale.items) {
      const prev = soldQtyByProduct.get(item.productId) ?? 0;
      const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
      soldQtyByProduct.set(item.productId, prev + qty);
    }
  }

  return products
    .filter((p) => p.quantity > 0)
    .slice()
    .sort((a, b) => {
      const soldDiff = (soldQtyByProduct.get(b.id) ?? 0) - (soldQtyByProduct.get(a.id) ?? 0);
      if (soldDiff !== 0) return soldDiff;
      return a.name.localeCompare(b.name, 'fr');
    })
    .slice(0, limit);
}

export function computeCashbookSummary(
  sales: BoutikaSale[],
  dateFilter: DateKey | 'all',
): CashbookSummary {
  let count = 0;
  let cancelledCount = 0;
  let totalAmount = 0;
  let collectedAmount = 0;
  let creditAmount = 0;
  let cashAmount = 0;
  let mobileMoneyAmount = 0;

  for (const sale of sales) {
    if (dateFilter !== 'all' && !sale.createdAt.startsWith(dateFilter)) {
      continue;
    }

    if (sale.status === 'Annulée') {
      cancelledCount += 1;
      continue;
    }

    if (sale.status !== 'Validée') continue;

    count += 1;
    const total = toSafeInt(sale.total);
    totalAmount += total;

    let paid = total;
    let credit = 0;

    if (sale.paymentMethod === 'Crédit client') {
      if (typeof sale.paidAmount === 'number' && Number.isFinite(sale.paidAmount)) {
        paid = Math.min(total, toSafeInt(sale.paidAmount));
      } else if (
        typeof sale.creditRemaining === 'number' &&
        Number.isFinite(sale.creditRemaining)
      ) {
        credit = Math.min(total, toSafeInt(sale.creditRemaining));
        paid = Math.max(0, total - credit);
      } else {
        paid = 0;
      }

      credit =
        typeof sale.creditRemaining === 'number' && Number.isFinite(sale.creditRemaining)
          ? toSafeInt(sale.creditRemaining)
          : Math.max(0, total - paid);
    } else if (typeof sale.paidAmount === 'number' && Number.isFinite(sale.paidAmount)) {
      paid = Math.min(total, toSafeInt(sale.paidAmount));
    }

    collectedAmount += paid;
    creditAmount += credit;

    if (sale.paymentMethod === 'Espèces') {
      cashAmount += paid;
    } else if (
      sale.paymentMethod === 'Orange Money' ||
      sale.paymentMethod === 'Moov Money' ||
      sale.paymentMethod === 'Agrégateur UEMOA'
    ) {
      mobileMoneyAmount += paid;
    }
  }

  return {
    count,
    cancelledCount,
    totalAmount,
    collectedAmount,
    creditAmount,
    cashAmount,
    mobileMoneyAmount,
  };
}

export function formatSaleItemsCompact(items: SaleLineItem[], maxItems = 2): string {
  if (!Array.isArray(items) || items.length === 0) return 'Aucun article';
  const safeMax = Math.max(1, Math.floor(maxItems));
  const shown = items.slice(0, safeMax).map((i) => `${i.quantity}× ${i.productName}`);
  const remaining = items.length - safeMax;
  if (remaining > 0) {
    return `${shown.join(', ')} (+${remaining})`;
  }
  return shown.join(', ');
}

export function buildCartLineItems(params: {
  products: BoutikaProduct[];
  cart: Record<string, number>;
  globalTierMode: PriceTierMode;
  lineTierOverride?: Record<string, 'detail' | 'gros'>;
}): SaleLineItem[] {
  const { products, cart, globalTierMode, lineTierOverride = {} } = params;
  const lines: SaleLineItem[] = [];

  for (const [productId, rawQty] of Object.entries(cart)) {
    const prod = products.find((p) => p.id === productId);
    if (!prod) continue;
    const quantity = Math.max(0, Math.min(prod.quantity, Math.floor(Number(rawQty) || 0)));
    if (quantity <= 0) continue;

    const mode: PriceTierMode = lineTierOverride[productId] ?? globalTierMode;
    const { unitPrice, priceTier } = resolveUnitPrice(prod, quantity, mode);

    lines.push({
      productId: prod.id,
      productName: prod.name,
      quantity,
      unitPrice,
      unitCost: prod.costPrice,
      priceTier,
      lineTotal: calculateLineTotal(unitPrice, quantity),
    });
  }

  return lines;
}

export function prepareSaleDraftSubmission(params: {
  items: SaleLineItem[];
  discountInput: string | number;
  advanceInput: string | number;
  paymentMethod: PaymentMethodBF;
  clientName: string;
  dailySalesBlocked?: boolean;
}): PrepareSaleDraftResult {
  const { items, discountInput, advanceInput, paymentMethod, clientName, dailySalesBlocked } =
    params;

  if (dailySalesBlocked) {
    return {
      ok: false,
      error: 'Limite quotidienne atteinte pour la version gratuite.',
    };
  }

  if (items.length === 0) {
    return {
      ok: false,
      error: 'Ajoutez au moins un article au ticket avant de valider.',
    };
  }

  const trimmedClient = clientName.trim();
  if (
    paymentMethod === 'Crédit client' &&
    (!trimmedClient || trimmedClient.toLowerCase() === 'client comptoir')
  ) {
    return {
      ok: false,
      error: 'Indiquez le nom réel du client pour enregistrer une vente à crédit.',
    };
  }

  const subtotal = items.reduce((acc, item) => acc + item.lineTotal, 0);
  const rawDiscount = Number(discountInput);
  const numericDiscount = Number.isFinite(rawDiscount)
    ? Math.max(0, Math.min(subtotal, Math.round(rawDiscount)))
    : 0;
  const total = Math.max(0, subtotal - numericDiscount);

  const rawAdvance = Number(advanceInput);
  const numericAdvance = Number.isFinite(rawAdvance)
    ? Math.max(0, Math.min(total, Math.round(rawAdvance)))
    : 0;

  const creditBreakdown = calculateCreditSaleAmounts(total, paymentMethod, numericAdvance);

  return {
    ok: true,
    subtotal,
    total,
    creditBreakdown,
    payload: {
      items,
      discount: numericDiscount,
      paymentMethod,
      clientName: trimmedClient || 'Client comptoir',
      advancePaid: paymentMethod === 'Crédit client' ? creditBreakdown.paidAmount : total,
    },
  };
}

export function suggestClientMatches(
  clients: BoutikaClient[],
  query: string,
  limit = 5,
): BoutikaClient[] {
  if (limit <= 0 || clients.length === 0) return [];
  const q = query.trim().toLowerCase();

  const sorted = clients.slice().sort((a, b) => {
    const debtA = (a.creditBalance ?? 0) > 0 ? 1 : 0;
    const debtB = (b.creditBalance ?? 0) > 0 ? 1 : 0;
    if (debtA !== debtB) return debtB - debtA;
    if (b.ordersCount !== a.ordersCount) return b.ordersCount - a.ordersCount;
    return a.name.localeCompare(b.name, 'fr');
  });

  if (!q) return sorted.slice(0, limit);

  return sorted
    .filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q),
    )
    .slice(0, limit);
}

export interface NotebookDraftRow {
  id: string;
  name: string;
  quantity: string;
  unitPrice: string;
}

export interface NotebookPresetItem {
  name: string;
  unitPrice: number;
}

export function buildNotebookLineItems(rows: NotebookDraftRow[]): SaleLineItem[] {
  const lines: SaleLineItem[] = [];
  for (const row of rows) {
    const cleanName = row.name.trim();
    const qty = Math.max(0, Math.floor(Number(row.quantity) || 0));
    const unitPrice = Math.max(0, Math.round(Number(row.unitPrice) || 0));
    if (!cleanName || qty <= 0 || unitPrice <= 0) continue;
    lines.push({
      productId: `LIBRE-${row.id}`,
      productName: cleanName.slice(0, 120),
      quantity: qty,
      unitPrice,
      priceTier: 'detail',
      lineTotal: calculateLineTotal(unitPrice, qty),
    });
  }
  return lines;
}

export function extractRecentNotebookPresets(
  rows: NotebookDraftRow[],
  existingPresets: NotebookPresetItem[],
  limit = 6,
): NotebookPresetItem[] {
  if (limit <= 0) return [];
  const next: NotebookPresetItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (name: string, unitPrice: number) => {
    const clean = name.trim();
    const key = clean.toLowerCase();
    if (!clean || unitPrice <= 0 || seen.has(key)) return;
    seen.add(key);
    next.push({ name: clean.slice(0, 80), unitPrice: Math.round(unitPrice) });
  };

  for (const row of rows) {
    const unitPrice = Math.round(Number(row.unitPrice) || 0);
    const qty = Math.floor(Number(row.quantity) || 0);
    if (row.name.trim() && qty > 0 && unitPrice > 0) {
      pushUnique(row.name, unitPrice);
    }
  }

  for (const preset of existingPresets) {
    pushUnique(preset.name, preset.unitPrice);
  }

  return next.slice(0, limit);
}

export function mergeOrderIntoSaleDraft(params: {
  order: BoutikaOrder;
  products: BoutikaProduct[];
  currentCart: Record<string, number>;
  currentNotebookRows: NotebookDraftRow[];
  idFactory?: () => string;
}): {
  nextCart: Record<string, number>;
  nextNotebookRows: NotebookDraftRow[];
  clientName: string;
  paymentMethod: PaymentMethodBF;
  matchedCatalogCount: number;
  notebookFallbackCount: number;
} {
  const {
    order,
    products,
    currentCart,
    currentNotebookRows,
    idFactory = () => `NB-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
  } = params;

  const nextCart: Record<string, number> = { ...currentCart };
  const nonEmptyExisting = currentNotebookRows.filter(
    (r) => r.name.trim() || Number(r.unitPrice) > 0,
  );
  const appendedNotebook: NotebookDraftRow[] = [];
  let matchedCatalogCount = 0;
  let notebookFallbackCount = 0;

  for (const item of order.items) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const catalogProd =
      products.find((p) => p.id === item.productId) ??
      products.find(
        (p) => p.name.trim().toLowerCase() === item.productName.trim().toLowerCase(),
      );

    if (catalogProd && catalogProd.quantity > 0) {
      const current = nextCart[catalogProd.id] || 0;
      nextCart[catalogProd.id] = Math.min(catalogProd.quantity, current + qty);
      matchedCatalogCount += 1;
    } else {
      appendedNotebook.push({
        id: idFactory(),
        name: item.productName,
        quantity: String(qty),
        unitPrice: String(Math.max(0, Math.round(item.unitPrice || 0))),
      });
      notebookFallbackCount += 1;
    }
  }

  const nextNotebookRows = [...nonEmptyExisting, ...appendedNotebook];

  return {
    nextCart,
    nextNotebookRows,
    clientName: order.clientName,
    paymentMethod: order.paymentMethod,
    matchedCatalogCount,
    notebookFallbackCount,
  };
}

