import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import type { VerifiedFirebaseUser } from './assistantSecurity.ts';
import { normalizePhoneWithCountry } from './phoneCountry.ts';

const scrypt = promisify(scryptCallback);
const KEY_BYTES = 64;
const MAX_PIN_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export interface MerchantPhonePinCredential {
  uid: string;
  salt: string;
  pinHash: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MerchantPhonePinAttempt {
  failedAttempts: number;
  lockedUntilMs: number;
}

export interface MerchantPhonePinStore {
  getCredential(phoneKey: string): Promise<MerchantPhonePinCredential | null>;
  saveCredential(phoneKey: string, credential: MerchantPhonePinCredential): Promise<void>;
  consumeAttempt(phoneKey: string, nowMs: number): Promise<MerchantPhonePinAttempt & { allowed: boolean }>;
  resetAttempt(phoneKey: string): Promise<void>;
}

export interface MerchantPhonePinDependencies {
  verifyIdToken(token: string): Promise<VerifiedFirebaseUser>;
  createCustomToken(uid: string, claims: Record<string, boolean | string>): Promise<string>;
  assertUserActive(uid: string, phoneE164: string): Promise<boolean>;
  store: MerchantPhonePinStore;
  pepper: string;
  now?: () => number;
}

export interface PhonePinHttpRequest {
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

export interface PhonePinHttpResponse {
  status(code: number): PhonePinHttpResponse;
  json(payload: Record<string, unknown>): void;
}

function cleanPhone(value: unknown): string {
  return typeof value === 'string' && /^\+[1-9]\d{7,14}$/.test(value) ? value : '';
}

function cleanPin(value: unknown): string {
  return typeof value === 'string' && /^\d{6,12}$/.test(value) ? value : '';
}

function bodyRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function tokenFromHeaders(headers: PhonePinHttpRequest['headers']): string {
  const raw = headers['x-firebase-id-token'] ?? headers['X-Firebase-ID-Token'];
  const headerToken = (Array.isArray(raw) ? raw[0] : raw)?.trim() ?? '';
  if (headerToken) return headerToken;
  const authRaw = headers.authorization ?? headers.Authorization;
  const authHeader = (Array.isArray(authRaw) ? authRaw[0] : authRaw)?.trim() ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  return match ? match[1].trim() : '';
}

export function createMerchantPhoneKey(phoneE164: string, pepper: string): string {
  return createHmac('sha256', pepper).update(phoneE164).digest('hex');
}

async function derivePinHash(pin: string, salt: string, pepper: string): Promise<Buffer> {
  return await scrypt(`${pin}:${pepper}`, salt, KEY_BYTES) as Buffer;
}

function safeHashEqual(actualHex: string, expected: Buffer): boolean {
  try {
    const actual = Buffer.from(actualHex, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function createMerchantPhonePinHandlers(deps: MerchantPhonePinDependencies) {
  const now = deps.now ?? Date.now;

  async function enroll(req: PhonePinHttpRequest, res: PhonePinHttpResponse): Promise<void> {
    if (!deps.pepper || deps.pepper.length < 32) {
      res.status(503).json({ ok: false, code: 'PHONE_PIN_NOT_CONFIGURED', error: 'Le service téléphone sécurisé n’est pas configuré côté serveur.' });
      return;
    }
    const token = tokenFromHeaders(req.headers);
    if (!token) {
      res.status(401).json({ ok: false, code: 'AUTH_REQUIRED', error: 'Une vérification SMS Firebase est obligatoire.' });
      return;
    }
    let user: VerifiedFirebaseUser;
    try {
      user = await deps.verifyIdToken(token);
    } catch {
      res.status(401).json({ ok: false, code: 'INVALID_PHONE_SESSION', error: 'La vérification du numéro a expiré. Recommencez la vérification SMS.' });
      return;
    }
    const body = bodyRecord(req.body);
    const pin = cleanPin(body.pin);
    const phoneE164 = cleanPhone(user.phoneNumber);
    if (!phoneE164 || user.signInProvider !== 'phone') {
      res.status(403).json({ ok: false, code: 'PHONE_OTP_REQUIRED', error: 'Terminez la vérification du numéro par SMS avant de définir votre PIN.' });
      return;
    }
    if (!pin) {
      res.status(400).json({ ok: false, code: 'INVALID_PIN', error: 'Le PIN doit contenir de 6 à 12 chiffres.' });
      return;
    }
    if (!(await deps.assertUserActive(user.uid, phoneE164))) {
      res.status(403).json({ ok: false, code: 'ACCOUNT_UNAVAILABLE', error: 'Ce compte ne peut pas être activé. Contactez l’administration.' });
      return;
    }
    const phoneKey = createMerchantPhoneKey(phoneE164, deps.pepper);
    try {
      const current = await deps.store.getCredential(phoneKey);
      if (current && current.uid !== user.uid) {
        res.status(409).json({ ok: false, code: 'PHONE_ALREADY_LINKED', error: 'Ce numéro est déjà associé à un autre compte. Contactez l’administration.' });
        return;
      }
      const salt = randomBytes(32).toString('hex');
      const hash = await derivePinHash(pin, salt, deps.pepper);
      const timestamp = now();
      await deps.store.saveCredential(phoneKey, {
        uid: user.uid,
        salt,
        pinHash: hash.toString('hex'),
        createdAtMs: current?.createdAtMs ?? timestamp,
        updatedAtMs: timestamp,
      });
      await deps.store.resetAttempt(phoneKey);
      const customToken = await deps.createCustomToken(user.uid, {
        pinVerified: true,
        phoneVerified: true,
        authMethod: 'phone_pin',
      });
      res.status(200).json({ ok: true, uid: user.uid, phoneE164, customToken, phoneVerified: true });
    } catch (err) {
      if (err instanceof Error && err.message === 'PHONE_ALREADY_LINKED') {
        res.status(409).json({ ok: false, code: 'PHONE_ALREADY_LINKED', error: 'Ce numéro est déjà associé à un autre compte. Contactez l’administration.' });
        return;
      }
      res.status(503).json({ ok: false, code: 'PHONE_PIN_STORAGE_UNAVAILABLE', error: 'Impossible d’enregistrer le PIN sécurisé. Réessayez plus tard.' });
    }
  }

  async function login(req: PhonePinHttpRequest, res: PhonePinHttpResponse): Promise<void> {
    if (!deps.pepper || deps.pepper.length < 32) {
      res.status(503).json({ ok: false, code: 'PHONE_PIN_NOT_CONFIGURED', error: 'Le service téléphone sécurisé n’est pas configuré côté serveur.' });
      return;
    }
    const body = bodyRecord(req.body);
    let phoneE164 = cleanPhone(body.phoneE164);
    if (!phoneE164 && typeof body.phoneRaw === 'string') {
      const normalized = normalizePhoneWithCountry(
        body.phoneRaw,
        typeof body.countryDialCode === 'string' && body.countryDialCode.trim()
          ? body.countryDialCode.trim()
          : '+226',
      );
      if (normalized.ok) {
        phoneE164 = cleanPhone(normalized.e164);
      }
    }
    const pin = cleanPin(body.pin);
    if (!phoneE164 || !pin) {
      res.status(400).json({ ok: false, code: 'INVALID_CREDENTIALS', error: 'Numéro ou PIN invalide.' });
      return;
    }
    const phoneKey = createMerchantPhoneKey(phoneE164, deps.pepper);
    let attempt: MerchantPhonePinAttempt & { allowed: boolean };
    let credential: MerchantPhonePinCredential | null;
    let candidate: Buffer;
    try {
      attempt = await deps.store.consumeAttempt(phoneKey, now());
      if (!attempt.allowed) {
        res.status(429).json({ ok: false, code: 'PHONE_PIN_LOCKED', error: 'Trop de tentatives. Réessayez après le délai de sécurité.' });
        return;
      }
      credential = await deps.store.getCredential(phoneKey);
      // Exécuter également scrypt pour un numéro inconnu afin de limiter les différences de temps.
      const salt = credential?.salt ?? 'boutika-dummy-salt-32-bytes-minimum';
      candidate = await derivePinHash(pin, salt, deps.pepper);
    } catch {
      res.status(503).json({ ok: false, code: 'PHONE_PIN_STORAGE_UNAVAILABLE', error: 'Le service de connexion est momentanément indisponible.' });
      return;
    }
    const valid = Boolean(credential && safeHashEqual(credential.pinHash, candidate));
    if (!credential || !valid) {
      res.status(401).json({ ok: false, code: 'INVALID_CREDENTIALS', error: 'Numéro ou PIN incorrect.' });
      return;
    }
    if (!(await deps.assertUserActive(credential.uid, phoneE164))) {
      res.status(403).json({ ok: false, code: 'ACCOUNT_UNAVAILABLE', error: 'Ce compte ne peut pas être ouvert. Contactez l’administration.' });
      return;
    }
    await deps.store.resetAttempt(phoneKey);
    const customToken = await deps.createCustomToken(credential.uid, {
      pinVerified: true,
      phoneVerified: true,
      authMethod: 'phone_pin',
    });
    res.status(200).json({ ok: true, uid: credential.uid, phoneE164, customToken, phoneVerified: true });
  }

  return { enroll, login };
}

export const MERCHANT_PHONE_PIN_MAX_ATTEMPTS = MAX_PIN_ATTEMPTS;
export const MERCHANT_PHONE_PIN_LOCKOUT_MS = LOCKOUT_MS;

export function createMemoryMerchantPhonePinStore(): MerchantPhonePinStore {
  const credentials = new Map<string, MerchantPhonePinCredential>();
  const attempts = new Map<string, MerchantPhonePinAttempt>();
  return {
    async getCredential(phoneKey) {
      return credentials.get(phoneKey) ?? null;
    },
    async saveCredential(phoneKey, credential) {
      const existing = credentials.get(phoneKey);
      if (existing && existing.uid !== credential.uid) {
        throw new Error('PHONE_ALREADY_LINKED');
      }
      credentials.set(phoneKey, credential);
    },
    async consumeAttempt(phoneKey, nowMs) {
      const current = attempts.get(phoneKey) ?? { failedAttempts: 0, lockedUntilMs: 0 };
      if (current.lockedUntilMs > nowMs) {
        return { ...current, allowed: false };
      }
      const priorFailures =
        current.lockedUntilMs > 0 && current.lockedUntilMs <= nowMs ? 0 : current.failedAttempts;
      const failedAttempts = priorFailures + 1;
      const lockedUntilMs = failedAttempts >= MAX_PIN_ATTEMPTS ? nowMs + LOCKOUT_MS : 0;
      const next = { failedAttempts, lockedUntilMs };
      attempts.set(phoneKey, next);
      return { ...next, allowed: true };
    },
    async resetAttempt(phoneKey) {
      attempts.set(phoneKey, { failedAttempts: 0, lockedUntilMs: 0 });
    },
  };
}

export function createFileMerchantPhonePinStore(filePath: string): MerchantPhonePinStore {
  const credentials = new Map<string, MerchantPhonePinCredential>();
  const attempts = new Map<string, MerchantPhonePinAttempt>();
  let loaded = false;

  function ensureLoaded(): void {
    if (loaded) return;
    loaded = true;
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const data = JSON.parse(raw) as {
          credentials?: Record<string, MerchantPhonePinCredential>;
        };
        if (data.credentials && typeof data.credentials === 'object') {
          for (const [k, v] of Object.entries(data.credentials)) {
            if (v && typeof v.uid === 'string') {
              credentials.set(k, v);
            }
          }
        }
      }
    } catch {
      // Ignorer les erreurs de lecture
    }
  }

  function persist(): void {
    try {
      const obj: Record<string, MerchantPhonePinCredential> = {};
      for (const [k, v] of credentials.entries()) {
        obj[k] = v;
      }
      fs.writeFileSync(filePath, JSON.stringify({ credentials: obj }, null, 2), 'utf-8');
    } catch {
      // Ignorer les erreurs d'écriture
    }
  }

  return {
    async getCredential(phoneKey) {
      ensureLoaded();
      return credentials.get(phoneKey) ?? null;
    },
    async saveCredential(phoneKey, credential) {
      ensureLoaded();
      const existing = credentials.get(phoneKey);
      if (existing && existing.uid !== credential.uid) {
        throw new Error('PHONE_ALREADY_LINKED');
      }
      credentials.set(phoneKey, credential);
      persist();
    },
    async consumeAttempt(phoneKey, nowMs) {
      ensureLoaded();
      const current = attempts.get(phoneKey) ?? { failedAttempts: 0, lockedUntilMs: 0 };
      if (current.lockedUntilMs > nowMs) {
        return { ...current, allowed: false };
      }
      const priorFailures =
        current.lockedUntilMs > 0 && current.lockedUntilMs <= nowMs ? 0 : current.failedAttempts;
      const failedAttempts = priorFailures + 1;
      const lockedUntilMs = failedAttempts >= MAX_PIN_ATTEMPTS ? nowMs + LOCKOUT_MS : 0;
      const next = { failedAttempts, lockedUntilMs };
      attempts.set(phoneKey, next);
      return { ...next, allowed: true };
    },
    async resetAttempt(phoneKey) {
      ensureLoaded();
      attempts.set(phoneKey, { failedAttempts: 0, lockedUntilMs: 0 });
    },
  };
}
