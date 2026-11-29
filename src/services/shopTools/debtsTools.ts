import { summarizeClientDebts } from '../../utils/credits';
import {
  formatFCFA,
  limitLines,
  normalizeText,
  readBoutiqueRows,
  safeNonNegInt,
} from './extractors';
import type { ShopTool, ToolResult } from './types';

function makeDebtsStatusTool(): ShopTool<Record<string, never>> {
  return {
    name: 'debts.status',
    entities: ['client', 'sale'],
    description: 'Calcule le total des créances et dettes clients à encaisser ainsi que les ventes à crédit en cours.',
    samples: [
      'Quels clients ont des dettes ou crédits ?',
      'Combien de créances clients me restent à encaisser ?',
      'Montre les ventes à crédit impayées',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(credits? ia|quota)\b/.test(q)) return 0;
      if (/\b(dette|dettes|creance|creances|a credit|impaye|impayes|impayees|qui me doit|doit combien)\b/.test(q)) {
        return 0.94;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(credits? ia|quota)\b/.test(q)) return null;
      if (/\b(dette|dettes|creance|creances|a credit|impaye|impayes|impayees|qui me doit|doit combien)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap): ToolResult {
      const clients = readBoutiqueRows(snap.boutique.id, snap.clients, 'client');
      const sales = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale');
      const summary = summarizeClientDebts(clients, sales);

      if (summary.totalDebt === 0 && summary.creditSalesCount === 0) {
        return {
          ok: true,
          text: `Aucun crédit client impayé dans ${snap.boutique.name} (0 F CFA à encaisser).`,
          data: summary,
          sources: [`Clients (${clients.length})`, `Ventes (${sales.length})`],
          rowsUsed: clients.length + sales.length,
        };
      }

      const lines: string[] = summary.debtors.map((c, idx) => {
        const contact = c.phone ? c.phone : 'tél. non renseigné';
        return `${idx + 1}. ${c.name} (${contact}) : ${formatFCFA(safeNonNegInt(c.creditBalance))} à encaisser`;
      });

      if (lines.length === 0 && summary.creditSalesCount > 0) {
        const creditSales = sales.filter(
          (s) => s.status === 'Validée' && s.paymentMethod === 'Crédit client',
        );
        for (let i = 0; i < creditSales.length; i += 1) {
          const s = creditSales[i];
          const rem = safeNonNegInt(s.creditRemaining ?? s.total);
          lines.push(
            `${i + 1}. ${s.clientName} (#${s.id}, ${s.createdAt}) : ${formatFCFA(rem)} sur ${formatFCFA(s.total)}`,
          );
        }
      }

      const header = `Créances clients à encaisser (${summary.debtors.length} client(s)) : ${formatFCFA(summary.totalDebt)}`;
      const footer =
        summary.creditSalesCount > 0
          ? `Ventes à crédit validées : ${summary.creditSalesCount} (reste cumulé sur ventes : ${formatFCFA(summary.creditSalesTotal)}).`
          : undefined;
      const limited = limitLines(lines, 10, header, footer);

      return {
        ok: true,
        text: limited.displayText,
        data: summary,
        sources: [`Clients (${clients.length})`, `Ventes (${sales.length})`],
        rowsUsed: summary.debtors.length + summary.creditSalesCount,
      };
    },
  };
}

export const DEBTS_TOOLS: readonly ShopTool<unknown>[] = [
  makeDebtsStatusTool() as ShopTool<unknown>,
];
