import type { SubscriptionPlan } from '../types/boutika.ts';

export const INITIAL_PLANS: SubscriptionPlan[] = [
  {
    id: 'decouverte',
    name: 'Essai Gratuit (2 jours)',
    priceFCFA: 0,
    durationDays: 2,
    tagline: '2 jours gratuits lors de la première inscription (valable une seule fois par boutique)',
    dashboardAccess: true,
    maxBoutiques: 1,
    maxDevices: 1,
    maxProducts: 200,
    aiDailyQuota: 10,
    aiMonthlyQuota: 20,
    maxDailySales: 100,
    aiTier: 'Essai limité (2 jours · 10 req. IA/jour · 100 ventes/jour)',
    features: [
      'Valable une seule fois par boutique lors de la première inscription',
      'Accès complet pendant 2 jours maximum',
      'Jusqu’à 100 ventes validées par jour',
      'Passage vers Standard (2 500 F CFA / mois) pour continuer',
    ],
  },
  {
    id: 'standard',
    name: 'Standard · 1 mois',
    priceFCFA: 2500,
    durationDays: 30,
    tagline: 'Abonnement Standard pour une durée de 1 mois.',
    dashboardAccess: true,
    maxBoutiques: 1,
    maxDevices: 2,
    maxProducts: 150,
    aiDailyQuota: 15,
    aiMonthlyQuota: 150,
    aiTier: 'Assistant IA essentiel (15/jour · 150/mois)',
    features: [
      '1 boutique personnalisée avec espace dédié',
      'Jusqu’à 150 produits et alertes de rupture',
      'Caisse, commandes clients et suivi des dépenses',
      'Assistant BOUTIKA-GESTION en ligne (15 req./jour · 150/mois)',
    ],
  },
  {
    id: 'premium',
    name: 'Standard · 2 mois',
    priceFCFA: 5000,
    durationDays: 60,
    tagline: 'Abonnement Standard pour une durée de 2 mois.',
    dashboardAccess: true,
    maxBoutiques: 3,
    maxDevices: 3,
    maxProducts: 2000,
    aiDailyQuota: 40,
    aiMonthlyQuota: 600,
    aiTier: 'Assistant IA complet (40/jour · 600/mois)',
    highlighted: true,
    features: [
      'Jusqu’à 3 boutiques isolées sur le même compte',
      'Produits, mouvements de stock et clients illimités',
      'Mémoire permanente & recherche documentaire (40 req./jour · 600/mois)',
      'Support prioritaire & préparation mooré / dioula',
    ],
  },
  {
    id: 'business',
    name: 'Standard · 5 mois',
    priceFCFA: 10000,
    durationDays: 150,
    tagline: 'Abonnement Standard pour une durée de 5 mois.',
    dashboardAccess: true,
    maxBoutiques: 15,
    maxDevices: 10,
    maxProducts: 10000,
    aiDailyQuota: 120,
    aiMonthlyQuota: 2500,
    aiTier: 'IA multi-boutiques & audit avancé (120/jour · 2 500/mois)',
    features: [
      'Jusqu’à 15 boutiques indépendantes',
      'Contrôle avancé des sessions et appareils',
      'Rapports consolidés & quota IA étendu (120 req./jour · 2 500/mois)',
      'Accompagnement dédié à l’intégration paiements',
    ],
  },
];


/**
 * Tarifs officiels BOUTIKA-Pro. Les valeurs de prix et de durée sont verrouillées
 * ici afin que les caches, les paramètres Firestore et la console restent cohérents.
 * Les limites fonctionnelles et les forfaits personnalisés restent conservés.
 */
const OFFICIAL_PLAN_TERMS: Record<string, { name: string; priceFCFA: number; durationDays: number }> = {
  decouverte: { name: 'Essai gratuit · 2 jours', priceFCFA: 0, durationDays: 2 },
  standard: { name: 'Standard · 1 mois', priceFCFA: 2500, durationDays: 30 },
  premium: { name: 'Standard · 2 mois', priceFCFA: 5000, durationDays: 60 },
  business: { name: 'Standard · 5 mois', priceFCFA: 10000, durationDays: 150 },
};

export function normalizeOfficialPlans(plans: SubscriptionPlan[] | null | undefined): SubscriptionPlan[] {
  const source = Array.isArray(plans) ? plans : [];
  const builtIns = INITIAL_PLANS.map((base) => {
    const existing = source.find((plan) => plan.id === base.id);
    const terms = OFFICIAL_PLAN_TERMS[base.id];
    return {
      ...base,
      ...(existing ?? {}),
      id: base.id,
      name: terms.name,
      priceFCFA: terms.priceFCFA,
      durationDays: terms.durationDays,
    };
  });
  const customPlans = source
    .filter((plan) => !Object.prototype.hasOwnProperty.call(OFFICIAL_PLAN_TERMS, plan.id))
    .slice(0, Math.max(0, 10 - builtIns.length));
  return [...builtIns, ...customPlans];
}
