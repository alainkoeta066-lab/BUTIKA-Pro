import { formatFCFA } from '../data/boutikaSeed';
import type { PlanId, SubscriptionPlan } from '../types/boutika';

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

export function derivePublicTariffSummary(plans: SubscriptionPlan[]): PublicTariffSummary {
  const trialPlan = plans.find((p) => p.id === 'decouverte') ?? null;
  const trialAvailable = Boolean(
    trialPlan && trialPlan.dashboardAccess && trialPlan.durationDays > 0,
  );
  const trialDays = Math.max(1, trialPlan?.durationDays || 2);
  const trialMaxDailySales = Math.max(1, trialPlan?.maxDailySales ?? 100);

  const paidPlans = plans
    .filter((p) => p.dashboardAccess && p.priceFCFA > 0)
    .sort((a, b) => a.priceFCFA - b.priceFCFA);

  const standardPlan = plans.find((p) => p.id === 'standard') ?? paidPlans[0] ?? null;
  const entryPaidPlan = paidPlans[0] ?? standardPlan;
  const entryPaidPriceFormatted = formatFCFA(entryPaidPlan?.priceFCFA ?? 2000);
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
