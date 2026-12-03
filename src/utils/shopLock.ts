import {
  generateSalt,
  hashOwnerPassword,
  verifyOwnerPassword,
} from './ownerSecurity';

export interface ShopLockConfig {
  enabled: boolean;
  askOnExit: boolean;
  locked: boolean;
  pinHash: string | null;
  pinSalt: string | null;
  updatedAt: string;
}

export const MIN_CLOSING_PIN_LENGTH = 4;
export const MAX_CLOSING_PIN_LENGTH = 12;

export function createDefaultShopLockConfig(): ShopLockConfig {
  return {
    enabled: false,
    askOnExit: true,
    locked: false,
    pinHash: null,
    pinSalt: null,
    updatedAt: '',
  };
}

export function validateClosingPin(pin: string): { valid: boolean; reason: string | null } {
  if (typeof pin !== 'string') {
    return { valid: false, reason: 'Code de fermeture invalide.' };
  }
  const trimmed = pin.trim();
  if (trimmed.length < MIN_CLOSING_PIN_LENGTH) {
    return {
      valid: false,
      reason: `Le code de fermeture doit contenir au moins ${MIN_CLOSING_PIN_LENGTH} caractères (ex. 4 chiffres).`,
    };
  }
  if (trimmed.length > MAX_CLOSING_PIN_LENGTH) {
    return {
      valid: false,
      reason: `Le code de fermeture ne doit pas dépasser ${MAX_CLOSING_PIN_LENGTH} caractères.`,
    };
  }
  return { valid: true, reason: null };
}

export async function createShopLockConfig(
  pin: string,
  options: { today: string; locked?: boolean; askOnExit?: boolean },
): Promise<ShopLockConfig> {
  const check = validateClosingPin(pin);
  if (!check.valid) {
    throw new Error(check.reason || 'Code de fermeture invalide.');
  }
  const salt = generateSalt();
  const hash = await hashOwnerPassword(pin.trim(), salt);
  return {
    enabled: true,
    askOnExit: options.askOnExit ?? true,
    locked: options.locked ?? false,
    pinHash: hash,
    pinSalt: salt,
    updatedAt: options.today,
  };
}

export async function verifyClosingPin(pin: string, config: ShopLockConfig): Promise<boolean> {
  if (!config.enabled || !config.pinHash || !config.pinSalt) {
    return false;
  }
  return verifyOwnerPassword(pin.trim(), config.pinSalt, config.pinHash);
}

export function isShopLockActive(config: ShopLockConfig): boolean {
  return (
    config.enabled &&
    config.locked &&
    typeof config.pinHash === 'string' &&
    config.pinHash.length > 0 &&
    typeof config.pinSalt === 'string' &&
    config.pinSalt.length > 0
  );
}

export function shouldPromptLockOnExit(config: ShopLockConfig): boolean {
  return config.askOnExit !== false;
}

export function isShopLockConfigValue(u: unknown): u is ShopLockConfig {
  if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
  const r = u as Record<string, unknown>;
  return (
    typeof r.enabled === 'boolean' &&
    typeof r.askOnExit === 'boolean' &&
    typeof r.locked === 'boolean' &&
    (r.pinHash === null || typeof r.pinHash === 'string') &&
    (r.pinSalt === null || typeof r.pinSalt === 'string') &&
    typeof r.updatedAt === 'string'
  );
}

export interface ShopRecoveryFieldInput {
  boutiqueName: string;
  ownerName: string;
  phone: string;
  city: string;
}

export interface ShopRecoveryReference {
  boutiqueName: string;
  ownerName: string;
  ownerProfileName?: string;
  phone: string;
  ownerProfilePhone?: string;
  city: string;
}

function normalizeRecoveryText(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeRecoveryPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00226') && digits.length === 13) {
    return digits.slice(5);
  }
  if (digits.startsWith('226') && digits.length === 11) {
    return digits.slice(3);
  }
  return digits;
}

export function verifyShopRecoveryFields(
  input: ShopRecoveryFieldInput,
  reference: ShopRecoveryReference,
): { ok: true } | { ok: false; error: string } {
  const inBoutique = normalizeRecoveryText(input.boutiqueName || '');
  const inOwner = normalizeRecoveryText(input.ownerName || '');
  const inPhone = normalizeRecoveryPhone(input.phone || '');
  const inCity = normalizeRecoveryText(input.city || '');

  if (!inBoutique || !inOwner || !inPhone || !inCity) {
    return {
      ok: false,
      error: 'Tous les champs obligatoires (*) doivent être remplis avant la vérification Google.',
    };
  }

  const refBoutique = normalizeRecoveryText(reference.boutiqueName || '');
  const refOwners = [reference.ownerName, reference.ownerProfileName]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map(normalizeRecoveryText);
  const refPhones = [reference.phone, reference.ownerProfilePhone]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map(normalizeRecoveryPhone)
    .filter((v) => v.length > 0);
  const refCity = normalizeRecoveryText(reference.city || '');

  const boutiqueMatches = refBoutique.length > 0 && inBoutique === refBoutique;
  const ownerMatches = refOwners.some((candidate) => candidate.length > 0 && inOwner === candidate);
  const phoneMatches = refPhones.some((candidate) => candidate.length > 0 && inPhone === candidate);
  const cityMatches = refCity.length > 0 && inCity === refCity;

  if (!boutiqueMatches || !ownerMatches || !phoneMatches || !cityMatches) {
    return {
      ok: false,
      error:
        'Les informations saisies ne correspondent pas aux données enregistrées de cette boutique.',
    };
  }

  return { ok: true };
}

