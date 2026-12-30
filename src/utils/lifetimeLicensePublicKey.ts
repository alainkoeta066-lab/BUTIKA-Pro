/**
 * Clé publique ECDSA P-256 (JWK) intégrée en lecture seule dans BOUTIKA-Pro.
 * La clé privée correspondante ne doit JAMAIS figurer dans le code source ni dans l'APK.
 */
export const OWNER_LICENSE_PUBLIC_KEY_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'KiyNcnIkMtPikoy3dRsWmGxPYeFNN4OZIRP9jzAXqlE',
  y: 'FUxOiOZrxwWOTfnK35l4omYR0Tn2Dz7Z1XzbtrNjLK0',
  ext: true,
  key_ops: ['verify'],
};

export const LIFETIME_OFFER_NAME = 'ACCÈS À VIE BOUTIKA-PRO' as const;
export const LIFETIME_OFFER_PRODUCT_CODE = 'PRO3000' as const;
export const LIFETIME_PRICE_FCFA = 3000 as const;
export const OFFICIAL_ORANGE_MONEY_NUMBER = '45023040' as const;
export const OFFICIAL_ORANGE_MONEY_CODE = '*144*10*45023040*3000#' as const;
export const OFFICIAL_ORANGE_MONEY_DISPLAY = '*144*10*45023040*Montant#' as const;
export const ORANGE_MONEY_OWNER_NUMBER = '+226 45023040' as const;
export const OFFICIAL_OWNER_PHONE_E164 = '+22645023040' as const;
export const OFFICIAL_OWNER_PHONE_DISPLAY = '+226 45023040' as const;
export const OFFICIAL_WHATSAPP_NUMBER = '22645023040' as const;
export const OFFICIAL_MAXIT_QR_PATH = '/assets/aistudio/image_3646f2ef.png' as const;
export const OFFICIAL_MAXIT_QR_MERCHANT_ID = '0007471773' as const;
export const TRIAL_DURATION_HOURS = 48 as const;

export function buildOwnerWhatsAppUrl(message: string): string {
  return `https://wa.me/${OFFICIAL_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}
