import {
  formatFCFA,
  isIsoInPeriod,
  limitLines,
  normalizeText,
  ParsedPeriod,
  parsePeriod,
  readBoutiqueRows,
  safeNonNegInt,
} from './extractors';
import type { ShopTool } from './types';

function makeExpensesSummaryTool(): ShopTool<{ period: ParsedPeriod }> {
  return {
    name: 'expenses.summary',
    entities: ['expense'],
    description: 'Calcule le total des dépenses et les regroupe par catégorie sur une période.',
    samples: [
      'Quel est le total de mes dépenses ?',
      'Détaille mes dépenses par catégorie',
      'Combien j’ai dépensé ce mois-ci ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(benefice net|rentabilite globale|ventes moins depenses)\b/.test(q)) return 0.1;
      if (/\b(liste.*depenses?|dernieres depenses|detail des frais|depenses recentes)\b/.test(q)) return 0.3;
      if (/\b(total.*depenses?|depenses? par categorie|combien.*depense)\b/.test(q)) {
        return 0.94;
      }
      if (/\b(depense|depenses|charge|charges)\b/.test(q)) {
        return 0.65;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(benefice|rentabilite|ventes moins depenses|liste.*depenses?|dernieres depenses|depenses recentes|detail des frais)\b/.test(q)) {
        return null;
      }
      if (/\b(depense|depenses|depense|charge|charges|frais)\b/.test(q)) {
        return { period: parsePeriod(text, ctx.today) };
      }
      return null;
    },
    run(snap, params) {
      const expenses = readBoutiqueRows(snap.boutique.id, snap.expenses, 'expense');
      const filtered = expenses.filter((e) => isIsoInPeriod(e.date, params.period));
      if (filtered.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune dépense enregistrée ${params.period.label} pour ${snap.boutique.name}.`,
        };
      }

      const byCat = new Map<string, number>();
      let total = 0;
      for (const e of filtered) {
        const amt = safeNonNegInt(e.amount);
        total += amt;
        byCat.set(e.category, (byCat.get(e.category) ?? 0) + amt);
      }

      const lines = Array.from(byCat.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([cat, amt]) => `• ${cat} : ${formatFCFA(amt)}`);
      const limited = limitLines(
        lines,
        10,
        `Dépenses (${params.period.label}) — Total : ${formatFCFA(total)} (${filtered.length} écriture(s)) :`,
      );

      return {
        ok: true,
        text: limited.displayText,
        data: { total, count: filtered.length, byCategory: Object.fromEntries(byCat.entries()), lines: limited.lines },
        sources: [`Dépenses (${filtered.length})`],
        rowsUsed: filtered.length,
      };
    },
  };
}

function makeExpensesListTool(): ShopTool<{ period: ParsedPeriod }> {
  return {
    name: 'expenses.list',
    entities: ['expense'],
    description: 'Affiche la liste détaillée des dépenses récentes avec date, libellé, catégorie et montant.',
    samples: [
      'Liste toutes mes dernières dépenses',
      'Quelles sont mes dépenses récentes ?',
      'Affiche le détail des frais enregistrés',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(liste.*depenses?|dernieres depenses?|depenses? recentes?|detail des frais|affiche.*depenses?)\b/.test(q)) {
        return 0.94;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(liste.*depenses?|dernieres depenses?|depenses? recentes?|detail des frais|affiche.*depenses?)\b/.test(q)) {
        return { period: parsePeriod(text, ctx.today) };
      }
      return null;
    },
    run(snap, params) {
      const expenses = readBoutiqueRows(snap.boutique.id, snap.expenses, 'expense');
      const filtered = expenses
        .filter((e) => isIsoInPeriod(e.date, params.period))
        .sort((a, b) => b.date.localeCompare(a.date));

      if (filtered.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune dépense enregistrée ${params.period.label}.`,
        };
      }

      const total = filtered.reduce((sum, e) => sum + safeNonNegInt(e.amount), 0);
      const lines = filtered.map(
        (e) => `• ${e.date} — ${e.label} (${e.category}) : ${formatFCFA(e.amount)}`,
      );
      const limited = limitLines(
        lines,
        10,
        `Détail des dépenses (${filtered.length} · Total ${formatFCFA(total)}) :`,
      );

      return {
        ok: true,
        text: limited.displayText,
        data: { total, count: filtered.length, lines: limited.lines },
        sources: [`Dépenses (${filtered.length})`],
        rowsUsed: filtered.length,
      };
    },
  };
}

export const EXPENSES_TOOLS: readonly ShopTool<unknown>[] = [
  makeExpensesSummaryTool() as ShopTool<unknown>,
  makeExpensesListTool() as ShopTool<unknown>,
];
