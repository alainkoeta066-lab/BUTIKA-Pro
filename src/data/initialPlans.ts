import type { SubscriptionPlan } from '../types/boutika.ts';

export const INITIAL_PLANS: SubscriptionPlan[] = [
  {
    id: 'decouverte',
    name: 'Essai Gratuit · 48 heures',
    priceFCFA: 0,
    durationDays: 2,
    tagline: '2 jours (48 heures) gratuits activés automatiquement à la première inscription locale.',
    dashboardAccess: true,
    maxBoutiques: 1,
    maxDevices: 1,
    maxProducts: 500,
    aiDailyQuota: 15,
    aiMonthlyQuota: 40,
    maxDailySales: 100,
    aiTier: 'Essai complet 48h hors ligne + Assistant',
    features: [
      'Activation automatique dès la première inscription sans Internet',
      '1 seul essai gratuit de 48 heures par installation admissible',
      'Caisse, stock, dépenses, crédits clients et bilans PDF complets',
      'Aucune donnée supprimée à la fin de l’essai',
    ],
  },
  {
    id: 'lifetime',
    name: 'ACCÈS À VIE BOUTIKA-PRO',
    priceFCFA: 3000,
    durationDays: 36500,
    isLifetime: true,
    tagline: 'Paiement unique de 3 000 F CFA — Aucun abonnement mensuel, utilisation illimitée sur cette installation.',
    dashboardAccess: true,
    maxBoutiques: 5,
    maxDevices: 1,
    maxProducts: 10000,
    aiDailyQuota: 100,
    aiMonthlyQuota: 2500,
    aiTier: 'Accès à vie complet hors ligne + Assistant IA en ligne',
    highlighted: true,
    features: [
      'Accès commercial complet sans abonnement ni renouvellement mensuel',
      'Paiement manuel Orange Money (*144*10*45023040#) — 3 000 F CFA',
      'Activation hors ligne par code individuel signé cryptographiquement',
      'Sauvegarde chiffrée (.boutika) & transfert direct entre téléphones',
    ],
  },
];

const OFFICIAL_PLAN_TERMS: Record<
  string,
  { name: string; priceFCFA: number; durationDays: number; isLifetime?: boolean }
> = {
  decouverte: { name: 'Essai Gratuit · 48 heures', priceFCFA: 0, durationDays: 2 },
  lifetime: {
    name: 'ACCÈS À VIE BOUTIKA-PRO',
    priceFCFA: 3000,
    durationDays: 36500,
    isLifetime: true,
  },
};

export function normalizeOfficialPlans(
  plans: SubscriptionPlan[] | null | undefined,
): SubscriptionPlan[] {
  const source = Array.isArray(plans) ? plans : [];
  return INITIAL_PLANS.map((base) => {
    const existing = source.find((plan) => plan.id === base.id);
    const terms = OFFICIAL_PLAN_TERMS[base.id];
    return {
      ...base,
      ...(existing ?? {}),
      id: base.id,
      name: terms.name,
      priceFCFA: terms.priceFCFA,
      durationDays: terms.durationDays,
      ...(terms.isLifetime ? { isLifetime: true } : {}),
    };
  });
}
