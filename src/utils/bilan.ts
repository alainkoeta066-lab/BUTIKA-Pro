import type {
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  PaymentMethodBF,
} from '../types/boutika.ts';

export type DateKey = string; // 'YYYY-MM-DD', date de calendrier valide

export type BilanPeriod =
  | { kind: 'day'; date: DateKey }
  | { kind: 'month'; year: number; month: number } // month: 1..12
  | { kind: 'year'; year: number };

export interface BilanInput {
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  products: BoutikaProduct[];
}

export interface BilanReport {
  period: BilanPeriod;
  label: string;
  salesCount: number;
  cancelledCount: number;
  cancelledAmount: number;
  revenue: number;
  averageBasket: number;
  costOfGoods: number;
  unknownCostLines: number;
  grossMargin: number;
  expenses: number;
  netProfit: number;
  topProducts: { name: string; quantity: number; revenue: number }[];
  byPayment: { method: PaymentMethodBF; amount: number }[];
  lowStock: { name: string; quantity: number; isOut: boolean }[];
  comparison: { previousRevenue: number; deltaPct: number | null };
  series: { key: string; label: string; revenue: number }[];
}

export function assertNever(x: never): never {
  throw new Error(`Cas non géré : ${String(x)}`);
}

const WEEKDAYS_FR = [
  'dimanche',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
] as const;

const MONTHS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const;

const MONTHS_SHORT_FR = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sep',
  'Oct',
  'Nov',
  'Déc',
] as const;

function safeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : 0;
}

function safeNonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function lastDayOfMonth(year: number, month: number): number {
  if (!Number.isSafeInteger(year) || !Number.isSafeInteger(month) || month < 1 || month > 12) {
    return 0;
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseDateParts(s: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isSafeInteger(year) || !Number.isSafeInteger(month) || !Number.isSafeInteger(day)) {
    return null;
  }
  if (month < 1 || month > 12) return null;
  const maxDay = lastDayOfMonth(year, month);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function isDateKey(s: string): s is DateKey {
  if (typeof s !== 'string') return false;
  return parseDateParts(s) !== null;
}

export function dateKeyOf(iso: string): DateKey | null {
  if (typeof iso !== 'string' || iso.length < 10) return null;
  const candidate = iso.slice(0, 10);
  return isDateKey(candidate) ? candidate : null;
}

function formatUtcDateParts(year: number, month: number, day: number): DateKey {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(key: DateKey, n: number): DateKey {
  const parts = parseDateParts(key);
  if (!parts || !Number.isSafeInteger(n)) {
    return key;
  }
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + n));
  return formatUtcDateParts(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

export function previousPeriod(p: BilanPeriod): BilanPeriod {
  switch (p.kind) {
    case 'day':
      return { kind: 'day', date: addDays(p.date, -1) };
    case 'month':
      if (p.month <= 1) {
        return { kind: 'month', year: p.year - 1, month: 12 };
      }
      return { kind: 'month', year: p.year, month: p.month - 1 };
    case 'year':
      return { kind: 'year', year: p.year - 1 };
    default:
      return assertNever(p);
  }
}

export function formatFCFA(n: number): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    return '0 F CFA';
  }
  const rounded = Math.round(n);
  if (!Number.isSafeInteger(rounded)) {
    return '0 F CFA';
  }
  const sign = rounded < 0 ? '-' : '';
  const digits = String(Math.abs(rounded));
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${grouped} F CFA`;
}

function formatPeriodLabel(p: BilanPeriod): string {
  switch (p.kind) {
    case 'day': {
      const parts = parseDateParts(p.date);
      if (!parts) return p.date;
      const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
      const weekday = WEEKDAYS_FR[utc.getUTCDay()] ?? '';
      const monthName = MONTHS_FR[parts.month - 1] ?? '';
      return `${weekday} ${parts.day} ${monthName} ${parts.year}`;
    }
    case 'month': {
      const monthName = MONTHS_FR[p.month - 1] ?? String(p.month);
      return `${monthName} ${p.year}`;
    }
    case 'year':
      return `année ${p.year}`;
    default:
      return assertNever(p);
  }
}

function isDateInPeriod(dateKey: DateKey, p: BilanPeriod): boolean {
  const parts = parseDateParts(dateKey);
  if (!parts) return false;
  switch (p.kind) {
    case 'day':
      return dateKey === p.date;
    case 'month':
      return parts.year === p.year && parts.month === p.month;
    case 'year':
      return parts.year === p.year;
    default:
      return assertNever(p);
  }
}

function computeValidatedRevenueForPeriod(sales: BoutikaSale[], p: BilanPeriod): number {
  let total = 0;
  for (const sale of sales) {
    if (sale.status !== 'Validée') continue;
    const key = dateKeyOf(sale.createdAt);
    if (!key || !isDateInPeriod(key, p)) continue;
    total += safeNonNegativeInt(sale.total);
  }
  return total;
}

export function computeBilan(p: BilanPeriod, data: BilanInput): BilanReport {
  const productById = new Map<string, BoutikaProduct>();
  for (const prod of data.products) {
    productById.set(prod.id, prod);
  }

  let salesCount = 0;
  let cancelledCount = 0;
  let cancelledAmount = 0;
  let revenue = 0;
  let costOfGoods = 0;
  let unknownCostLines = 0;

  const paymentTotals = new Map<PaymentMethodBF, number>();
  const productAgg = new Map<string, { name: string; quantity: number; revenue: number }>();
  const dayBuckets = new Map<string, number>();
  const monthBuckets = new Map<number, number>();

  for (const sale of data.sales) {
    const key = dateKeyOf(sale.createdAt);
    if (!key || !isDateInPeriod(key, p)) continue;

    const saleTotal = safeNonNegativeInt(sale.total);

    if (sale.status === 'Annulée') {
      cancelledCount += 1;
      cancelledAmount += saleTotal;
      continue;
    }

    if (sale.status !== 'Validée') continue;

    salesCount += 1;
    revenue += saleTotal;

    paymentTotals.set(sale.paymentMethod, (paymentTotals.get(sale.paymentMethod) ?? 0) + saleTotal);

    const keyParts = parseDateParts(key);
    if (keyParts) {
      dayBuckets.set(key, (dayBuckets.get(key) ?? 0) + saleTotal);
      monthBuckets.set(keyParts.month, (monthBuckets.get(keyParts.month) ?? 0) + saleTotal);
    }

    for (const item of sale.items) {
      const qty = safeNonNegativeInt(item.quantity);
      const lineRev = safeNonNegativeInt(item.lineTotal);

      if (typeof item.unitCost === 'number' && Number.isSafeInteger(item.unitCost) && item.unitCost >= 0) {
        costOfGoods += item.unitCost * qty;
      } else {
        const product = productById.get(item.productId);
        if (product && Number.isSafeInteger(product.costPrice) && product.costPrice >= 0) {
          costOfGoods += product.costPrice * qty;
        } else {
          unknownCostLines += 1;
        }
      }

      const aggKey = item.productId || item.productName;
      const existing = productAgg.get(aggKey);
      if (existing) {
        existing.quantity += qty;
        existing.revenue += lineRev;
      } else {
        productAgg.set(aggKey, {
          name: item.productName,
          quantity: qty,
          revenue: lineRev,
        });
      }
    }
  }

  let expensesTotal = 0;
  for (const expense of data.expenses) {
    const key = dateKeyOf(expense.date);
    if (!key || !isDateInPeriod(key, p)) continue;
    expensesTotal += safeNonNegativeInt(expense.amount);
  }

  const averageBasket = salesCount === 0 ? 0 : Math.round(revenue / salesCount);
  const grossMargin = revenue - costOfGoods;
  const netProfit = grossMargin - expensesTotal;

  const topProducts = Array.from(productAgg.values())
    .sort((a, b) => {
      if (b.quantity !== a.quantity) return b.quantity - a.quantity;
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return a.name.localeCompare(b.name, 'fr');
    })
    .slice(0, 3);

  const byPayment = Array.from(paymentTotals.entries())
    .map(([method, amount]) => ({ method, amount }))
    .sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return a.method.localeCompare(b.method, 'fr');
    });

  const lowStock = data.products
    .filter(
      (prod) =>
        Number.isSafeInteger(prod.quantity) &&
        Number.isSafeInteger(prod.alertThreshold) &&
        prod.quantity <= prod.alertThreshold,
    )
    .map((prod) => ({
      name: prod.name,
      quantity: safeInt(prod.quantity),
      isOut: prod.quantity <= 0,
    }));

  const prev = previousPeriod(p);
  const previousRevenue = computeValidatedRevenueForPeriod(data.sales, prev);
  const deltaPct =
    previousRevenue === 0 ? null : Math.round(((revenue - previousRevenue) / previousRevenue) * 100);

  let series: { key: string; label: string; revenue: number }[] = [];
  switch (p.kind) {
    case 'day':
      series = [];
      break;
    case 'month': {
      const daysCount = lastDayOfMonth(p.year, p.month);
      const pts: { key: string; label: string; revenue: number }[] = [];
      for (let d = 1; d <= daysCount; d += 1) {
        const key = formatUtcDateParts(p.year, p.month, d);
        pts.push({
          key,
          label: String(d),
          revenue: dayBuckets.get(key) ?? 0,
        });
      }
      series = pts;
      break;
    }
    case 'year': {
      const pts: { key: string; label: string; revenue: number }[] = [];
      for (let m = 1; m <= 12; m += 1) {
        const key = `${String(p.year).padStart(4, '0')}-${String(m).padStart(2, '0')}`;
        pts.push({
          key,
          label: MONTHS_SHORT_FR[m - 1] ?? String(m),
          revenue: monthBuckets.get(m) ?? 0,
        });
      }
      series = pts;
      break;
    }
    default:
      assertNever(p);
  }

  return {
    period: p,
    label: formatPeriodLabel(p),
    salesCount,
    cancelledCount,
    cancelledAmount,
    revenue,
    averageBasket,
    costOfGoods,
    unknownCostLines,
    grossMargin,
    expenses: expensesTotal,
    netProfit,
    topProducts,
    byPayment,
    lowStock,
    comparison: {
      previousRevenue,
      deltaPct,
    },
    series,
  };
}
