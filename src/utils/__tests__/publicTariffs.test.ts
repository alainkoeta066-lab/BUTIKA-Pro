import { describe, expect, it } from 'vitest';
import { INITIAL_PLANS } from '../../data/boutikaSeed';
import { normalizeOfficialPlans } from '../../data/initialPlans';
import {
  MAX_PLATFORM_PLANS,
  derivePublicTariffSummary,
  formatPlanDurationLabel,
  isBuiltInPlanId,
  isValidPlanIdSlug,
  isValidPlansList,
  slugifyPlanId,
} from '../publicTariffs';

describe('derivePublicTariffSummary', () => {
  it('derives default trial and standard prices accurately from INITIAL_PLANS', () => {
    const summary = derivePublicTariffSummary(INITIAL_PLANS);
    expect(summary.trialAvailable).toBe(true);
    expect(summary.trialDays).toBe(2);
    expect(summary.trialMaxDailySales).toBe(100);
    expect(summary.standardPlan?.priceFCFA).toBe(2500);
    expect(summary.standardPlan?.durationDays).toBe(30);
    expect(summary.entryPaidPriceFormatted).toContain('2');
    expect(summary.entryPaidPriceFormatted.replace(/\u202f/g, ' ')).toBe('2 500 F CFA');
    expect(summary.defaultRegisterPlanId).toBe('decouverte');

    const premium = INITIAL_PLANS.find((p) => p.id === 'premium');
    const business = INITIAL_PLANS.find((p) => p.id === 'business');
    expect(premium?.priceFCFA).toBe(5000);
    expect(premium?.durationDays).toBe(60);
    expect(business?.priceFCFA).toBe(10000);
    expect(business?.durationDays).toBe(150);

    expect(formatPlanDurationLabel(2)).toBe('2 jours');
    expect(formatPlanDurationLabel(30)).toBe('1 mois');
    expect(formatPlanDurationLabel(60)).toBe('2 mois');
    expect(formatPlanDurationLabel(150)).toBe('5 mois');
    const stalePlans = INITIAL_PLANS.map((p) => ({ ...p, priceFCFA: 1, durationDays: 99 }));
    expect(normalizeOfficialPlans(stalePlans).map((p) => [p.id, p.priceFCFA, p.durationDays])).toEqual([
      ['decouverte', 0, 2],
      ['standard', 2500, 30],
      ['premium', 5000, 60],
      ['business', 10000, 150],
    ]);
  });

  it('keeps official prices and durations even when stored Admin values are outdated', () => {
    const modified = INITIAL_PLANS.map((p) => {
      if (p.id === 'decouverte') {
        return { ...p, durationDays: 5, maxDailySales: 50 };
      }
      if (p.id === 'standard') {
        return { ...p, priceFCFA: 3500 };
      }
      return p;
    });

    const summary = derivePublicTariffSummary(modified);
    expect(summary.trialAvailable).toBe(true);
    expect(summary.trialDays).toBe(2);
    expect(summary.trialMaxDailySales).toBe(50);
    expect(summary.standardPlan?.priceFCFA).toBe(2500);
    expect(summary.entryPaidPriceFormatted.replace(/\u202f/g, ' ')).toBe('2 500 F CFA');
  });

  it('falls back to paid plan when Admin disables dashboardAccess on trial plan', () => {
    const disabledTrial = INITIAL_PLANS.map((p) =>
      p.id === 'decouverte' ? { ...p, dashboardAccess: false } : p,
    );

    const summary = derivePublicTariffSummary(disabledTrial);
    expect(summary.trialAvailable).toBe(false);
    expect(summary.defaultRegisterPlanId).toBe('standard');
  });
});

describe('custom tariff helpers', () => {
  it('validates custom plan ID slugs and identifies built-in plans', () => {
    expect(isValidPlanIdSlug('grossiste-pro')).toBe(true);
    expect(isValidPlanIdSlug('pack_vip_2')).toBe(true);
    expect(isValidPlanIdSlug('A')).toBe(false);
    expect(isValidPlanIdSlug('UpperCase')).toBe(false);
    expect(isValidPlanIdSlug('-invalid')).toBe(false);
    expect(isValidPlanIdSlug('a'.repeat(41))).toBe(false);

    expect(isBuiltInPlanId('decouverte')).toBe(true);
    expect(isBuiltInPlanId('standard')).toBe(true);
    expect(isBuiltInPlanId('premium')).toBe(true);
    expect(isBuiltInPlanId('business')).toBe(true);
    expect(isBuiltInPlanId('grossiste-pro')).toBe(false);
  });

  it('slugifies French plan names cleanly', () => {
    expect(slugifyPlanId('Grossiste Élite Plus')).toBe('grossiste-elite-plus');
    expect(slugifyPlanId('  VIP  ')).toBe('vip');
    expect(slugifyPlanId('!')).toBe('tarif-perso');
  });

  it('validates plans lists with custom tariffs and enforces MAX_PLATFORM_PLANS', () => {
    const customPlan = {
      ...INITIAL_PLANS[1],
      id: 'grossiste-pro',
      name: 'Grossiste Pro',
      priceFCFA: 7500,
    };
    expect(isValidPlansList([...INITIAL_PLANS, customPlan])).toBe(true);
    expect(isValidPlansList([])).toBe(false);
    expect(isValidPlansList([{ ...customPlan, id: 'Invalid ID' }])).toBe(false);

    const tooMany = Array.from({ length: MAX_PLATFORM_PLANS + 1 }, (_, i) => ({
      ...customPlan,
      id: `plan-${i}`,
    }));
    expect(isValidPlansList(tooMany)).toBe(false);
  });
});
