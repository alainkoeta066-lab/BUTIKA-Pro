import { describe, expect, it } from 'vitest';
import { INITIAL_PLANS } from '../../data/boutikaSeed';
import type { AiUsageLogEntry } from '../../types/boutika';
import {
  estimateAiCostFCFA,
  evaluateAiQuotaStatus,
  getEffectiveDailyAiQuota,
} from '../aiQuotas';

describe('aiQuotas (Porte 2)', () => {
  const trialPlan = INITIAL_PLANS.find((p) => p.id === 'decouverte')!;
  const lifetimePlan = INITIAL_PLANS.find((p) => p.id === 'lifetime')!;

  it('applique les plafonds journaliers par défaut configurés sur les formules', () => {
    expect(getEffectiveDailyAiQuota(trialPlan)).toBe(15);
    expect(getEffectiveDailyAiQuota(lifetimePlan)).toBe(100);
  });

  it('distingue les appels locaux gratuits (0 crédit) et les requêtes en ligne du jour/mois', () => {
    const logs: AiUsageLogEntry[] = [
      {
        id: '1',
        boutiqueId: 'B1',
        date: '2026-11-30 09:00',
        queryLabel: 'Bilan du jour',
        mode: 'Fonction structurée (0 crédit IA)',
        creditsUsed: 0,
      },
      {
        id: '2',
        boutiqueId: 'B1',
        date: '2026-11-30 10:00',
        queryLabel: 'Conseil stock',
        mode: 'IA Gemini en ligne (Quota)',
        creditsUsed: 1,
      },
      {
        id: '3',
        boutiqueId: 'B1',
        date: '2026-11-29 18:00',
        queryLabel: 'Analyse hier',
        mode: 'IA Gemini en ligne (Quota)',
        creditsUsed: 1,
      },
    ];

    const status = evaluateAiQuotaStatus({
      usageLogs: logs,
      plan: trialPlan,
      today: '2026-11-30',
    });

    expect(status.savedCalls).toBe(1);
    expect(status.usedToday).toBe(1);
    expect(status.usedThisMonth).toBe(2);
    expect(status.dailyLimit).toBe(15);
    expect(status.dailyRemaining).toBe(14);
    expect(status.exhausted).toBe(false);
  });

  it('bloque dès que le quota journalier ou mensuel est atteint', () => {
    const dailyLogs: AiUsageLogEntry[] = Array.from({ length: 15 }, (_, idx) => ({
      id: `log-${idx}`,
      boutiqueId: 'B1',
      date: '2026-11-30 12:00',
      queryLabel: `Question ${idx}`,
      mode: 'IA Gemini en ligne (Quota)',
      creditsUsed: 1,
    }));

    const res = evaluateAiQuotaStatus({
      usageLogs: dailyLogs,
      plan: trialPlan,
      today: '2026-11-30',
    });

    expect(res.dailyExhausted).toBe(true);
    expect(res.exhausted).toBe(true);
    expect(res.reason).toContain('Plafond journalier');
  });

  it('estime le coût unitaire indicatif en F CFA à partir des jetons', () => {
    const cost = estimateAiCostFCFA({ promptTokens: 2000, outputTokens: 400 });
    expect(cost).toBeGreaterThan(0);
    expect(cost).toBeLessThan(5);
  });
});
