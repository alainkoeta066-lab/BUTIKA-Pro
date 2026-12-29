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

/**
 * Detects an obsolete uncustomized default tariff list (e.g. Standard at 2 000 F CFA
 * or Premium/Business capped at 30 days) saved prior to the official tariff update.
 */
export function isLegacyStandardPlansSnapshot(plans: SubscriptionPlan[]): boolean {
  const trial = plans.find((p) => p.id === 'decouverte');
  const std = plans.find((p) => p.id === 'standard');
  const prem = plans.find((p) => p.id === 'premium');
  const bus = plans.find((p) => p.id === 'business');

  const trialMentionsOld2000 = Boolean(
    trial &&
      (trial.tagline.includes('2 000') ||
        trial.features.some((f) => f.includes('2 000') || f.includes('2000'))),
  );
  if (trialMentionsOld2000) return true;

  const trialMatchesDefault = !trial || (trial.priceFCFA === 0 && trial.durationDays === 2);
  if (!trialMatchesDefault) return false;

  const hasLegacyStandard = std?.priceFCFA === 2000 && std?.durationDays === 30;
  const hasCurrentStandard = std?.priceFCFA === 2500 && std?.durationDays === 30;
  const hasLegacyPremium = prem?.priceFCFA === 5000 && prem?.durationDays === 30;
  const hasLegacyBusiness = bus?.priceFCFA === 10000 && bus?.durationDays === 30;

  if (
    hasLegacyStandard &&
    (!prem || hasLegacyPremium) &&
    (!bus || hasLegacyBusiness)
  ) {
    return true;
  }

  if (hasLegacyPremium && hasLegacyBusiness && (!std || hasCurrentStandard)) {
    return true;
  }

  return false;
}

/**
 * Replaces obsolete built-in default plans with the current official built-in plans
 * while preserving any custom non-built-in plans added by the Admin.
 */
export function upgradeLegacyStandardPlans(
  plans: SubscriptionPlan[],
  officialPlans: SubscriptionPlan[],
): { plans: SubscriptionPlan[]; migrated: boolean } {
  if (!isLegacyStandardPlansSnapshot(plans)) {
    return { plans, migrated: false };
  }
  const officialById = new Map(officialPlans.map((p) => [p.id, p]));
  const seenIds = new Set<string>();
  const merged: SubscriptionPlan[] = [];

  for (const official of officialPlans) {
    seenIds.add(official.id);
    merged.push(official);
  }

  for (const existing of plans) {
    if (!seenIds.has(existing.id) && !officialById.has(existing.id) && !isBuiltInPlanId(existing.id)) {
      seenIds.add(existing.id);
      merged.push(existing);
    }
  }

  return { plans: merged, migrated: true };
}

