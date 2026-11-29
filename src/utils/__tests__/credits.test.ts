import { describe, expect, it } from 'vitest';
import type { BoutikaClient, BoutikaSale } from '../../types/boutika';
import {
  applyClientRepayment,
  applyClientSaleCreditDelta,
  calculateCreditSaleAmounts,
  reverseClientCreditOnSaleCancel,
  summarizeClientDebts,
} from '../credits';

function makeClient(overrides: Partial<BoutikaClient> = {}): BoutikaClient {
  return {
    id: 'CLI-1',
    boutiqueId: 'BTQ-1',
    name: 'Mariam Kaboré',
    phone: '+226 70 00 00 01',
    city: 'Ouahigouya',
    totalSpent: 20000,
    ordersCount: 2,
    lastVisit: '2026-11-26',
    creditBalance: 5000,
    ...overrides,
  };
}

function makeSale(overrides: Partial<BoutikaSale> = {}): BoutikaSale {
  return {
    id: 'VNT-1',
    boutiqueId: 'BTQ-1',
    items: [
      {
        productId: 'PRD-1',
        productName: 'Pagne Wax',
        quantity: 1,
        unitPrice: 12000,
        lineTotal: 12000,
      },
    ],
    subtotal: 12000,
    discount: 0,
    total: 12000,
    paymentMethod: 'Crédit client',
    clientName: 'Mariam Kaboré',
    status: 'Validée',
    createdAt: '2026-11-28 10:00',
    paidAmount: 2000,
    creditRemaining: 10000,
    ...overrides,
  };
}

describe('credits pure utilities', () => {
  it('computes integer F CFA paid and remaining credit amounts safely', () => {
    expect(calculateCreditSaleAmounts(15000, 'Crédit client', 5000)).toEqual({
      paidAmount: 5000,
      creditRemaining: 10000,
    });
    expect(calculateCreditSaleAmounts(15000, 'Crédit client', 99000)).toEqual({
      paidAmount: 15000,
      creditRemaining: 0,
    });
    expect(calculateCreditSaleAmounts(15000, 'Crédit client', -500)).toEqual({
      paidAmount: 0,
      creditRemaining: 15000,
    });
    expect(calculateCreditSaleAmounts(15000, 'Espèces', 0)).toEqual({
      paidAmount: 15000,
      creditRemaining: 0,
    });
  });

  it('adds credit balance and visit count on sale without NaN', () => {
    const updated = applyClientSaleCreditDelta(makeClient({ creditBalance: undefined }), {
      saleTotal: 12000,
      creditAdded: 8000,
      today: '2026-11-28',
    });
    expect(updated.ordersCount).toBe(3);
    expect(updated.totalSpent).toBe(32000);
    expect(updated.creditBalance).toBe(8000);
    expect(updated.lastVisit).toBe('2026-11-28');
  });

  it('applies partial or full debt repayment clamped to current balance', () => {
    const c = makeClient({ creditBalance: 7500 });
    const partial = applyClientRepayment(c, 3000, '2026-11-28');
    expect(partial.acceptedAmount).toBe(3000);
    expect(partial.updatedClient.creditBalance).toBe(4500);

    const overpay = applyClientRepayment(partial.updatedClient, 10000, '2026-11-28');
    expect(overpay.acceptedAmount).toBe(4500);
    expect(overpay.updatedClient.creditBalance).toBe(0);
  });

  it('reverses client credit cleanly when a credit sale is cancelled', () => {
    const c = makeClient({ creditBalance: 10000 });
    const sale = makeSale({ creditRemaining: 7000 });
    const updated = reverseClientCreditOnSaleCancel(c, sale);
    expect(updated.creditBalance).toBe(3000);
    expect(updated.totalSpent).toBe(8000);
  });

  it('summarizes total debt, sorted debtors, and credit sales across boutique', () => {
    const clients = [
      makeClient({ id: 'C1', name: 'Awa', creditBalance: 2000 }),
      makeClient({ id: 'C2', name: 'Issaka', creditBalance: 12500 }),
      makeClient({ id: 'C3', name: 'Rasmané', creditBalance: 0 }),
    ];
    const sales = [
      makeSale({ id: 'V1', creditRemaining: 12500 }),
      makeSale({ id: 'V2', status: 'Annulée', creditRemaining: 5000 }),
      makeSale({ id: 'V3', paymentMethod: 'Espèces', creditRemaining: 0 }),
    ];
    const summary = summarizeClientDebts(clients, sales);
    expect(summary.totalDebt).toBe(14500);
    expect(summary.debtors.map((d) => d.name)).toEqual(['Issaka', 'Awa']);
    expect(summary.creditSalesCount).toBe(1);
    expect(summary.creditSalesTotal).toBe(12500);
  });
});
