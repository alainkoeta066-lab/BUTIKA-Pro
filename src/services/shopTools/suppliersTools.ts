import {
  limitLines,
  normalizeText,
  readBoutiqueRows,
  tokenize,
} from './extractors';
import type { ShopTool } from './types';

function makeSuppliersListTool(): ShopTool<Record<string, never>> {
  return {
    name: 'suppliers.list',
    entities: ['supplier'],
    description: 'Affiche la liste de tous les fournisseurs de la boutique avec ville, spécialité et contact.',
    samples: [
      'Liste tous mes fournisseurs',
      'Donne les contacts de mes fournisseurs',
      'Avec quels fournisseurs je travaille ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(qui fournit|quel fournisseur.*livre|numero du fournisseur de|dernier.*fournisseur|tarif fournisseur)\b/.test(q)) {
        return 0.2;
      }
      if (/\b(liste.*fournisseurs?|tous mes fournisseurs?|contacts?.*fournisseurs?|avec quels fournisseurs?)\b/.test(q)) {
        return 0.94;
      }
      if (q.includes('fournisseur') && !q.includes('tarif')) {
        return 0.65;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(qui fournit|dernier|derniers|tarif fournisseur|sacs|pagnes|dan fani|foulard|boubou)\b/.test(q)) {
        return null;
      }
      if (/\b(fournisseur|fournisseurs)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const suppliers = readBoutiqueRows(snap.boutique.id, snap.suppliers, 'supplier');
      if (suppliers.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun fournisseur enregistré pour ${snap.boutique.name}.`,
        };
      }

      const lines = suppliers.map(
        (s) =>
          `• ${s.name} (${s.city} · ${s.phone}) — Spécialité : ${s.specialty} · dernier article : ${s.lastProductDelivered} le ${s.lastDeliveryDate}`,
      );
      const limited = limitLines(lines, 10, `Fournisseurs de ${snap.boutique.name} (${suppliers.length}) :`);

      return {
        ok: true,
        text: limited.displayText,
        data: { count: suppliers.length, lines: limited.lines },
        sources: [`Fournisseurs (${suppliers.length})`],
        rowsUsed: suppliers.length,
      };
    },
  };
}

function makeSuppliersLookupTool(): ShopTool<{ query: string }> {
  return {
    name: 'suppliers.lookup',
    entities: ['supplier', 'stockMovement', 'memory'],
    description: 'Trouve le fournisseur d’un article ou spécialité avec l’historique de livraison et documents associés.',
    samples: [
      'Quel fournisseur m’a livré mes derniers pagnes ?',
      'Qui fournit les sacs en cuir ?',
      'Quel est le numéro du fournisseur de Dan Fani ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(qui fournit|quel fournisseur.*livre|numero du fournisseur|fournisseur de)\b/.test(q)) {
        return 0.95;
      }
      if (q.includes('fournisseur') && /\b(pagne|pagnes|sac|sacs|cuir|dan fani|boubou|livre|livraison)\b/.test(q)) {
        return 0.92;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(tarif fournisseur|document|documents)\b/.test(q)) return null;
      if (/\b(fournisseur|fournit)\b/.test(q)) {
        return { query: text };
      }
      return null;
    },
    run(snap, params) {
      const suppliers = readBoutiqueRows(snap.boutique.id, snap.suppliers, 'supplier');
      const movements = readBoutiqueRows(snap.boutique.id, snap.movements, 'stockMovement');
      const memories = readBoutiqueRows(snap.boutique.id, snap.memories, 'memory').filter((m) => !m.archived);

      const qTokens = tokenize(params.query).filter(
        (t) => t.length >= 3 && !['fournisseur', 'fournit', 'livre', 'dernier', 'derniers', 'numero', 'quel'].includes(t),
      );

      const matched = suppliers.filter((s) => {
        const hay = normalizeText(`${s.name} ${s.specialty} ${s.lastProductDelivered} ${s.city}`);
        return qTokens.some((t) => hay.includes(t) || (t.endsWith('s') && hay.includes(t.slice(0, -1))));
      });

      if (matched.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun fournisseur correspondant trouvé parmi vos ${suppliers.length} fiche(s) enregistrée(s).`,
        };
      }

      const lines = matched.map(
        (s) =>
          `• ${s.name} (${s.city} · Tél : ${s.phone}) — Spécialité : ${s.specialty} · Dernière livraison : ${s.lastProductDelivered} le ${s.lastDeliveryDate}`,
      );

      const docMatches = memories.filter((m) => {
        const hay = normalizeText(`${m.title} ${m.content}`);
        return matched.some((s) =>
          tokenize(s.name).some((w) => w.length >= 5 && hay.includes(w)),
        );
      });

      const entryMovements = movements.filter((m) => m.type === 'Entrée');
      if (docMatches.length > 0) {
        for (const doc of docMatches) {
          lines.push(`• Note documentaire (${doc.title}) : ${doc.content}`);
        }
      }
      if (entryMovements.length > 0) {
        lines.push(`• Dernière entrée en stock : ${entryMovements[0].productName} (+${entryMovements[0].quantityDelta}) le ${entryMovements[0].createdAt}`);
      }

      const limited = limitLines(lines, 10, `Fournisseur(s) trouvé(s) (${matched.length}) :`);
      return {
        ok: true,
        text: limited.displayText,
        data: { count: matched.length, lines: limited.lines },
        sources: [
          `Fournisseurs (${matched.length})`,
          ...(docMatches.length > 0 ? [`Mémoire documentaire (${docMatches.length})`] : []),
          ...(entryMovements.length > 0 ? [`Mouvements (${entryMovements.length})`] : []),
        ],
        rowsUsed: matched.length + docMatches.length,
      };
    },
  };
}

export const SUPPLIERS_TOOLS: readonly ShopTool<unknown>[] = [
  makeSuppliersListTool() as ShopTool<unknown>,
  makeSuppliersLookupTool() as ShopTool<unknown>,
];
