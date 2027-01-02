import {
  LIFETIME_PRICE_FCFA,
  OFFICIAL_ORANGE_MONEY_CODE,
  OFFICIAL_ORANGE_MONEY_NUMBER,
} from './lifetimeLicensePublicKey';

export const NEW_YEAR_PROMO_ID = 'nouvel-an-2027-50' as const;
export const NEW_YEAR_PROMO_TITLE = 'Offre Spéciale Nouvel An 2027' as const;
export const NEW_YEAR_PROMO_DISCOUNT_PERCENT = 50 as const;
export const NEW_YEAR_PROMO_MAX_SLOTS = 10 as const;
/** Valable exactement 7 jours (du 1er au 7 janvier 2027 inclus). */
export const NEW_YEAR_PROMO_START_ISO = '2027-01-01T00:00:00.000Z' as const;
export const NEW_YEAR_PROMO_END_ISO = '2027-01-08T00:00:00.000Z' as const;
export const NEW_YEAR_PROMO_END_DATE_LABEL = '7 janvier 2027' as const;

export const NEW_YEAR_PROMO_START_MS = Date.parse(NEW_YEAR_PROMO_START_ISO);
export const NEW_YEAR_PROMO_END_MS = Date.parse(NEW_YEAR_PROMO_END_ISO);

export interface NewYearPromoSnapshot {
  id: typeof NEW_YEAR_PROMO_ID;
  title: typeof NEW_YEAR_PROMO_TITLE;
  active: boolean;
  startsAtMs: number;
  endsAtMs: number;
  remainingMs: number;
  remainingLabel: string;
  discountPercent: typeof NEW_YEAR_PROMO_DISCOUNT_PERCENT;
  maxSlots: typeof NEW_YEAR_PROMO_MAX_SLOTS;
  originalPriceFCFA: number;
  promoPriceFCFA: number;
  effectivePriceFCFA: number;
  orangeMoneyUssdCode: string;
  endDateLabel: string;
  eligibilityLabel: string;
  termsNote: string;
}

export function buildEffectiveOrangeMoneyCode(amountFCFA: number): string {
  const safeAmount = Math.max(0, Math.round(Number.isFinite(amountFCFA) ? amountFCFA : LIFETIME_PRICE_FCFA));
  if (safeAmount === LIFETIME_PRICE_FCFA) {
    return OFFICIAL_ORANGE_MONEY_CODE;
  }
  return `*144*10*${OFFICIAL_ORANGE_MONEY_NUMBER}*${safeAmount}#`;
}

export function formatPromoRemainingLabel(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 'Expirée';
  }
  const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days >= 1) {
    return hours > 0 ? `${days} j ${hours} h` : `${days} j`;
  }
  if (hours >= 1) {
    return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
  }
  return `${totalMinutes} min`;
}

export function getNewYearPromoPriceFCFA(basePriceFCFA: number = LIFETIME_PRICE_FCFA): number {
  const safeBase = Math.max(0, Math.round(Number.isFinite(basePriceFCFA) ? basePriceFCFA : LIFETIME_PRICE_FCFA));
  return Math.round((safeBase * (100 - NEW_YEAR_PROMO_DISCOUNT_PERCENT)) / 100);
}

export function isNewYearPromoActive(nowMs: number = Date.now()): boolean {
  return Number.isFinite(nowMs) && nowMs >= NEW_YEAR_PROMO_START_MS && nowMs < NEW_YEAR_PROMO_END_MS;
}

export function getEffectiveLifetimePriceFCFA(nowMs: number = Date.now()): number {
  return isNewYearPromoActive(nowMs)
    ? getNewYearPromoPriceFCFA(LIFETIME_PRICE_FCFA)
    : LIFETIME_PRICE_FCFA;
}

export function getNewYearPromoSnapshot(nowMs: number = Date.now()): NewYearPromoSnapshot {
  const active = isNewYearPromoActive(nowMs);
  const remainingMs = active ? Math.max(0, NEW_YEAR_PROMO_END_MS - nowMs) : 0;
  const promoPriceFCFA = getNewYearPromoPriceFCFA(LIFETIME_PRICE_FCFA);
  const effectivePriceFCFA = active ? promoPriceFCFA : LIFETIME_PRICE_FCFA;

  return {
    id: NEW_YEAR_PROMO_ID,
    title: NEW_YEAR_PROMO_TITLE,
    active,
    startsAtMs: NEW_YEAR_PROMO_START_MS,
    endsAtMs: NEW_YEAR_PROMO_END_MS,
    remainingMs,
    remainingLabel: active ? formatPromoRemainingLabel(remainingMs) : 'Expirée',
    discountPercent: NEW_YEAR_PROMO_DISCOUNT_PERCENT,
    maxSlots: NEW_YEAR_PROMO_MAX_SLOTS,
    originalPriceFCFA: LIFETIME_PRICE_FCFA,
    promoPriceFCFA,
    effectivePriceFCFA,
    orangeMoneyUssdCode: buildEffectiveOrangeMoneyCode(effectivePriceFCFA),
    endDateLabel: NEW_YEAR_PROMO_END_DATE_LABEL,
    eligibilityLabel: `Réservée aux ${NEW_YEAR_PROMO_MAX_SLOTS} premiers inscrits et payeurs`,
    termsNote: `Valable 1 semaine (jusqu’au ${NEW_YEAR_PROMO_END_DATE_LABEL} inclus), dans l’ordre d’arrivée des paiements confirmés par le propriétaire.`,
  };
}
