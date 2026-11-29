import {
  formatFCFA,
  isIsoInPeriod,
  limitLines,
  normalizeText,
  ParsedPeriod,
  parsePeriod,
  readBoutiqueRows,
} from './extractors';
import type { ShopTool } from './types';

function makeStockMovementsTool(): ShopTool<{ period: ParsedPeriod; typeFilter?: string }> {
  return {
    name: 'stock.movements',
    entities: ['stockMovement', 'product'],
    description: 'Consulte l’historique des mouvements de stock (entrées, sorties, ventes, annulations).',
    samples: [
      'Quels sont les derniers mouvements de stock ?',
      'Historique des entrées et sorties de stock',
      'Montre les mouvements de stock récents',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(mouvement|mouvements)\b/.test(q) && (q.includes('stock') || q.includes('dernier') || q.includes('historique'))) {
        return 0.93;
      }
      if (/\b(entrees et sorties|historique.*stock)\b/.test(q)) {
        return 0.9;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(mouvement|mouvements|entrees et sorties)\b/.test(q) || (q.includes('historique') && q.includes('stock'))) {
        const typeFilter = q.includes('entree') && !q.includes('sortie')
          ? 'Entrée'
          : q.includes('sortie') && !q.includes('entree')
            ? 'Sortie'
            : undefined;
        return { period: parsePeriod(text, ctx.today), typeFilter };
      }
      return null;
    },
    run(snap, params) {
      const movements = readBoutiqueRows(snap.boutique.id, snap.movements, 'stockMovement');
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');

      const filtered = movements.filter((m) => {
        if (!isIsoInPeriod(m.createdAt, params.period)) return false;
        if (params.typeFilter && m.type !== params.typeFilter) return false;
        return true;
      });

      if (filtered.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun mouvement de stock enregistré pour la période (${params.period.label}) dans ${snap.boutique.name}.`,
        };
      }

      const lines = filtered.map(
        (m) =>
          `• ${m.createdAt} — ${m.type} : ${m.productName} (${m.quantityDelta > 0 ? '+' : ''}${m.quantityDelta}) · ${m.reason}`,
      );
      const limited = limitLines(
        lines,
        10,
        `Mouvements de stock (${filtered.length} sur ${products.length} référence(s)) :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { count: filtered.length, lines: limited.lines },
        sources: [`Mouvements de stock (${filtered.length})`, `Catalogue (${products.length})`],
        rowsUsed: filtered.length,
      };
    },
  };
}

function makeReorderAdviceTool(): ShopTool<Record<string, never>> {
  return {
    name: 'stock.reorder_advice',
    entities: ['product', 'stockMovement', 'supplier'],
    description: 'Identifie les articles à renouveler en priorité et associe le fournisseur correspondant.',
    samples: [
      'Quelles marchandises dois-je renouveler en priorité ?',
      'Quoi commander pour le réassort ?',
      'Quels produits nécessitent un réapprovisionnement ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(renouvel|reassort|reapprovision|commander.*stock|quoi commander|priorite.*stock)/.test(q)) {
        return 0.93;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      return /\b(renouvel|reassort|reapprovision)/.test(q) || (q.includes('commander') && !q.includes('client'))
        ? {}
        : null;
    },
    run(snap) {
      const products = readBoutiqueRows(snap.boutique.id, snap.products, 'product');
      const movements = readBoutiqueRows(snap.boutique.id, snap.movements, 'stockMovement');
      const suppliers = readBoutiqueRows(snap.boutique.id, snap.suppliers, 'supplier');

      const toReorder = products
        .filter((p) => p.quantity <= p.alertThreshold)
        .sort((a, b) => a.quantity - b.quantity);

      if (toReorder.length === 0) {
        return {
          ok: true,
          text: `Aucun réassort urgent : tous vos produits sont au-dessus de leur seuil d'alerte (${products.length} référence(s)).`,
          data: { toReorder: [] },
          sources: [`Catalogue (${products.length})`, `Mouvements (${movements.length})`, `Fournisseurs (${suppliers.length})`],
          rowsUsed: products.length,
        };
      }

      const lines = toReorder.map((p) => {
        const lastIn = movements.find((m) => m.productId === p.id && m.type === 'Entrée');
        const sup = suppliers.find((s) => {
          const pNorm = normalizeText(p.name);
          const sNorm = normalizeText(`${s.specialty} ${s.lastProductDelivered}`);
          return pNorm.split(' ').some((w) => w.length >= 4 && sNorm.includes(w));
        });
        const supInfo = sup ? ` · Fournisseur : ${sup.name} (${sup.phone})` : '';
        const lastInfo = lastIn ? ` · Dernière entrée : ${lastIn.createdAt}` : '';
        return `• ${p.name} : ${p.quantity} restant(s) (seuil ${p.alertThreshold}, achat ${formatFCFA(p.costPrice)}/u)${supInfo}${lastInfo}`;
      });

      const limited = limitLines(
        lines,
        10,
        `Priorités de réapprovisionnement (${toReorder.length} article(s)) :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { count: toReorder.length, lines: limited.lines },
        sources: [
          `Catalogue (${products.length})`,
          `Mouvements (${movements.length})`,
          `Fournisseurs (${suppliers.length})`,
        ],
        rowsUsed: toReorder.length + suppliers.length,
      };
    },
  };
}

export const STOCK_TOOLS: readonly ShopTool<unknown>[] = [
  makeStockMovementsTool() as ShopTool<unknown>,
  makeReorderAdviceTool() as ShopTool<unknown>,
];
