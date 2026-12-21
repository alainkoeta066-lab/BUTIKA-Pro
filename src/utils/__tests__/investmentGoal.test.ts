import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CELEBRATION_DURATION_MS,
  computeValidatedSalesTotal,
  evaluateGoalAchievement,
  formatCelebrationRemaining,
  initPendingPostSignupGoal,
  isCelebrationActive,
  loadInvestmentGoal,
  setInvestmentGoalTarget,
} from '../investmentGoal';
import { isAndroidDevice } from '../platformRuntime';
import type { BoutikaSale } from '../../types/boutika';

function createMemoryLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

function makeSale(total: number, status: 'Validée' | 'Annulée' = 'Validée'): BoutikaSale {
  return {
    id: `SL-${Math.random().toString(36).slice(2, 8)}`,
    boutiqueId: 'BTK-TEST',
    items: [],
    subtotal: total,
    discount: 0,
    total,
    paymentMethod: 'Espèces',
    clientName: 'Client comptoir',
    status,
    createdAt: '2026-12-21T10:00:00Z',
  };
}

describe('investmentGoal & 5-hour floral celebration', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: createMemoryLocalStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects Android user agents cleanly', () => {
    expect(isAndroidDevice('Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36')).toBe(
      true,
    );
    expect(isAndroidDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0')).toBe(
      false,
    );
    expect(isAndroidDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(false);
  });

  it('computes total validated sales excluding cancelled sales', () => {
    const sales = [makeSale(15000, 'Validée'), makeSale(9000, 'Annulée'), makeSale(35000, 'Validée')];
    expect(computeValidatedSalesTotal(sales)).toBe(50000);
  });

  it('initializes post-signup prompt and persists target amount', () => {
    const pending = initPendingPostSignupGoal('BTK-NEW');
    expect(pending.onboardingCompleted).toBe(false);
    expect(pending.targetAmountFCFA).toBeNull();

    const updated = setInvestmentGoalTarget('BTK-NEW', 100000, 0, {
      onboardingCompleted: true,
    });
    expect(updated.onboardingCompleted).toBe(true);
    expect(updated.targetAmountFCFA).toBe(100000);
    expect(loadInvestmentGoal('BTK-NEW')?.targetAmountFCFA).toBe(100000);
  });

  it('triggers a 5-hour celebration when validated sales reach invested sum and expires after 5h', () => {
    const baseTime = 1_750_000_000_000;
    const goal = setInvestmentGoalTarget('BTK-GOAL', 100000, 40000, {
      onboardingCompleted: true,
    });
    expect(goal.achieved).toBe(false);

    const notYet = evaluateGoalAchievement(goal, 99999, baseTime);
    expect(notYet.justAchieved).toBe(false);

    const achieved = evaluateGoalAchievement(goal, 100000, baseTime);
    expect(achieved.justAchieved).toBe(true);
    expect(achieved.nextGoal?.achieved).toBe(true);
    expect(achieved.nextGoal?.celebrationEndsAtMs).toBe(baseTime + CELEBRATION_DURATION_MS);

    expect(isCelebrationActive(achieved.nextGoal, baseTime + 1000)).toBe(true);
    expect(isCelebrationActive(achieved.nextGoal, baseTime + CELEBRATION_DURATION_MS - 1)).toBe(true);
    expect(isCelebrationActive(achieved.nextGoal, baseTime + CELEBRATION_DURATION_MS)).toBe(false);

    expect(formatCelebrationRemaining(baseTime + CELEBRATION_DURATION_MS, baseTime)).toBe('5h 00min');
    expect(
      formatCelebrationRemaining(baseTime + CELEBRATION_DURATION_MS, baseTime + 2 * 60 * 60 * 1000 + 15 * 60 * 1000),
    ).toBe('2h 45min');
    expect(
      formatCelebrationRemaining(baseTime + CELEBRATION_DURATION_MS, baseTime + CELEBRATION_DURATION_MS),
    ).toBe('');

    // Ne se redéclenche pas une seconde fois pour le même objectif déjà célébré
    const secondEval = evaluateGoalAchievement(achieved.nextGoal, 200000, baseTime + 60_000);
    expect(secondEval.justAchieved).toBe(false);
  });
});
