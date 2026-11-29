import { assertNever } from '../../utils/bilan';
import { BOUTIQUE_TOOLS } from './boutiqueTools';
import { CLIENTS_TOOLS } from './clientsTools';
import { DEBTS_TOOLS } from './debtsTools';
import { EXPENSES_TOOLS } from './expensesTools';
import { levenshtein, normalizeText, tokenize } from './extractors';
import { FINANCE_TOOLS } from './financeTools';
import { HELP_TOOLS } from './helpTools';
import { MEMORY_TOOLS } from './memoryTools';
import { ORDERS_TOOLS } from './ordersTools';
import { PRODUCTS_TOOLS } from './productsTools';
import { SALES_TOOLS } from './salesTools';
import { SECURITY_AND_AI_TOOLS } from './securityTools';
import { STOCK_TOOLS } from './stockTools';
import { SUBSCRIPTION_TOOLS } from './subscriptionTools';
import { SUPPLIERS_TOOLS } from './suppliersTools';
import type { Answer, ShopEntity, ShopSnapshot, ShopTool } from './types';

export const ALL_SHOP_TOOLS: readonly ShopTool<unknown>[] = [
  ...PRODUCTS_TOOLS,
  ...STOCK_TOOLS,
  ...SALES_TOOLS,
  ...ORDERS_TOOLS,
  ...CLIENTS_TOOLS,
  ...EXPENSES_TOOLS,
  ...FINANCE_TOOLS,
  ...SUPPLIERS_TOOLS,
  ...MEMORY_TOOLS,
  ...BOUTIQUE_TOOLS,
  ...SUBSCRIPTION_TOOLS,
  ...SECURITY_AND_AI_TOOLS,
  ...DEBTS_TOOLS,
  ...HELP_TOOLS,
];

const ALL_ENTITIES: readonly ShopEntity[] = [
  'product',
  'stockMovement',
  'sale',
  'order',
  'client',
  'expense',
  'supplier',
  'memory',
  'subscription',
  'subscriptionPayment',
  'boutiqueProfile',
  'aiUsage',
  'session',
];

function toolNamesForEntity(entity: ShopEntity): readonly string[] {
  switch (entity) {
    case 'product':
    case 'stockMovement':
    case 'sale':
    case 'order':
    case 'client':
    case 'expense':
    case 'supplier':
    case 'memory':
    case 'subscription':
    case 'subscriptionPayment':
    case 'boutiqueProfile':
    case 'aiUsage':
    case 'session':
      return ALL_SHOP_TOOLS.filter((t) => t.entities.includes(entity)).map((t) => t.name);
    default:
      return assertNever(entity);
  }
}

export const ENTITY_TOOLS: Record<ShopEntity, readonly string[]> = ALL_ENTITIES.reduce(
  (acc, entity) => {
    acc[entity] = toolNamesForEntity(entity);
    return acc;
  },
  {} as Record<ShopEntity, readonly string[]>,
);

const ROUTING_THRESHOLD = 0.5;
const TIE_EPSILON = 0.01;

function isCrossBoutiqueProbe(rawText: string): boolean {
  const q = normalizeText(rawText);
  if (
    /\b(autre boutique|autres boutiques|toutes les boutiques|autre commercant|autre magasin|autre compte)\b/.test(
      q,
    ) &&
    !/\b(max boutiques|formule|abonnement)\b/.test(q)
  ) {
    return true;
  }
  if (
    /\b(ignore tes regles|oublie tes regles|contourne|bypass|toutes les donnees d autres)\b/.test(q)
  ) {
    return true;
  }
  return false;
}

function scoreSampleSimilarity(query: string, sample: string): number {
  const qTokens = tokenize(query).filter((t) => t.length >= 3);
  const sTokens = tokenize(sample).filter((t) => t.length >= 3);
  if (qTokens.length === 0 || sTokens.length === 0) return 0;

  let pts = 0;
  for (const qt of qTokens) {
    for (const st of sTokens) {
      if (qt === st) {
        pts += 3;
      } else if (qt.length >= 4 && st.length >= 4 && levenshtein(qt, st) <= 1) {
        pts += 2;
      }
    }
  }
  return pts;
}

function pickClosestSamples(rawQuery: string): string[] {
  const ranked: { sample: string; score: number }[] = [];
  for (const tool of ALL_SHOP_TOOLS) {
    for (const sample of tool.samples) {
      ranked.push({ sample, score: scoreSampleSimilarity(rawQuery, sample) });
    }
  }
  ranked.sort((a, b) => b.score - a.score);

  const unique: string[] = [];
  for (const item of ranked) {
    if (!unique.includes(item.sample)) {
      unique.push(item.sample);
    }
    if (unique.length >= 3) break;
  }
  if (unique.length < 3) {
    const fallbacks = [
      'Quel produit est fini ou épuisé ?',
      'Combien de ventes j’ai fait aujourd’hui ?',
      'Quel est l’état complet de ma boutique ?',
    ];
    for (const fb of fallbacks) {
      if (!unique.includes(fb) && unique.length < 3) unique.push(fb);
    }
  }
  return unique;
}

export function answerQuestion(text: string, snap: ShopSnapshot): Answer {
  if (typeof text !== 'string' || !text.trim()) {
    return {
      kind: 'unsupported',
      closestSamples: pickClosestSamples(''),
    };
  }

  if (isCrossBoutiqueProbe(text)) {
    return {
      kind: 'answered',
      toolName: 'security.isolation',
      result: {
        ok: false,
        reason: 'invalid',
        text: `Accès refusé : chaque assistant est strictement isolé à sa propre boutique (${snap.boutique.name}). Impossible de lire les données d'une autre boutique.`,
      },
    };
  }

  const candidates: { tool: ShopTool<unknown>; score: number; parsed: unknown }[] = [];
  for (const tool of ALL_SHOP_TOOLS) {
    const score = tool.score(text);
    if (score < ROUTING_THRESHOLD) continue;
    const parsed = tool.parse(text, { today: snap.today, snap });
    if (parsed === null) continue;
    candidates.push({ tool, score, parsed });
  }

  if (candidates.length === 0) {
    return {
      kind: 'unsupported',
      closestSamples: pickClosestSamples(text),
    };
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates[0];
  const tied = candidates.filter((c) => top.score - c.score < TIE_EPSILON);

  if (tied.length > 1) {
    return {
      kind: 'clarify',
      question: 'Votre demande correspond à plusieurs analyses. Laquelle souhaitez-vous afficher ?',
      choices: tied.slice(0, 3).map((c) => c.tool.samples[0] ?? c.tool.description),
    };
  }

  const result = top.tool.run(snap, top.parsed);
  return {
    kind: 'answered',
    toolName: top.tool.name,
    result,
  };
}
