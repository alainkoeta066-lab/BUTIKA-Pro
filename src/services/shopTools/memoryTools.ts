import {
  limitLines,
  normalizeText,
  readBoutiqueRows,
  tokenize,
} from './extractors';
import type { ShopTool } from './types';

function makeRulesPreferencesTool(): ShopTool<{ topic?: string }> {
  return {
    name: 'memory.rules_preferences',
    entities: ['memory', 'boutiqueProfile'],
    description: 'Restitue les règles commerciales, conditions de livraison, remises et notes conversationnelles en mémoire.',
    samples: [
      'Quelles sont mes règles et préférences enregistrées ?',
      'Rappelle-moi mes conditions de livraison',
      'Quel est le plafond de remise pour les clients fidèles ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(fournisseur.*livre|document|documents|catalogue importe|tarif fournisseur)\b/.test(q)) {
        return 0.1;
      }
      if (/\b(regles?|preferences?|conditions de livraison|plafond de remise|politique de livraison|memoire)\b/.test(q)) {
        return 0.93;
      }
      if (/\b(livraison|remise|reduction)\b/.test(q) && /\b(condition|regle|rappelle|plafond|gratuit|prix|cout)\b/.test(q)) {
        return 0.9;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(document|documents|catalogue importe|tarif fournisseur)\b/.test(q)) return null;
      if (
        /\b(regle|regles|preference|preferences|conditions de livraison|politique de livraison|plafond de remise|remise|memoire)\b/.test(
          q,
        )
      ) {
        const topic = q.includes('livraison')
          ? 'livraison'
          : q.includes('remise') || q.includes('reduction')
            ? 'remise'
            : undefined;
        return { topic };
      }
      return null;
    },
    run(snap, params) {
      const memories = readBoutiqueRows(snap.boutique.id, snap.memories, 'memory').filter(
        (m) => !m.archived && (m.category === 'preferences' || m.category === 'conversational'),
      );

      const filtered = params.topic
        ? memories.filter((m) => normalizeText(`${m.title} ${m.content}`).includes(params.topic ?? ''))
        : memories;
      const list = filtered.length > 0 ? filtered : memories;

      if (list.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune règle ou préférence active enregistrée pour ${snap.boutique.name}.`,
        };
      }

      const lines = list.map((m) => `• ${m.title} : ${m.content} (${m.confidence})`);
      const limited = limitLines(
        lines,
        10,
        `Règles & mémoire commerciale de ${snap.boutique.name} (${list.length}) :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { count: list.length, lines: limited.lines },
        sources: [`Mémoire active (${list.length})`, `Profil ${snap.boutique.name}`],
        rowsUsed: list.length,
      };
    },
  };
}

function makeDocumentsSearchTool(): ShopTool<{ query: string }> {
  return {
    name: 'memory.documents_search',
    entities: ['memory'],
    description: 'Recherche et liste les documents importés (catalogues PDF, listes de prix fournisseurs) en mémoire.',
    samples: [
      'Quels documents sont enregistrés dans la mémoire ?',
      'Que contient le tarif fournisseur importé ?',
      'Cherche dans mes catalogues et documents importés',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(documents?|catalogue importe|tarif fournisseur|fichier.? importe)\b/.test(q)) {
        return 0.94;
      }
      if (q.includes('importe') && (q.includes('memoire') || q.includes('pdf') || q.includes('catalogue'))) {
        return 0.92;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(document|documents|tarif fournisseur|catalogue importe|catalogues)\b/.test(q) || (q.includes('importe') && q.includes('memoire'))) {
        return { query: text };
      }
      return null;
    },
    run(snap, params) {
      const docs = readBoutiqueRows(snap.boutique.id, snap.memories, 'memory').filter(
        (m) => !m.archived && m.category === 'documentary',
      );
      if (docs.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun document importé n'est enregistré dans la mémoire de ${snap.boutique.name}.`,
        };
      }

      const qTokens = tokenize(params.query).filter(
        (t) =>
          t.length >= 4 &&
          !['document', 'documents', 'enregistres', 'memoire', 'importe', 'importes', 'contient', 'cherche', 'dans'].includes(t),
      );
      const matched =
        qTokens.length > 0
          ? docs.filter((d) => {
              const hay = normalizeText(`${d.title} ${d.content} ${d.documentMeta?.fileName ?? ''}`);
              return qTokens.some((t) => hay.includes(t));
            })
          : docs;
      const list = matched.length > 0 ? matched : docs;

      const lines = list.map(
        (d) =>
          `• ${d.title}${d.documentMeta ? ` (${d.documentMeta.fileName}, ${d.documentMeta.sizeLabel})` : ''} : ${d.content}`,
      );
      const limited = limitLines(
        lines,
        10,
        `Documents en mémoire (${list.length}) :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { count: list.length, lines: limited.lines },
        sources: [`Mémoire documentaire (${list.length})`],
        rowsUsed: list.length,
      };
    },
  };
}

export const MEMORY_TOOLS: readonly ShopTool<unknown>[] = [
  makeRulesPreferencesTool() as ShopTool<unknown>,
  makeDocumentsSearchTool() as ShopTool<unknown>,
];
