import { describe, expect, it } from 'vitest';
import {
  DailyDigestSettings,
  digestPeriods,
  isDigestDue,
  isValidTime,
  todayKey,
} from '../digestSchedule';

function makeSettings(overrides: Partial<DailyDigestSettings> = {}): DailyDigestSettings {
  return {
    enabled: true,
    time: '19:00',
    recipientPhone: '+226 70 12 34 56',
    appendMonthEnd: true,
    appendYearEnd: true,
    lastTriggeredDate: null,
    ...overrides,
  };
}

describe('digestSchedule — isDigestDue', () => {
  it('déclenche uniquement à partir de l’heure prévue et sans doublon le même jour', () => {
    expect(isDigestDue(new Date(2026, 10, 27, 18, 59), makeSettings())).toBe(false);
    expect(isDigestDue(new Date(2026, 10, 27, 19, 0), makeSettings())).toBe(true);
    expect(
      isDigestDue(new Date(2026, 10, 27, 20, 15), makeSettings({ lastTriggeredDate: '2026-11-27' })),
    ).toBe(false);
    expect(
      isDigestDue(new Date(2026, 10, 28, 19, 0), makeSettings({ lastTriggeredDate: '2026-11-27' })),
    ).toBe(true);
    expect(isDigestDue(new Date(2026, 10, 27, 19, 30), makeSettings({ enabled: false }))).toBe(
      false,
    );
    expect(isDigestDue(new Date(2026, 10, 27, 19, 30), makeSettings({ time: '25:00' }))).toBe(
      false,
    );
    expect(isDigestDue(new Date(2026, 10, 27, 19, 30), makeSettings({ time: '7h' }))).toBe(false);
    expect(isValidTime('19:00')).toBe(true);
    expect(todayKey(new Date(2026, 10, 27, 8, 5))).toBe('2026-11-27');
  });
});

describe('digestSchedule — digestPeriods', () => {
  it('ajoute le bilan mensuel en fin de mois et annuel le 31 décembre', () => {
    const s = makeSettings();
    expect(digestPeriods('2026-11-27', s).map((p) => p.kind)).toEqual(['day']);
    expect(digestPeriods('2026-11-30', s).map((p) => p.kind)).toEqual(['day', 'month']);
    expect(digestPeriods('2026-12-31', s).map((p) => p.kind)).toEqual(['day', 'month', 'year']);
    expect(digestPeriods('2027-02-28', s).map((p) => p.kind)).toEqual(['day', 'month']);
    expect(digestPeriods('2028-02-28', s).map((p) => p.kind)).toEqual(['day']);
    expect(digestPeriods('2028-02-29', s).map((p) => p.kind)).toEqual(['day', 'month']);

    const disabledOptions = makeSettings({ appendMonthEnd: false, appendYearEnd: false });
    expect(digestPeriods('2026-12-31', disabledOptions).map((p) => p.kind)).toEqual(['day']);
  });
});
