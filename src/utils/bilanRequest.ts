import { addDays, BilanPeriod, DateKey, isDateKey, previousPeriod } from './bilan';

const MONTH_ENTRIES: readonly { pattern: RegExp; month: number }[] = [
  { pattern: /\bjanvier\b/, month: 1 },
  { pattern: /\bfevrier\b/, month: 2 },
  { pattern: /\bmars\b/, month: 3 },
  { pattern: /\bavril\b/, month: 4 },
  { pattern: /\bmai\b/, month: 5 },
  { pattern: /\bjuin\b/, month: 6 },
  { pattern: /\bjuillet\b/, month: 7 },
  { pattern: /\baout\b/, month: 8 },
  { pattern: /\bseptembre\b/, month: 9 },
  { pattern: /\boctobre\b/, month: 10 },
  { pattern: /\bnovembre\b/, month: 11 },
  { pattern: /\bdecembre\b/, month: 12 },
];

function normalizeRequestText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBilanRequest(text: string, today: DateKey): BilanPeriod | null {
  if (typeof text !== 'string' || !isDateKey(today)) return null;

  const q = normalizeRequestText(text);
  if (!/\bbilan\b/.test(q)) return null;

  const [yearStr, monthStr] = today.split('-');
  const currentYear = Number(yearStr);
  const currentMonth = Number(monthStr);

  const yearMatch = /\b(20\d{2})\b/.exec(q);
  const explicitYear = yearMatch ? Number(yearMatch[1]) : null;

  let matchedMonth: number | null = null;
  for (const entry of MONTH_ENTRIES) {
    if (entry.pattern.test(q)) {
      matchedMonth = entry.month;
      break;
    }
  }

  // 1. Mois nommé + année explicite
  if (matchedMonth !== null && explicitYear !== null) {
    return { kind: 'month', year: explicitYear, month: matchedMonth };
  }

  // 2. Mois nommé seul (année courante, ou année précédente si postérieur au mois courant)
  if (matchedMonth !== null) {
    const resolvedYear = matchedMonth > currentMonth ? currentYear - 1 : currentYear;
    return { kind: 'month', year: resolvedYear, month: matchedMonth };
  }

  // 3. Année seule (20xx)
  if (explicitYear !== null) {
    return { kind: 'year', year: explicitYear };
  }

  // 4. Expressions relatives
  if (/\bhier\b/.test(q)) {
    return { kind: 'day', date: addDays(today, -1) };
  }

  if (/\b(aujourd hui|aujourdhui|journee|du jour|ce jour)\b/.test(q)) {
    return { kind: 'day', date: today };
  }

  if (/\bmois (dernier|precedent)\b/.test(q)) {
    return previousPeriod({ kind: 'month', year: currentYear, month: currentMonth });
  }

  if (/\b(ce mois|du mois|mois en cours)\b/.test(q)) {
    return { kind: 'month', year: currentYear, month: currentMonth };
  }

  if (/\bannee (derniere|precedente)\b/.test(q)) {
    return { kind: 'year', year: currentYear - 1 };
  }

  if (/\b(cette annee|de l annee|annee en cours)\b/.test(q)) {
    return { kind: 'year', year: currentYear };
  }

  return null;
}
