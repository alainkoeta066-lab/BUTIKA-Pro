import { describe, expect, it } from 'vitest';
import {
  INITIAL_BOUTIQUE,
  INITIAL_CLIENTS,
  INITIAL_EXPENSES,
  INITIAL_MEMORIES,
  INITIAL_ORDERS,
  INITIAL_PLANS,
  INITIAL_PRODUCTS,
  INITIAL_SALES,
  INITIAL_STOCK_MOVEMENTS,
  INITIAL_SUBSCRIPTION,
  INITIAL_SUPPLIERS,
} from '../../data/boutikaSeed';
import { generateContextualAssistantReply } from '../../services/aiMemoryArchitecture';

describe('aiMemoryArchitecture boutique knowledge', () => {
  it('identifies out-of-stock (fini) and low-stock products clearly', () => {
    const productsWithOut = [
      ...INITIAL_PRODUCTS,
      {
        ...INITIAL_PRODUCTS[0],
        id: 'PRD-OUT',
        name: 'Bazin Riche Or',
        quantity: 0,
        alertThreshold: 3,
      },
    ];

    const reply = generateContextualAssistantReply({
      rawQuery: 'quel produit est finit ?',
      boutique: INITIAL_BOUTIQUE,
      products: productsWithOut,
      sales: INITIAL_SALES,
      orders: INITIAL_ORDERS,
      clients: INITIAL_CLIENTS,
      expenses: INITIAL_EXPENSES,
      movements: INITIAL_STOCK_MOVEMENTS,
      suppliers: INITIAL_SUPPLIERS,
      memories: INITIAL_MEMORIES,
      todayOverride: '2026-11-27',
    });

    expect(reply.text).toContain('Bazin Riche Or : 0 en stock');
    expect(reply.text).toContain('Boubou Brodé Royal');
  });

  it('answers accurately for a named client purchase check (e.g. Ami or Mariam)', () => {
    const replyAbsent = generateContextualAssistantReply({
      rawQuery: "dit moi est e que le client Ami as fait ses achat et qu'atil achete?",
      boutique: INITIAL_BOUTIQUE,
      products: INITIAL_PRODUCTS,
      sales: INITIAL_SALES,
      orders: INITIAL_ORDERS,
      clients: INITIAL_CLIENTS,
      expenses: INITIAL_EXPENSES,
      movements: INITIAL_STOCK_MOVEMENTS,
      suppliers: INITIAL_SUPPLIERS,
      memories: INITIAL_MEMORIES,
      todayOverride: '2026-11-27',
    });

    expect(replyAbsent.text.toLowerCase()).toContain('ami');
    expect(replyAbsent.text).toContain('Non, aucun client');

    const replyMariam = generateContextualAssistantReply({
      rawQuery: "dit moi est e que le client Mariam as fait ses achat et qu'atil achete?",
      boutique: INITIAL_BOUTIQUE,
      products: INITIAL_PRODUCTS,
      sales: INITIAL_SALES,
      orders: INITIAL_ORDERS,
      clients: INITIAL_CLIENTS,
      expenses: INITIAL_EXPENSES,
      movements: INITIAL_STOCK_MOVEMENTS,
      suppliers: INITIAL_SUPPLIERS,
      memories: INITIAL_MEMORIES,
      todayOverride: '2026-11-27',
    });

    expect(replyMariam.text).toContain('Mariam Kaboré');
    expect(replyMariam.text).toContain('Pagne Wax Prestige');
    expect(replyMariam.text).toContain('Foulard Faso Dan Fani');
  });

  it('generates daily actions PDF report payload for WhatsApp sharing', () => {
    const reply = generateContextualAssistantReply({
      rawQuery: "genere et envoie moi sur mon whatsapp un pdf avec toutes mes action d'ajourduit",
      boutique: INITIAL_BOUTIQUE,
      products: INITIAL_PRODUCTS,
      sales: INITIAL_SALES,
      orders: INITIAL_ORDERS,
      clients: INITIAL_CLIENTS,
      expenses: INITIAL_EXPENSES,
      movements: INITIAL_STOCK_MOVEMENTS,
      suppliers: INITIAL_SUPPLIERS,
      memories: INITIAL_MEMORIES,
      todayOverride: '2026-11-26',
    });

    expect(reply.dailyActionsReport).toBeDefined();
    expect(reply.dailyActionsReport?.validatedSales).toHaveLength(2);
    expect(reply.dailyActionsReport?.totalRevenue).toBe(45000);
    expect(reply.executionMode).toBe('structured_function');
  });

  it('answers questions about owner profile, WhatsApp number and subscription tracking', () => {
    const reply = generateContextualAssistantReply({
      rawQuery: 'donne moi les infos du propriétaire et de mon abonnement',
      boutique: INITIAL_BOUTIQUE,
      products: INITIAL_PRODUCTS,
      sales: INITIAL_SALES,
      orders: INITIAL_ORDERS,
      clients: INITIAL_CLIENTS,
      expenses: INITIAL_EXPENSES,
      movements: INITIAL_STOCK_MOVEMENTS,
      suppliers: INITIAL_SUPPLIERS,
      memories: INITIAL_MEMORIES,
      subscription: INITIAL_SUBSCRIPTION,
      currentPlan: INITIAL_PLANS[2],
      todayOverride: '2026-11-27',
    });

    expect(reply.text).toContain('Aminata Ouédraogo');
    expect(reply.text).toContain('Formule Standard · 2 mois');
    expect(reply.text).toContain('2026-12-01');
  });
});
