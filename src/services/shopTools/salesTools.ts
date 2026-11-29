import {
  formatFCFA,
  isIsoInPeriod,
  limitLines,
  normalizeText,
  ParsedPeriod,
  parsePeriod,
  readBoutiqueRows,
  resolveProduct,
  safeNonNegInt,
} from './extractors';
import type { ShopTool, ToolResult } from './types';

function makeSalesSummaryTool(): ShopTool<{ period: ParsedPeriod }> {
  return {
    name: 'sales.summary',
    entities: ['sale'],
    description: 'Résume les ventes validées, le chiffre d’affaires, les annulations et le panier moyen sur une période.',
    samples: [
      'Combien de ventes j’ai fait aujourd’hui ?',
      'Quel est mon chiffre d’affaires ce mois-ci ?',
      'Résumé de mes ventes d’hier',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(mode de paiement|orange money|moov money|especes|caisse)\b/.test(q)) return 0.1;
      if (/\b(qui a achete|plus vendu|meilleur produit|invendu|annule|compare|mois dernier|marge|benefice)\b/.test(q)) {
        return 0.1;
      }
      if (/\b(chiffre d affaires|ca|combien de ventes|resume.*ventes|total des ventes|ventes.*aujourd|ventes.*hier|ventes.*mois)\b/.test(q)) {
        return 0.92;
      }
      if (q.includes('vente') || q.includes('ventes')) {
        return 0.65;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (
        /\b(orange money|moov money|especes|paiement|plus vendu|meilleur produit|qui a achete|invendu|annule|compare|marge|benefice)\b/.test(
          q,
        )
      ) {
        return null;
      }
      if (/\b(vente|ventes|chiffre d affaires|ca|recette)\b/.test(q)) {
        return { period: parsePeriod(text, ctx.today) };
      }
      return null;
    },
    run(snap, params) {
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const inPeriod = sales.filter((s) => isIsoInPeriod(s.createdAt, params.period));
      const validated = inPeriod.filter((s) => s.status === 'Validée');
      const cancelled = inPeriod.filter((s) => s.status === 'Annulée');

      if (inPeriod.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune vente enregistrée ${params.period.label} pour ${snap.boutique.name}.`,
        };
      }

      const revenue = validated.reduce((sum, s) => sum + safeNonNegInt(s.total), 0);
      const cancelledTotal = cancelled.reduce((sum, s) => sum + safeNonNegInt(s.total), 0);
      const avgBasket = validated.length === 0 ? 0 : Math.round(revenue / validated.length);

      const recentLines = validated.slice(0, 6).map(
        (s) => `• ${s.createdAt} (#${s.id}) — ${s.clientName} : ${formatFCFA(s.total)} (${s.paymentMethod})`,
      );

      return {
        ok: true,
        text: `Ventes ${params.period.label} (${snap.boutique.name}) :\n• Ventes validées : ${validated.length} — Chiffre d'affaires : ${formatFCFA(revenue)}\n• Panier moyen : ${formatFCFA(avgBasket)}\n• Ventes annulées : ${cancelled.length} (${formatFCFA(cancelledTotal)})${recentLines.length > 0 ? `\n\nDernières ventes :\n${recentLines.join('\n')}` : ''}`,
        data: {
          period: params.period.label,
          validatedCount: validated.length,
          cancelledCount: cancelled.length,
          revenue,
          avgBasket,
        },
        sources: [`Base ventes (${inPeriod.length})`],
        rowsUsed: inPeriod.length,
      };
    },
  };
}

function makeSalesByPaymentTool(): ShopTool<{ period: ParsedPeriod }> {
  return {
    name: 'sales.by_payment',
    entities: ['sale'],
    description: 'Ventile les encaissements validés par mode de paiement (Espèces, Orange Money, Moov Money, etc.).',
    samples: [
      'Détaille mes encaissements par mode de paiement',
      'Combien j’ai encaissé par Orange Money et Moov Money ?',
      'État de la caisse en espèces vs mobile money',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(abonnement|forfait)\b/.test(q)) return 0.1;
      if (/\b(encaissement|encaisse|orange money|moov money|espece|especes|mode de paiement|caisse)\b/.test(q)) {
        return 0.93;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(abonnement|forfait)\b/.test(q)) return null;
      if (/\b(encaissement|encaisse|orange money|moov money|espece|especes|mode de paiement|caisse)\b/.test(q)) {
        return { period: parsePeriod(text, ctx.today) };
      }
      return null;
    },
    run(snap, params) {
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const validated = sales.filter(
        (s) => s.status === 'Validée' && isIsoInPeriod(s.createdAt, params.period),
      );
      if (validated.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun encaissement validé ${params.period.label} pour ${snap.boutique.name}.`,
        };
      }

      const byMethod = new Map<string, { count: number; total: number }>();
      let grandTotal = 0;
      for (const s of validated) {
        const amt = safeNonNegInt(s.total);
        grandTotal += amt;
        const cur = byMethod.get(s.paymentMethod) ?? { count: 0, total: 0 };
        byMethod.set(s.paymentMethod, { count: cur.count + 1, total: cur.total + amt });
      }

      const lines = Array.from(byMethod.entries())
        .sort((a, b) => b[1].total - a[1].total)
        .map(([method, info]) => `• ${method} : ${formatFCFA(info.total)} (${info.count} vente(s))`);

      const limited = limitLines(
        lines,
        10,
        `Encaissements par canal (${params.period.label}) — Total : ${formatFCFA(grandTotal)} :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { grandTotal, byMethod: Object.fromEntries(byMethod.entries()), lines: limited.lines },
        sources: [`Ventes validées (${validated.length})`],
        rowsUsed: validated.length,
      };
    },
  };
}

function makeTopProductsTool(): ShopTool<{ period: ParsedPeriod }> {
  return {
    name: 'sales.top_products',
    entities: ['sale', 'product'],
    description: 'Classe les produits les plus vendus en quantité et en chiffre d’affaires.',
    samples: [
      'Quel est mon produit le plus vendu ?',
      'Top des articles les plus vendus',
      'Quel produit se vend le mieux ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(plus vendus?|se vend le mieux|meilleur produit|top.*produit|top.*articles|meilleures ventes)\b/.test(q)) {
        return 0.94;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(plus vendus?|se vend le mieux|meilleur produit|top.*produit|top.*article|meilleures ventes)\b/.test(q)) {
        return { period: parsePeriod(text, ctx.today) };
      }
      return null;
    },
    run(snap, params) {
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      const validated = sales.filter(
        (s) => s.status === 'Validée' && isIsoInPeriod(s.createdAt, params.period),
      );

      if (validated.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune vente validée ${params.period.label} pour classer les meilleurs produits.`,
        };
      }

      const agg = new Map<string, { name: string; qty: number; revenue: number }>();
      for (const s of validated) {
        for (const item of s.items) {
          const prev = agg.get(item.productId) ?? { name: item.productName, qty: 0, revenue: 0 };
          agg.set(item.productId, {
            name: item.productName,
            qty: prev.qty + safeNonNegInt(item.quantity),
            revenue: prev.revenue + safeNonNegInt(item.lineTotal),
          });
        }
      }

      const ranked = Array.from(agg.values()).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue);
      const lines = ranked.map(
        (r, i) => `${i + 1}. ${r.name} : ${r.qty} unité(s) vendue(s) (${formatFCFA(r.revenue)})`,
      );
      const limited = limitLines(
        lines,
        10,
        `Top des ventes par produit (${params.period.label}) :`,
      );

      return {
        ok: true,
        text: limited.displayText,
        data: { top: ranked, lines: limited.lines },
        sources: [`Ventes validées (${validated.length})`, `Catalogue (${products.length})`],
        rowsUsed: validated.length,
      };
    },
  };
}

function makeWhoBoughtProductTool(): ShopTool<{ query: string }> {
  return {
    name: 'sales.who_bought_product',
    entities: ['sale', 'product'],
    description: 'Retrouve quels clients ont acheté un article spécifique et les quantités vendues.',
    samples: [
      'Qui a acheté Pagne Wax Prestige ?',
      'Liste les acheteurs de Boubou Brodé Royal',
      'À quels clients ai-je vendu Sac à main Élégance ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(qui a achete|acheteurs? de|a quel.? client.? .* vendu|vendu a qui)\b/.test(q)) {
        return 0.95;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(qui a achete|acheteurs? de|a quel.? client.? .* vendu|vendu a qui)\b/.test(q)) {
        return { query: text };
      }
      return null;
    },
    run(snap, params): ToolResult {
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      const match = resolveProduct(params.query, products);

      if (match.status === 'none') {
        return {
          ok: false,
          reason: 'no_data',
          text: 'Aucun produit reconnu pour rechercher ses acheteurs. Précisez le nom exact du produit.',
        };
      }
      if (match.status === 'ambiguous') {
        return {
          ok: false,
          reason: 'ambiguous',
          text: `Plusieurs produits correspondent : ${match.candidates.map((c) => `« ${c.name} »`).join(', ')}. Précisez lequel.`,
        };
      }

      const target = match.product;
      const matchingSales = sales.filter(
        (s) => s.status === 'Validée' && s.items.some((i) => i.productId === target.id),
      );

      if (matchingSales.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun client n'a encore acheté « ${target.name} » dans les ventes validées.`,
        };
      }

      const lines = matchingSales.map((s) => {
        const line = s.items.find((i) => i.productId === target.id);
        return `• ${s.createdAt} — ${s.clientName} : ${line?.quantity ?? 0} u (${formatFCFA(line?.lineTotal ?? 0)}, ${s.paymentMethod})`;
      });
      const limited = limitLines(
        lines,
        10,
        `Acheteurs de « ${target.name} » (${matchingSales.length} vente(s)) :`,
      );

      return {
        ok: true,
        text: limited.displayText,
        data: { productId: target.id, salesCount: matchingSales.length, lines: limited.lines },
        sources: [`Ventes validées (${matchingSales.length})`, `Produit · ${target.name}`],
        rowsUsed: matchingSales.length + 1,
      };
    },
  };
}

function makeCancelledAndUnsoldTool(): ShopTool<{ mode: 'cancelled' | 'unsold' | 'compare' }> {
  return {
    name: 'sales.cancelled_and_unsold',
    entities: ['sale', 'product'],
    description: 'Liste les ventes annulées, les articles encore invendus ou compare les ventes d’un mois à l’autre.',
    samples: [
      'Y a-t-il des ventes annulées ?',
      'Quels produits sont invendus ?',
      'Compare mes ventes avec le mois dernier',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(ventes? annulee?s?|invendu|invendus|compare.*ventes?|mois precedent|mois dernier.*ventes?)\b/.test(q)) {
        return 0.92;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(ventes? annulee?s?)\b/.test(q)) return { mode: 'cancelled' };
      if (/\binvendu/.test(q)) return { mode: 'unsold' };
      if (/\b(compare|mois dernier|mois precedent)\b/.test(q) && /\b(vente|ventes|chiffre)\b/.test(q)) {
        return { mode: 'compare' };
      }
      return null;
    },
    run(snap, params) {
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');

      if (params.mode === 'cancelled') {
        const cancelled = sales.filter((s) => s.status === 'Annulée');
        if (cancelled.length === 0) {
          return {
            ok: true,
            text: `Aucune vente annulée n'est enregistrée dans ${snap.boutique.name} (${sales.length} vente(s) analysée(s)).`,
            data: { cancelledCount: 0 },
            sources: [`Base ventes (${sales.length})`],
            rowsUsed: sales.length,
          };
        }
        const lines = cancelled.map(
          (s) => `• ${s.createdAt} (#${s.id}) — ${s.clientName} : ${formatFCFA(s.total)}${s.cancelReason ? ` (${s.cancelReason})` : ''}`,
        );
        const limited = limitLines(lines, 10, `Ventes annulées (${cancelled.length}) :`);
        return {
          ok: true,
          text: limited.displayText,
          data: { cancelledCount: cancelled.length, lines: limited.lines },
          sources: [`Base ventes (${sales.length})`],
          rowsUsed: cancelled.length,
        };
      }

      if (params.mode === 'unsold') {
        const validated = sales.filter((s) => s.status === 'Validée');
        const soldIds = new Set(validated.flatMap((s) => s.items.map((i) => i.productId)));
        const unsold = products.filter((p) => !soldIds.has(p.id));
        if (unsold.length === 0) {
          return {
            ok: true,
            text: `Tous vos produits (${products.length}) ont enregistré au moins une vente validée.`,
            data: { unsoldCount: 0 },
            sources: [`Catalogue (${products.length})`, `Ventes (${validated.length})`],
            rowsUsed: products.length + validated.length,
          };
        }
        const lines = unsold.map(
          (p) => `• ${p.name} (${p.category}) : ${p.quantity} en stock · prix ${formatFCFA(p.sellingPrice)}`,
        );
        const limited = limitLines(lines, 10, `Articles sans aucune vente enregistrée (${unsold.length}) :`);
        return {
          ok: true,
          text: limited.displayText,
          data: { unsoldCount: unsold.length, lines: limited.lines },
          sources: [`Catalogue (${products.length})`, `Ventes (${validated.length})`],
          rowsUsed: products.length + validated.length,
        };
      }

      // Mode comparaison mensuelle
      const validated = sales.filter((s) => s.status === 'Validée');
      const byMonth = new Map<string, number>();
      for (const s of validated) {
        const ym = s.createdAt.slice(0, 7);
        byMonth.set(ym, (byMonth.get(ym) ?? 0) + safeNonNegInt(s.total));
      }
      const months = Array.from(byMonth.entries()).sort((a, b) => b[0].localeCompare(a[0]));
      if (months.length < 2) {
        const cur = months[0];
        return {
          ok: false,
          reason: 'no_data',
          text: `Données insuffisantes pour comparer deux mois : ${cur ? `${validated.length} vente(s) sur ${cur[0]} (${formatFCFA(cur[1])})` : 'aucune vente enregistrée'}, aucune vente sur un autre mois.`,
        };
      }
      const [m1, v1] = months[0];
      const [m2, v2] = months[1];
      const diff = v1 - v2;
      return {
        ok: true,
        text: `Comparaison des ventes validées :\n• ${m1} : ${formatFCFA(v1)}\n• ${m2} : ${formatFCFA(v2)}\n• Écart : ${diff >= 0 ? '+' : ''}${formatFCFA(diff)}`,
        data: { currentMonth: m1, currentValue: v1, prevMonth: m2, prevValue: v2, diff },
        sources: [`Base ventes (${validated.length})`],
        rowsUsed: validated.length,
      };
    },
  };
}

export const SALES_TOOLS: readonly ShopTool<unknown>[] = [
  makeSalesSummaryTool() as ShopTool<unknown>,
  makeSalesByPaymentTool() as ShopTool<unknown>,
  makeTopProductsTool() as ShopTool<unknown>,
  makeWhoBoughtProductTool() as ShopTool<unknown>,
  makeCancelledAndUnsoldTool() as ShopTool<unknown>,
];
