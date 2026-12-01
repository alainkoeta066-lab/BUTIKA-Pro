import { describe, expect, it } from 'vitest';
import type { BoutikaClient, BoutikaOrder, BoutikaProduct, BoutikaSale } from '../../types/boutika';
import {
  buildCartLineItems,
  buildNotebookLineItems,
  computeCashbookSummary,
  extractRecentNotebookPresets,
  formatSaleItemsCompact,
  mergeOrderIntoSaleDraft,
  prepareSaleDraftSubmission,
  rankQuickRushProducts,
  suggestClientMatches,
} from '../salesViewHelpers';

const PRODUCTS: BoutikaProduct[] = [
  {
    id: 'P-1',
    boutiqueId: 'BTK-1',
    name: 'Pagne Wax',
    description: '',
    imageUrl: '',
    category: 'Tissus',
    costPrice: 3000,
    sellingPrice: 5000,
    wholesalePrice: 4500,
    wholesaleMinQty: 5,
    quantity: 12,
    alertThreshold: 3,
    createdAt: '2026-10-01',
  },
  {
    id: 'P-2',
    boutiqueId: 'BTK-1',
    name: 'Beurre de Karité 500g',
    description: '',
    imageUrl: '',
    category: 'Cosmétique',
    costPrice: 800,
    sellingPrice: 1500,
    quantity: 20,
    alertThreshold: 5,
    createdAt: '2026-10-01',
  },
  {
    id: 'P-3',
    boutiqueId: 'BTK-1',
    name: 'Savon Noir',
    description: '',
    imageUrl: '',
    category: 'Cosmétique',
    costPrice: 300,
    sellingPrice: 600,
    quantity: 0,
    alertThreshold: 5,
    createdAt: '2026-10-01',
  },
];

const SALES: BoutikaSale[] = [
  {
    id: 'VNT-1',
    boutiqueId: 'BTK-1',
    items: [
      {
        productId: 'P-2',
        productName: 'Beurre de Karité 500g',
        quantity: 6,
        unitPrice: 1500,
        lineTotal: 9000,
      },
    ],
    subtotal: 9000,
    discount: 0,
    total: 9000,
    paymentMethod: 'Espèces',
    paidAmount: 9000,
    creditRemaining: 0,
    clientName: 'Client comptoir',
    status: 'Validée',
    createdAt: '2026-11-30 08:15',
  },
  {
    id: 'VNT-2',
    boutiqueId: 'BTK-1',
    items: [
      {
        productId: 'P-1',
        productName: 'Pagne Wax',
        quantity: 2,
        unitPrice: 5000,
        lineTotal: 10000,
      },
    ],
    subtotal: 10000,
    discount: 500,
    total: 9500,
    paymentMethod: 'Crédit client',
    paidAmount: 4000,
    creditRemaining: 5500,
    clientName: 'Aminata Ouédraogo',
    status: 'Validée',
    createdAt: '2026-11-30 10:20',
  },
  {
    id: 'VNT-3',
    boutiqueId: 'BTK-1',
    items: [
      {
        productId: 'P-1',
        productName: 'Pagne Wax',
        quantity: 10,
        unitPrice: 4500,
        lineTotal: 45000,
      },
    ],
    subtotal: 45000,
    discount: 0,
    total: 45000,
    paymentMethod: 'Orange Money',
    paidAmount: 45000,
    creditRemaining: 0,
    clientName: 'Moussa',
    status: 'Annulée',
    createdAt: '2026-11-30 11:00',
  },
  {
    id: 'VNT-4',
    boutiqueId: 'BTK-1',
    items: [
      {
        productId: 'P-1',
        productName: 'Pagne Wax',
        quantity: 3,
        unitPrice: 5000,
        lineTotal: 15000,
      },
    ],
    subtotal: 15000,
    discount: 0,
    total: 15000,
    paymentMethod: 'Orange Money',
    paidAmount: 15000,
    creditRemaining: 0,
    clientName: 'Salif',
    status: 'Validée',
    createdAt: '2026-11-29 17:45',
  },
];

describe('salesViewHelpers', () => {
  it('classe les produits rapides selon les ventes validées et exclut les ruptures', () => {
    const ranked = rankQuickRushProducts(PRODUCTS, SALES, 6);
    expect(ranked.map((p) => p.id)).toEqual(['P-2', 'P-1']);
  });

  it('calcule les lignes du panier avec bascule gros automatique et plafond stock', () => {
    const linesAutoDetail = buildCartLineItems({
      products: PRODUCTS,
      cart: { 'P-1': 3 },
      globalTierMode: 'auto',
    });
    expect(linesAutoDetail[0]).toMatchObject({
      quantity: 3,
      unitPrice: 5000,
      priceTier: 'detail',
      lineTotal: 15000,
    });

    const linesAutoGros = buildCartLineItems({
      products: PRODUCTS,
      cart: { 'P-1': 20 }, // > stock (12) -> borné à 12, >= 5 -> gros
      globalTierMode: 'auto',
    });
    expect(linesAutoGros[0]).toMatchObject({
      quantity: 12,
      unitPrice: 4500,
      priceTier: 'gros',
      lineTotal: 54000,
    });

    const linesOverride = buildCartLineItems({
      products: PRODUCTS,
      cart: { 'P-1': 6 },
      globalTierMode: 'auto',
      lineTierOverride: { 'P-1': 'detail' },
    });
    expect(linesOverride[0]).toMatchObject({
      quantity: 6,
      unitPrice: 5000,
      priceTier: 'detail',
      lineTotal: 30000,
    });
  });

  it('valide les ventes espèces, réductions et ventes à crédit avec client obligatoire', () => {
    const lines = buildCartLineItems({
      products: PRODUCTS,
      cart: { 'P-1': 2, 'P-2': 1 },
      globalTierMode: 'auto',
    });

    const invalidCredit = prepareSaleDraftSubmission({
      items: lines,
      discountInput: '0',
      advanceInput: '2000',
      paymentMethod: 'Crédit client',
      clientName: 'Client comptoir',
    });
    expect(invalidCredit.ok).toBe(false);

    const validCredit = prepareSaleDraftSubmission({
      items: lines,
      discountInput: '1500',
      advanceInput: '3000',
      paymentMethod: 'Crédit client',
      clientName: 'Aminata Ouédraogo',
    });
    expect(validCredit.ok).toBe(true);
    if (validCredit.ok) {
      expect(validCredit.subtotal).toBe(11500);
      expect(validCredit.total).toBe(10000);
      expect(validCredit.creditBreakdown).toEqual({
        paidAmount: 3000,
        creditRemaining: 7000,
      });
      expect(validCredit.payload.advancePaid).toBe(3000);
    }

    const blockedTrial = prepareSaleDraftSubmission({
      items: lines,
      discountInput: '0',
      advanceInput: '0',
      paymentMethod: 'Espèces',
      clientName: '',
      dailySalesBlocked: true,
    });
    expect(blockedTrial.ok).toBe(false);
  });

  it('calcule correctement le cahier du jour et le cumul global', () => {
    const todaySummary = computeCashbookSummary(SALES, '2026-11-30');
    expect(todaySummary).toEqual({
      count: 2,
      cancelledCount: 1,
      totalAmount: 18500,
      collectedAmount: 13000,
      creditAmount: 5500,
      cashAmount: 9000,
      mobileMoneyAmount: 0,
    });

    const allSummary = computeCashbookSummary(SALES, 'all');
    expect(allSummary).toEqual({
      count: 3,
      cancelledCount: 1,
      totalAmount: 33500,
      collectedAmount: 28000,
      creditAmount: 5500,
      cashAmount: 9000,
      mobileMoneyAmount: 15000,
    });
  });

  it('formate un résumé lisible des articles et trie les clients débiteurs en priorité', () => {
    expect(
      formatSaleItemsCompact([
        { productId: '1', productName: 'Pagne Wax', quantity: 2, unitPrice: 5000, lineTotal: 10000 },
        { productId: '2', productName: 'Savon', quantity: 1, unitPrice: 600, lineTotal: 600 },
        { productId: '3', productName: 'Karité', quantity: 3, unitPrice: 1500, lineTotal: 4500 },
      ]),
    ).toBe('2× Pagne Wax, 1× Savon (+1)');

    const clients: BoutikaClient[] = [
      {
        id: 'C-1',
        boutiqueId: 'BTK-1',
        name: 'Boubacar',
        phone: '70112233',
        city: 'Ouagadougou',
        totalSpent: 50000,
        ordersCount: 8,
        creditBalance: 0,
        lastVisit: '2026-11-29',
      },
      {
        id: 'C-2',
        boutiqueId: 'BTK-1',
        name: 'Aminata',
        phone: '76554433',
        city: 'Bobo',
        totalSpent: 15000,
        ordersCount: 2,
        creditBalance: 5500,
        lastVisit: '2026-11-30',
      },
    ];
    expect(suggestClientMatches(clients, '').map((c) => c.id)).toEqual(['C-2', 'C-1']);
    expect(suggestClientMatches(clients, '7011').map((c) => c.id)).toEqual(['C-1']);
  });

  it('transforme les lignes valides du Carnet de notes et mémorise les raccourcis récents sans doublons', () => {
    const lines = buildNotebookLineItems([
      { id: '1', name: '  Huile 1L ', quantity: '2', unitPrice: '1250' },
      { id: '2', name: '', quantity: '1', unitPrice: '500' },
      { id: '3', name: 'Sucre 1kg', quantity: '0', unitPrice: '700' },
      { id: '4', name: 'Pile AA', quantity: '3', unitPrice: '200' },
    ]);

    expect(lines).toEqual([
      {
        productId: 'LIBRE-1',
        productName: 'Huile 1L',
        quantity: 2,
        unitPrice: 1250,
        priceTier: 'detail',
        lineTotal: 2500,
      },
      {
        productId: 'LIBRE-4',
        productName: 'Pile AA',
        quantity: 3,
        unitPrice: 200,
        priceTier: 'detail',
        lineTotal: 600,
      },
    ]);

    const presets = extractRecentNotebookPresets(
      [
        { id: '1', name: 'Huile 1L', quantity: '2', unitPrice: '1250' },
        { id: '2', name: 'Pile AA', quantity: '1', unitPrice: '200' },
      ],
      [
        { name: 'huile 1l', unitPrice: 1200 },
        { name: 'Lait concentré', unitPrice: 600 },
      ],
      6,
    );

    expect(presets).toEqual([
      { name: 'Huile 1L', unitPrice: 1250 },
      { name: 'Pile AA', unitPrice: 200 },
      { name: 'Lait concentré', unitPrice: 600 },
    ]);
  });

  it('charge une commande client dans le ticket entre catalogue stocké et carnet de notes', () => {
    const order: BoutikaOrder = {
      id: 'CMD-10',
      boutiqueId: 'BTK-1',
      clientName: 'Issa Sawadogo',
      clientPhone: '70123456',
      items: [
        {
          productId: 'P-1',
          productName: 'Pagne Wax',
          quantity: 15, // > stock 12, borné à 12
          unitPrice: 5000,
          lineTotal: 75000,
        },
        {
          productId: 'P-3', // rupture de stock -> bascule carnet
          productName: 'Savon Noir',
          quantity: 2,
          unitPrice: 600,
          lineTotal: 1200,
        },
        {
          productId: 'EXT-99',
          productName: 'Sac plastique grand modèle',
          quantity: 4,
          unitPrice: 150,
          lineTotal: 600,
        },
      ],
      total: 76800,
      paymentMethod: 'Orange Money',
      status: 'En attente',
      createdAt: '2026-11-30 09:00',
    };

    let seq = 0;
    const merged = mergeOrderIntoSaleDraft({
      order,
      products: PRODUCTS,
      currentCart: { 'P-2': 1 },
      currentNotebookRows: [{ id: 'old-empty', name: '', quantity: '1', unitPrice: '' }],
      idFactory: () => `NB-${++seq}`,
    });

    expect(merged.clientName).toBe('Issa Sawadogo');
    expect(merged.paymentMethod).toBe('Orange Money');
    expect(merged.matchedCatalogCount).toBe(1);
    expect(merged.notebookFallbackCount).toBe(2);
    expect(merged.nextCart).toEqual({
      'P-2': 1,
      'P-1': 12,
    });
    expect(merged.nextNotebookRows).toEqual([
      { id: 'NB-1', name: 'Savon Noir', quantity: '2', unitPrice: '600' },
      { id: 'NB-2', name: 'Sac plastique grand modèle', quantity: '4', unitPrice: '150' },
    ]);
  });
});
