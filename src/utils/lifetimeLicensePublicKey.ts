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

/**
 * Clé publique EC P-256 (JWK) utilisée exclusivement pour le chiffrement asymétrique
 * des preuves PDF envoyées au propriétaire (ECDH P-256 + HKDF-SHA-256 + AES-256-GCM).
 * Aucune clé privée ne figure dans le code source ni dans l'APK.
 * Le propriétaire peut faire tourner cette clé avec : node scripts/owner-license-cli.mjs proof-keygen
 */
export const OWNER_PROOF_ENCRYPTION_PUBLIC_KEY_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'KiyNcnIkMtPikoy3dRsWmGxPYeFNN4OZIRP9jzAXqlE',
  y: 'FUxOiOZrxwWOTfnK35l4omYR0Tn2Dz7Z1XzbtrNjLK0',
  ext: true,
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

/**
 * Retourne le numéro WhatsApp Business officiel configuré par le propriétaire
 * (via VITE_OWNER_WHATSAPP_NUMBER dans la configuration, sinon OFFICIAL_WHATSAPP_NUMBER).
 * Ne conserve que les chiffres afin de construire une URL wa.me valide.
 */
export function getOfficialOwnerWhatsAppNumber(overrideNumber?: string): string {
  const envRaw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_OWNER_WHATSAPP_NUMBER as string | undefined)
      : undefined;
  const candidate = (overrideNumber ?? envRaw ?? OFFICIAL_WHATSAPP_NUMBER)
    .replace(/[^\d]/g, '')
    .trim();
  return candidate.length >= 8 ? candidate : OFFICIAL_WHATSAPP_NUMBER;
}

export function buildOwnerWhatsAppUrl(message: string, overrideNumber?: string): string {
  const number = getOfficialOwnerWhatsAppNumber(overrideNumber);
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
