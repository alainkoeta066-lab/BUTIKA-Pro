import { describe, expect, it } from 'vitest';
import {
  ADMIN_SUPPORT_TEMPLATES,
  SUPPORT_HOURS_HINT,
  SUPPORT_HOURS_SHORT_HINT,
  SUPPORT_MESSAGE_MAX_LENGTH,
  assertMerchantSupportWindowOpen,
  evaluateSupportSchedule,
  sanitizeSupportMessageBody,
} from '../supportSchedule';

describe('supportSchedule (Burkina Faso 08h-18h, repos dominical)', () => {
  it('is open Monday through Saturday from 08:00 inclusive to 17:59 UTC', () => {
    // Monday 08:00 UTC
    const monOpen = evaluateSupportSchedule(new Date('2026-12-14T08:00:00Z'));
    expect(monOpen.isOpen).toBe(true);
    expect(monOpen.status).toBe('open');
    expect(monOpen.badgeLabel).toBe('Support ouvert');
    expect(assertMerchantSupportWindowOpen(new Date('2026-12-14T08:00:00Z')).isOpen).toBe(true);

    // Saturday 17:59 UTC
    const satBeforeClose = evaluateSupportSchedule(new Date('2026-12-19T17:59:00Z'));
    expect(satBeforeClose.isOpen).toBe(true);
    expect(satBeforeClose.status).toBe('open');
    expect(assertMerchantSupportWindowOpen(new Date('2026-12-19T17:59:00Z')).isOpen).toBe(true);
  });

  it('blocks merchant sending before 08:00 and starting at 18:00 UTC on weekdays/Saturday', () => {
    // Tuesday 07:59 UTC
    const tuesEarly = evaluateSupportSchedule(new Date('2026-12-15T07:59:00Z'));
    expect(tuesEarly.isOpen).toBe(false);
    expect(tuesEarly.status).toBe('closed_hours');
    expect(tuesEarly.headline).toContain('aujourd’hui à 08h00');
    expect(tuesEarly.detail).toContain('bloqué en dehors des heures ouvrables');
    expect(() => assertMerchantSupportWindowOpen(new Date('2026-12-15T07:59:00Z'))).toThrow(
      /heures ouvrables/i,
    );

    // Saturday 18:00 UTC -> reopens Monday
    const satClosed = evaluateSupportSchedule(new Date('2026-12-19T18:00:00Z'));
    expect(satClosed.isOpen).toBe(false);
    expect(satClosed.status).toBe('closed_hours');
    expect(satClosed.headline).toContain('lundi à 08h00');
    expect(() => assertMerchantSupportWindowOpen(new Date('2026-12-19T18:00:00Z'))).toThrow(
      /lundi à 08h00/i,
    );
  });

  it('blocks merchant sending all day on Sunday with responsible wording', () => {
    const sunNoon = evaluateSupportSchedule(new Date('2026-12-20T12:00:00Z'));
    expect(sunNoon.isOpen).toBe(false);
    expect(sunNoon.isSunday).toBe(true);
    expect(sunNoon.status).toBe('closed_sunday');
    expect(sunNoon.badgeLabel).toBe('Repos dominical');
    expect(sunNoon.hoursHint).toBe(SUPPORT_HOURS_HINT);
    expect(SUPPORT_HOURS_SHORT_HINT).toBe('Lun–Sam · 08h–18h (repos dominical)');
    expect(SUPPORT_HOURS_SHORT_HINT.toLowerCase()).not.toContain('pas le dimanche');
    expect(() => assertMerchantSupportWindowOpen(new Date('2026-12-20T12:00:00Z'))).toThrow(
      /repos dominical/i,
    );
  });

  it('sanitizes and bounds message bodies and exposes Admin templates including trial warning', () => {
    expect(sanitizeSupportMessageBody('  Bonjour Admin  ')).toBe('Bonjour Admin');
    expect(sanitizeSupportMessageBody('a'.repeat(SUPPORT_MESSAGE_MAX_LENGTH + 200)).length).toBe(
      SUPPORT_MESSAGE_MAX_LENGTH,
    );
    const trialTemplate = ADMIN_SUPPORT_TEMPLATES.find((t) => t.id === 'trial_reuse_warning');
    expect(trialTemplate).toBeDefined();
    expect(trialTemplate?.topic).toBe('trial_limit');
    expect(trialTemplate?.body).toContain('2 jours');
  });
});
