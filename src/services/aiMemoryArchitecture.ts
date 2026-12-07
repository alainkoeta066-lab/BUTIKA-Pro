import { formatFCFA } from '../data/boutikaSeed';
import {
  AiMessage,
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  OwnerProfileRecord,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../types/boutika';
import { assertNever, computeBilan, DateKey, formatFCFA as formatBilanFCFA } from '../utils/bilan';
import { parseBilanRequest } from '../utils/bilanRequest';
import { todayKey } from '../utils/digestSchedule';
import { collectDailyActions } from '../utils/boutiqueKnowledge';
import { INITIAL_PLANS } from '../data/boutikaSeed';
import { answerQuestion } from './shopTools/registry';
import type { ShopSnapshot } from './shopTools/types';

/**
 * Fondation technique Phase 1 — Architecture hybride Base de données + Mémoire + IA
 * strictement spécialisée dans le domaine du commerce et de la gestion de boutique.
 * En Phase 5, la fonction `retrieveScopedMemoryContext` sera exécutée côté serveur
 * après vérification du jeton d'authentification, de l'abonnement actif et du droit
 * d'accès sur `boutiqueId` (isolation multi-tenant stricte, aucune clé IA côté frontend).
 */
export interface ScopedMemoryContext {
  boutiqueId: string;
  activePreferencesCount: number;
  activeConversationalCount: number;
  activeDocumentaryCount: number;
  retrievedMemoryTitles: string[];
}

export function retrieveScopedMemoryContext(
  boutiqueId: string,
  memories: BoutiqueMemoryEntry[],
): ScopedMemoryContext {
  const scoped = memories.filter((m) => m.boutiqueId === boutiqueId && !m.archived);
  return {
    boutiqueId,
    activePreferencesCount: scoped.filter((m) => m.category === 'preferences').length,
    activeConversationalCount: scoped.filter((m) => m.category === 'conversational').length,
    activeDocumentaryCount: scoped.filter((m) => m.category === 'documentary').length,
    retrievedMemoryTitles: scoped.map((m) => m.title),
  };
}

const FRENCH_NUMBER_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
};

function parseQtyFromText(text: string): number {
  const numMatch = text.match(/\b(\d+)\b/);
  if (numMatch) return Math.max(1, parseInt(numMatch[1], 10));
  const lower = text.toLowerCase();
  for (const [word, val] of Object.entries(FRENCH_NUMBER_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(lower)) return val;
  }
  return 1;
}

function parsePriceFromText(text: string): number | null {
  const match = text.match(/(\d[\d\s.]{1,10})\s*(?:f|fcfa|f\s*cfa|francs?)\b/i);
  if (!match) return null;
  const cleaned = match[1].replace(/[\s.]+/g, '');
  const parsed = parseInt(cleaned, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function matchProductByQuery(
  q: string,
  products: BoutikaProduct[],
): BoutikaProduct | undefined {
  let bestProduct: BoutikaProduct | undefined;
  let bestScore = 0;

  for (const product of products) {
    const words = normalizeText(`${product.name} ${product.category}`)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3);
    let score = 0;
    for (const word of words) {
      if (q.includes(word)) {
        score += word.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestProduct = product;
    }
  }

  return bestScore > 0 ? bestProduct : undefined;
}


export interface AssistantBuildParams {
  rawQuery: string;
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  movements: StockMovement[];
  suppliers: BoutiqueSupplier[];
  memories: BoutiqueMemoryEntry[];
  subscription?: SubscriptionRecord;
  currentPlan?: SubscriptionPlan;
  payments?: SubscriptionPayment[];
  aiUsage?: AiUsageLogEntry[];
  sessions?: SessionRecord[];
  ownerProfile?: OwnerProfileRecord;
  todayOverride?: DateKey;
}

export function generateContextualAssistantReply(params: AssistantBuildParams): AiMessage {
  try {
    return generateContextualAssistantReplyInternal(params);
  } catch {
    return {
      id: `ai-err-${Date.now()}`,
      sender: 'assistant',
      timestamp: '',
      executionMode: 'structured_function',
      sources: ['Assistant BOUTIKA-GESTION'],
      text: 'Désolé, une erreur inattendue s’est produite lors de l’analyse de votre demande. Vérifiez votre message et réessayez.',
    };
  }
}

function generateContextualAssistantReplyInternal(params: AssistantBuildParams): AiMessage {
  const {
    rawQuery,
    boutique,
    products,
    sales,
    orders,
    clients,
    expenses,
    movements,
    suppliers,
    memories,
    subscription,
    currentPlan,
    payments,
    aiUsage,
    sessions,
    ownerProfile,
    todayOverride,
  } = params;

  const q = normalizeText(rawQuery);
  const now = new Date();
  const nowTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(
    now,
  );
  const activeToday = todayOverride ?? todayKey(now);
  const freshnessStamp = `${activeToday} à ${nowTime}`;

  // Isolation stricte par boutiqueId avant toute lecture
  const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
  const scopedSalesAll = sales.filter((s) => s.boutiqueId === boutique.id);
  const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
  const scopedClients = clients.filter((c) => c.boutiqueId === boutique.id);
  const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
  const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
  const scopedSuppliers = suppliers.filter((s) => s.boutiqueId === boutique.id);
  const scopedMemories = memories.filter((m) => m.boutiqueId === boutique.id && !m.archived);
  const scopedUsage = (aiUsage ?? []).filter((u) => u.boutiqueId === boutique.id);

  // 0a. Génération PDF des actions du jour + partage WhatsApp (0 crédit IA)
  const asksDailyPdf =
    q.includes('pdf') ||
    ((q.includes('action') || q.includes('activite')) &&
      (q.includes('aujourd') || q.includes('aujourduit') || q.includes('jour')));
  if (asksDailyPdf) {
    const dailyReport = collectDailyActions(activeToday, {
      boutiqueName: boutique.name,
      sales: scopedSalesAll,
      orders: scopedOrders,
      movements: scopedMovements,
      expenses: scopedExpenses,
    });
    const targetWhatsApp = ownerProfile?.whatsappPhone.trim() || boutique.phone;

    const summaryLines = [
      `• Ventes validées : ${dailyReport.validatedSales.length} (${formatBilanFCFA(dailyReport.totalRevenue)})`,
      `• Ventes annulées : ${dailyReport.cancelledSales.length} (${formatBilanFCFA(dailyReport.totalCancelled)})`,
      `• Commandes créées : ${dailyReport.orders.length}`,
      `• Mouvements de stock : ${dailyReport.movements.length}`,
      `• Dépenses enregistrées : ${dailyReport.expenses.length} (${formatBilanFCFA(dailyReport.totalExpenses)})`,
    ];

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [
        `Ventes (${dailyReport.validatedSales.length + dailyReport.cancelledSales.length})`,
        `Commandes (${dailyReport.orders.length})`,
        `Stock (${dailyReport.movements.length})`,
        `Dépenses (${dailyReport.expenses.length})`,
      ],
      dailyActionsReport: dailyReport,
      text: `Rapport des actions d’aujourd’hui (${activeToday}) prêt en PDF pour ${boutique.name} :\n${summaryLines.join('\n')}\n\nNuméro WhatsApp cible : ${targetWhatsApp || 'non configuré (Paramètres > Espace propriétaire)'}.\nUtilisez les boutons ci-dessous pour télécharger le PDF ou l’envoyer sur WhatsApp. Données à jour le ${freshnessStamp}.`,
    };
  }

  // 0b. Intention Bilan (0 crédit IA, calculs exacts via computeBilan)
  if (/\bbilan\b/.test(q)) {
    const parsedPeriod = parseBilanRequest(rawQuery, activeToday);
    if (!parsedPeriod) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Ventes', 'Dépenses', 'Produits'],
        text: `Pour quelle période souhaitez-vous consulter le bilan de ${boutique.name} ?`,
        bilanChoices: ['day', 'month', 'year'],
      };
    }
    const report = computeBilan(parsedPeriod, {
      sales: scopedSalesAll,
      expenses: scopedExpenses,
      products: scopedProducts,
    });
    const partialNote =
      report.unknownCostLines > 0
        ? ` (bénéfice partiel : ${report.unknownCostLines} ligne(s) sans prix d'achat)`
        : '';
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: ['Ventes', 'Dépenses', 'Produits'],
      bilanReport: report,
      text: `Bilan (${report.label}) pour ${boutique.name} :\n• Ventes : ${formatBilanFCFA(report.revenue)} (${report.salesCount} vente(s))\n• Marge brute : ${formatBilanFCFA(report.grossMargin)}${partialNote}\n• Dépenses : ${formatBilanFCFA(report.expenses)}\n• Bénéfice estimé : ${report.netProfit >= 0 ? '+' : ''}${formatBilanFCFA(report.netProfit)}\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 1. Apprentissage d'une règle / préférence durable (toujours avec confirmation explicite)
  if (
    q.includes('a partir de maintenant') ||
    q.includes('desormais') ||
    q.includes('souviens-toi') ||
    q.includes('souviens toi') ||
    q.includes('retiens que') ||
    (q.includes('regle') &&
      (q.includes('enregistr') ||
        q.includes('ajoute') ||
        q.includes('fixe') ||
        parsePriceFromText(rawQuery) !== null)) ||
    (q.includes('livraison') &&
      parsePriceFromText(rawQuery) !== null &&
      !q.includes('depense') &&
      !q.includes('frais') &&
      !q.includes('rappelle') &&
      !q.includes('combien') &&
      !q.includes('message'))
  ) {
    const cleanRule = rawQuery.trim();
    const isDelivery = q.includes('livraison') || q.includes('centre-ville') || q.includes('quartier');
    const isDiscount = q.includes('remise') || q.includes('reduction');
    const ruleTitle = isDelivery
      ? 'Tarif ou condition de livraison'
      : isDiscount
        ? 'Règle de remise commerciale'
        : 'Règle permanente de gestion';

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'ai_synthesis',
      sources: ['Détection d’instruction commerciale (Mémoire des préférences)'],
      text: `J’ai identifié une nouvelle règle commerciale permanente pour ${boutique.name} :\n« ${cleanRule} »\n\nSouhaitez-vous que je l’enregistre dans les préférences de votre boutique ?`,
      actionStatus: 'pending',
      pendingAction: {
        type: 'save_memory',
        summary: `Enregistrer dans Préférences : « ${ruleTitle} »`,
        productName: ruleTitle,
        quantity: 1,
        unitPrice: parsePriceFromText(rawQuery) ?? 0,
        memoryEntry: {
          category: 'preferences',
          title: ruleTitle,
          content: cleanRule,
        },
      },
    };
  }

  // 2. Modifier un prix (action commerciale avec vérification de marge + confirmation)
  if (
    (q.includes('prix') || q.includes('tarif')) &&
    (q.includes('modifie') || q.includes('change') || q.includes('passe') || q.includes('mets')) &&
    parsePriceFromText(rawQuery) !== null
  ) {
    const matchedProduct = matchProductByQuery(q, scopedProducts);
    const newPrice = parsePriceFromText(rawQuery);
    if (!matchedProduct || newPrice === null) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Base produits'],
        text: 'Précisez le nom exact du produit de votre catalogue et le nouveau prix en F CFA pour préparer la modification.',
      };
    }

    const projectedMargin = newPrice - matchedProduct.costPrice;
    const marginWarning =
      projectedMargin <= 0
        ? `\nAttention : à ${formatFCFA(newPrice)}, ce prix est inférieur ou égal à votre prix d’achat (${formatFCFA(matchedProduct.costPrice)}).`
        : `\nMarge unitaire après modification : +${formatFCFA(projectedMargin)} (${Math.round((projectedMargin / newPrice) * 100)} %).`;

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base produits · ${matchedProduct.name}`],
      text: `Fait enregistré : « ${matchedProduct.name} » est actuellement vendu à ${formatFCFA(matchedProduct.sellingPrice)} (coût d’achat : ${formatFCFA(matchedProduct.costPrice)}).${marginWarning}\nConfirmez-vous le passage du prix de vente à ${formatFCFA(newPrice)} ?`,
      actionStatus: 'pending',
      pendingAction: {
        type: 'update_price',
        summary: `Prix ${matchedProduct.name} : ${formatFCFA(matchedProduct.sellingPrice)} → ${formatFCFA(newPrice)}`,
        productId: matchedProduct.id,
        productName: matchedProduct.name,
        quantity: 1,
        unitPrice: newPrice,
      },
    };
  }

  // 3. Enregistrer une dépense boutique (avec confirmation)
  if (
    (q.includes('depense') || q.includes('paye') || q.includes('achete emballage') || q.includes('frais de')) &&
    (q.includes('ajoute') || q.includes('enregistr') || q.includes('note') || q.includes('paye')) &&
    parsePriceFromText(rawQuery) !== null
  ) {
    const amount = parsePriceFromText(rawQuery)!;
    const expenseCat = q.includes('transport') || q.includes('livraison')
      ? 'Transport & Livraison'
      : q.includes('forfait') || q.includes('internet') || q.includes('credit') || q.includes('appel')
        ? 'Télécoms'
        : q.includes('emballage') || q.includes('sac') || q.includes('fourniture')
          ? 'Fournitures'
          : q.includes('loyer') || q.includes('courant') || q.includes('eau') || q.includes('sonabel')
            ? 'Loyer & Énergie'
            : 'Charges boutique';

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: ['Module dépenses boutique'],
      text: `Dépense détectée pour ${boutique.name} :\n• Libellé : ${rawQuery.trim()}\n• Catégorie : ${expenseCat}\n• Montant : ${formatFCFA(amount)}\n\nConfirmez-vous son enregistrement dans vos charges ?`,
      actionStatus: 'pending',
      pendingAction: {
        type: 'add_expense',
        summary: `Enregistrer dépense (${expenseCat}) : ${formatFCFA(amount)}`,
        productName: rawQuery.trim(),
        quantity: 1,
        unitPrice: amount,
        expenseCategory: expenseCat,
      },
    };
  }

  // 4. Préparer une commande client (action commerciale avec confirmation)
  if (q.includes('prepare') && q.includes('commande')) {
    const qty = parseQtyFromText(rawQuery);
    const matchedProduct = matchProductByQuery(q, scopedProducts) || scopedProducts[0];
    const matchedClient = scopedClients.find((c) =>
      normalizeText(c.name)
        .split(/\s+/)
        .some((part) => part.length > 2 && q.includes(part)),
    );
    if (!matchedProduct) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Base produits'],
        text: 'Votre catalogue ne contient aucun produit pour préparer une commande.',
      };
    }

    const clientLabel = matchedClient?.name || 'Client commande (à préciser)';
    const clientPhone = matchedClient?.phone || '+226 70 00 00 00';
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [
        `Base produits · ${matchedProduct.name}`,
        matchedClient ? `Base clients · ${matchedClient.name}` : 'Saisie manuelle client',
      ],
      text: `Je prépare la commande de ${qty} × ${matchedProduct.name} (${formatFCFA(qty * matchedProduct.sellingPrice)}) pour ${clientLabel}.\nLe stock ne sera déduit qu’au moment de la livraison. Confirmez-vous la création ?`,
      actionStatus: 'pending',
      pendingAction: {
        type: 'create_order',
        summary: `Créer commande : ${qty} × ${matchedProduct.name} pour ${clientLabel}`,
        productId: matchedProduct.id,
        productName: matchedProduct.name,
        quantity: qty,
        unitPrice: matchedProduct.sellingPrice,
        clientName: clientLabel,
        clientPhone,
      },
    };
  }

  // 5. Ajout stock / produit (fonction structurée + confirmation)
  if (q.includes('ajoute') || q.includes('ajouter') || q.includes('entree')) {
    const qty = parseQtyFromText(rawQuery);
    const price = parsePriceFromText(rawQuery);
    const matchedProduct = matchProductByQuery(q, scopedProducts);
    const targetName = matchedProduct ? matchedProduct.name : 'Nouvel article boutique';
    const effectivePrice = price ?? matchedProduct?.sellingPrice ?? 12000;

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [matchedProduct ? `Base produits · ${matchedProduct.name}` : 'Nouvelle référence catalogue'],
      text: matchedProduct
        ? `Fait enregistré : « ${matchedProduct.name} » a actuellement ${matchedProduct.quantity} unités en stock.\nConfirmez-vous l’entrée de +${qty} unités au prix de vente de ${formatFCFA(effectivePrice)} ?`
        : `Aucun produit existant ne correspond exactement. Confirmez-vous la création de « ${targetName} » (${qty} unités à ${formatFCFA(effectivePrice)}) ?`,
      actionStatus: 'pending',
      pendingAction: {
        type: 'add_stock',
        summary: `Ajouter +${qty} × ${targetName} (${formatFCFA(effectivePrice)})`,
        productId: matchedProduct?.id,
        productName: targetName,
        quantity: qty,
        unitPrice: effectivePrice,
        category: matchedProduct?.category || 'Divers',
      },
    };
  }

  // 6. Enregistrer une vente (fonction structurée + confirmation)
  if (q.includes('vendu') || q.includes('vente de') || q.includes('encaisse')) {
    const qty = parseQtyFromText(rawQuery);
    const price = parsePriceFromText(rawQuery);
    const matchedProduct = matchProductByQuery(q, scopedProducts) || scopedProducts[0];

    if (!matchedProduct) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Base produits'],
        text: 'Aucun produit n’est encore enregistré dans votre catalogue pour créer une vente.',
      };
    }

    const effectivePrice = price ?? matchedProduct.sellingPrice;
    if (qty > matchedProduct.quantity) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: [`Base produits · ${matchedProduct.name}`],
        text: `Impossible de préparer cette vente : vous demandez ${qty} × ${matchedProduct.name}, mais il ne reste que ${matchedProduct.quantity} unités en stock réel.`,
      };
    }

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base produits · ${matchedProduct.name}`],
      text: `Préparation de vente : ${qty} × ${matchedProduct.name} à ${formatFCFA(effectivePrice)} (Total : ${formatFCFA(qty * effectivePrice)}).\nConfirmez-vous l’encaissement et la sortie de stock ?`,
      actionStatus: 'pending',
      pendingAction: {
        type: 'record_sale',
        summary: `Vendre ${qty} × ${matchedProduct.name} = ${formatFCFA(qty * effectivePrice)}`,
        productId: matchedProduct.id,
        productName: matchedProduct.name,
        quantity: qty,
        unitPrice: effectivePrice,
      },
    };
  }

  // 6b. Rédaction de message client / relance WhatsApp / devis panier (commerce uniquement)
  const isWhatsAppDraftingQuery =
    q.includes('message') ||
    q.includes('relance') ||
    q.includes('repondre') ||
    q.includes('ecris au client') ||
    q.includes('devis') ||
    (q.includes('whatsapp') && !q.includes('numero') && !q.includes('mon whatsapp') && !q.includes('bilans'));

  if (isWhatsAppDraftingQuery) {
    const matchedProduct = matchProductByQuery(q, scopedProducts) || scopedProducts[0];
    const matchedClient = scopedClients.find((c) =>
      normalizeText(c.name)
        .split(/\s+/)
        .some((part) => part.length > 2 && q.includes(part)),
    );
    const deliveryRule = scopedMemories.find(
      (m) => m.category === 'preferences' && normalizeText(m.title + m.content).includes('livraison'),
    );
    const qty = parseQtyFromText(rawQuery);
    const clientGreeting = matchedClient ? `Bonjour ${matchedClient.name.split(' ')[0]},` : 'Bonjour,';

    if (!matchedProduct) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'ai_synthesis',
        sources: [`Profil ${boutique.name}`],
        text: `${clientGreeting}\nMerci de votre confiance envers ${boutique.name}. Nous sommes ouverts (${boutique.openingHours}) au ${boutique.address}. N’hésitez pas à nous indiquer l’article souhaité.`,
      };
    }

    const total = matchedProduct.sellingPrice * qty;
    const stockNote =
      matchedProduct.quantity > 0
        ? `Article disponible immédiatement (${matchedProduct.quantity} en stock).`
        : `Article momentanément en réassort — nous pouvons prendre votre réservation.`;

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'ai_synthesis',
      sources: [
        `Base produits · ${matchedProduct.name}`,
        `Profil boutique · ${boutique.name}`,
        ...(deliveryRule ? [`Mémoire préférences · ${deliveryRule.title}`] : []),
      ],
      text: `Proposition de message commercial prêt à copier pour votre client :\n\n« ${clientGreeting}\nVoici les détails demandés chez ${boutique.name} :\n• ${qty} × ${matchedProduct.name} : ${formatFCFA(total)} (${formatFCFA(matchedProduct.sellingPrice)} l’unité)\n• Disponibilité : ${stockNote}\n• Paiements acceptés : ${boutique.acceptedPayments.join(', ')}\n${deliveryRule ? `• Livraison : ${deliveryRule.content}\n` : ''}• Adresse & horaires : ${boutique.address} (${boutique.openingHours}) »`,
    };
  }

  // 7. Routeur de lecture typé (0 crédit IA, isolation stricte par boutique)
  const snapshot: ShopSnapshot = {
    today: activeToday,
    boutique,
    products: scopedProducts,
    movements: scopedMovements,
    sales: scopedSalesAll,
    orders: scopedOrders,
    clients: scopedClients,
    expenses: scopedExpenses,
    suppliers: scopedSuppliers,
    memories: scopedMemories,
    subscription: subscription ?? {
      planId: currentPlan?.id ?? 'standard',
      status: 'Actif',
      startDate: activeToday,
      expirationDate: activeToday,
      autoRenew: false,
    },
    plan: currentPlan ?? INITIAL_PLANS[1],
    payments: payments ?? [],
    aiUsage: scopedUsage,
    sessions: sessions ?? [],
    ownerProfile,
  };

  const answer = answerQuestion(rawQuery, snapshot);
  switch (answer.kind) {
    case 'answered': {
      const res = answer.result;
      if (!res.ok) {
        return {
          id: `ai-${Date.now()}`,
          sender: 'assistant',
          timestamp: nowTime,
          executionMode: 'structured_function',
          toolName: answer.toolName,
          sources: [`Outil métier · ${answer.toolName}`],
          text: res.text,
        };
      }

      const dataObj =
        typeof res.data === 'object' && res.data !== null ? (res.data as { lines?: unknown }) : null;
      const fullLines =
        dataObj && Array.isArray(dataObj.lines) && dataObj.lines.every((l) => typeof l === 'string')
          ? (dataObj.lines as string[])
          : null;
      const toolFullText =
        fullLines && fullLines.length > 10
          ? `${fullLines.join('\n')}\n\nDonnées locales à jour le ${freshnessStamp}.`
          : undefined;

      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        toolName: answer.toolName,
        toolFullText,
        sources: res.sources,
        text: `${res.text}\n\nDonnées locales à jour le ${freshnessStamp}.`,
      };
    }

    case 'clarify':
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: [`Assistant BOUTIKA-GESTION · ${boutique.name}`],
        text: answer.question,
        toolChoices: answer.choices,
      };

    case 'unsupported':
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: [`Périmètre métier · ${boutique.name}`],
        text: `Je ne sais pas encore répondre à cela. Voici ce que je sais faire :\n${answer.closestSamples.map((s) => `• « ${s} »`).join('\n')}`,
        toolChoices: answer.closestSamples,
        isUnsupported: true,
        unsupportedLogEntry: {
          text: rawQuery.trim(),
          closestSamples: answer.closestSamples,
        },
      };

    default:
      return assertNever(answer);
  }
}

