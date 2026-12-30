import type { ShopSnapshot } from '../services/shopTools/types.ts';
import { computeBilan, formatFCFA } from './bilan.ts';
import { summarizeClientDebts } from './credits.ts';

export interface AssistantHistoryTurn {
  sender: 'merchant' | 'assistant';
  text: string;
}

export interface ValidatedAssistantRequest {
  query: string;
  snapshot: ShopSnapshot;
  history: AssistantHistoryTurn[];
}

export type ValidateAssistantResult =
  | { ok: true; value: ValidatedAssistantRequest }
  | { ok: false; error: string };

function isRecord(u: unknown): u is Record<string, unknown> {
  return typeof u === 'object' && u !== null && !Array.isArray(u);
}

function safeNonNegInt(u: unknown): number {
  return typeof u === 'number' && Number.isFinite(u) && u >= 0 ? Math.round(u) : 0;
}

const BOUTIQUE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

function redactPiiPhones(text: string): string {
  return text.replace(/(?:\+?\d[\d\s.-]{6,}\d)/g, '[TÉLÉPHONE MASQUÉ]');
}

export function validateAssistantPayload(body: unknown): ValidateAssistantResult {
  if (!isRecord(body)) {
    return { ok: false, error: 'Corps de requête JSON invalide.' };
  }
  const rawQuery = typeof body.query === 'string' ? body.query.trim() : '';
  if (!rawQuery || rawQuery.length > 2000) {
    return { ok: false, error: 'La question doit contenir entre 1 et 2000 caractères.' };
  }

  const snap = body.snapshot;
  if (!isRecord(snap) || !isRecord(snap.boutique)) {
    return { ok: false, error: 'Contexte boutique manquant.' };
  }
  const boutiqueId = typeof snap.boutique.id === 'string' ? snap.boutique.id.trim() : '';
  const boutiqueName = typeof snap.boutique.name === 'string' ? snap.boutique.name.trim() : '';
  if (!boutiqueId || !boutiqueName) {
    return { ok: false, error: 'Identifiant ou nom de boutique manquant.' };
  }
  if (!BOUTIQUE_ID_PATTERN.test(boutiqueId)) {
    return { ok: false, error: 'Identifiant de boutique invalide.' };
  }

  const today =
    typeof snap.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(snap.today)
      ? snap.today
      : '2026-11-28';

  const historyRaw = Array.isArray(body.history) ? body.history : [];
  const history: AssistantHistoryTurn[] = [];
  for (const item of historyRaw.slice(-8)) {
    if (!isRecord(item)) continue;
    const sender = item.sender === 'merchant' ? 'merchant' : item.sender === 'assistant' ? 'assistant' : null;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (sender && text) {
      history.push({ sender, text: text.slice(0, 1500) });
    }
  }

  const normalizedSnap: ShopSnapshot = {
    today,
    boutique: snap.boutique as unknown as ShopSnapshot['boutique'],
    products: Array.isArray(snap.products) ? (snap.products as ShopSnapshot['products']) : [],
    movements: Array.isArray(snap.movements) ? (snap.movements as ShopSnapshot['movements']) : [],
    sales: Array.isArray(snap.sales) ? (snap.sales as ShopSnapshot['sales']) : [],
    orders: Array.isArray(snap.orders) ? (snap.orders as ShopSnapshot['orders']) : [],
    clients: Array.isArray(snap.clients) ? (snap.clients as ShopSnapshot['clients']) : [],
    expenses: Array.isArray(snap.expenses) ? (snap.expenses as ShopSnapshot['expenses']) : [],
    suppliers: Array.isArray(snap.suppliers) ? (snap.suppliers as ShopSnapshot['suppliers']) : [],
    memories: Array.isArray(snap.memories) ? (snap.memories as ShopSnapshot['memories']) : [],
    subscription: isRecord(snap.subscription)
      ? (snap.subscription as unknown as ShopSnapshot['subscription'])
      : {
          planId: 'standard',
          status: 'Actif',
          startDate: today,
          expirationDate: today,
          autoRenew: false,
        },
    plan: isRecord(snap.plan)
      ? (snap.plan as unknown as ShopSnapshot['plan'])
      : {
          id: 'standard',
          name: 'Formule Standard',
          priceFCFA: 2500,
          durationDays: 30,
          tagline: '',
          dashboardAccess: true,
          maxBoutiques: 1,
          maxProducts: 150,
          aiMonthlyQuota: 150,
          aiTier: '',
          features: [],
        },
    payments: Array.isArray(snap.payments) ? (snap.payments as ShopSnapshot['payments']) : [],
    aiUsage: Array.isArray(snap.aiUsage) ? (snap.aiUsage as ShopSnapshot['aiUsage']) : [],
    sessions: Array.isArray(snap.sessions) ? (snap.sessions as ShopSnapshot['sessions']) : [],
    ownerProfile: isRecord(snap.ownerProfile)
      ? (snap.ownerProfile as unknown as ShopSnapshot['ownerProfile'])
      : undefined,
  };

  return {
    ok: true,
    value: {
      query: rawQuery,
      snapshot: normalizedSnap,
      history,
    },
  };
}

export function buildShopAssistantContext(snap: ShopSnapshot): string {
  const bId = snap.boutique.id;
  const products = snap.products.filter((p) => p.boutiqueId === bId);
  const movements = snap.movements.filter((m) => m.boutiqueId === bId);
  const sales = snap.sales.filter((s) => s.boutiqueId === bId);
  const orders = snap.orders.filter((o) => o.boutiqueId === bId);
  const clients = snap.clients.filter((c) => c.boutiqueId === bId);
  const expenses = snap.expenses.filter((e) => e.boutiqueId === bId);
  const suppliers = snap.suppliers.filter((s) => s.boutiqueId === bId);
  const memories = snap.memories.filter((m) => m.boutiqueId === bId && !m.archived);

  const clientAliases = new Map<string, string>();
  let clientCounter = 0;
  const getClientPseudonym = (rawName: string | undefined): string => {
    const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
    const lowered = trimmed.toLowerCase();
    if (!trimmed || lowered === 'client comptoir' || lowered === 'client de passage') {
      return 'Client comptoir';
    }
    const existing = clientAliases.get(lowered);
    if (existing) return existing;
    clientCounter += 1;
    const alias = `Client #${clientCounter}`;
    clientAliases.set(lowered, alias);
    return alias;
  };

  for (const c of clients) {
    getClientPseudonym(c.name);
  }

  const supplierAliases = new Map<string, string>();
  let supplierCounter = 0;
  const getSupplierPseudonym = (rawName: string | undefined): string => {
    const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
    const key = trimmed.toLowerCase() || `fournisseur-${supplierCounter + 1}`;
    const existing = supplierAliases.get(key);
    if (existing) return existing;
    supplierCounter += 1;
    const alias = `Fournisseur #${supplierCounter}`;
    supplierAliases.set(key, alias);
    return alias;
  };

  const dayBilan = computeBilan({ kind: 'day', date: snap.today }, { sales, expenses, products });
  const parts = snap.today.split('-').map(Number);
  const monthBilan = computeBilan(
    { kind: 'month', year: parts[0] || 2026, month: parts[1] || 11 },
    { sales, expenses, products },
  );
  const yearBilan = computeBilan({ kind: 'year', year: parts[0] || 2026 }, { sales, expenses, products });

  const debtSummary = summarizeClientDebts(clients, sales);
  const lowStockProducts = products.filter((p) => safeNonNegInt(p.quantity) <= safeNonNegInt(p.alertThreshold));
  const stockRetailValue = products.reduce(
    (sum, p) => sum + safeNonNegInt(p.sellingPrice) * safeNonNegInt(p.quantity),
    0,
  );
  const stockCostValue = products.reduce(
    (sum, p) => sum + safeNonNegInt(p.costPrice) * safeNonNegInt(p.quantity),
    0,
  );

  const sections: string[] = [
    `=== PROFIL BOUTIQUE (DONNÉES PERSONNELLES PSEUDONYMISÉES) ===`,
    `Boutique : ${snap.boutique.name} (ID ${bId}) · Ville : ${snap.boutique.city || 'Non précisée'} · Catégorie : ${snap.boutique.category}`,
    `Propriétaire : [Identité et téléphone masqués pour confidentialité]`,
    `Horaires : ${snap.boutique.openingHours || 'Non précisés'} · Paiements : ${snap.boutique.acceptedPayments.join(', ')}`,
    `Abonnement : ${snap.plan?.name ?? 'BOUTIKA-Pro'} (${snap.subscription.status}, expire le ${snap.subscription.expirationDate})`,
    `Date du jour : ${snap.today}`,
    ``,
    `=== SYNTHÈSE FINANCIÈRE EXACTE ===`,
    `Aujourd'hui (${dayBilan.label}) : Ventes ${formatFCFA(dayBilan.revenue)} (${dayBilan.salesCount}), Dépenses ${formatFCFA(dayBilan.expenses)}, Bénéfice estimé ${formatFCFA(dayBilan.netProfit)}`,
    `Ce mois (${monthBilan.label}) : Ventes ${formatFCFA(monthBilan.revenue)} (${monthBilan.salesCount}), Marge brute ${formatFCFA(monthBilan.grossMargin)}, Dépenses ${formatFCFA(monthBilan.expenses)}, Bénéfice estimé ${formatFCFA(monthBilan.netProfit)}`,
    `Cette année (${yearBilan.label}) : Ventes ${formatFCFA(yearBilan.revenue)} (${yearBilan.salesCount}), Dépenses ${formatFCFA(yearBilan.expenses)}, Bénéfice estimé ${formatFCFA(yearBilan.netProfit)}`,
    `Crédits / Dettes clients à encaisser : ${formatFCFA(debtSummary.totalDebt)} (${debtSummary.debtors.length} client(s) débiteur(s))`,
    `Valeur totale du stock : ${formatFCFA(stockCostValue)} (achat) / ${formatFCFA(stockRetailValue)} (vente) sur ${products.length} référence(s)`,
    ``,
    `=== CATALOGUE PRODUITS (${products.length}) ===`,
    products.length === 0
      ? 'Aucun produit enregistré.'
      : products
          .slice(0, 60)
          .map(
            (p) =>
              `- ${p.name} [${p.category}] : achat ${formatFCFA(p.costPrice)}, vente détail ${formatFCFA(p.sellingPrice)}${p.wholesalePrice && p.wholesalePrice > 0 ? `, gros ${formatFCFA(p.wholesalePrice)}${p.wholesaleMinQty && p.wholesaleMinQty > 1 ? ` (dès ${p.wholesaleMinQty})` : ''}` : ''}, stock ${safeNonNegInt(p.quantity)} (seuil ${safeNonNegInt(p.alertThreshold)})`,
          )
          .join('\n'),
    ``,
    `=== RUPTURES & STOCK BAS (${lowStockProducts.length}) ===`,
    lowStockProducts.length === 0
      ? 'Aucune rupture ou alerte.'
      : lowStockProducts.map((p) => `- ${p.name} : ${safeNonNegInt(p.quantity)} restant(s)`).join('\n'),
    ``,
    `=== CLIENTS & CRÉDITS PSEUDONYMISÉS (${clients.length}) ===`,
    clients.length === 0
      ? 'Aucun client enregistré.'
      : clients
          .slice(0, 60)
          .map(
            (c) =>
              `- ${getClientPseudonym(c.name)} : ${safeNonNegInt(c.ordersCount)} achat(s), cumul ${formatFCFA(c.totalSpent)}, dette actuelle ${formatFCFA(safeNonNegInt(c.creditBalance))}, dernière visite ${c.lastVisit}`,
          )
          .join('\n'),
    ``,
    `=== VENTES RÉCENTES (${sales.length} au total) ===`,
    sales.length === 0
      ? 'Aucune vente enregistrée.'
      : sales
          .slice(0, 40)
          .map(
            (s) =>
              `- #${s.id} (${s.createdAt}, ${s.status}) · ${getClientPseudonym(s.clientName)} · ${s.paymentMethod} · Total ${formatFCFA(s.total)}${s.paymentMethod === 'Crédit client' ? ` (payé ${formatFCFA(safeNonNegInt(s.paidAmount))}, reste dû ${formatFCFA(safeNonNegInt(s.creditRemaining ?? s.total))})` : ''} · Articles : ${s.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')}`,
          )
          .join('\n'),
    ``,
    `=== COMMANDES (${orders.length}) ===`,
    orders.length === 0
      ? 'Aucune commande.'
      : orders
          .slice(0, 30)
          .map(
            (o) =>
              `- #${o.id} (${o.status}, ${o.createdAt}) · ${getClientPseudonym(o.clientName)} : ${formatFCFA(o.total)} (${o.items.map((i) => `${i.quantity}x ${i.productName}`).join(', ')})`,
          )
          .join('\n'),
    ``,
    `=== DÉPENSES (${expenses.length}) ===`,
    expenses.length === 0
      ? 'Aucune dépense.'
      : expenses
          .slice(0, 30)
          .map((e) => `- ${e.date} · ${redactPiiPhones(e.label)} [${e.category}] : ${formatFCFA(e.amount)}`)
          .join('\n'),
    ``,
    `=== MOUVEMENTS STOCK RÉCENTS (${movements.length}) ===`,
    movements.length === 0
      ? 'Aucun mouvement.'
      : movements
          .slice(0, 25)
          .map((m) => `- ${m.createdAt} · ${m.type} · ${m.productName} (${m.quantityDelta > 0 ? '+' : ''}${m.quantityDelta}) · ${redactPiiPhones(m.reason)}`)
          .join('\n'),
    ``,
    `=== FOURNISSEURS PSEUDONYMISÉS (${suppliers.length}) & MÉMOIRE (${memories.length}) ===`,
    suppliers.length === 0
      ? 'Fournisseurs : aucun.'
      : suppliers
          .slice(0, 15)
          .map((s) => `- ${getSupplierPseudonym(s.name)} · ${s.specialty} · dernier : ${s.lastProductDelivered}`)
          .join('\n'),
    memories.length === 0
      ? 'Mémoire : aucune règle ou note.'
      : memories
          .slice(0, 20)
          .map((m) => `- [${m.category}] ${redactPiiPhones(m.title)} : ${redactPiiPhones(m.content)}`)
          .join('\n'),
  ];

  return sections.join('\n');
}
