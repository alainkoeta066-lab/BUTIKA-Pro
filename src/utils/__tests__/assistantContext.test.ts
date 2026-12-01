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
} from '../../data/boutikaSeed';
import type { ShopSnapshot } from '../../services/shopTools/types';
import { buildShopAssistantContext, validateAssistantPayload } from '../assistantContext';

function makeSnapshot(overrides: Partial<ShopSnapshot> = {}): ShopSnapshot {
  return {
    today: '2026-11-28',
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
    ...overrides,
  };
}

describe('assistantContext builder & multi-boutique isolation', () => {
  it('excludes records from other boutiques and includes client credit debts', () => {
    const polluted = makeSnapshot({
      products: [
        ...INITIAL_PRODUCTS,
        {
          ...INITIAL_PRODUCTS[0],
          id: 'PRD-FOREIGN',
          boutiqueId: 'BTQ-OTHER',
          name: 'Article Secret Concurrent',
          sellingPrice: 999999,
        },
      ],
      clients: [
        ...INITIAL_CLIENTS,
        {
          id: 'CLI-DEBT',
          boutiqueId: INITIAL_BOUTIQUE.id,
          name: 'Salimata Crédit',
          phone: '+226 70 11 22 33',
          city: 'Ouahigouya',
          totalSpent: 30000,
          ordersCount: 2,
          lastVisit: '2026-11-28',
          creditBalance: 14500,
        },
        {
          id: 'CLI-OTHER',
          boutiqueId: 'BTQ-OTHER',
          name: 'Espion Externe',
          phone: '+226 70 99 99 99',
          city: 'Bobo',
          totalSpent: 500000,
          ordersCount: 9,
          lastVisit: '2026-11-28',
          creditBalance: 250000,
        },
      ],
    });

    const ctx = buildShopAssistantContext(polluted);
    expect(ctx).toContain(INITIAL_BOUTIQUE.name);
    expect(ctx).toContain('Client #');
    expect(ctx).toContain('14 500 F CFA');
    expect(ctx).not.toContain('Salimata Crédit');
    expect(ctx).not.toContain('+226 70 11 22 33');
    expect(ctx).not.toContain(INITIAL_BOUTIQUE.ownerName);
    expect(ctx).not.toContain(INITIAL_BOUTIQUE.phone);
    expect(ctx).not.toContain('Article Secret Concurrent');
    expect(ctx).not.toContain('Espion Externe');
    expect(ctx).not.toContain('250 000 F CFA');
  });

  it('redacts phone numbers inside memories and pseudonymizes suppliers', () => {
    const withPii = makeSnapshot({
      memories: [
        {
          ...INITIAL_MEMORIES[0],
          id: 'MEM-PII',
          boutiqueId: INITIAL_BOUTIQUE.id,
          title: 'Livraison client 70 12 34 56',
          content: 'Appeler au +226 76 55 44 33 avant passage.',
          archived: false,
        },
      ],
    });
    const ctx = buildShopAssistantContext(withPii);
    expect(ctx).toContain('Fournisseur #1');
    expect(ctx).toContain('[TÉLÉPHONE MASQUÉ]');
    expect(ctx).not.toContain('70 12 34 56');
    expect(ctx).not.toContain('+226 76 55 44 33');
    expect(ctx).not.toContain(INITIAL_SUPPLIERS[0].phone);
  });

  it('handles a completely empty boutique cleanly without NaN or undefined', () => {
    const empty = makeSnapshot({
      products: [],
      movements: [],
      sales: [],
      orders: [],
      clients: [],
      expenses: [],
      suppliers: [],
      memories: [],
      payments: [],
      aiUsage: [],
      sessions: [],
    });

    const ctx = buildShopAssistantContext(empty);
    expect(ctx).not.toContain('NaN');
    expect(ctx).not.toContain('undefined');
    expect(ctx).toContain('0 F CFA');
  });

  it('validates assistant API request payload and boutiqueId format strictly', () => {
    expect(validateAssistantPayload(null).ok).toBe(false);
    expect(validateAssistantPayload({ query: '', snapshot: {} }).ok).toBe(false);
    const badIdSnap = makeSnapshot({
      boutique: { ...INITIAL_BOUTIQUE, id: '../hack/other' },
    });
    expect(validateAssistantPayload({ query: 'Bilan ?', snapshot: badIdSnap }).ok).toBe(false);

    const valid = validateAssistantPayload({
      query: 'Analyse mes ventes et dettes clients',
      snapshot: makeSnapshot(),
      history: [{ sender: 'merchant', text: 'Bonjour' }],
    });
    expect(valid.ok).toBe(true);
  });
});
