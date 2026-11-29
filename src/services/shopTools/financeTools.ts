import type { BoutikaProduct } from '../../types/boutika';
import {
  formatFCFA,
  isIsoInPeriod,
  normalizeText,
  ParsedPeriod,
  parsePeriod,
  readBoutiqueRows,
  safeNonNegInt,
} from './extractors';
import type { ShopTool } from './types';

function makeNetProfitTool(): ShopTool<{ period: ParsedPeriod }> {
  return {
    name: 'finance.net_profit',
    entities: ['sale', 'expense', 'product'],
    description: 'Calcule le chiffre d’affaires, le coût des marchandises vendues, la marge brute, les dépenses et le bénéfice net.',
    samples: [
      'Quel est mon bénéfice net réel ?',
      'Calcule ma rentabilité globale ventes moins dépenses',
      'Combien ai-je gagné réellement ce mois-ci ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(marge unitaire|rentabilite unitaire|meilleure marge|produit.*marge|produits.*rentabilite)\b/.test(q)) {
        return 0.1;
      }
      if (/\b(benefice net|resultat net|rentabilite globale|ventes moins depenses|gagne reellement)\b/.test(q)) {
        return 0.95;
      }
      if (/\b(benefice|rentabilite|marge brute|resultat financier)\b/.test(q)) {
        return 0.88;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(marge unitaire|rentabilite unitaire|meilleure marge)\b/.test(q) && /\b(produit|produits|article|articles)\b/.test(q)) {
        return null;
      }
      if (/\b(benefice|resultat net|rentabilite|marge brute|ventes moins depenses|gagne reellement)\b/.test(q)) {
        return { period: parsePeriod(text, ctx.today) };
      }
      return null;
    },
    run(snap, params) {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const expenses = readBoutiqueRows(snap.boutique.id, snap.expenses, 'expense');

      const productById = new Map<string, BoutikaProduct>();
      for (const p of products) {
        productById.set(p.id, p);
      }

      const validatedSales = sales.filter(
        (s) => s.status === 'Validée' && isIsoInPeriod(s.createdAt, params.period),
      );
      const periodExpenses = expenses.filter((e) => isIsoInPeriod(e.date, params.period));

      if (validatedSales.length === 0 && periodExpenses.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune vente ni dépense enregistrée ${params.period.label} pour calculer le résultat net.`,
        };
      }

      let revenue = 0;
      let costOfGoods = 0;
      let unknownCostLines = 0;

      for (const s of validatedSales) {
        revenue += safeNonNegInt(s.total);
        for (const item of s.items) {
          const qty = safeNonNegInt(item.quantity);
          if (typeof item.unitCost === 'number' && Number.isSafeInteger(item.unitCost) && item.unitCost >= 0) {
            costOfGoods += item.unitCost * qty;
          } else {
            const p = productById.get(item.productId);
            if (p) {
              costOfGoods += safeNonNegInt(p.costPrice) * qty;
            } else {
              unknownCostLines += 1;
            }
          }
        }
      }

      const totalExpenses = periodExpenses.reduce((sum, e) => sum + safeNonNegInt(e.amount), 0);
      const grossMargin = revenue - costOfGoods;
      const netProfit = grossMargin - totalExpenses;
      const partialNote =
        unknownCostLines > 0
          ? ` (estimation partielle : ${unknownCostLines} ligne(s) sans coût d'achat)`
          : '';

      return {
        ok: true,
        text: `Résultat financier (${params.period.label}) — ${snap.boutique.name} :\n• Chiffre d'affaires validé (${validatedSales.length} vente(s)) : ${formatFCFA(revenue)}\n• Coût d'achat des marchandises : ${formatFCFA(costOfGoods)}\n• Marge brute commerciale : ${grossMargin >= 0 ? '+' : ''}${formatFCFA(grossMargin)}${partialNote}\n• Dépenses déduites (${periodExpenses.length}) : ${formatFCFA(totalExpenses)}\n• Bénéfice net : ${netProfit >= 0 ? '+' : ''}${formatFCFA(netProfit)}`,
        data: {
          revenue,
          costOfGoods,
          grossMargin,
          totalExpenses,
          netProfit,
          unknownCostLines,
        },
        sources: [
          `Ventes validées (${validatedSales.length})`,
          `Dépenses (${periodExpenses.length})`,
          `Catalogue (${products.length})`,
        ],
        rowsUsed: validatedSales.length + periodExpenses.length,
      };
    },
  };
}

export const FINANCE_TOOLS: readonly ShopTool<unknown>[] = [
  makeNetProfitTool() as ShopTool<unknown>,
];
