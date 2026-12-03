import { describe, expect, it } from 'vitest';
import {
  DailyDigestSettings,
  describeNextDigestSchedule,
  digestPeriods,
  digestSlotKey,
  isDigestDue,
  isValidTime,
  shouldResetTriggerForTimeChange,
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

  it('permet de reprogrammer une nouvelle heure le même jour grâce à lastTriggeredSlot', () => {
    const slot19 = digestSlotKey('2026-11-27', '19:00');
    // Déjà déclenché pour 19:00 : ne re-déclenche pas à 19:10 pour 19:00
    expect(
      isDigestDue(
        new Date(2026, 10, 27, 19, 10),
        makeSettings({
          time: '19:00',
          lastTriggeredDate: '2026-11-27',
          lastTriggeredSlot: slot19,
        }),
      ),
    ).toBe(false);

    // Reprogrammé à 20:00 le même jour : attend 20:00 puis se déclenche
    expect(
      isDigestDue(
        new Date(2026, 10, 27, 19, 10),
        makeSettings({
          time: '20:00',
          lastTriggeredDate: '2026-11-27',
          lastTriggeredSlot: slot19,
        }),
      ),
    ).toBe(false);

    expect(
      isDigestDue(
        new Date(2026, 10, 27, 20, 0),
        makeSettings({
          time: '20:00',
          lastTriggeredDate: '2026-11-27',
          lastTriggeredSlot: slot19,
        }),
      ),
    ).toBe(true);

    expect(shouldResetTriggerForTimeChange(new Date(2026, 10, 27, 19, 30), '20:00')).toBe(true);
    expect(shouldResetTriggerForTimeChange(new Date(2026, 10, 27, 19, 30), '19:00')).toBe(false);

    const status = describeNextDigestSchedule(
      new Date(2026, 10, 27, 17, 15),
      makeSettings({ time: '19:00' }),
    );
    expect(status.active).toBe(true);
    expect(status.remainingLabel).toContain('19:00');
    expect(status.remainingLabel).toContain('1h 45min');
  });

  it('isole la déduplication par boutiqueId pour une même journée', () => {
    const slot19 = digestSlotKey('2026-11-27', '19:00');
    const settings = makeSettings({
      time: '19:00',
      lastTriggeredDate: '2026-11-27',
      lastTriggeredSlot: slot19,
      lastTriggeredBoutiqueId: 'BTK-A',
    });

    expect(isDigestDue(new Date(2026, 10, 27, 19, 10), settings, 'BTK-A')).toBe(false);
    expect(isDigestDue(new Date(2026, 10, 27, 19, 10), settings, 'BTK-B')).toBe(true);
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
