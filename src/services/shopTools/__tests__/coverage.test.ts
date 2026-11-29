import { describe, expect, it } from 'vitest';
import {
  INITIAL_AI_USAGE_LOGS,
  INITIAL_BOUTIQUE,
  INITIAL_CLIENTS,
  INITIAL_EXPENSES,
  INITIAL_MEMORIES,
  INITIAL_ORDERS,
  INITIAL_PLANS,
  INITIAL_PRODUCTS,
  INITIAL_SALES,
  INITIAL_SESSIONS,
  INITIAL_STOCK_MOVEMENTS,
  INITIAL_SUBSCRIPTION,
  INITIAL_SUBSCRIPTION_PAYMENTS,
  INITIAL_SUPPLIERS,
} from '../../../data/boutikaSeed';
import { ALL_SHOP_TOOLS, answerQuestion, ENTITY_TOOLS } from '../registry';
import type { ShopEntity, ShopSnapshot } from '../types';

function makeSeedSnapshot(): ShopSnapshot {
  return {
    today: '2026-11-26',
    boutique: INITIAL_BOUTIQUE,
    products: INITIAL_PRODUCTS,
    movements: INITIAL_STOCK_MOVEMENTS,
    sales: INITIAL_SALES,
    orders: INITIAL_ORDERS,
    clients: INITIAL_CLIENTS,
    expenses: INITIAL_EXPENSES,
    suppliers: INITIAL_SUPPLIERS,
    memories: INITIAL_MEMORIES,
    subscription: INITIAL_SUBSCRIPTION,
    plan: INITIAL_PLANS[2],
    payments: INITIAL_SUBSCRIPTION_PAYMENTS,
    aiUsage: INITIAL_AI_USAGE_LOGS,
    sessions: INITIAL_SESSIONS,
  };
}

const EXPECTED_ENTITIES: readonly ShopEntity[] = [
  'product',
  'stockMovement',
  'sale',
  'order',
  'client',
  'expense',
  'supplier',
  'memory',
  'subscription',
  'subscriptionPayment',
  'boutiqueProfile',
  'aiUsage',
  'session',
];

describe('shopTools registry & entity coverage', () => {
  it('maps at least 2 tools to every ShopEntity', () => {
    for (const entity of EXPECTED_ENTITIES) {
      expect(ENTITY_TOOLS[entity].length).toBeGreaterThanOrEqual(2);
    }
  });

  it('has unique tool names, non-empty descriptions, and >= 3 samples per tool', () => {
    const seen = new Set<string>();
    for (const tool of ALL_SHOP_TOOLS) {
      expect(seen.has(tool.name)).toBe(false);
      seen.add(tool.name);
      expect(tool.description.trim().length).toBeGreaterThan(10);
      expect(tool.samples.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('routes every tool sample unambiguously back to its own tool', () => {
    const snap = makeSeedSnapshot();
    for (const tool of ALL_SHOP_TOOLS) {
      for (const sample of tool.samples) {
        const answer = answerQuestion(sample, snap);
        expect(answer.kind, `Sample "${sample}" failed to route to ${tool.name}`).toBe('answered');
        if (answer.kind === 'answered') {
          expect(
            answer.toolName,
            `Sample "${sample}" routed to ${answer.toolName} instead of ${tool.name}`,
          ).toBe(tool.name);
        }
      }
    }
  });

  it('never leaks data belonging to another boutiqueId', () => {
    const snap = makeSeedSnapshot();
    const pollutedSnap: ShopSnapshot = {
      ...snap,
      products: [
        ...snap.products,
        {
          ...INITIAL_PRODUCTS[0],
          id: 'PRD-OTHER',
          boutiqueId: 'BTQ-OTHER-999',
          name: 'Tissu Confidentiel Autre Boutique',
          sellingPrice: 999999,
          quantity: 0,
        },
      ],
      sales: [
        ...snap.sales,
        {
          ...INITIAL_SALES[0],
          id: 'VNT-OTHER',
          boutiqueId: 'BTQ-OTHER-999',
          clientName: 'Client Secret Concurrent',
          total: 888888,
        },
      ],
      expenses: [
        ...snap.expenses,
        {
          id: 'DEP-OTHER',
          boutiqueId: 'BTQ-OTHER-999',
          label: 'Loyer Concurrent',
          category: 'Loyer',
          amount: 777777,
          date: '2026-11-26',
        },
      ],
    };

    const catalogueAnswer = answerQuestion('Liste tous les produits de ma boutique', pollutedSnap);
    expect(catalogueAnswer.kind).toBe('answered');
    if (catalogueAnswer.kind === 'answered' && catalogueAnswer.result.ok) {
      expect(catalogueAnswer.result.text).not.toContain('Tissu Confidentiel');
      expect(catalogueAnswer.result.text).not.toContain('999 999');
    }

    const salesAnswer = answerQuestion("Combien de ventes j'ai fait aujourd'hui ?", pollutedSnap);
    expect(salesAnswer.kind).toBe('answered');
    if (salesAnswer.kind === 'answered' && salesAnswer.result.ok) {
      expect(salesAnswer.result.text).toContain('45 000 F CFA');
      expect(salesAnswer.result.text).not.toContain('888 888');
    }

    const foreignClientAnswer = answerQuestion(
      'Est-ce que Client Secret Concurrent a acheté quelque chose ?',
      pollutedSnap,
    );
    expect(foreignClientAnswer.kind).toBe('answered');
    if (foreignClientAnswer.kind === 'answered' && foreignClientAnswer.result.ok) {
      expect(foreignClientAnswer.result.text).not.toContain('888 888');
    }
  });
});
