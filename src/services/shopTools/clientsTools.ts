import { lookupClientActivity } from '../../utils/boutiqueKnowledge';
import {
  formatFCFA,
  limitLines,
  normalizeText,
  readBoutiqueRows,
  resolveClient,
  safeNonNegInt,
} from './extractors';
import type { ShopTool, ToolResult } from './types';

function makeClientActivityTool(): ShopTool<{ query: string }> {
  return {
    name: 'clients.activity',
    entities: ['client', 'sale', 'order'],
    description: 'Vérifie si un client nommé a fait des achats ou commandes et liste exactement les articles achetés.',
    samples: [
      'Est-ce que le client Mariam Kaboré a fait ses achats et qu’a-t-elle acheté ?',
      'Est-ce que le client Ami a acheté quelque chose ?',
      'Historique des achats du client Issaka Traoré',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(regulier|fidele|meilleurs clients|tous mes clients|liste.*clients|dette|credit|creance)\b/.test(q)) {
        return 0.1;
      }
      if (/\b(client|cliente)\b/.test(q) && /\b(achat|achats|achete|commande|pris|paye|depense|historique)\b/.test(q)) {
        return 0.94;
      }
      if (/\b(est ce que.*achete|qu a t il achete|qu a t elle achete|achats de|achats du)\b/.test(q)) {
        return 0.92;
      }
      return 0;
    },
    parse(text, ctx) {
      const q = normalizeText(text);
      if (/\b(regulier|fidele|meilleurs clients|tous mes clients|liste.*clients|dette|credit|creance)\b/.test(q)) {
        return null;
      }
      const clients = readBoutiqueRows(ctx.snap.boutique.id, ctx.snap.clients, 'client');
      const sales = readBoutiqueRows(ctx.snap.boutique.id, ctx.snap.sales, 'sale');
      const orders = readBoutiqueRows(ctx.snap.boutique.id, ctx.snap.orders, 'order');
      const res = resolveClient(text, clients, sales, orders);

      if (res.status === 'matched' || res.status === 'ambiguous') {
        return { query: text };
      }
      if (res.status === 'none' && res.extractedName) {
        return { query: text };
      }
      return null;
    },
    run(snap, params): ToolResult {
      const clients = readBoutiqueRows(snap.boutique.id, snap.clients, 'client');
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const orders = readBoutiqueRows(snap.boutique.id, snap.orders, 'order');

      const res = resolveClient(params.query, clients, sales, orders);
      if (res.status === 'ambiguous') {
        return {
          ok: false,
          reason: 'ambiguous',
          text: `Plusieurs clients correspondent : ${res.candidates.join(', ')}. Précisez le nom complet.`,
        };
      }

      const searchName = res.status === 'matched' ? res.displayName : res.extractedName;
      if (!searchName) {
        return {
          ok: false,
          reason: 'no_data',
          text: 'Précisez le nom du client à vérifier.',
        };
      }

      const lookup = lookupClientActivity(searchName, { clients, sales, orders });
      if (lookup.matches.length === 0) {
        const known = clients.map((c) => c.name).slice(0, 5);
        return {
          ok: true,
          text: `Non, aucun client correspondant à « ${searchName} » n'a d'achat ni de commande enregistrée dans ${snap.boutique.name}.${known.length > 0 ? `\n\nClients enregistrés : ${known.join(', ')}.` : ''}`,
          data: { found: false, searchedName: searchName },
          sources: [`Clients (${clients.length})`, `Ventes (${sales.length})`, `Commandes (${orders.length})`],
          rowsUsed: clients.length + sales.length + orders.length,
        };
      }

      const allLines: string[] = [];
      let rowsUsed = 0;
      for (const entry of lookup.matches) {
        allLines.push(`Client : ${entry.displayName}`);
        if (entry.profile) {
          rowsUsed += 1;
          allLines.push(
            `• Fiche : ${entry.profile.phone} · ${entry.profile.city} (${entry.profile.ordersCount} visite(s), cumul fiche : ${formatFCFA(entry.profile.totalSpent)})`,
          );
        }
        if (entry.validatedSales.length > 0) {
          rowsUsed += entry.validatedSales.length;
          allLines.push(
            `• Achats validés : Oui (${entry.validatedSales.length} vente(s) pour ${formatFCFA(entry.totalSpentValidated)})`,
          );
          allLines.push(
            `• Articles achetés : ${entry.distinctItemsPurchased
              .map((i) => `${i.totalQuantity} × ${i.productName} (${formatFCFA(i.totalAmount)})`)
              .join(', ')}`,
          );
          for (const s of entry.validatedSales) {
            const itemsTxt = s.items.map((i) => `${i.quantity} × ${i.productName}`).join(', ');
            allLines.push(`  – ${s.dateTime} (#${s.saleId}, ${s.paymentMethod}) : ${itemsTxt} = ${formatFCFA(s.total)}`);
          }
        } else {
          allLines.push('• Achats validés : Aucun achat réglé dans les ventes.');
        }

        if (entry.orders.length > 0) {
          rowsUsed += entry.orders.length;
          allLines.push(`• Commandes : ${entry.orders.length}`);
          for (const o of entry.orders) {
            const itemsTxt = o.items.map((i) => `${i.quantity} × ${i.productName}`).join(', ');
            allLines.push(`  – ${o.dateTime} (#${o.orderId}, ${o.status}) : ${itemsTxt} = ${formatFCFA(o.total)}`);
          }
        }
      }

      const limited = limitLines(allLines, 10);
      return {
        ok: true,
        text: limited.displayText,
        data: { found: true, matchesCount: lookup.matches.length, lines: limited.lines },
        sources: [`Clients (${clients.length})`, `Ventes (${sales.length})`, `Commandes (${orders.length})`],
        rowsUsed,
      };
    },
  };
}

function makeTopAndRegularClientsTool(): ShopTool<{ mode: 'regular' | 'all' | 'top' }> {
  return {
    name: 'clients.top_and_regular',
    entities: ['client'],
    description: 'Liste les clients réguliers, les meilleurs clients par montant dépensé ou tout le répertoire clients.',
    samples: [
      'Quels clients achètent régulièrement chez moi ?',
      'Qui sont mes meilleurs clients ?',
      'Liste tous mes clients enregistrés',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(dette|credit|creance|commande|commandes)\b/.test(q)) return 0.1;
      if (/\b(regulier|fidele|meilleurs? clients?|tous mes clients|liste (?:de |des |tous )?(?:mes |les )?clients?|repertoire client)\b/.test(q)) {
        return 0.94;
      }
      if (q.includes('client') && /\b(achetent|regulier|combien de)\b/.test(q)) {
        return 0.85;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(dette|credit|creance|commande|commandes)\b/.test(q)) return null;
      if (/\b(regulier|fidele)\b/.test(q) || (q.includes('client') && q.includes('regulierement'))) {
        return { mode: 'regular' };
      }
      if (/\b(meilleurs?|top)\b/.test(q) && /\bclients?\b/.test(q)) {
        return { mode: 'top' };
      }
      if (/\b(liste (?:de |des |tous )?(?:mes |les )?clients?|tous mes clients|combien de clients|repertoire client)\b/.test(q)) {
        return { mode: 'all' };
      }
      return null;
    },
    run(snap, params) {
      const clients = readBoutiqueRows(snap.boutique.id, snap.clients, 'client');
      if (clients.length === 0) {
        return { ok: false, reason: 'no_data', text: `Aucun client enregistré dans ${snap.boutique.name}.` };
      }

      const sorted = [...clients].sort((a, b) => safeNonNegInt(b.totalSpent) - safeNonNegInt(a.totalSpent));
      const list = params.mode === 'regular' ? sorted.filter((c) => c.ordersCount >= 2) : sorted;

      if (list.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: 'Aucun client n’a encore au moins 2 achats enregistrés.',
        };
      }

      const lines = list.map(
        (c, i) =>
          `${i + 1}. ${c.name} (${c.city}) : ${c.ordersCount} achat(s) · ${formatFCFA(c.totalSpent)} · dernière visite ${c.lastVisit}`,
      );
      const header =
        params.mode === 'regular'
          ? `Clients réguliers (≥ 2 achats, ${list.length}) :`
          : params.mode === 'top'
            ? `Meilleurs clients (${list.length}) :`
            : `Répertoire clients (${list.length} fiche(s)) :`;
      const limited = limitLines(lines, 10, header);

      return {
        ok: true,
        text: limited.displayText,
        data: { count: list.length, lines: limited.lines },
        sources: [`Base clients (${clients.length})`],
        rowsUsed: list.length,
      };
    },
  };
}

export const CLIENTS_TOOLS: readonly ShopTool<unknown>[] = [
  makeClientActivityTool() as ShopTool<unknown>,
  makeTopAndRegularClientsTool() as ShopTool<unknown>,
];
