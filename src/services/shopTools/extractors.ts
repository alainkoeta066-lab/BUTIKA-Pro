import type {
  BoutikaClient,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
} from '../../types/boutika';
import {
  addDays,
  assertNever,
  DateKey,
  dateKeyOf,
  formatFCFA,
  isDateKey,
  lastDayOfMonth,
  previousPeriod,
} from '../../utils/bilan';

export function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`-]/g, ' ')
    .replace(/[^a-z0-9\s/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(raw: string): string[] {
  const norm = normalizeText(raw);
  return norm ? norm.split(' ').filter((w) => w.length > 0) : [];
}

export function levenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= la; i += 1) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j += 1) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[lb];
}

export function safeInt(n: unknown): number {
  return typeof n === 'number' && Number.isSafeInteger(n) ? n : 0;
}

export function safeNonNegInt(n: unknown): number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

export { formatFCFA };

/**
 * Garde stricte d'isolation multi-boutique :
 * - `assertSameBoutique` valide chaque ligne lue et lève une erreur si une ligne d'une autre boutique
 *   atteignait un outil sans filtrage préalable.
 * - `readBoutiqueRows` filtre d'abord sur `boutiqueId` puis exécute `assertSameBoutique` sur chaque ligne lue.
 */
export function assertSameBoutique<T extends { boutiqueId: string }>(
  expectedBoutiqueId: string,
  row: T,
  entityName: string,
): T {
  if (!expectedBoutiqueId || row.boutiqueId !== expectedBoutiqueId) {
    throw new Error(
      `Violation d'isolation boutique (${entityName}) : ligne ${row.boutiqueId} interdite pour ${expectedBoutiqueId}.`,
    );
  }
  return row;
}

export function readBoutiqueRows<T extends { boutiqueId: string }>(
  expectedBoutiqueId: string,
  rows: readonly T[],
  entityName: string,
): T[] {
  const result: T[] = [];
  for (const row of rows) {
    if (row.boutiqueId === expectedBoutiqueId) {
      result.push(assertSameBoutique(expectedBoutiqueId, row, entityName));
    }
  }
  return result;
}

export type ParsedPeriod =
  | { kind: 'all'; label: string }
  | { kind: 'range'; start: DateKey; end: DateKey; label: string };

const MONTH_MAP: readonly { token: string; month: number; name: string }[] = [
  { token: 'janvier', month: 1, name: 'janvier' },
  { token: 'fevrier', month: 2, name: 'février' },
  { token: 'mars', month: 3, name: 'mars' },
  { token: 'avril', month: 4, name: 'avril' },
  { token: 'mai', month: 5, name: 'mai' },
  { token: 'juin', month: 6, name: 'juin' },
  { token: 'juillet', month: 7, name: 'juillet' },
  { token: 'aout', month: 8, name: 'août' },
  { token: 'septembre', month: 9, name: 'septembre' },
  { token: 'octobre', month: 10, name: 'octobre' },
  { token: 'novembre', month: 11, name: 'novembre' },
  { token: 'decembre', month: 12, name: 'décembre' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function monthRange(year: number, month: number): { start: DateKey; end: DateKey; label: string } {
  const endDay = lastDayOfMonth(year, month);
  const start = `${String(year).padStart(4, '0')}-${pad2(month)}-01`;
  const end = `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(endDay)}`;
  const monthEntry = MONTH_MAP.find((m) => m.month === month);
  return {
    start,
    end,
    label: `${monthEntry ? monthEntry.name : String(month)} ${year}`,
  };
}

export function parsePeriod(raw: string, today: DateKey): ParsedPeriod {
  if (!isDateKey(today)) {
    return { kind: 'all', label: 'toutes périodes' };
  }

  const q = normalizeText(raw);

  // Date ISO explicite YYYY-MM-DD
  const isoMatch = /\b(\d{4})\/(\d{2})\/(\d{2})\b/.exec(q) || /\b(\d{4}-\d{2}-\d{2})\b/.exec(raw);
  if (isoMatch) {
    const candidate =
      isoMatch.length === 4 ? `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}` : isoMatch[1];
    if (isDateKey(candidate)) {
      return { kind: 'range', start: candidate, end: candidate, label: `du ${candidate}` };
    }
  }

  // Date FR DD/MM/YYYY
  const frMatch = /\b(\d{2})\/(\d{2})\/(\d{4})\b/.exec(q);
  if (frMatch) {
    const candidate = `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
    if (isDateKey(candidate)) {
      return { kind: 'range', start: candidate, end: candidate, label: `du ${candidate}` };
    }
  }

  const [yStr, mStr] = today.split('-');
  const currentYear = Number(yStr);
  const currentMonth = Number(mStr);

  if (/\b(aujourd hui|aujourdhui|aujourduit|ajourduit|ce jour|du jour)\b/.test(q)) {
    return { kind: 'range', start: today, end: today, label: `aujourd'hui (${today})` };
  }

  if (/\bhier\b/.test(q)) {
    const yday = addDays(today, -1);
    return { kind: 'range', start: yday, end: yday, label: `hier (${yday})` };
  }

  if (/\b(cette semaine|7 derniers jours|derniers 7 jours|semaine)\b/.test(q)) {
    const start = addDays(today, -6);
    return { kind: 'range', start, end: today, label: `7 derniers jours (${start} → ${today})` };
  }

  if (/\b(mois dernier|mois precedent)\b/.test(q)) {
    const prev = previousPeriod({ kind: 'month', year: currentYear, month: currentMonth });
    if (prev.kind === 'month') {
      const r = monthRange(prev.year, prev.month);
      return { kind: 'range', start: r.start, end: r.end, label: r.label };
    }
  }

  if (/\b(ce mois|ce mois ci|du mois|mois en cours)\b/.test(q)) {
    const r = monthRange(currentYear, currentMonth);
    return { kind: 'range', start: r.start, end: r.end, label: r.label };
  }

  const yearMatch = /\b(20\d{2})\b/.exec(q);
  const explicitYear = yearMatch ? Number(yearMatch[1]) : null;

  for (const m of MONTH_MAP) {
    if (new RegExp(`\\b${m.token}\\b`).test(q)) {
      const year =
        explicitYear !== null ? explicitYear : m.month > currentMonth ? currentYear - 1 : currentYear;
      const r = monthRange(year, m.month);
      return { kind: 'range', start: r.start, end: r.end, label: r.label };
    }
  }

  if (/\b(annee derniere|annee precedente)\b/.test(q)) {
    const y = currentYear - 1;
    return { kind: 'range', start: `${y}-01-01`, end: `${y}-12-31`, label: `année ${y}` };
  }

  if (/\b(cette annee|annee en cours|de l annee)\b/.test(q)) {
    return {
      kind: 'range',
      start: `${currentYear}-01-01`,
      end: `${currentYear}-12-31`,
      label: `année ${currentYear}`,
    };
  }

  if (explicitYear !== null) {
    return {
      kind: 'range',
      start: `${explicitYear}-01-01`,
      end: `${explicitYear}-12-31`,
      label: `année ${explicitYear}`,
    };
  }

  return { kind: 'all', label: 'depuis le début des données' };
}

export function isIsoInPeriod(isoDateTime: string, period: ParsedPeriod): boolean {
  switch (period.kind) {
    case 'all':
      return true;
    case 'range': {
      const key = dateKeyOf(isoDateTime);
      if (!key) return false;
      return key >= period.start && key <= period.end;
    }
    default:
      return assertNever(period);
  }
}

export function parseAmountFCFA(raw: string): number | null {
  const match = /(\d[\d\s]{0,12})\s*(?:f\s*cfa|fcfa|f\b|francs?)/i.exec(raw);
  if (!match) return null;
  const digits = match[1].replace(/\s+/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  if (!Number.isSafeInteger(value) || value < 0) return null;
  return value;
}

export type ProductMatchResult =
  | { status: 'matched'; product: BoutikaProduct }
  | { status: 'ambiguous'; candidates: BoutikaProduct[] }
  | { status: 'none' };

const PRODUCT_STOPWORDS = new Set([
  'quel',
  'quels',
  'quelle',
  'quelles',
  'est',
  'sont',
  'le',
  'la',
  'les',
  'du',
  'de',
  'des',
  'un',
  'une',
  'prix',
  'cout',
  'coute',
  'tarif',
  'combien',
  'reste',
  'stock',
  'produit',
  'produits',
  'article',
  'articles',
  'detail',
  'details',
  'sur',
  'pour',
  'donne',
  'moi',
  'montre',
  'qui',
  'a',
  'achete',
  'vendu',
  'vend',
  'vends',
  'client',
  'clients',
  'fini',
  'finit',
  'epuise',
  'rupture',
  'marge',
  'benefice',
  'valeur',
  'tout',
  'tous',
  'toutes',
  'liste',
  'catalogue',
  'mon',
  'ma',
  'mes',
  'en',
  'et',
  'au',
  'aux',
  'dans',
  'ya',
  'il',
]);

export function resolveProduct(rawQuery: string, products: readonly BoutikaProduct[]): ProductMatchResult {
  const qNorm = normalizeText(rawQuery);
  if (!qNorm || products.length === 0) return { status: 'none' };

  // 1. Correspondance exacte sur le nom complet normalisé
  const exactHits = products.filter((p) => qNorm.includes(normalizeText(p.name)));
  if (exactHits.length === 1) {
    return { status: 'matched', product: exactHits[0] };
  }
  if (exactHits.length > 1) {
    exactHits.sort((a, b) => b.name.length - a.name.length);
    if (exactHits[0].name.length > exactHits[1].name.length) {
      return { status: 'matched', product: exactHits[0] };
    }
    return { status: 'ambiguous', candidates: exactHits.slice(0, 4) };
  }

  // 2. Correspondance par jetons discriminants + tolérance faute de frappe
  const queryTokens = tokenize(rawQuery).filter((t) => t.length >= 3 && !PRODUCT_STOPWORDS.has(t));
  if (queryTokens.length === 0) return { status: 'none' };

  const scored: { product: BoutikaProduct; score: number }[] = [];
  for (const prod of products) {
    const prodTokens = tokenize(`${prod.name} ${prod.category}`).filter((t) => t.length >= 3);
    let score = 0;
    for (const qt of queryTokens) {
      let bestTokenPts = 0;
      for (const pt of prodTokens) {
        if (qt === pt) {
          bestTokenPts = Math.max(bestTokenPts, 10 + pt.length);
        } else if (qt.length >= 4 && pt.includes(qt)) {
          bestTokenPts = Math.max(bestTokenPts, 6 + qt.length);
        } else if (pt.length >= 4 && qt.includes(pt)) {
          bestTokenPts = Math.max(bestTokenPts, 6 + pt.length);
        } else if (qt.length >= 5 && pt.length >= 5 && levenshtein(qt, pt) <= 1) {
          bestTokenPts = Math.max(bestTokenPts, 7);
        }
      }
      score += bestTokenPts;
    }
    if (score > 0) {
      scored.push({ product: prod, score });
    }
  }

  if (scored.length === 0) return { status: 'none' };
  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const tied = scored.filter((s) => s.score === topScore).map((s) => s.product);
  if (tied.length > 1) {
    return { status: 'ambiguous', candidates: tied.slice(0, 4) };
  }
  return { status: 'matched', product: scored[0].product };
}

const NON_CLIENT_WORDS = new Set([
  'client',
  'clients',
  'est',
  'ce',
  'que',
  'le',
  'la',
  'les',
  'un',
  'une',
  'du',
  'de',
  'des',
  'a',
  'as',
  'at',
  't',
  'il',
  'elle',
  'ont',
  'fait',
  'ses',
  'son',
  'sa',
  'achat',
  'achats',
  'achete',
  'acheter',
  'achetee',
  'et',
  'qu',
  'qui',
  'regulier',
  'reguliers',
  'fidele',
  'fideles',
  'meilleur',
  'meilleurs',
  'liste',
  'tous',
  'toutes',
  'dette',
  'dettes',
  'credit',
  'credits',
  'commande',
  'commandes',
  'depense',
  'depenses',
  'historique',
  'aujourd',
  'aujourdhui',
  'hui',
  'quel',
  'quels',
  'quelle',
  'combien',
  'paye',
  'pris',
  'chez',
  'moi',
  'avec',
  'pour',
  'sur',
  'dans',
  'en',
  'mon',
  'ma',
  'boutique',
  'enregistres',
  'enregistre',
  'quelque',
  'chose',
]);

export type ClientMatchResult =
  | { status: 'matched'; displayName: string; client?: BoutikaClient }
  | { status: 'ambiguous'; candidates: string[] }
  | { status: 'none'; extractedName: string | null };

export function resolveClient(
  rawQuery: string,
  clients: readonly BoutikaClient[],
  sales: readonly BoutikaSale[],
  orders: readonly BoutikaOrder[],
): ClientMatchResult {
  const qNorm = normalizeText(rawQuery);
  if (!qNorm) return { status: 'none', extractedName: null };

  // Rassembler tous les noms connus de clients dans la boutique
  const knownMap = new Map<string, { displayName: string; client?: BoutikaClient }>();
  for (const c of clients) {
    knownMap.set(normalizeText(c.name), { displayName: c.name, client: c });
  }
  for (const s of sales) {
    const key = normalizeText(s.clientName);
    if (key && !knownMap.has(key)) {
      knownMap.set(key, { displayName: s.clientName });
    }
  }
  for (const o of orders) {
    const key = normalizeText(o.clientName);
    if (key && !knownMap.has(key)) {
      knownMap.set(key, { displayName: o.clientName });
    }
  }

  // 1. Correspondance sur nom complet ou prénom connu
  const matchedEntries: { displayName: string; client?: BoutikaClient; score: number }[] = [];
  const qTokens = tokenize(rawQuery).filter((t) => t.length >= 3 && !NON_CLIENT_WORDS.has(t));

  for (const [normName, entry] of knownMap.entries()) {
    if (qNorm.includes(normName)) {
      matchedEntries.push({ ...entry, score: 100 + normName.length });
      continue;
    }
    const nameTokens = normName.split(' ').filter((t) => t.length >= 3);
    let score = 0;
    for (const qt of qTokens) {
      for (const nt of nameTokens) {
        if (qt === nt) {
          score += 20 + nt.length;
        } else if (qt.length >= 5 && nt.length >= 5 && levenshtein(qt, nt) <= 1) {
          score += 12;
        }
      }
    }
    if (score > 0) {
      matchedEntries.push({ ...entry, score });
    }
  }

  if (matchedEntries.length > 0) {
    matchedEntries.sort((a, b) => b.score - a.score);
    const best = matchedEntries[0];
    const tied = matchedEntries.filter((e) => e.score === best.score);
    if (tied.length > 1) {
      return { status: 'ambiguous', candidates: tied.map((t) => t.displayName).slice(0, 4) };
    }
    return { status: 'matched', displayName: best.displayName, client: best.client };
  }

  // 2. Extraction du nom demandé même si inexistant (ex: "le client Ami")
  const explicitMatch =
    /\b(?:client|cliente|chez)\s+([a-z]{2,}(?:\s+[a-z]{2,})?)/.exec(qNorm) ||
    /\bde\s+([a-z]{3,})\s+(?:a fait|a achete|achats?)/.exec(qNorm);
  if (explicitMatch) {
    const words = explicitMatch[1]
      .split(' ')
      .filter((w) => w.length >= 2 && !NON_CLIENT_WORDS.has(w));
    if (words.length > 0) {
      const pretty = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      return { status: 'none', extractedName: pretty };
    }
  }

  if (qTokens.length > 0 && qTokens.length <= 2) {
    const pretty = qTokens.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    return { status: 'none', extractedName: pretty };
  }

  return { status: 'none', extractedName: null };
}

export interface LimitedLinesOutput {
  lines: string[];
  totalLines: number;
  truncated: boolean;
  displayText: string;
}

export function limitLines(
  allLines: readonly string[],
  maxLines = 10,
  header?: string,
  footer?: string,
): LimitedLinesOutput {
  const safeMax = Math.max(1, maxLines);
  const sliced = allLines.slice(0, safeMax);
  const truncated = allLines.length > safeMax;
  const body = sliced.join('\n');
  const parts: string[] = [];
  if (header) parts.push(header);
  if (body) parts.push(body);
  if (truncated) {
    parts.push(`… Voir plus (${allLines.length - safeMax} ligne(s) supplémentaire(s))`);
  }
  if (footer) parts.push(footer);

  return {
    lines: [...allLines],
    totalLines: allLines.length,
    truncated,
    displayText: parts.join('\n'),
  };
}
