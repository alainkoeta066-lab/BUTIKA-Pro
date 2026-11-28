import {
  addDays,
  assertNever,
  BilanInput,
  computeBilan,
  DateKey,
  isDateKey,
} from './bilan';

export type TrendRange = '7d' | '30d' | '12m';

export interface TrendPoint {
  key: string;
  label: string;
  sales: number;
  expenses: number;
  netIncome: number;
}

const WEEKDAYS_SHORT_FR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'] as const;

const MONTHS_SHORT_FR = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sep',
  'Oct',
  'Nov',
  'Déc',
] as const;

function parseValidDateParts(date: DateKey): { year: number; month: number; day: number } | null {
  if (!isDateKey(date)) return null;
  const parts = date.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!Number.isSafeInteger(year) || !Number.isSafeInteger(month) || !Number.isSafeInteger(day)) {
    return null;
  }
  return { year, month, day };
}

function dayLabel7d(date: DateKey): string {
  const parts = parseValidDateParts(date);
  if (!parts) return date;
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return WEEKDAYS_SHORT_FR[utc.getUTCDay()] ?? date;
}

function dayLabel30d(date: DateKey): string {
  const parts = parseValidDateParts(date);
  if (!parts) return date;
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  return `${dd}/${mm}`;
}

export function buildTrend(range: TrendRange, today: DateKey, data: BilanInput): TrendPoint[] {
  const baseParts = parseValidDateParts(today);
  if (!baseParts) {
    return [];
  }

  switch (range) {
    case '7d': {
      const points: TrendPoint[] = [];
      for (let offset = -6; offset <= 0; offset += 1) {
        const key = addDays(today, offset);
        const report = computeBilan({ kind: 'day', date: key }, data);
        points.push({
          key,
          label: dayLabel7d(key),
          sales: report.revenue,
          expenses: report.expenses,
          netIncome: report.netProfit,
        });
      }
      return points;
    }

    case '30d': {
      const points: TrendPoint[] = [];
      for (let offset = -29; offset <= 0; offset += 1) {
        const key = addDays(today, offset);
        const report = computeBilan({ kind: 'day', date: key }, data);
        points.push({
          key,
          label: dayLabel30d(key),
          sales: report.revenue,
          expenses: report.expenses,
          netIncome: report.netProfit,
        });
      }
      return points;
    }

    case '12m': {
      const points: TrendPoint[] = [];
      const totalMonths = baseParts.year * 12 + (baseParts.month - 1);
      for (let offset = -11; offset <= 0; offset += 1) {
        const targetMonths = totalMonths + offset;
        const year = Math.floor(targetMonths / 12);
        const month = (targetMonths % 12) + 1;
        const key = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
        const report = computeBilan({ kind: 'month', year, month }, data);
        points.push({
          key,
          label: MONTHS_SHORT_FR[month - 1] ?? String(month),
          sales: report.revenue,
          expenses: report.expenses,
          netIncome: report.netProfit,
        });
      }
      return points;
    }

    default:
      return assertNever(range);
  }
}

const NICE_MULTIPLIERS = [1, 2, 2.5, 5, 10] as const;

export function niceMax(n: number): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 1000) {
    return 1000;
  }
  const exponent = Math.floor(Math.log10(n));
  const power = Math.pow(10, exponent);
  for (const mult of NICE_MULTIPLIERS) {
    const candidate = Math.round(mult * power);
    if (candidate >= n) {
      return candidate;
    }
  }
  return Math.round(10 * power);
}

export function toSvgPoints(
  values: number[],
  width: number,
  height: number,
  yMin: number,
  yMax: number,
): string {
  if (
    values.length === 0 ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return '';
  }

  const safeMin = Number.isFinite(yMin) ? yMin : 0;
  const safeMax = Number.isFinite(yMax) ? yMax : 0;
  const span = safeMax - safeMin;
  const count = values.length;

  const coords: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = values[i];
    const val = typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
    const x = count === 1 ? width / 2 : (i / (count - 1)) * width;
    const y =
      span === 0
        ? safeMax === 0
          ? height
          : height / 2
        : height - ((val - safeMin) / span) * height;
    const rx = Math.round(x * 10) / 10;
    const ry = Math.round(y * 10) / 10;
    coords.push(`${rx},${ry}`);
  }
  return coords.join(' ');
}
