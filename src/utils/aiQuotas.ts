import type { AiUsageLogEntry, PlanId, SubscriptionPlan } from '../types/boutika';
import type { DateKey } from './bilan';

export const DEFAULT_DAILY_AI_QUOTAS: Record<string, number> = {
  decouverte: 10,
  standard: 15,
  premium: 40,
  business: 120,
};

// Tarification indicative de référence pour suivi Porte 2 (FCFA / 1M jetons)
// Basé sur un taux de conversion de ~615 F CFA / USD pour suivi de marge brute SaaS.
export const ESTIMATED_USD_TO_FCFA = 615;
export const ESTIMATED_INPUT_USD_PER_1M = 0.3;
export const ESTIMATED_OUTPUT_USD_PER_1M = 2.5;

export interface AiQuotaStatus {
  usedToday: number;
  usedThisMonth: number;
  savedCalls: number;
  dailyLimit: number;
  monthlyLimit: number;
  dailyRemaining: number;
  monthlyRemaining: number;
  dailyExhausted: boolean;
  monthlyExhausted: boolean;
  exhausted: boolean;
  reason: string | null;
}

export function getEffectiveDailyAiQuota(plan: Pick<SubscriptionPlan, 'id' | 'aiDailyQuota'>): number {
  if (
    typeof plan.aiDailyQuota === 'number' &&
    Number.isFinite(plan.aiDailyQuota) &&
    plan.aiDailyQuota > 0
  ) {
    return Math.floor(plan.aiDailyQuota);
  }
  return DEFAULT_DAILY_AI_QUOTAS[plan.id] ?? 15;
}

export function getEffectiveMonthlyAiQuota(
  plan: Pick<SubscriptionPlan, 'id' | 'aiMonthlyQuota'>,
): number {
  if (
    typeof plan.aiMonthlyQuota === 'number' &&
    Number.isFinite(plan.aiMonthlyQuota) &&
    plan.aiMonthlyQuota > 0
  ) {
    return Math.floor(plan.aiMonthlyQuota);
  }
  if (plan.id === 'decouverte') return 20;
  if (plan.id === 'premium') return 600;
  if (plan.id === 'business') return 2500;
  return 150;
}

export function evaluateAiQuotaStatus(params: {
  usageLogs: AiUsageLogEntry[];
  plan: Pick<SubscriptionPlan, 'id' | 'name' | 'aiDailyQuota' | 'aiMonthlyQuota'>;
  today: DateKey;
}): AiQuotaStatus {
  const { usageLogs, plan, today } = params;
  const monthPrefix = today.slice(0, 7);

  let usedToday = 0;
  let usedThisMonth = 0;
  let savedCalls = 0;

  for (const entry of usageLogs) {
    const credits = Number.isFinite(entry.creditsUsed) ? Math.max(0, entry.creditsUsed) : 0;
    if (credits === 0) {
      savedCalls += 1;
      continue;
    }
    if (entry.date.startsWith(today)) {
      usedToday += credits;
    }
    if (entry.date.startsWith(monthPrefix)) {
      usedThisMonth += credits;
    }
  }

  const dailyLimit = getEffectiveDailyAiQuota(plan);
  const monthlyLimit = getEffectiveMonthlyAiQuota(plan);
  const dailyRemaining = Math.max(0, dailyLimit - usedToday);
  const monthlyRemaining = Math.max(0, monthlyLimit - usedThisMonth);
  const dailyExhausted = usedToday >= dailyLimit;
  const monthlyExhausted = usedThisMonth >= monthlyLimit;
  const exhausted = dailyExhausted || monthlyExhausted;

  let reason: string | null = null;
  if (monthlyExhausted) {
    reason = `Quota mensuel IA atteint pour ${plan.name} (${usedThisMonth}/${monthlyLimit} requêtes). Les outils locaux hors ligne restent disponibles.`;
  } else if (dailyExhausted) {
    reason = `Plafond journalier IA atteint pour aujourd’hui (${usedToday}/${dailyLimit} requêtes). Réessayez demain ou utilisez les outils locaux gratuits.`;
  }

  return {
    usedToday,
    usedThisMonth,
    savedCalls,
    dailyLimit,
    monthlyLimit,
    dailyRemaining,
    monthlyRemaining,
    dailyExhausted,
    monthlyExhausted,
    exhausted,
    reason,
  };
}

export function estimateAiCostFCFA(params: {
  promptTokens?: number;
  outputTokens?: number;
}): number {
  const promptTokens =
    typeof params.promptTokens === 'number' && Number.isFinite(params.promptTokens)
      ? Math.max(0, params.promptTokens)
      : 0;
  const outputTokens =
    typeof params.outputTokens === 'number' && Number.isFinite(params.outputTokens)
      ? Math.max(0, params.outputTokens)
      : 0;

  const usd =
    (promptTokens / 1_000_000) * ESTIMATED_INPUT_USD_PER_1M +
    (outputTokens / 1_000_000) * ESTIMATED_OUTPUT_USD_PER_1M;
  return Math.round(usd * ESTIMATED_USD_TO_FCFA * 100) / 100;
}
