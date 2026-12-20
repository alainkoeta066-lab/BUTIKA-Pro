import { describe, expect, it } from 'vitest';
import { INITIAL_PLANS } from '../../data/boutikaSeed';
import { derivePublicTariffSummary } from '../publicTariffs';

describe('derivePublicTariffSummary', () => {
  it('derives default trial and standard prices accurately from INITIAL_PLANS', () => {
    const summary = derivePublicTariffSummary(INITIAL_PLANS);
    expect(summary.trialAvailable).toBe(true);
    expect(summary.trialDays).toBe(2);
    expect(summary.trialMaxDailySales).toBe(100);
    expect(summary.standardPlan?.priceFCFA).toBe(2000);
    expect(summary.entryPaidPriceFormatted).toContain('2');
    expect(summary.entryPaidPriceFormatted).toContain('000 F CFA');
    expect(summary.defaultRegisterPlanId).toBe('decouverte');
  });

  it('reflects dynamic Admin updates to standard price, trial duration, and daily limit', () => {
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
    expect(summary.trialDays).toBe(5);
    expect(summary.trialMaxDailySales).toBe(50);
    expect(summary.standardPlan?.priceFCFA).toBe(3500);
    expect(summary.entryPaidPriceFormatted).toContain('500 F CFA');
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
