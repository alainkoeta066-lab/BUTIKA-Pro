import type { BoutikaClient, BoutikaSale, PaymentMethodBF } from '../types/boutika.ts';
import type { DateKey } from './bilan.ts';

function clampNonNegInt(n: unknown): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  const rounded = Math.round(n);
  return rounded > 0 ? rounded : 0;
}

export function calculateCreditSaleAmounts(
  total: number,
  paymentMethod: PaymentMethodBF,
  advancePaid: number = 0,
): { paidAmount: number; creditRemaining: number } {
  const safeTotal = clampNonNegInt(total);
  if (paymentMethod !== 'Crédit client') {
    return { paidAmount: safeTotal, creditRemaining: 0 };
  }
  const safeAdvance = Math.min(safeTotal, clampNonNegInt(advancePaid));
  return {
    paidAmount: safeAdvance,
    creditRemaining: Math.max(0, safeTotal - safeAdvance),
  };
}

export function applyClientSaleCreditDelta(
  client: BoutikaClient,
  params: { saleTotal: number; creditAdded: number; today: DateKey },
): BoutikaClient {
  const currentDebt = clampNonNegInt(client.creditBalance);
  const currentSpent = clampNonNegInt(client.totalSpent);
  const currentOrders = clampNonNegInt(client.ordersCount);

  return {
    ...client,
    ordersCount: currentOrders + 1,
    totalSpent: currentSpent + clampNonNegInt(params.saleTotal),
    creditBalance: currentDebt + clampNonNegInt(params.creditAdded),
    lastVisit: params.today,
  };
}

export function applyClientRepayment(
  client: BoutikaClient,
  amount: number,
  today: DateKey,
): { updatedClient: BoutikaClient; acceptedAmount: number } {
  const currentDebt = clampNonNegInt(client.creditBalance);
  const requested = clampNonNegInt(amount);
  const acceptedAmount = Math.min(currentDebt, requested);
  return {
    acceptedAmount,
    updatedClient: {
      ...client,
      creditBalance: Math.max(0, currentDebt - acceptedAmount),
      lastVisit: today,
    },
  };
}

export function reverseClientCreditOnSaleCancel(
  client: BoutikaClient,
  sale: BoutikaSale,
): BoutikaClient {
  const currentDebt = clampNonNegInt(client.creditBalance);
  const currentSpent = clampNonNegInt(client.totalSpent);
  const creditToReverse =
    sale.paymentMethod === 'Crédit client'
      ? clampNonNegInt(sale.creditRemaining ?? sale.total)
      : 0;

  return {
    ...client,
    creditBalance: Math.max(0, currentDebt - creditToReverse),
    totalSpent: Math.max(0, currentSpent - clampNonNegInt(sale.total)),
  };
}

export interface ClientDebtsSummary {
  totalDebt: number;
  debtors: BoutikaClient[];
  creditSalesCount: number;
  creditSalesTotal: number;
}

export function summarizeClientDebts(
  clients: BoutikaClient[],
  sales: BoutikaSale[],
): ClientDebtsSummary {
  const debtors = clients
    .filter((c) => clampNonNegInt(c.creditBalance) > 0)
    .sort((a, b) => clampNonNegInt(b.creditBalance) - clampNonNegInt(a.creditBalance));

  const totalDebt = debtors.reduce((sum, c) => sum + clampNonNegInt(c.creditBalance), 0);

  const validCreditSales = sales.filter(
    (s) => s.status === 'Validée' && s.paymentMethod === 'Crédit client',
  );
  const creditSalesTotal = validCreditSales.reduce(
    (sum, s) => sum + clampNonNegInt(s.creditRemaining ?? s.total),
    0,
  );

  return {
    totalDebt,
    debtors,
    creditSalesCount: validCreditSales.length,
    creditSalesTotal,
  };
}
