import { BoutikaExpense, BoutikaProduct, BoutikaSale } from '../types/boutika';

export function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface BoutiqueFinancialSummary {
  validSalesCount: number;
  cancelledSalesCount: number;
  todaySalesCount: number;
  revenueToday: number;
  totalRevenue: number;
  costOfGoodsSold: number;
  grossMargin: number;
  totalExpenses: number;
  netProfit: number;
}

export function calculateBoutiqueFinancials(
  sales: BoutikaSale[],
  products: BoutikaProduct[],
  expenses: BoutikaExpense[],
  todayIso: string = getTodayIso(),
): BoutiqueFinancialSummary {
  const validSales = sales.filter((s) => s.status === 'Validée');
  const cancelledSales = sales.filter((s) => s.status === 'Annulée');

  const todaySales = validSales.filter((s) => s.createdAt.slice(0, 10) === todayIso);
  const revenueToday = todaySales.reduce((sum, s) => sum + s.total, 0);
  const totalRevenue = validSales.reduce((sum, s) => sum + s.total, 0);

  const costOfGoodsSold = validSales.reduce((acc, sale) => {
    const saleCost = sale.items.reduce((itemAcc, item) => {
      if (typeof item.unitCost === 'number') {
        return itemAcc + item.unitCost * item.quantity;
      }
      const prod = products.find((p) => p.id === item.productId);
      const fallbackCost = prod ? prod.costPrice : Math.round(item.unitPrice * 0.65);
      return itemAcc + fallbackCost * item.quantity;
    }, 0);
    return acc + saleCost;
  }, 0);

  const grossMargin = totalRevenue - costOfGoodsSold;
  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
  const netProfit = totalRevenue - costOfGoodsSold - totalExpenses;

  return {
    validSalesCount: validSales.length,
    cancelledSalesCount: cancelledSales.length,
    todaySalesCount: todaySales.length,
    revenueToday,
    totalRevenue,
    costOfGoodsSold,
    grossMargin,
    totalExpenses,
    netProfit,
  };
}

export interface DailyChartPoint {
  dateIso: string;
  label: string;
  total: number;
  isToday: boolean;
}

const WEEKDAYS_FR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];

export function buildLast7DaysSalesSeries(
  sales: BoutikaSale[],
  todayIso: string = getTodayIso(),
): DailyChartPoint[] {
  const validSales = sales.filter((s) => s.status === 'Validée');
  const totalsByDay = new Map<string, number>();

  for (const sale of validSales) {
    const dayKey = sale.createdAt.slice(0, 10);
    totalsByDay.set(dayKey, (totalsByDay.get(dayKey) || 0) + sale.total);
  }

  const [y, m, d] = todayIso.split('-').map(Number);
  const anchor = new Date(y, (m || 1) - 1, d || 1);
  const points: DailyChartPoint[] = [];

  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(anchor);
    dt.setDate(anchor.getDate() - offset);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate(),
    ).padStart(2, '0')}`;
    const dayLabel = WEEKDAYS_FR[dt.getDay()];
    points.push({
      dateIso: iso,
      label: offset === 0 ? 'Auj.' : dayLabel,
      total: totalsByDay.get(iso) || 0,
      isToday: offset === 0,
    });
  }

  return points;
}
