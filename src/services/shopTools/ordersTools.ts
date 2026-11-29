import {
  formatFCFA,
  limitLines,
  normalizeText,
  readBoutiqueRows,
  safeNonNegInt,
} from './extractors';
import type { ShopTool } from './types';

function makePendingOrdersTool(): ShopTool<Record<string, never>> {
  return {
    name: 'orders.pending',
    entities: ['order'],
    description: 'Liste les commandes clients en cours (En attente ou En préparation) et leur montant total.',
    samples: [
      'Quelles commandes sont en attente ou en préparation ?',
      'Fais le point sur les commandes en cours',
      'Combien de commandes reste-t-il à livrer ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(commande|commandes)\b/.test(q) && /\b(attente|preparation|en cours|a livrer|reste|traiter)\b/.test(q)) {
        return 0.94;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(commande|commandes)\b/.test(q) && /\b(attente|preparation|en cours|a livrer|reste|traiter)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const orders = readBoutiqueRows(snap.boutique.id, snap.orders, 'order');
      const pending = orders.filter((o) => o.status === 'En attente' || o.status === 'En préparation');
      if (pending.length === 0) {
        return {
          ok: true,
          text: `Aucune commande en attente ni en préparation actuellement (${orders.length} commande(s) au total).`,
          data: { pendingCount: 0, totalValue: 0 },
          sources: [`Commandes (${orders.length})`],
          rowsUsed: orders.length,
        };
      }

      const pendingTotal = pending.reduce((sum, o) => sum + safeNonNegInt(o.total), 0);
      const lines = pending.map(
        (o) =>
          `• #${o.id} — ${o.clientName} (${o.clientPhone}) : ${formatFCFA(o.total)} · ${o.status} (${o.paymentMethod})`,
      );
      const limited = limitLines(
        lines,
        10,
        `Commandes en cours : ${pending.length} dossier(s) pour ${formatFCFA(pendingTotal)} :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { pendingCount: pending.length, totalValue: pendingTotal, lines: limited.lines },
        sources: [`Commandes (${orders.length})`],
        rowsUsed: pending.length,
      };
    },
  };
}

function makeOrdersListTool(): ShopTool<{ statusFilter?: 'Livrée' | 'Annulée' }> {
  return {
    name: 'orders.list',
    entities: ['order', 'client'],
    description: 'Liste l’ensemble des commandes ou filtre les commandes déjà livrées ou annulées.',
    samples: [
      'Liste toutes les commandes clients',
      'Quelles commandes ont déjà été livrées ?',
      'Historique complet des commandes',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(attente|preparation|en cours|a livrer|reste|prepare)\b/.test(q)) return 0.1;
      if (/\b(liste.*commandes?|toutes les commandes|historique.*commandes?|commandes? livrees?|commandes? annulees?)\b/.test(q)) {
        return 0.92;
      }
      if (/\b(commande|commandes)\b/.test(q)) {
        return 0.65;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(attente|preparation|en cours|a livrer|prepare)\b/.test(q)) return null;
      if (/\b(commande|commandes)\b/.test(q)) {
        if (/\blivree?s?\b/.test(q)) return { statusFilter: 'Livrée' };
        if (/\bannulee?s?\b/.test(q)) return { statusFilter: 'Annulée' };
        return {};
      }
      return null;
    },
    run(snap, params) {
      const orders = readBoutiqueRows(snap.boutique.id, snap.orders, 'order');
      const clients = readBoutiqueRows(snap.boutique.id, snap.clients, 'client');
      const filtered = params.statusFilter
        ? orders.filter((o) => o.status === params.statusFilter)
        : orders;

      if (filtered.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: params.statusFilter
            ? `Aucune commande avec le statut « ${params.statusFilter} » dans ${snap.boutique.name}.`
            : `Aucune commande enregistrée dans ${snap.boutique.name}.`,
        };
      }

      const totalVal = filtered.reduce((sum, o) => sum + safeNonNegInt(o.total), 0);
      const lines = filtered.map(
        (o) =>
          `• #${o.id} (${o.createdAt}) — ${o.clientName} : ${formatFCFA(o.total)} · ${o.status}`,
      );
      const limited = limitLines(
        lines,
        10,
        `${params.statusFilter ? `Commandes (${params.statusFilter})` : 'Toutes les commandes'} : ${filtered.length} pour ${formatFCFA(totalVal)} :`,
      );
      return {
        ok: true,
        text: limited.displayText,
        data: { count: filtered.length, totalVal, lines: limited.lines },
        sources: [`Commandes (${orders.length})`, `Clients (${clients.length})`],
        rowsUsed: filtered.length,
      };
    },
  };
}

export const ORDERS_TOOLS: readonly ShopTool<unknown>[] = [
  makePendingOrdersTool() as ShopTool<unknown>,
  makeOrdersListTool() as ShopTool<unknown>,
];
