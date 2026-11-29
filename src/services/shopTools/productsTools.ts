import type { BoutikaProduct } from '../../types/boutika';
import {
  formatFCFA,
  limitLines,
  normalizeText,
  readBoutiqueRows,
  resolveProduct,
  safeNonNegInt,
} from './extractors';
import type { ShopSnapshot, ShopTool, ToolResult } from './types';

function makeProductsListTool(): ShopTool<Record<string, never>> {
  return {
    name: 'products.list',
    entities: ['product'],
    description: 'Liste complète du catalogue des produits de la boutique avec catégories, stocks et prix.',
    samples: [
      'Liste tous les produits de ma boutique',
      'Combien de références y a-t-il au catalogue ?',
      'Affiche tout le catalogue produits',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(fini|finit|epuise|rupture|stock bas|marge|rentab|valeur|combien coute|prix de)\b/.test(q)) {
        return 0.1;
      }
      if (/\b(catalogue|liste.*produit|tous les produits|references|articles en boutique)\b/.test(q)) {
        return 0.9;
      }
      if (/\b(combien de.*(produit|article|reference))\b/.test(q)) {
        return 0.88;
      }
      if (/\b(produit|article)s?\b/.test(q) && /\b(affiche|montre|voir|liste)\b/.test(q)) {
        return 0.75;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      const products = readBoutiqueRows(ctx.snap.boutique.id, ctx.snap.products, 'product');
      const matched = resolveProduct(text, products);
      if (matched.status === 'matched' && /\b(prix|coute|combien|stock de|detail)\b/.test(q)) {
        return null;
      }
      if (/\b(catalogue|produit|produits|article|articles|reference|references)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      if (products.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun produit n'est encore enregistré dans le catalogue de ${snap.boutique.name}.`,
        };
      }
      const lines = products.map((p) => {
        const flag =
          p.quantity <= 0 ? ' [FINI]' : p.quantity <= p.alertThreshold ? ' [STOCK BAS]' : '';
        return `• ${p.name} (${p.category}) : ${safeNonNegInt(p.quantity)} u · vente ${formatFCFA(p.sellingPrice)}${flag}`;
      });
      const categories = Array.from(new Set(products.map((p) => p.category)));
      const limited = limitLines(
        lines,
        10,
        `Catalogue de ${snap.boutique.name} (${products.length} référence(s), ${categories.length} catégorie(s)) :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { count: products.length, categories, lines: limited.lines },
        sources: [`Catalogue produits (${products.length})`],
        rowsUsed: products.length,
      };
    },
  };
}

function makeProductLookupTool(): ShopTool<{ query: string }> {
  return {
    name: 'products.lookup',
    entities: ['product'],
    description: 'Consulte le prix, le coût d’achat, le stock disponible et la marge unitaire d’un produit précis.',
    samples: [
      'Quel est le prix de Pagne Wax Prestige ?',
      'Combien coûte Boubou Brodé Royal ?',
      'Donne les détails sur Foulard Faso Dan Fani',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(qui a achete|acheteurs|a quel client|vendu a)\b/.test(q)) return 0;
      if (/\b(combien coute|quel est le prix|tarif de|details? sur|infos? sur|stock de)\b/.test(q)) {
        return 0.92;
      }
      if (/\b(prix|coute|tarif|detail|stock|reste)\b/.test(q)) {
        return 0.68;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(qui a achete|acheteurs|marge|valeur|catalogue|tous les)\b/.test(q)) return null;
      const products = readBoutiqueRows(ctx.snap.boutique.id, ctx.snap.products, 'product');
      const hasProductIntent = /\b(prix|coute|tarif|detail|details|stock|reste|produit|article)\b/.test(q);
      const match = resolveProduct(text, products);
      if (match.status === 'matched' || match.status === 'ambiguous') {
        return { query: text };
      }
      if (hasProductIntent && /\b(de|du|des|sur|le|la|un)\b/.test(q) && q.split(' ').length >= 3) {
        return { query: text };
      }
      return null;
    },
    run(snap, params): ToolResult {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      const match = resolveProduct(params.query, products);

      if (match.status === 'none') {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun produit de ${snap.boutique.name} ne correspond à cette recherche. Vérifiez le nom dans votre catalogue (${products.length} article(s)).`,
        };
      }

      if (match.status === 'ambiguous') {
        const names = match.candidates.map((c) => `« ${c.name} »`).join(', ');
        return {
          ok: false,
          reason: 'ambiguous',
          text: `Plusieurs produits correspondent : ${names}. Précisez le nom exact de l'article.`,
        };
      }

      const p: BoutikaProduct = match.product;
      const unitMargin = safeNonNegInt(p.sellingPrice) - safeNonNegInt(p.costPrice);
      const marginPct = p.sellingPrice > 0 ? Math.round((unitMargin / p.sellingPrice) * 100) : 0;
      const statusText =
        p.quantity <= 0
          ? 'Rupture totale (0 en stock)'
          : p.quantity <= p.alertThreshold
            ? `Stock bas (${p.quantity} <= seuil ${p.alertThreshold})`
            : `Disponible (${p.quantity} unité(s))`;

      const lines = [
        `• Catégorie : ${p.category}`,
        `• Prix de vente : ${formatFCFA(p.sellingPrice)}`,
        `• Coût d'achat : ${formatFCFA(p.costPrice)}`,
        `• Marge unitaire : +${formatFCFA(unitMargin)} (${marginPct} %)`,
        `• Stock actuel : ${statusText}`,
      ];

      return {
        ok: true,
        text: `Fiche produit « ${p.name} » :\n${lines.join('\n')}`,
        data: { productId: p.id, sellingPrice: p.sellingPrice, costPrice: p.costPrice, quantity: p.quantity, unitMargin },
        sources: [`Catalogue · ${p.name}`],
        rowsUsed: 1,
      };
    },
  };
}

function makeOutOfStockTool(): ShopTool<Record<string, never>> {
  return {
    name: 'products.out_of_stock',
    entities: ['product'],
    description: 'Liste les produits finis (stock = 0) et les articles en alerte sous le seuil minimum.',
    samples: [
      'Quel produit est fini ou épuisé ?',
      'Quels articles sont en rupture de stock ?',
      'Y a-t-il des produits en stock bas ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(fini|finit|epuise|rupture|stock bas|alerte|seuil|manque|presque fini|zero en stock)\b/.test(q)) {
        return 0.94;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      return /\b(fini|finit|epuise|rupture|stock bas|alerte|seuil|manque|presque fini|zero)\b/.test(q)
        ? {}
        : null;
    },
    run(snap) {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      if (products.length === 0) {
        return { ok: false, reason: 'no_data', text: 'Votre catalogue ne contient aucun produit.' };
      }

      const outOfStock = products.filter((p) => p.quantity <= 0);
      const lowStock = products.filter((p) => p.quantity > 0 && p.quantity <= p.alertThreshold);

      if (outOfStock.length === 0 && lowStock.length === 0) {
        return {
          ok: true,
          text: `Aucun produit n'est fini (0 en stock) ni sous le seuil d'alerte actuellement dans ${snap.boutique.name}.`,
          data: { outOfStock: [], lowStock: [] },
          sources: [`Catalogue produits (${products.length})`],
          rowsUsed: products.length,
        };
      }

      const allLines: string[] = [
        ...outOfStock.map((p) => `• ${p.name} : 0 en stock [FINI / ÉPUISÉ]`),
        ...lowStock.map((p) => `• ${p.name} : ${p.quantity} restant(s) (seuil : ${p.alertThreshold}) [STOCK BAS]`),
      ];

      const limited = limitLines(
        allLines,
        10,
        `Produits finis (${outOfStock.length}) et en stock bas (${lowStock.length}) — ${snap.boutique.name} :`,
      );

      return {
        ok: true,
        text: limited.displayText,
        data: {
          outOfStockCount: outOfStock.length,
          lowStockCount: lowStock.length,
          lines: limited.lines,
        },
        sources: [`Catalogue produits (${products.length})`],
        rowsUsed: products.length,
      };
    },
  };
}

function makeStockValueTool(): ShopTool<Record<string, never>> {
  return {
    name: 'products.stock_value',
    entities: ['product'],
    description: 'Calcule la valeur totale du stock (coût d’achat et chiffre d’affaires potentiel) et le total d’unités.',
    samples: [
      'Quelle est la valeur totale de mon stock ?',
      'Combien vaut tout mon stock au prix d’achat ?',
      'Combien d’unités de stock j’ai au total ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(valeur.*stock|vaut.*stock|unites.*stock|stock.*total|capital.*stock)\b/.test(q)) {
        return 0.93;
      }
      if (q.includes('stock') && (q.includes('valeur') || q.includes('vaut') || q.includes('unites'))) {
        return 0.9;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (q.includes('stock') && /\b(valeur|vaut|unites|total|capital)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      if (products.length === 0) {
        return { ok: false, reason: 'no_data', text: 'Aucun produit enregistré pour évaluer le stock.' };
      }

      let totalUnits = 0;
      let totalCost = 0;
      let totalRetail = 0;
      for (const p of products) {
        const qty = safeNonNegInt(p.quantity);
        totalUnits += qty;
        totalCost += qty * safeNonNegInt(p.costPrice);
        totalRetail += qty * safeNonNegInt(p.sellingPrice);
      }
      const potentialMargin = totalRetail - totalCost;

      return {
        ok: true,
        text: `Valeur exacte du stock (${snap.boutique.name}) :\n• Références : ${products.length} (${totalUnits} unité(s) au total)\n• Valeur au prix d'achat : ${formatFCFA(totalCost)}\n• Valeur potentielle à la vente : ${formatFCFA(totalRetail)}\n• Marge brute latente sur le stock : +${formatFCFA(potentialMargin)}`,
        data: { totalUnits, totalCost, totalRetail, potentialMargin },
        sources: [`Catalogue produits (${products.length})`],
        rowsUsed: products.length,
      };
    },
  };
}

function makeTopMarginProductsTool(): ShopTool<Record<string, never>> {
  return {
    name: 'products.top_margin',
    entities: ['product'],
    description: 'Classe les produits du catalogue selon leur marge unitaire en F CFA et en pourcentage.',
    samples: [
      'Quels produits ont la meilleure marge ?',
      'Quel article me rapporte le plus de marge unitaire ?',
      'Classe mes produits par rentabilité unitaire',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(marge unitaire|meilleure marge|plus de marge|rentabilite unitaire)\b/.test(q)) {
        return 0.92;
      }
      if ((q.includes('produit') || q.includes('article')) && /\b(marge|rentab)/.test(q)) {
        return 0.88;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (
        (/\b(produit|produits|article|articles)\b/.test(q) && /\b(marge|marges|rentab)/.test(q)) ||
        /\bmarge unitaire\b/.test(q)
      ) {
        return {};
      }
      return null;
    },
    run(snap) {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      if (products.length === 0) {
        return { ok: false, reason: 'no_data', text: 'Aucun produit enregistré dans le catalogue.' };
      }
      const ranked = [...products]
        .map((p) => {
          const margin = safeNonNegInt(p.sellingPrice) - safeNonNegInt(p.costPrice);
          const pct = p.sellingPrice > 0 ? Math.round((margin / p.sellingPrice) * 100) : 0;
          return { p, margin, pct };
        })
        .sort((a, b) => b.margin - a.margin || b.pct - a.pct);

      const lines = ranked.map(
        ({ p, margin, pct }, idx) =>
          `${idx + 1}. ${p.name} : +${formatFCFA(margin)}/u (${pct} % · vente ${formatFCFA(p.sellingPrice)} / achat ${formatFCFA(p.costPrice)})`,
      );
      const limited = limitLines(lines, 10, `Classement des marges unitaires (${snap.boutique.name}) :`);
      return {
        ok: true,
        text: limited.displayText,
        data: { lines: limited.lines },
        sources: [`Catalogue produits (${products.length})`],
        rowsUsed: products.length,
      };
    },
  };
}

export const PRODUCTS_TOOLS: readonly ShopTool<unknown>[] = [
  makeProductsListTool() as ShopTool<unknown>,
  makeProductLookupTool() as ShopTool<unknown>,
  makeOutOfStockTool() as ShopTool<unknown>,
  makeStockValueTool() as ShopTool<unknown>,
  makeTopMarginProductsTool() as ShopTool<unknown>,
];
