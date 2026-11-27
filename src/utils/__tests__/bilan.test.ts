import { describe, expect, it } from 'vitest';
import { BoutikaExpense, BoutikaProduct, BoutikaSale } from '../../types/boutika';
import {
  addDays,
  computeBilan,
  dateKeyOf,
  formatFCFA,
  isDateKey,
  lastDayOfMonth,
  previousPeriod,
} from '../bilan';

const PRODUCTS: BoutikaProduct[] = [
  {
    id: 'P1',
    boutiqueId: 'BTQ-TEST',
    name: 'Pagne',
    description: '',
    imageUrl: '',
    category: 'Tissu',
    costPrice: 8000,
    sellingPrice: 12000,
    quantity: 5,
    alertThreshold: 3,
    createdAt: '2026-11-01',
  },
  {
    id: 'P2',
    boutiqueId: 'BTQ-TEST',
    name: 'Sac',
    description: '',
    imageUrl: '',
    category: 'Maroquinerie',
    costPrice: 10000,
    sellingPrice: 15000,
    quantity: 2,
    alertThreshold: 3,
    createdAt: '2026-11-01',
  },
  {
    id: 'P3',
    boutiqueId: 'BTQ-TEST',
    name: 'Foulard',
    description: '',
    imageUrl: '',
    category: 'Accessoire',
    costPrice: 1500,
    sellingPrice: 3000,
    quantity: 0,
    alertThreshold: 2,
    createdAt: '2026-11-01',
  },
];

const SALES: BoutikaSale[] = [
  {
    id: 'S1',
    boutiqueId: 'BTQ-TEST',
    items: [
      {
        productId: 'P1',
        productName: 'Pagne',
        quantity: 2,
        unitPrice: 12000,
        unitCost: 8000,
        lineTotal: 24000,
      },
    ],
    subtotal: 24000,
    discount: 0,
    total: 24000,
    paymentMethod: 'Espèces',
    clientName: 'Client 1',
    status: 'Validée',
    createdAt: '2026-11-27 09:00',
  },
  {
    id: 'S2',
    boutiqueId: 'BTQ-TEST',
    items: [
      {
        productId: 'P2',
        productName: 'Sac',
        quantity: 1,
        unitPrice: 15000,
        unitCost: 10000,
        lineTotal: 15000,
      },
      {
        productId: 'P3',
        productName: 'Foulard',
        quantity: 2,
        unitPrice: 3000,
        lineTotal: 6000,
      },
    ],
    subtotal: 21000,
    discount: 1000,
    total: 20000,
    paymentMethod: 'Orange Money',
    clientName: 'Client 2',
    status: 'Validée',
    createdAt: '2026-11-27 11:30',
  },
  {
    id: 'S3',
    boutiqueId: 'BTQ-TEST',
    items: [
      {
        productId: 'P1',
        productName: 'Pagne',
        quantity: 1,
        unitPrice: 12000,
        unitCost: 8000,
        lineTotal: 12000,
      },
    ],
    subtotal: 12000,
    discount: 0,
    total: 12000,
    paymentMethod: 'Espèces',
    clientName: 'Client 3',
    status: 'Annulée',
    createdAt: '2026-11-27 12:00',
  },
  {
    id: 'S4',
    boutiqueId: 'BTQ-TEST',
    items: [
      {
        productId: 'P1',
        productName: 'Pagne',
        quantity: 1,
        unitPrice: 12000,
        unitCost: 8000,
        lineTotal: 12000,
      },
    ],
    subtotal: 12000,
    discount: 0,
    total: 12000,
    paymentMethod: 'Espèces',
    clientName: 'Client 4',
    status: 'Validée',
    createdAt: '2026-11-26 15:00',
  },
];

const EXPENSES: BoutikaExpense[] = [
  {
    id: 'E1',
    boutiqueId: 'BTQ-TEST',
    label: 'Transport',
    category: 'Transport & Livraison',
    amount: 3000,
    date: '2026-11-27',
  },
  {
    id: 'E2',
    boutiqueId: 'BTQ-TEST',
    label: 'Emballage',
    category: 'Fournitures',
    amount: 2000,
    date: '2026-11-26',
  },
];

describe('bilan — helpers de dates et formatage FCFA', () => {
  it('formate correctement en F CFA sans Intl', () => {
    expect(formatFCFA(0)).toBe('0 F CFA');
    expect(formatFCFA(999)).toBe('999 F CFA');
    expect(formatFCFA(1250000)).toBe('1 250 000 F CFA');
    expect(formatFCFA(-3000)).toBe('-3 000 F CFA');
  });

  it('valide les dates calendaires y compris bissextiles', () => {
    expect(isDateKey('2028-02-29')).toBe(true);
    expect(isDateKey('2027-02-29')).toBe(false);
    expect(isDateKey('2026-13-01')).toBe(false);
    expect(dateKeyOf('2026-11-27 09:00')).toBe('2026-11-27');
    expect(dateKeyOf('invalide')).toBeNull();
    expect(lastDayOfMonth(2028, 2)).toBe(29);
    expect(lastDayOfMonth(2027, 2)).toBe(28);
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2026-11-27', -1)).toBe('2026-11-26');
    expect(previousPeriod({ kind: 'month', year: 2026, month: 1 })).toEqual({
      kind: 'month',
      year: 2025,
      month: 12,
    });
  });
});

describe('bilan — computeBilan exact', () => {
  it('calcule exactement le bilan du jour 2026-11-27', () => {
    const report = computeBilan(
      { kind: 'day', date: '2026-11-27' },
      { sales: SALES, expenses: EXPENSES, products: PRODUCTS },
    );

    expect(report.revenue).toBe(44000);
    expect(report.salesCount).toBe(2);
    expect(report.cancelledCount).toBe(1);
    expect(report.cancelledAmount).toBe(12000);
    expect(report.averageBasket).toBe(22000);
    expect(report.costOfGoods).toBe(29000);
    expect(report.unknownCostLines).toBe(0);
    expect(report.grossMargin).toBe(15000);
    expect(report.expenses).toBe(3000);
    expect(report.netProfit).toBe(12000);
    expect(report.comparison).toEqual({ previousRevenue: 12000, deltaPct: 267 });
    expect(report.topProducts.map((p) => [p.name, p.quantity])).toEqual([
      ['Pagne', 2],
      ['Foulard', 2],
      ['Sac', 1],
    ]);
    expect(report.byPayment).toEqual([
      { method: 'Espèces', amount: 24000 },
      { method: 'Orange Money', amount: 20000 },
    ]);
    expect(report.lowStock).toEqual([
      { name: 'Sac', quantity: 2, isOut: false },
      { name: 'Foulard', quantity: 0, isOut: true },
    ]);
    expect(report.series).toEqual([]);
  });

  it('calcule exactement le bilan du mois 2026-11', () => {
    const report = computeBilan(
      { kind: 'month', year: 2026, month: 11 },
      { sales: SALES, expenses: EXPENSES, products: PRODUCTS },
    );

    expect(report.revenue).toBe(56000);
    expect(report.salesCount).toBe(3);
    expect(report.costOfGoods).toBe(37000);
    expect(report.grossMargin).toBe(19000);
    expect(report.expenses).toBe(5000);
    expect(report.netProfit).toBe(14000);
    expect(report.comparison.deltaPct).toBeNull();
    expect(report.series).toHaveLength(30);
  });

  it('calcule exactement le bilan annuel 2026 avec 12 points', () => {
    const report = computeBilan(
      { kind: 'year', year: 2026 },
      { sales: SALES, expenses: EXPENSES, products: PRODUCTS },
    );

    expect(report.revenue).toBe(56000);
    expect(report.salesCount).toBe(3);
    expect(report.costOfGoods).toBe(37000);
    expect(report.grossMargin).toBe(19000);
    expect(report.expenses).toBe(5000);
    expect(report.netProfit).toBe(14000);
    expect(report.series).toHaveLength(12);
    expect(report.series[10]?.revenue).toBe(56000);
  });

  it('gère les cas limites sans erreur ni NaN', () => {
    const empty = computeBilan(
      { kind: 'day', date: '2026-01-10' },
      { sales: SALES, expenses: EXPENSES, products: PRODUCTS },
    );
    expect(empty.revenue).toBe(0);
    expect(empty.salesCount).toBe(0);
    expect(empty.averageBasket).toBe(0);
    expect(empty.comparison.deltaPct).toBeNull();
    expect(Number.isNaN(empty.netProfit)).toBe(false);

    const edgeSales: BoutikaSale[] = [
      {
        id: 'UNKNOWN-COST',
        boutiqueId: 'BTQ-TEST',
        items: [
          {
            productId: 'INCONNU',
            productName: 'Article hors catalogue',
            quantity: 2,
            unitPrice: 5000,
            lineTotal: 10000,
          },
        ],
        subtotal: 10000,
        discount: 0,
        total: 10000,
        paymentMethod: 'Espèces',
        clientName: 'X',
        status: 'Validée',
        createdAt: '2028-02-29 10:00',
      },
      {
        id: 'BAD-DATE',
        boutiqueId: 'BTQ-TEST',
        items: [],
        subtotal: 5000,
        discount: 0,
        total: 5000,
        paymentMethod: 'Espèces',
        clientName: 'Y',
        status: 'Validée',
        createdAt: '2028-99-99',
      },
      {
        id: 'CANCELLED',
        boutiqueId: 'BTQ-TEST',
        items: [],
        subtotal: 8000,
        discount: 0,
        total: 8000,
        paymentMethod: 'Espèces',
        clientName: 'Z',
        status: 'Annulée',
        createdAt: '2028-02-29 11:00',
      },
    ];

    const leapReport = computeBilan(
      { kind: 'day', date: '2028-02-29' },
      { sales: edgeSales, expenses: [], products: [] },
    );
    expect(leapReport.revenue).toBe(10000);
    expect(leapReport.costOfGoods).toBe(0);
    expect(leapReport.unknownCostLines).toBe(1);
    expect(leapReport.cancelledCount).toBe(1);
    expect(leapReport.cancelledAmount).toBe(8000);
  });
});
