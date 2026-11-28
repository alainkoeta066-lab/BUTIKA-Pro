import { describe, expect, it } from 'vitest';
import { BoutikaExpense, BoutikaProduct, BoutikaSale } from '../../types/boutika';
import { buildTrend, niceMax, toSvgPoints } from '../trend';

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

describe('trend — buildTrend', () => {
  it('calcule 7 jours exactement pour today = 2026-11-27', () => {
    const pts = buildTrend('7d', '2026-11-27', {
      sales: SALES,
      expenses: EXPENSES,
      products: PRODUCTS,
    });

    expect(pts).toHaveLength(7);
    expect(pts[6]).toEqual({
      key: '2026-11-27',
      label: 'Ven',
      sales: 44000,
      expenses: 3000,
      netIncome: 12000,
    });
    expect(pts[5]).toEqual({
      key: '2026-11-26',
      label: 'Jeu',
      sales: 12000,
      expenses: 2000,
      netIncome: 2000,
    });
    for (let i = 0; i < 5; i += 1) {
      expect(pts[i]?.sales).toBe(0);
      expect(pts[i]?.expenses).toBe(0);
      expect(pts[i]?.netIncome).toBe(0);
    }
  });

  it('calcule 30 jours avec libellés jj/mm', () => {
    const pts = buildTrend('30d', '2026-11-27', {
      sales: SALES,
      expenses: EXPENSES,
      products: PRODUCTS,
    });

    expect(pts).toHaveLength(30);
    expect(pts[29]?.label).toBe('27/11');
    expect(pts[28]?.label).toBe('26/11');
    expect(pts[29]?.sales).toBe(44000);
  });

  it('calcule 12 mois avec novembre exact', () => {
    const pts = buildTrend('12m', '2026-11-27', {
      sales: SALES,
      expenses: EXPENSES,
      products: PRODUCTS,
    });

    expect(pts).toHaveLength(12);
    expect(pts[11]).toEqual({
      key: '2026-11',
      label: 'Nov',
      sales: 56000,
      expenses: 5000,
      netIncome: 14000,
    });
  });
});

describe('trend — niceMax et toSvgPoints', () => {
  it('arrondit les bornes Y proprement', () => {
    expect(niceMax(0)).toBe(1000);
    expect(niceMax(1)).toBe(1000);
    expect(niceMax(1001)).toBe(2000);
    expect(niceMax(44000)).toBe(50000);
    expect(niceMax(115000)).toBe(200000);
  });

  it('génère des points SVG sûrs pour 0, 1 et n points y compris valeurs négatives', () => {
    expect(toSvgPoints([], 300, 100, 0, 1000)).toBe('');
    expect(toSvgPoints([500], 300, 100, 0, 1000)).toBe('150,50');
    expect(toSvgPoints([100, 100], 300, 100, 100, 100)).toBe('0,50 300,50');
    expect(toSvgPoints([-5000, 0, 15000], 200, 100, -5000, 15000)).toBe('0,100 100,75 200,0');
  });
});
