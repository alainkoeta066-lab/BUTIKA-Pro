import { formatFCFA } from '../data/boutikaSeed';
import {
  AiMessage,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  StockMovement,
} from '../types/boutika';
import { calculateBoutiqueFinancials, getTodayIso } from '../utils/finance';
import { computeBilan, formatFCFA as formatBilanFCFA } from '../utils/bilan';
import { parseBilanRequest } from '../utils/bilanRequest';
import { todayKey } from '../utils/digestSchedule';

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

const COMMERCE_DOMAIN_KEYWORDS = [
  'boutique',
  'magasin',
  'commerce',
  'vend',
  'vente',
  'ventes',
  'achat',
  'achete',
  'produit',
  'article',
  'catalogue',
  'stock',
  'reassort',
  'renouvel',
  'rupture',
  'alerte',
  'seuil',
  'prix',
  'tarif',
  'cout',
  'marge',
  'benefice',
  'rentab',
  'perte',
  'depense',
  'charge',
  'frais',
  'transport',
  'loyer',
  'emballage',
  'caisse',
  'encaisse',
  'recette',
  'chiffre',
  'ca',
  'bilan',
  'cloture',
  'mois',
  'aujourd',
  'journee',
  'client',
  'fidele',
  'regulier',
  'credit',
  'dette',
  'creance',
  'commande',
  'livraison',
  'livre',
  'fournisseur',
  'remise',
  'reduction',
  'promo',
  'devis',
  'facture',
  'recu',
  'orange money',
  'moov money',
  'especes',
  'paiement',
  'regle',
  'preference',
  'horaire',
  'ouverture',
  'fermeture',
  'souviens',
  'retiens',
  'desormais',
  'a partir de maintenant',
  'ajoute',
  'entree',
  'sortie',
  'inventaire',
  'whatsapp',
  'message',
  'relance',
  'baisse',
  'invendu',
  'total',
  'combien',
  'meilleur',
  'compare',
  'fcfa',
  'f cfa',
  'franc',
];

const OFF_TOPIC_MARKERS = [
  'football',
  'match',
  'ballon',
  'buteur',
  'champions league',
  'meteo',
  'pluie',
  'temperature',
  'soleil demain',
  'politique',
  'election',
  'president',
  'gouvernement',
  'depute',
  'recette de cuisine',
  'cuisiner',
  'gateau',
  'riz gras',
  'programmation',
  'python',
  'javascript',
  'html',
  'exercice de math',
  'dissertation',
  'philosophie',
  'histoire de france',
  'blague',
  'raconte une histoire',
  'poeme',
  'chanson',
  'horoscope',
  'film',
  'serie',
  'medicament',
  'maladie',
  'symptome',
  'docteur',
];

function isOutsideCommerceDomain(
  q: string,
  products: BoutikaProduct[],
  clients: BoutikaClient[],
  suppliers: BoutiqueSupplier[],
): boolean {
  const mentionsCatalogProduct = Boolean(matchProductByQuery(q, products));
  const mentionsClient = clients.some((c) =>
    normalizeText(c.name)
      .split(/\s+/)
      .some((part) => part.length > 3 && q.includes(part)),
  );
  const mentionsSupplier = suppliers.some((s) =>
    normalizeText(s.name)
      .split(/\s+/)
      .some((part) => part.length > 3 && q.includes(part)),
  );
  const hasCommerceKeyword = COMMERCE_DOMAIN_KEYWORDS.some((kw) => q.includes(kw));

  if (mentionsCatalogProduct || mentionsClient || mentionsSupplier || hasCommerceKeyword) {
    return false;
  }

  // Salutations simples autorisées sans rejet sec
  const isGreeting = /^(bonjour|bonsoir|salut|cc|coucou|merci|ok|daccord|aide|help)[!.?\s]*$/.test(
    q.trim(),
  );
  if (isGreeting) return false;

  const hasExplicitOffTopic = OFF_TOPIC_MARKERS.some((marker) =>
    new RegExp(`\\b${marker}\\b`, 'i').test(q),
  );
  if (hasExplicitOffTopic) return true;

  // Toute autre demande sans aucun lien avec la boutique ou le commerce est hors périmètre
  return q.trim().length > 2;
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
      sources: ['Assistant BOUTIKA AI'],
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
  } = params;

  const q = normalizeText(rawQuery);
  const now = new Date();
  const nowTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(
    now,
  );
  const freshnessStamp = `${getTodayIso()} à ${nowTime}`;

  // Isolation stricte par boutiqueId avant toute lecture
  const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
  const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id && s.status === 'Validée');
  const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
  const scopedClients = clients.filter((c) => c.boutiqueId === boutique.id);
  const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
  const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
  const scopedSuppliers = suppliers.filter((s) => s.boutiqueId === boutique.id);
  const scopedMemories = memories.filter((m) => m.boutiqueId === boutique.id && !m.archived);

  // 0. Garde-fou métier : assistant strictement spécialisé dans le domaine du commerce
  if (isOutsideCommerceDomain(q, scopedProducts, scopedClients, scopedSuppliers)) {
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Périmètre métier exclusif · ${boutique.name}`],
      text: `Je suis exclusivement spécialisé dans le domaine du commerce et la gestion de votre boutique (${boutique.name}). Je ne traite pas les questions hors commerce.\n\nVoici ce que je peux faire pour vous :\n• Suivre vos ventes, encaissements (Orange Money, Moov Money, Espèces) et clôture du jour.\n• Calculer vos marges par produit, vos dépenses et votre bénéfice net.\n• Gérer vos stocks, alertes de rupture, commandes clients et fournisseurs.\n• Rédiger des messages commerciaux pour vos clients et retenir vos règles de boutique.`,
    };
  }

  // 0b. Intention Bilan (0 crédit IA, calculs exacts via computeBilan)
  if (/\bbilan\b/.test(q)) {
    const today = todayKey(now);
    const parsedPeriod = parseBilanRequest(rawQuery, today);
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
    const scopedSalesAll = sales.filter((s) => s.boutiqueId === boutique.id);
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

  // 7. Rédaction de message client / relance WhatsApp / devis panier (commerce uniquement)
  if (
    q.includes('message') ||
    q.includes('whatsapp') ||
    q.includes('relance') ||
    q.includes('repondre') ||
    q.includes('ecris au client') ||
    q.includes('devis')
  ) {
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

  // 8. Marges, rentabilité et bénéfice par produit
  if (q.includes('marge') || q.includes('rentab') || q.includes('benefice') || q.includes('gagne')) {
    const financials = calculateBoutiqueFinancials(scopedSales, scopedProducts, scopedExpenses);
    const rankedMargins = [...scopedProducts]
      .map((p) => {
        const unitMargin = p.sellingPrice - p.costPrice;
        const pct = p.sellingPrice > 0 ? Math.round((unitMargin / p.sellingPrice) * 100) : 0;
        return { ...p, unitMargin, pct };
      })
      .sort((a, b) => b.unitMargin - a.unitMargin);

    const lines = rankedMargins
      .map(
        (p) =>
          `• ${p.name} : +${formatFCFA(p.unitMargin)}/u (${p.pct} % de marge · achat ${formatFCFA(p.costPrice)} / vente ${formatFCFA(p.sellingPrice)})`,
      )
      .join('\n');

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [
        `Catalogue produits (${scopedProducts.length})`,
        `Ventes validées (${financials.validSalesCount})`,
        `Dépenses (${scopedExpenses.length})`,
      ],
      text: `Analyse exacte des marges et du bénéfice net (${boutique.name}) :\n\nMarges unitaires par article :\n${lines || '• Aucun article enregistré.'}\n\nSynthèse financière réelle :\n• Chiffre d’affaires validé : ${formatFCFA(financials.totalRevenue)}\n• Coût d’achat des marchandises vendues : ${formatFCFA(financials.costOfGoodsSold)}\n• Marge brute commerciale : +${formatFCFA(financials.grossMargin)}\n• Autres dépenses déduites : ${formatFCFA(financials.totalExpenses)}\n• Bénéfice net réel : ${financials.netProfit >= 0 ? '+' : ''}${formatFCFA(financials.netProfit)}\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 9. Point sur les modes de paiement / caisse (Orange Money, Moov Money, Espèces)
  if (
    q.includes('orange money') ||
    q.includes('moov money') ||
    q.includes('espece') ||
    q.includes('paiement') ||
    q.includes('caisse') ||
    q.includes('encaissement')
  ) {
    const byMethod = new Map<string, { count: number; total: number }>();
    scopedSales.forEach((s) => {
      const cur = byMethod.get(s.paymentMethod) || { count: 0, total: 0 };
      byMethod.set(s.paymentMethod, { count: cur.count + 1, total: cur.total + s.total });
    });

    const lines = Array.from(byMethod.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .map(([method, info]) => `• ${method} : ${formatFCFA(info.total)} (${info.count} vente${info.count > 1 ? 's' : ''})`)
      .join('\n');

    const totalAll = scopedSales.reduce((sum, s) => sum + s.total, 0);
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base ventes validées (${scopedSales.length})`],
      text: `Répartition exacte des encaissements par canal (${boutique.name}) :\n${lines || '• Aucune vente enregistrée.'}\n\nTotal encaissé : ${formatFCFA(totalAll)}\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 10. État des commandes clients en cours
  if (q.includes('commande') && !q.includes('prepare')) {
    const pending = scopedOrders.filter(
      (o) => o.status === 'En attente' || o.status === 'En préparation',
    );
    const delivered = scopedOrders.filter((o) => o.status === 'Livrée');
    const pendingValue = pending.reduce((sum, o) => sum + o.total, 0);

    const lines = pending
      .map(
        (o) =>
          `• ${o.id} — ${o.clientName} (${o.clientPhone}) : ${formatFCFA(o.total)} · ${o.status} (${o.paymentMethod})`,
      )
      .join('\n');

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base commandes (${scopedOrders.length} dossiers)`],
      text: `Suivi des commandes de ${boutique.name} :\n• Commandes en cours (à préparer ou livrer) : ${pending.length} pour ${formatFCFA(pendingValue)}\n• Commandes déjà livrées : ${delivered.length}\n\nDétail à traiter :\n${lines || '• Aucune commande en attente actuellement.'}\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 11. Suivi des dépenses et charges
  if (q.includes('depense') || q.includes('charge') || q.includes('frais')) {
    const byCategory = new Map<string, number>();
    scopedExpenses.forEach((e) => {
      byCategory.set(e.category, (byCategory.get(e.category) || 0) + e.amount);
    });
    const totalExpenses = scopedExpenses.reduce((sum, e) => sum + e.amount, 0);
    const catLines = Array.from(byCategory.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat, amt]) => `• ${cat} : ${formatFCFA(amt)}`)
      .join('\n');

    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base dépenses (${scopedExpenses.length} écritures)`],
      text: `État exact des dépenses de ${boutique.name} :\n• Total des charges enregistrées : ${formatFCFA(totalExpenses)}\n\nPar poste de dépense :\n${catLines || '• Aucune dépense enregistrée.'}\n\nAstuce : vous pouvez aussi me dire « Ajoute une dépense de 3 000 F CFA pour le transport ».\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 12. Produit le plus vendu depuis le début de l'activité
  if ((q.includes('plus vendu') || q.includes('meilleur produit') || q.includes('top')) && q.includes('produit')) {
    const byProd = new Map<string, { name: string; qty: number; rev: number }>();
    scopedSales.forEach((s) => {
      s.items.forEach((item) => {
        const prev = byProd.get(item.productId) || { name: item.productName, qty: 0, rev: 0 };
        byProd.set(item.productId, {
          name: item.productName,
          qty: prev.qty + item.quantity,
          rev: prev.rev + item.lineTotal,
        });
      });
    });
    const ranked = Array.from(byProd.values()).sort((a, b) => b.qty - a.qty || b.rev - a.rev);
    if (ranked.length === 0) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Base ventes'],
        text: 'Aucune vente validée n’est encore enregistrée pour identifier votre meilleur produit.',
      };
    }
    const top = ranked[0];
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base ventes (${scopedSales.length} validées)`, 'Catalogue produits'],
      text: `Faits enregistrés depuis le début des données disponibles :\n• Produit n°1 en volume : ${top.name} (${top.qty} unités vendues pour ${formatFCFA(top.rev)}).\n• Suivi par : ${ranked
        .slice(1, 3)
        .map((r) => `${r.name} (${r.qty} u)`)
        .join(' · ') || 'aucun autre article vendu pour le moment'}.\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 13. Clients réguliers & fidélité
  if (q.includes('client') && (q.includes('regulier') || q.includes('fidele') || q.includes('achete') || q.includes('meilleur'))) {
    const regulars = [...scopedClients]
      .filter((c) => c.ordersCount >= 2)
      .sort((a, b) => b.totalSpent - a.totalSpent);
    if (regulars.length === 0) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Base clients'],
        text: 'Données insuffisantes : aucun client n’a encore au moins 2 achats enregistrés dans la fiche clients.',
      };
    }
    const loyaltyRule = scopedMemories.find(
      (m) => m.category === 'preferences' && normalizeText(m.title + m.content).includes('remise'),
    );
    const lines = regulars
      .map((c) => `• ${c.name} (${c.city}) : ${c.ordersCount} achats · ${formatFCFA(c.totalSpent)}`)
      .join('\n');
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [
        `Base clients (${scopedClients.length} fiches)`,
        ...(loyaltyRule ? [`Mémoire préférences · ${loyaltyRule.title}`] : []),
      ],
      text: `Clients réguliers enregistrés (≥ 2 achats) :\n${lines}${
        loyaltyRule
          ? `\n\nRègle boutique appliquée : ${loyaltyRule.content}`
          : ''
      }\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 14. Comparaison mois actuel vs mois précédent (transparence si données insuffisantes)
  if (q.includes('compare') || q.includes('mois precedent') || q.includes('mois dernier')) {
    const byMonth = new Map<string, number>();
    scopedSales.forEach((s) => {
      const ym = s.createdAt.slice(0, 7);
      byMonth.set(ym, (byMonth.get(ym) || 0) + s.total);
    });
    const months = Array.from(byMonth.entries()).sort((a, b) => b[0].localeCompare(a[0]));
    if (months.length < 2) {
      const current = months[0];
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'ai_synthesis',
        sources: [`Base ventes (${scopedSales.length} transactions)`],
        text: `Données insuffisantes pour une comparaison mensuelle :\n• Faits enregistrés : vous disposez de ${scopedSales.length} ventes sur ${current ? current[0] : 'la période en cours'} pour un total de ${formatFCFA(current ? current[1] : 0)}.\n• Élément manquant : aucune vente enregistrée pour le mois précédent dans la base de ${boutique.name}.\n\nJe préfère vous signaler ce manque plutôt que d’estimer des chiffres fictifs.`,
      };
    }
    const [curM, curVal] = months[0];
    const [prevM, prevVal] = months[1];
    const diff = curVal - prevVal;
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base ventes (${curM} et ${prevM})`],
      text: `Comparaison réelle des ventes validées :\n• ${curM} : ${formatFCFA(curVal)}\n• ${prevM} : ${formatFCFA(prevVal)}\n• Écart : ${diff >= 0 ? '+' : ''}${formatFCFA(diff)}\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 15. Baisse de ventes / produits dormants
  if ((q.includes('baisse') && (q.includes('vente') || q.includes('produit'))) || q.includes('invendu')) {
    const soldIds = new Set(scopedSales.flatMap((s) => s.items.map((i) => i.productId)));
    const unsold = scopedProducts.filter((p) => !soldIds.has(p.id));
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'ai_synthesis',
      sources: [`Base ventes (${scopedSales.length} transactions)`, `Base produits (${scopedProducts.length})`],
      text: `Analyse transparente sur les données disponibles :\n• Données insuffisantes pour calculer une baisse inter-mensuelle (historique limité aux derniers jours).\n• Faits constatés : ${unsold.length > 0 ? `${unsold.map((u) => `${u.name} (${u.quantity} en stock)`).join(', ')} n’a encore aucune vente enregistrée sur la période.` : 'tous vos articles ont enregistré au moins une vente.'}\n• Recommandation commerciale : mettez ces références en avant au comptoir ou proposez une offre groupée dans la limite de votre remise maximale.`,
    };
  }

  // 16. Rappel des conditions de livraison / préférences / remises / horaires
  if (
    q.includes('livraison') ||
    q.includes('preference') ||
    q.includes('regle') ||
    q.includes('horaire') ||
    q.includes('remise') ||
    q.includes('reduction')
  ) {
    const prefMemories = scopedMemories.filter((m) => m.category === 'preferences');
    const lines = prefMemories.map((m) => `• ${m.title} : ${m.content}`).join('\n');
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'ai_synthesis',
      sources: [
        `Mémoire des préférences (${prefMemories.length} règle${prefMemories.length > 1 ? 's' : ''})`,
        'Profil boutique',
      ],
      text: `Règles commerciales permanentes enregistrées pour ${boutique.name} :\n• Horaires : ${boutique.openingHours}\n• Paiements acceptés : ${boutique.acceptedPayments.join(', ')}\n${lines || '• Aucune autre préférence enregistrée.'}`,
    };
  }

  // 17. Fournisseurs
  if (q.includes('fournisseur') || q.includes('livre')) {
    const matchedSup = scopedSuppliers.find((s) =>
      normalizeText(`${s.name} ${s.specialty} ${s.lastProductDelivered}`)
        .split(/[^a-z0-9]+/)
        .some((w) => w.length > 3 && q.includes(w)),
    );
    const docMatch = scopedMemories.find(
      (m) => m.category === 'documentary' && normalizeText(m.content).includes('pagne'),
    );
    const list = matchedSup ? [matchedSup] : scopedSuppliers;
    const lines = list
      .map(
        (s) =>
          `• ${s.name} (${s.city} · ${s.phone}) — dernier article : ${s.lastProductDelivered} le ${s.lastDeliveryDate}`,
      )
      .join('\n');
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [
        `Base fournisseurs (${list.length})`,
        ...(docMatch ? [`Mémoire documentaire (${docMatch.documentMeta?.fileName || docMatch.title})`] : []),
        ...(scopedMovements.length > 0 ? ['Historique mouvements de stock'] : []),
      ],
      text: `Faits enregistrés sur vos fournisseurs :\n${lines}${
        docMatch ? `\n\nInformation issue du document importé : ${docMatch.content}` : ''
      }`,
    };
  }

  // 18. Renouvellement / alertes de stock
  if (
    q.includes('renouvel') ||
    q.includes('termine') ||
    q.includes('alerte') ||
    q.includes('rupture') ||
    q.includes('manque')
  ) {
    const low = scopedProducts.filter((p) => p.quantity <= p.alertThreshold);
    const convHint = scopedMemories.find((m) => m.category === 'conversational');
    if (low.length === 0) {
      return {
        id: `ai-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Base produits'],
        text: `Aucun produit n’est sous le seuil d’alerte actuellement dans votre boutique (données à jour le ${freshnessStamp}).`,
      };
    }
    const lines = low
      .map((p) => `• ${p.name} : ${p.quantity} restant(s) (seuil d’alerte : ${p.alertThreshold})`)
      .join('\n');
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'ai_synthesis',
      sources: [
        `Base produits (${low.length} alertes)`,
        ...(convHint ? [`Mémoire conversationnelle · ${convHint.title}`] : []),
      ],
      text: `Marchandises à renouveler en priorité (${low.length}) :\n${lines}${
        convHint ? `\n\nRappel de votre décision précédente : ${convHint.content}` : ''
      }\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 19. Consultation simple du stock ou prix d'un article
  if (q.includes('combien') || q.includes('reste') || q.includes('stock') || q.includes('prix')) {
    const matched = matchProductByQuery(q, scopedProducts);
    const list = matched ? [matched] : scopedProducts;
    const totalStockValue = list.reduce((sum, p) => sum + p.costPrice * p.quantity, 0);
    const lines = list
      .map(
        (p) =>
          `• ${p.name} : ${p.quantity} unité(s) · vente ${formatFCFA(p.sellingPrice)} (achat ${formatFCFA(p.costPrice)})`,
      )
      .join('\n');
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [`Base produits (${list.length})`],
      text: `État du stock dans ${boutique.name} :\n${lines}\n\nValeur d’achat immobilisée : ${formatFCFA(totalStockValue)}\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  // 20. Bilan commercial exact (fonction structurée sans estimation)
  const financials = calculateBoutiqueFinancials(scopedSales, scopedProducts, scopedExpenses);
  const lowCount = scopedProducts.filter((p) => p.quantity <= p.alertThreshold).length;

  if (
    q.includes('bilan') ||
    q.includes('vente') ||
    q.includes('aujourd') ||
    q.includes('journee') ||
    q.includes('cloture') ||
    q.includes('chiffre') ||
    q.includes('ca')
  ) {
    return {
      id: `ai-${Date.now()}`,
      sender: 'assistant',
      timestamp: nowTime,
      executionMode: 'structured_function',
      sources: [
        `Base ventes (${financials.validSalesCount} validées)`,
        `Base dépenses (${scopedExpenses.length})`,
        `Catalogue produits (${scopedProducts.length})`,
      ],
      text: `Bilan commercial exact calculé pour ${boutique.name} :\n• Ventes aujourd’hui : ${financials.todaySalesCount} transaction(s) pour ${formatFCFA(financials.revenueToday)}\n• CA cumulé validé : ${formatFCFA(financials.totalRevenue)}\n• Coût des marchandises vendues : ${formatFCFA(financials.costOfGoodsSold)}\n• Autres dépenses : ${formatFCFA(financials.totalExpenses)}\n• Bénéfice net réel : ${financials.netProfit >= 0 ? '+' : ''}${formatFCFA(financials.netProfit)}\n• Alertes stock : ${lowCount} article(s) à surveiller.\n\nDonnées locales à jour le ${freshnessStamp}.`,
    };
  }

  const memCtx = retrieveScopedMemoryContext(boutique.id, memories);
  return {
    id: `ai-${Date.now()}`,
    sender: 'assistant',
    timestamp: nowTime,
    executionMode: 'structured_function',
    sources: [
      `Base commerciale (${scopedProducts.length} produits, ${financials.validSalesCount} ventes)`,
      `Mémoire active (${memCtx.activePreferencesCount + memCtx.activeConversationalCount + memCtx.activeDocumentaryCount} éléments)`,
    ],
    text: `Je suis votre assistant spécialisé 100 % commerce pour ${boutique.name} (${scopedProducts.length} produits, ${financials.validSalesCount} ventes, ${scopedOrders.length} commandes, ${scopedSuppliers.length} fournisseurs et ${memCtx.activePreferencesCount + memCtx.activeConversationalCount + memCtx.activeDocumentaryCount} souvenirs actifs).\n\nDemandez-moi par exemple :\n• « Fais le bilan de mes ventes et de mon bénéfice net »\n• « Détaille mes encaissements Orange Money, Moov Money et Espèces »\n• « Calcule mes marges par produit »\n• « Prépare un message WhatsApp client pour le Pagne Wax Prestige »\n• « Ajoute une dépense de 3 000 F CFA pour le transport »`,
  };
}
