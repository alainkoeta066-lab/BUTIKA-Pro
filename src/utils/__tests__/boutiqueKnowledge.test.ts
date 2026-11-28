import { describe, expect, it } from 'vitest';
import {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  StockMovement,
} from '../../types/boutika';
import {
  analyzeStockStatus,
  collectDailyActions,
  extractClientNameFromQuery,
  lookupClientActivity,
} from '../boutiqueKnowledge';

const PRODUCTS: BoutikaProduct[] = [
  {
    id: 'P1',
    boutiqueId: 'B1',
    name: 'Pagne Wax Prestige',
    description: '',
    imageUrl: '',
    category: 'Tissus',
    costPrice: 8000,
    sellingPrice: 12000,
    quantity: 0,
    alertThreshold: 5,
    createdAt: '2026-11-01',
  },
  {
    id: 'P2',
    boutiqueId: 'B1',
    name: 'Sac Élégance',
    description: '',
    imageUrl: '',
    category: 'Sacs',
    costPrice: 10000,
    sellingPrice: 15000,
    quantity: 3,
    alertThreshold: 5,
    createdAt: '2026-11-01',
  },
  {
    id: 'P3',
    boutiqueId: 'B1',
    name: 'Foulard Dan Fani',
    description: '',
    imageUrl: '',
    category: 'Tissus',
    costPrice: 4000,
    sellingPrice: 7000,
    quantity: 10,
    alertThreshold: 4,
    createdAt: '2026-11-01',
  },
];

const CLIENTS: BoutikaClient[] = [
  {
    id: 'C1',
    boutiqueId: 'B1',
    name: 'Ami Traoré',
    phone: '+226 70 11 22 33',
    city: 'Ouahigouya',
    totalSpent: 27000,
    ordersCount: 2,
    lastVisit: '2026-11-27',
  },
];

const SALES: BoutikaSale[] = [
  {
    id: 'V1',
    boutiqueId: 'B1',
    items: [
      {
        productId: 'P1',
        productName: 'Pagne Wax Prestige',
        quantity: 2,
        unitPrice: 12000,
        unitCost: 8000,
        lineTotal: 24000,
      },
    ],
    subtotal: 24000,
    discount: 0,
    total: 24000,
    paymentMethod: 'Orange Money',
    clientName: 'Ami Traoré',
    status: 'Validée',
    createdAt: '2026-11-27 10:15',
  },
  {
    id: 'V2',
    boutiqueId: 'B1',
    items: [
      {
        productId: 'P2',
        productName: 'Sac Élégance',
        quantity: 1,
        unitPrice: 15000,
        unitCost: 10000,
        lineTotal: 15000,
      },
    ],
    subtotal: 15000,
    discount: 0,
    total: 15000,
    paymentMethod: 'Espèces',
    clientName: 'Mariam Kaboré',
    status: 'Annulée',
    createdAt: '2026-11-27 11:05',
    cancelReason: 'Changement d’avis',
  },
];

const ORDERS: BoutikaOrder[] = [
  {
    id: 'CMD-1',
    boutiqueId: 'B1',
    clientName: 'Ami Traoré',
    clientPhone: '+226 70 11 22 33',
    items: [
      {
        productId: 'P3',
        productName: 'Foulard Dan Fani',
        quantity: 1,
        unitPrice: 7000,
        lineTotal: 7000,
      },
    ],
    total: 7000,
    paymentMethod: 'Espèces',
    status: 'En attente',
    createdAt: '2026-11-27 12:00',
  },
];

const MOVEMENTS: StockMovement[] = [
  {
    id: 'M1',
    boutiqueId: 'B1',
    productId: 'P1',
    productName: 'Pagne Wax Prestige',
    type: 'Vente',
    quantityDelta: -2,
    reason: 'Vente #V1',
    createdAt: '2026-11-27 10:15',
  },
];

const EXPENSES: BoutikaExpense[] = [
  {
    id: 'D1',
    boutiqueId: 'B1',
    label: 'Transport colis',
    category: 'Transport & Livraison',
    amount: 2000,
    date: '2026-11-27',
  },
];

describe('boutiqueKnowledge', () => {
  it('separates out-of-stock (0) products from low-stock products and totals stock value', () => {
    const stock = analyzeStockStatus(PRODUCTS);
    expect(stock.outOfStock.map((p) => p.name)).toEqual(['Pagne Wax Prestige']);
    expect(stock.lowStockOnly.map((p) => p.name)).toEqual(['Sac Élégance']);
    expect(stock.healthyStock.map((p) => p.name)).toEqual(['Foulard Dan Fani']);
    expect(stock.totalUnits).toBe(13);
    expect(stock.totalPurchaseValue).toBe(70000);
    expect(stock.totalRetailValue).toBe(115000);
  });

  it('extracts and looks up client purchases accurately even for short names like Ami', () => {
    const query = "dit moi est e que le client Ami as fait ses achat et qu'atil achete?";
    const extracted = extractClientNameFromQuery(query, {
      clients: CLIENTS,
      sales: SALES,
      orders: ORDERS,
    });
    expect(extracted).toBe('ami');

    const result = lookupClientActivity(extracted ?? 'Ami', {
      clients: CLIENTS,
      sales: SALES,
      orders: ORDERS,
    });
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].displayName).toBe('Ami Traoré');
    expect(result.matches[0].totalSpentValidated).toBe(24000);
    expect(result.matches[0].distinctItemsPurchased).toEqual([
      { productName: 'Pagne Wax Prestige', totalQuantity: 2, totalAmount: 24000 },
    ]);
    expect(result.matches[0].orders).toHaveLength(1);
  });

  it('extracts unknown client name cleanly and returns empty matches without inventing', () => {
    const query = "dit moi est e que le client Moussa a fait ses achats ?";
    const extracted = extractClientNameFromQuery(query, {
      clients: CLIENTS,
      sales: SALES,
      orders: ORDERS,
    });
    expect(extracted).toBe('moussa');

    const result = lookupClientActivity('moussa', {
      clients: CLIENTS,
      sales: SALES,
      orders: ORDERS,
    });
    expect(result.matches).toHaveLength(0);
  });

  it('collects all daily actions for the exact calendar day', () => {
    const report = collectDailyActions('2026-11-27', {
      boutiqueName: 'Boutique Test',
      sales: SALES,
      orders: ORDERS,
      movements: MOVEMENTS,
      expenses: EXPENSES,
    });

    expect(report.validatedSales).toHaveLength(1);
    expect(report.cancelledSales).toHaveLength(1);
    expect(report.orders).toHaveLength(1);
    expect(report.movements).toHaveLength(1);
    expect(report.expenses).toHaveLength(1);
    expect(report.totalRevenue).toBe(24000);
    expect(report.totalCancelled).toBe(15000);
    expect(report.totalExpenses).toBe(2000);
    expect(report.totalActionsCount).toBe(5);
  });
});
