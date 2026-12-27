import { formatFCFA } from './formatFCFA.ts';
import { normalizeOfficialPlans } from '../data/initialPlans.ts';
import type { PlanId, SubscriptionPlan } from '../types/boutika';

export const MAX_PLATFORM_PLANS = 10;
export const BUILTIN_PLAN_IDS = ['decouverte', 'standard', 'premium', 'business'] as const;
const PLAN_ID_SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,39}$/;

export function isValidPlanIdSlug(raw: unknown): raw is PlanId {
  return typeof raw === 'string' && PLAN_ID_SLUG_REGEX.test(raw);
}

export function isBuiltInPlanId(planId: string): boolean {
  return (BUILTIN_PLAN_IDS as readonly string[]).includes(planId);
}

export function slugifyPlanId(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  if (slug.length >= 2) return slug;
  return 'tarif-perso';
}

export function isValidPlansList(raw: unknown): raw is SubscriptionPlan[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PLATFORM_PLANS) {
    return false;
  }
  return raw.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const p = item as Record<string, unknown>;
    return (
      isValidPlanIdSlug(p.id) &&
      typeof p.name === 'string' &&
      p.name.trim().length > 0 &&
      typeof p.priceFCFA === 'number' &&
      Number.isFinite(p.priceFCFA) &&
      p.priceFCFA >= 0 &&
      typeof p.durationDays === 'number' &&
      Number.isFinite(p.durationDays) &&
      p.durationDays >= 1
    );
  });
}

export interface PublicTariffSummary {
  trialPlan: SubscriptionPlan | null;
  trialAvailable: boolean;
  trialDays: number;
  trialMaxDailySales: number;
  standardPlan: SubscriptionPlan | null;
  entryPaidPlan: SubscriptionPlan | null;
  entryPaidPriceFormatted: string;
  defaultRegisterPlanId: PlanId;
}

export function formatPlanDurationLabel(durationDays: number): string {
  const safeDays = Math.max(1, Math.round(Number.isFinite(durationDays) ? durationDays : 30));
  if (safeDays === 1) return '1 jour';
  if (safeDays % 30 === 0) {
    return `${safeDays / 30} mois`;
  }
  return `${safeDays} jours`;
}

export function derivePublicTariffSummary(plans: SubscriptionPlan[]): PublicTariffSummary {
  // Toujours appliquer les tarifs officiels, même si Firestore contient d'anciennes valeurs.
  const canonicalPlans = normalizeOfficialPlans(plans);
  const trialPlan = canonicalPlans.find((p) => p.id === 'decouverte') ?? null;
  const trialAvailable = Boolean(
    trialPlan && trialPlan.dashboardAccess && trialPlan.durationDays > 0,
  );
  const trialDays = Math.max(1, trialPlan?.durationDays || 2);
  const trialMaxDailySales = Math.max(1, trialPlan?.maxDailySales ?? 100);

  const paidPlans = canonicalPlans
    .filter((p) => p.dashboardAccess && p.priceFCFA > 0)
    .sort((a, b) => a.priceFCFA - b.priceFCFA);

  const standardPlan = canonicalPlans.find((p) => p.id === 'standard') ?? paidPlans[0] ?? null;
  const entryPaidPlan = paidPlans[0] ?? standardPlan;
  const entryPaidPriceFormatted = formatFCFA(entryPaidPlan?.priceFCFA ?? 2500);
  const defaultRegisterPlanId: PlanId = trialAvailable
    ? 'decouverte'
    : entryPaidPlan?.id ?? 'standard';

  return {
    trialPlan,
    trialAvailable,
    trialDays,
    trialMaxDailySales,
    standardPlan,
    entryPaidPlan,
    entryPaidPriceFormatted,
    defaultRegisterPlanId,
  };
}
