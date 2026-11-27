import { BilanPeriod, DateKey, isDateKey, lastDayOfMonth } from './bilan';

export interface DailyDigestSettings {
  enabled: boolean;
  time: string; // 'HH:MM' 24 h, valide de 00:00 à 23:59
  recipientPhone: string;
  appendMonthEnd: boolean;
  appendYearEnd: boolean;
  lastTriggeredDate: DateKey | null;
}

export function isValidTime(t: string): boolean {
  if (typeof t !== 'string') return false;
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(t);
}

export function todayKey(now: Date): DateKey {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDigestDue(now: Date, s: DailyDigestSettings): boolean {
  if (!s.enabled) return false;
  if (!isValidTime(s.time)) return false;

  const today = todayKey(now);
  if (s.lastTriggeredDate === today) return false;

  const [hhStr, mmStr] = s.time.split(':');
  const targetMinutes = Number(hhStr) * 60 + Number(mmStr);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  return currentMinutes >= targetMinutes;
}

export function digestPeriods(today: DateKey, s: DailyDigestSettings): BilanPeriod[] {
  if (!isDateKey(today)) return [];
  const [yearStr, monthStr, dayStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const periods: BilanPeriod[] = [{ kind: 'day', date: today }];

  if (s.appendMonthEnd && day === lastDayOfMonth(year, month)) {
    periods.push({ kind: 'month', year, month });
  }

  if (s.appendYearEnd && month === 12 && day === 31) {
    periods.push({ kind: 'year', year });
  }

  return periods;
}
