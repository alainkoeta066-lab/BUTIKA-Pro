import { assertNever, type BilanPeriod, type BilanReport, formatFCFA } from './bilan.ts';

export const WHATSAPP_MAX_CHARS = 1500;

export function normalizeBfPhone(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('00226') && digits.length === 13) {
    return `226${digits.slice(5)}`;
  }
  if (digits.startsWith('226') && digits.length === 11) {
    return digits;
  }
  if (digits.length === 8) {
    return `226${digits}`;
  }
  return null;
}

export function buildWhatsAppLink(phoneRaw: string, text: string): string | null {
  const normalized = normalizeBfPhone(phoneRaw);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

function periodTitle(period: BilanPeriod): string {
  switch (period.kind) {
    case 'day':
      return 'Bilan du jour';
    case 'month':
      return 'Bilan du mois';
    case 'year':
      return 'Bilan de l’année';
    default:
      return assertNever(period);
  }
}

function formatDeltaPct(deltaPct: number | null): string {
  if (deltaPct === null || !Number.isFinite(deltaPct)) return 'n/a';
  const sign = deltaPct > 0 ? '+' : '';
  return `${sign}${deltaPct} %`;
}

function formatTopLine(topProducts: BilanReport['topProducts'], limit: number): string {
  if (topProducts.length === 0 || limit <= 0) return 'aucun';
  const shown = topProducts.slice(0, limit).map((item) => `${item.name} (${item.quantity})`);
  if (topProducts.length > limit) {
    shown.push(`+${topProducts.length - limit}`);
  }
  return shown.join(', ');
}

function formatLowStockLine(lowStock: BilanReport['lowStock'], limit: number): string {
  if (lowStock.length === 0) return 'aucun';
  if (limit <= 0) return `${lowStock.length} article(s)`;
  const shown = lowStock
    .slice(0, limit)
    .map((item) => (item.isOut ? `${item.name} (rupture)` : `${item.name} (${item.quantity})`));
  if (lowStock.length > limit) {
    shown.push(`+${lowStock.length - limit} autre(s)`);
  }
  return shown.join(', ');
}

function renderExtraReport(report: BilanReport): string {
  return [
    `📅 *${periodTitle(report.period)}* (${report.label})`,
    `💰 Ventes : ${formatFCFA(report.revenue)} (${report.salesCount}) · Marge : ${formatFCFA(report.grossMargin)}`,
    `💸 Dépenses : ${formatFCFA(report.expenses)} · ✅ Bénéfice : ${formatFCFA(report.netProfit)}`,
  ].join('\n');
}

function renderMessageVariant(
  primary: BilanReport,
  extras: BilanReport[],
  ctx: { boutiqueName: string; isDemo: boolean },
  topLimit: number,
  lowStockLimit: number,
  includeDetails: boolean,
): string {
  const boutique = ctx.boutiqueName.trim().slice(0, 60) || 'Ma boutique';
  const lines: string[] = [
    `📊 *${periodTitle(primary.period)} : ${boutique}*`,
    primary.label,
    '',
    `💰 Ventes : ${formatFCFA(primary.revenue)} (${primary.salesCount} vente(s))`,
    `🧾 Panier moyen : ${formatFCFA(primary.averageBasket)}`,
    `📦 Marge brute : ${formatFCFA(primary.grossMargin)}${
      primary.unknownCostLines > 0 ? ' (bénéfice partiel)' : ''
    }`,
    `💸 Dépenses : ${formatFCFA(primary.expenses)}`,
    `✅ Bénéfice estimé : ${formatFCFA(primary.netProfit)}`,
    `📈 Par rapport à la période précédente : ${formatDeltaPct(primary.comparison.deltaPct)}`,
  ];

  if (includeDetails) {
    lines.push(`🏆 Top : ${formatTopLine(primary.topProducts, topLimit)}`);
    lines.push(`⚠️ Stock bas : ${formatLowStockLine(primary.lowStock, lowStockLimit)}`);
  }

  lines.push(`Annulations : ${primary.cancelledCount} (${formatFCFA(primary.cancelledAmount)})`);

  for (const extra of extras) {
    lines.push('');
    lines.push(renderExtraReport(extra));
  }

  if (ctx.isDemo) {
    lines.push('');
    lines.push('BOUTIKA-GESTION (démo : données fictives)');
  }

  return lines.join('\n');
}

export function formatBilanMessage(
  reports: BilanReport[],
  ctx: { boutiqueName: string; isDemo: boolean },
): string {
  const primary = reports[0];
  if (!primary) {
    return ctx.isDemo ? 'Aucun bilan disponible.\n\nBOUTIKA-GESTION (démo : données fictives)' : 'Aucun bilan disponible.';
  }

  const extras = reports.slice(1);
  const lowLimits = [primary.lowStock.length, 5, 3, 1, 0];
  const topLimits = [primary.topProducts.length, 2, 1, 0];

  for (const lowLim of lowLimits) {
    const msg = renderMessageVariant(primary, extras, ctx, primary.topProducts.length, lowLim, true);
    if (msg.length <= WHATSAPP_MAX_CHARS) return msg;
  }

  for (const topLim of topLimits) {
    const msg = renderMessageVariant(primary, extras, ctx, topLim, 0, true);
    if (msg.length <= WHATSAPP_MAX_CHARS) return msg;
  }

  const withoutDetails = renderMessageVariant(primary, extras, ctx, 0, 0, false);
  if (withoutDetails.length <= WHATSAPP_MAX_CHARS) return withoutDetails;

  const primaryOnly = renderMessageVariant(primary, [], ctx, 0, 0, false);
  if (primaryOnly.length <= WHATSAPP_MAX_CHARS) return primaryOnly;

  return primaryOnly.slice(0, WHATSAPP_MAX_CHARS);
}
