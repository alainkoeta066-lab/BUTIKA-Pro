import {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  OwnerProfileRecord,
  PaymentMethodBF,
  StockMovement,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../types/boutika';
import { DateKey, dateKeyOf, isDateKey } from './bilan';

export interface StockStatusSummary {
  outOfStock: BoutikaProduct[];
  lowStockOnly: BoutikaProduct[];
  healthyStock: BoutikaProduct[];
  totalProductsCount: number;
  totalUnits: number;
  totalPurchaseValue: number;
  totalRetailValue: number;
}

export interface ClientMatchedSale {
  saleId: string;
  dateTime: string;
  status: 'Validée' | 'Annulée';
  paymentMethod: PaymentMethodBF;
  total: number;
  items: { productName: string; quantity: number; unitPrice: number; lineTotal: number }[];
}

export interface ClientMatchedOrder {
  orderId: string;
  dateTime: string;
  status: BoutikaOrder['status'];
  paymentMethod: PaymentMethodBF;
  total: number;
  items: { productName: string; quantity: number; unitPrice: number; lineTotal: number }[];
}

export interface ClientActivityEntry {
  displayName: string;
  profile: BoutikaClient | null;
  validatedSales: ClientMatchedSale[];
  cancelledSales: ClientMatchedSale[];
  orders: ClientMatchedOrder[];
  totalSpentValidated: number;
  totalOrdered: number;
  distinctItemsPurchased: { productName: string; totalQuantity: number; totalAmount: number }[];
}

export interface ClientLookupResult {
  searchedTerm: string;
  matches: ClientActivityEntry[];
}

export interface DailyActionSaleEntry {
  id: string;
  time: string;
  clientName: string;
  paymentMethod: PaymentMethodBF;
  status: 'Validée' | 'Annulée';
  total: number;
  itemsSummary: string;
  cancelReason?: string;
}

export interface DailyActionOrderEntry {
  id: string;
  time: string;
  clientName: string;
  status: BoutikaOrder['status'];
  paymentMethod: PaymentMethodBF;
  total: number;
  itemsSummary: string;
}

export interface DailyActionMovementEntry {
  id: string;
  time: string;
  type: StockMovement['type'];
  productName: string;
  quantityDelta: number;
  reason: string;
}

export interface DailyActionExpenseEntry {
  id: string;
  label: string;
  category: string;
  amount: number;
}

export interface DailyActionsReport {
  date: DateKey;
  boutiqueName: string;
  validatedSales: DailyActionSaleEntry[];
  cancelledSales: DailyActionSaleEntry[];
  orders: DailyActionOrderEntry[];
  movements: DailyActionMovementEntry[];
  expenses: DailyActionExpenseEntry[];
  totalRevenue: number;
  totalCancelled: number;
  totalExpenses: number;
  totalActionsCount: number;
}

export interface BoutiqueOverview {
  boutiqueName: string;
  ownerName: string;
  city: string;
  whatsappPhone: string;
  subscriptionStatus: string;
  planName: string;
  expirationDate: string;
  productsCount: number;
  outOfStockCount: number;
  lowStockCount: number;
  stockPurchaseValue: number;
  stockRetailValue: number;
  validatedSalesCount: number;
  validatedRevenue: number;
  cancelledSalesCount: number;
  pendingOrdersCount: number;
  deliveredOrdersCount: number;
  clientsCount: number;
  expensesCount: number;
  expensesTotal: number;
  suppliersCount: number;
  activeMemoriesCount: number;
}

function safeNonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function safeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;
}

export function normalizeLookupText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function analyzeStockStatus(products: BoutikaProduct[]): StockStatusSummary {
  const outOfStock: BoutikaProduct[] = [];
  const lowStockOnly: BoutikaProduct[] = [];
  const healthyStock: BoutikaProduct[] = [];
  let totalUnits = 0;
  let totalPurchaseValue = 0;
  let totalRetailValue = 0;

  for (const prod of products) {
    const qty = safeNonNegativeInt(prod.quantity);
    const threshold = safeNonNegativeInt(prod.alertThreshold);
    const cost = safeNonNegativeInt(prod.costPrice);
    const sell = safeNonNegativeInt(prod.sellingPrice);

    totalUnits += qty;
    totalPurchaseValue += cost * qty;
    totalRetailValue += sell * qty;

    if (qty <= 0) {
      outOfStock.push(prod);
    } else if (qty <= threshold) {
      lowStockOnly.push(prod);
    } else {
      healthyStock.push(prod);
    }
  }

  return {
    outOfStock,
    lowStockOnly,
    healthyStock,
    totalProductsCount: products.length,
    totalUnits,
    totalPurchaseValue,
    totalRetailValue,
  };
}

const QUERY_STOPWORDS = new Set([
  'a',
  'as',
  'at',
  'ai',
  'au',
  'aux',
  'avec',
  'bon',
  'boutique',
  'ce',
  'ces',
  'cet',
  'cette',
  'chez',
  'client',
  'cliente',
  'clients',
  'combien',
  'commande',
  'commandes',
  'comme',
  'comment',
  'dans',
  'de',
  'des',
  'dit',
  'dis',
  'donc',
  'donne',
  'du',
  'elle',
  'en',
  'est',
  'et',
  'fait',
  'faits',
  'il',
  'ils',
  'je',
  'la',
  'le',
  'les',
  'leur',
  'lui',
  'ma',
  'me',
  'mes',
  'moi',
  'mon',
  'ne',
  'nom',
  'nos',
  'notre',
  'ou',
  'par',
  'pas',
  'pour',
  'prix',
  'produit',
  'produits',
  'qu',
  'que',
  'quel',
  'quelle',
  'quels',
  'quelles',
  'qui',
  'quoi',
  'sa',
  'se',
  'ses',
  'si',
  'son',
  'sont',
  'sur',
  'ta',
  'te',
  'tes',
  'toi',
  'ton',
  'tous',
  'tout',
  'toute',
  'toutes',
  'tu',
  'un',
  'une',
  'vendu',
  'vente',
  'ventes',
  'vos',
  'votre',
  'vous',
  'achete',
  'acheter',
  'achetes',
  'achat',
  'achats',
  'atil',
  'atelle',
  'passe',
  'pris',
  'regulier',
  'reguliers',
  'fidele',
  'fideles',
  'meilleur',
  'meilleurs',
  'deja',
  'encore',
  'aujourd',
  'hui',
  'aujourduit',
]);

function nameMatchesTerm(candidateName: string, normTerm: string): boolean {
  const normCandidate = normalizeLookupText(candidateName);
  if (!normCandidate || !normTerm) return false;
  if (normCandidate === normTerm) return true;
  if (normCandidate.includes(normTerm)) return true;

  const candidateWords = normCandidate.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  const termWords = normTerm.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  if (termWords.length === 0) return false;

  return termWords.every((tw) =>
    candidateWords.some((cw) => cw === tw || cw.startsWith(tw)),
  );
}

export function extractClientNameFromQuery(
  rawQuery: string,
  data: {
    clients: BoutikaClient[];
    sales: BoutikaSale[];
    orders: BoutikaOrder[];
  },
): string | null {
  const normQuery = normalizeLookupText(rawQuery);
  if (!normQuery) return null;

  // 1. D'abord vérifier si un nom ou prénom connu apparaît directement dans la question
  const knownNames = new Set<string>();
  for (const c of data.clients) {
    if (c.name.trim()) knownNames.add(c.name.trim());
  }
  for (const s of data.sales) {
    if (s.clientName.trim()) knownNames.add(s.clientName.trim());
  }
  for (const o of data.orders) {
    if (o.clientName.trim()) knownNames.add(o.clientName.trim());
  }

  for (const fullName of knownNames) {
    const normFull = normalizeLookupText(fullName);
    if (normFull.length >= 3 && normQuery.includes(normFull)) {
      return fullName;
    }
  }

  const queryTokens = normQuery.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  for (const fullName of knownNames) {
    const parts = normalizeLookupText(fullName)
      .split(/[^a-z0-9]+/)
      .filter((p) => p.length >= 3 && !QUERY_STOPWORDS.has(p));
    for (const part of parts) {
      if (queryTokens.includes(part)) {
        return part;
      }
    }
  }

  // 2. Sinon extraire le nom explicitement mentionné après "client ...", "cliente ...", "pour ...", "de ..."
  const patterns = [
    /\bclients?\s+([a-z0-9'-]+(?:\s+[a-z0-9'-]+){0,2})/i,
    /\b(?:qu['’]?a|qu['’]?at?il|qu['’]?at?elle)\s+(?:achete|commande|pris)\s+([a-z0-9'-]+(?:\s+[a-z0-9'-]+){0,1})/i,
    /\bachats?\s+(?:de|du|d['’]|pour)\s+([a-z0-9'-]+(?:\s+[a-z0-9'-]+){0,1})/i,
    /\bcommandes?\s+(?:de|du|d['’]|pour)\s+([a-z0-9'-]+(?:\s+[a-z0-9'-]+){0,1})/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(normQuery);
    if (!match || !match[1]) continue;
    const candidateWords = match[1]
      .split(/\s+/)
      .map((w) => w.replace(/[^a-z0-9'-]/g, ''))
      .filter((w) => w.length >= 2 && !QUERY_STOPWORDS.has(w));
    if (candidateWords.length > 0) {
      return candidateWords.join(' ');
    }
  }

  return null;
}

export function lookupClientActivity(
  searchedName: string,
  data: {
    clients: BoutikaClient[];
    sales: BoutikaSale[];
    orders: BoutikaOrder[];
  },
): ClientLookupResult {
  const normTerm = normalizeLookupText(searchedName);
  if (!normTerm) {
    return { searchedTerm: searchedName, matches: [] };
  }

  const buckets = new Map<
    string,
    {
      displayName: string;
      profile: BoutikaClient | null;
      validatedSales: ClientMatchedSale[];
      cancelledSales: ClientMatchedSale[];
      orders: ClientMatchedOrder[];
    }
  >();

  const ensureBucket = (rawName: string) => {
    const key = normalizeLookupText(rawName);
    const existing = buckets.get(key);
    if (existing) return existing;
    const created = {
      displayName: rawName.trim(),
      profile: null,
      validatedSales: [],
      cancelledSales: [],
      orders: [],
    };
    buckets.set(key, created);
    return created;
  };

  for (const client of data.clients) {
    if (!nameMatchesTerm(client.name, normTerm)) continue;
    const bucket = ensureBucket(client.name);
    bucket.profile = client;
  }

  for (const sale of data.sales) {
    if (!nameMatchesTerm(sale.clientName, normTerm)) continue;
    const bucket = ensureBucket(sale.clientName);
    const entry: ClientMatchedSale = {
      saleId: sale.id,
      dateTime: sale.createdAt,
      status: sale.status,
      paymentMethod: sale.paymentMethod,
      total: safeNonNegativeInt(sale.total),
      items: sale.items.map((item) => ({
        productName: item.productName,
        quantity: safeNonNegativeInt(item.quantity),
        unitPrice: safeNonNegativeInt(item.unitPrice),
        lineTotal: safeNonNegativeInt(item.lineTotal),
      })),
    };
    if (sale.status === 'Validée') {
      bucket.validatedSales.push(entry);
    } else {
      bucket.cancelledSales.push(entry);
    }
  }

  for (const order of data.orders) {
    if (!nameMatchesTerm(order.clientName, normTerm)) continue;
    const bucket = ensureBucket(order.clientName);
    bucket.orders.push({
      orderId: order.id,
      dateTime: order.createdAt,
      status: order.status,
      paymentMethod: order.paymentMethod,
      total: safeNonNegativeInt(order.total),
      items: order.items.map((item) => ({
        productName: item.productName,
        quantity: safeNonNegativeInt(item.quantity),
        unitPrice: safeNonNegativeInt(item.unitPrice),
        lineTotal: safeNonNegativeInt(item.lineTotal),
      })),
    });
  }

  const matches: ClientActivityEntry[] = Array.from(buckets.values()).map((bucket) => {
    const itemTotals = new Map<string, { productName: string; totalQuantity: number; totalAmount: number }>();
    let totalSpentValidated = 0;

    for (const sale of bucket.validatedSales) {
      totalSpentValidated += sale.total;
      for (const item of sale.items) {
        const key = normalizeLookupText(item.productName);
        const cur = itemTotals.get(key) ?? {
          productName: item.productName,
          totalQuantity: 0,
          totalAmount: 0,
        };
        cur.totalQuantity += item.quantity;
        cur.totalAmount += item.lineTotal;
        itemTotals.set(key, cur);
      }
    }

    let totalOrdered = 0;
    for (const order of bucket.orders) {
      if (order.status !== 'Annulée') {
        totalOrdered += order.total;
      }
    }

    return {
      displayName: bucket.displayName,
      profile: bucket.profile,
      validatedSales: bucket.validatedSales,
      cancelledSales: bucket.cancelledSales,
      orders: bucket.orders,
      totalSpentValidated,
      totalOrdered,
      distinctItemsPurchased: Array.from(itemTotals.values()).sort(
        (a, b) => b.totalQuantity - a.totalQuantity,
      ),
    };
  });

  return {
    searchedTerm: searchedName,
    matches,
  };
}

function summarizeItems(items: { productName: string; quantity: number }[]): string {
  if (items.length === 0) return 'Aucun article';
  return items.map((i) => `${safeNonNegativeInt(i.quantity)}x ${i.productName}`).join(', ');
}

function extractTimePart(createdAt: string): string {
  if (typeof createdAt !== 'string' || createdAt.length < 16) return '--:--';
  return createdAt.slice(11, 16);
}

export function collectDailyActions(
  date: DateKey,
  data: {
    boutiqueName: string;
    sales: BoutikaSale[];
    orders: BoutikaOrder[];
    movements: StockMovement[];
    expenses: BoutikaExpense[];
  },
): DailyActionsReport {
  const safeDate = isDateKey(date) ? date : '2026-01-01';
  const validatedSales: DailyActionSaleEntry[] = [];
  const cancelledSales: DailyActionSaleEntry[] = [];
  const orders: DailyActionOrderEntry[] = [];
  const movements: DailyActionMovementEntry[] = [];
  const expenses: DailyActionExpenseEntry[] = [];

  let totalRevenue = 0;
  let totalCancelled = 0;
  let totalExpenses = 0;

  for (const sale of data.sales) {
    if (dateKeyOf(sale.createdAt) !== safeDate) continue;
    const total = safeNonNegativeInt(sale.total);
    const entry: DailyActionSaleEntry = {
      id: sale.id,
      time: extractTimePart(sale.createdAt),
      clientName: sale.clientName || 'Client comptoir',
      paymentMethod: sale.paymentMethod,
      status: sale.status,
      total,
      itemsSummary: summarizeItems(sale.items),
      cancelReason: sale.cancelReason,
    };
    if (sale.status === 'Validée') {
      validatedSales.push(entry);
      totalRevenue += total;
    } else {
      cancelledSales.push(entry);
      totalCancelled += total;
    }
  }

  for (const order of data.orders) {
    if (dateKeyOf(order.createdAt) !== safeDate) continue;
    orders.push({
      id: order.id,
      time: extractTimePart(order.createdAt),
      clientName: order.clientName || 'Client commande',
      status: order.status,
      paymentMethod: order.paymentMethod,
      total: safeNonNegativeInt(order.total),
      itemsSummary: summarizeItems(order.items),
    });
  }

  for (const mvt of data.movements) {
    if (dateKeyOf(mvt.createdAt) !== safeDate) continue;
    movements.push({
      id: mvt.id,
      time: extractTimePart(mvt.createdAt),
      type: mvt.type,
      productName: mvt.productName,
      quantityDelta: safeInt(mvt.quantityDelta),
      reason: mvt.reason,
    });
  }

  for (const exp of data.expenses) {
    if (dateKeyOf(exp.date) !== safeDate) continue;
    const amount = safeNonNegativeInt(exp.amount);
    totalExpenses += amount;
    expenses.push({
      id: exp.id,
      label: exp.label,
      category: exp.category,
      amount,
    });
  }

  const totalActionsCount =
    validatedSales.length +
    cancelledSales.length +
    orders.length +
    movements.length +
    expenses.length;

  return {
    date: safeDate,
    boutiqueName: data.boutiqueName,
    validatedSales,
    cancelledSales,
    orders,
    movements,
    expenses,
    totalRevenue,
    totalCancelled,
    totalExpenses,
    totalActionsCount,
  };
}

export function buildBoutiqueOverview(params: {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  suppliers: BoutiqueSupplier[];
  memories: BoutiqueMemoryEntry[];
  subscription?: SubscriptionRecord;
  currentPlan?: SubscriptionPlan;
  ownerProfile?: OwnerProfileRecord;
}): BoutiqueOverview {
  const stock = analyzeStockStatus(params.products);
  const validatedSales = params.sales.filter((s) => s.status === 'Validée');
  const cancelledSales = params.sales.filter((s) => s.status === 'Annulée');
  const validatedRevenue = validatedSales.reduce((acc, s) => acc + safeNonNegativeInt(s.total), 0);
  const expensesTotal = params.expenses.reduce((acc, e) => acc + safeNonNegativeInt(e.amount), 0);
  const pendingOrdersCount = params.orders.filter(
    (o) => o.status === 'En attente' || o.status === 'En préparation',
  ).length;
  const deliveredOrdersCount = params.orders.filter((o) => o.status === 'Livrée').length;
  const activeMemoriesCount = params.memories.filter((m) => !m.archived).length;

  return {
    boutiqueName: params.boutique.name,
    ownerName: params.ownerProfile?.fullName.trim() || params.boutique.ownerName,
    city: params.boutique.city,
    whatsappPhone: params.ownerProfile?.whatsappPhone.trim() || params.boutique.phone,
    subscriptionStatus: params.subscription?.status ?? 'Non renseigné',
    planName: params.currentPlan?.name ?? (params.subscription?.planId || 'Non renseigné'),
    expirationDate: params.subscription?.expirationDate ?? 'Non renseigné',
    productsCount: stock.totalProductsCount,
    outOfStockCount: stock.outOfStock.length,
    lowStockCount: stock.lowStockOnly.length,
    stockPurchaseValue: stock.totalPurchaseValue,
    stockRetailValue: stock.totalRetailValue,
    validatedSalesCount: validatedSales.length,
    validatedRevenue,
    cancelledSalesCount: cancelledSales.length,
    pendingOrdersCount,
    deliveredOrdersCount,
    clientsCount: params.clients.length,
    expensesCount: params.expenses.length,
    expensesTotal,
    suppliersCount: params.suppliers.length,
    activeMemoriesCount,
  };
}
