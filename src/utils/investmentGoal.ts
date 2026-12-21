import type { BoutikaSale } from '../types/boutika';

export const CELEBRATION_DURATION_MS = 5 * 60 * 60 * 1000; // 5 heures
const STORAGE_KEY_PREFIX = 'boutika-investment-goal-v1:';

export interface InvestmentGoalRecord {
  boutiqueId: string;
  targetAmountFCFA: number | null;
  baselineRevenueFCFA: number;
  createdAt: string;
  onboardingCompleted: boolean;
  achieved: boolean;
  achievedAtMs: number | null;
  celebrationEndsAtMs: number | null;
  messageDismissed?: boolean;
}

export function getInvestmentGoalStorageKey(boutiqueId: string): string {
  return `${STORAGE_KEY_PREFIX}${boutiqueId}`;
}

export function computeValidatedSalesTotal(sales: BoutikaSale[]): number {
  let sum = 0;
  for (const s of sales) {
    if (s.status === 'Validée' && Number.isFinite(s.total) && s.total > 0) {
      sum += s.total;
    }
  }
  return Math.round(sum);
}

export function loadInvestmentGoal(boutiqueId: string): InvestmentGoalRecord | null {
  if (!boutiqueId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage?.getItem(getInvestmentGoalStorageKey(boutiqueId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<InvestmentGoalRecord> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const target =
      typeof parsed.targetAmountFCFA === 'number' &&
      Number.isFinite(parsed.targetAmountFCFA) &&
      parsed.targetAmountFCFA > 0
        ? Math.round(parsed.targetAmountFCFA)
        : null;
    const baseline =
      typeof parsed.baselineRevenueFCFA === 'number' &&
      Number.isFinite(parsed.baselineRevenueFCFA) &&
      parsed.baselineRevenueFCFA >= 0
        ? Math.round(parsed.baselineRevenueFCFA)
        : 0;
    return {
      boutiqueId,
      targetAmountFCFA: target,
      baselineRevenueFCFA: baseline,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      achieved: Boolean(parsed.achieved),
      achievedAtMs:
        typeof parsed.achievedAtMs === 'number' && Number.isFinite(parsed.achievedAtMs)
          ? parsed.achievedAtMs
          : null,
      celebrationEndsAtMs:
        typeof parsed.celebrationEndsAtMs === 'number' &&
        Number.isFinite(parsed.celebrationEndsAtMs)
          ? parsed.celebrationEndsAtMs
          : null,
      messageDismissed: Boolean(parsed.messageDismissed),
    };
  } catch {
    return null;
  }
}

export function saveInvestmentGoal(record: InvestmentGoalRecord): void {
  if (!record.boutiqueId || typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(
      getInvestmentGoalStorageKey(record.boutiqueId),
      JSON.stringify(record),
    );
  } catch {
    // Ignore si localStorage est plein ou bloqué
  }
}

export function initPendingPostSignupGoal(boutiqueId: string): InvestmentGoalRecord {
  const existing = loadInvestmentGoal(boutiqueId);
  if (existing && !existing.onboardingCompleted) return existing;
  const record: InvestmentGoalRecord = {
    boutiqueId,
    targetAmountFCFA: existing?.targetAmountFCFA ?? null,
    baselineRevenueFCFA: 0,
    createdAt: new Date().toISOString(),
    onboardingCompleted: false,
    achieved: false,
    achievedAtMs: null,
    celebrationEndsAtMs: null,
    messageDismissed: false,
  };
  saveInvestmentGoal(record);
  return record;
}

export function setInvestmentGoalTarget(
  boutiqueId: string,
  targetAmountFCFA: number | null,
  currentTotalSalesFCFA: number,
  options?: { resetBaseline?: boolean; onboardingCompleted?: boolean },
): InvestmentGoalRecord {
  const prev = loadInvestmentGoal(boutiqueId);
  const cleanTarget =
    targetAmountFCFA !== null && Number.isFinite(targetAmountFCFA) && targetAmountFCFA > 0
      ? Math.round(targetAmountFCFA)
      : null;
  const keepBaseline = options?.resetBaseline === false && prev ? prev.baselineRevenueFCFA : 0;
  const baseline = options?.resetBaseline ? Math.max(0, Math.round(currentTotalSalesFCFA)) : keepBaseline;

  const progress = Math.max(0, Math.round(currentTotalSalesFCFA) - baseline);
  const targetChanged = (prev?.targetAmountFCFA ?? null) !== cleanTarget;
  const alreadyAchieved = !targetChanged && !options?.resetBaseline && Boolean(prev?.achieved);

  const next: InvestmentGoalRecord = {
    boutiqueId,
    targetAmountFCFA: cleanTarget,
    baselineRevenueFCFA: baseline,
    createdAt: prev?.createdAt ?? new Date().toISOString(),
    onboardingCompleted: options?.onboardingCompleted ?? prev?.onboardingCompleted ?? true,
    achieved: alreadyAchieved && cleanTarget !== null,
    achievedAtMs: alreadyAchieved ? (prev?.achievedAtMs ?? null) : null,
    celebrationEndsAtMs: alreadyAchieved ? (prev?.celebrationEndsAtMs ?? null) : null,
    messageDismissed: alreadyAchieved ? Boolean(prev?.messageDismissed) : false,
  };

  if (cleanTarget !== null && !next.achieved && progress >= cleanTarget) {
    const nowMs = Date.now();
    next.achieved = true;
    next.achievedAtMs = nowMs;
    next.celebrationEndsAtMs = nowMs + CELEBRATION_DURATION_MS;
    next.messageDismissed = false;
  }

  saveInvestmentGoal(next);
  return next;
}

export function evaluateGoalAchievement(
  goal: InvestmentGoalRecord | null,
  totalValidatedSalesFCFA: number,
  nowMs: number = Date.now(),
): { nextGoal: InvestmentGoalRecord | null; justAchieved: boolean } {
  if (!goal || !goal.targetAmountFCFA || goal.targetAmountFCFA <= 0 || goal.achieved) {
    return { nextGoal: goal, justAchieved: false };
  }
  const progress = Math.max(0, Math.round(totalValidatedSalesFCFA) - goal.baselineRevenueFCFA);
  if (progress < goal.targetAmountFCFA) {
    return { nextGoal: goal, justAchieved: false };
  }
  const nextGoal: InvestmentGoalRecord = {
    ...goal,
    achieved: true,
    achievedAtMs: nowMs,
    celebrationEndsAtMs: nowMs + CELEBRATION_DURATION_MS,
    messageDismissed: false,
  };
  saveInvestmentGoal(nextGoal);
  return { nextGoal, justAchieved: true };
}

export function isCelebrationActive(
  goal: InvestmentGoalRecord | null,
  nowMs: number = Date.now(),
): boolean {
  return Boolean(
    goal &&
      goal.achieved &&
      typeof goal.celebrationEndsAtMs === 'number' &&
      nowMs < goal.celebrationEndsAtMs,
  );
}

export function formatCelebrationRemaining(
  celebrationEndsAtMs: number | null,
  nowMs: number = Date.now(),
): string {
  if (!celebrationEndsAtMs || nowMs >= celebrationEndsAtMs) return '';
  const totalSeconds = Math.max(0, Math.ceil((celebrationEndsAtMs - nowMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}min`;
  }
  if (minutes > 0) {
    return `${minutes} min`;
  }
  return `${totalSeconds} s`;
}
