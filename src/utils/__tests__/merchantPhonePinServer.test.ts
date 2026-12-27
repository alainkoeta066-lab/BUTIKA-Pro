import { describe, expect, it } from 'vitest';
import {
  createMerchantPhoneKey,
  createMerchantPhonePinHandlers,
  MERCHANT_PHONE_PIN_LOCKOUT_MS,
  MERCHANT_PHONE_PIN_MAX_ATTEMPTS,
  type MerchantPhonePinAttempt,
  type MerchantPhonePinCredential,
  type MerchantPhonePinStore,
} from '../merchantPhonePinServer';

function makeStore(): MerchantPhonePinStore & {
  credentials: Map<string, MerchantPhonePinCredential>;
  attempts: Map<string, MerchantPhonePinAttempt>;
} {
  const credentials = new Map<string, MerchantPhonePinCredential>();
  const attempts = new Map<string, MerchantPhonePinAttempt>();
  return {
    credentials,
    attempts,
    async getCredential(key) { return credentials.get(key) ?? null; },
    async saveCredential(key, value) {
      const old = credentials.get(key);
      if (old && old.uid !== value.uid) throw new Error('PHONE_ALREADY_LINKED');
      credentials.set(key, value);
    },
    async consumeAttempt(key, nowMs) {
      const old = attempts.get(key) ?? { failedAttempts: 0, lockedUntilMs: 0 };
      if (old.lockedUntilMs > nowMs) return { ...old, allowed: false };
      const priorFailures = old.lockedUntilMs > 0 && old.lockedUntilMs <= nowMs ? 0 : old.failedAttempts;
      const failedAttempts = priorFailures + 1;
      const lockedUntilMs = failedAttempts >= MERCHANT_PHONE_PIN_MAX_ATTEMPTS ? nowMs + MERCHANT_PHONE_PIN_LOCKOUT_MS : 0;
      const next = { failedAttempts, lockedUntilMs };
      attempts.set(key, next);
      return { ...next, allowed: true };
    },
    async resetAttempt(key) { attempts.set(key, { failedAttempts: 0, lockedUntilMs: 0 }); },
  };
}

function response() {
  return {
    statusCode: 200,
    payload: {} as Record<string, unknown>,
    status(code: number) { this.statusCode = code; return this; },
    json(payload: Record<string, unknown>) { this.payload = payload; },
  };
}

describe('merchantPhonePinServer — authentification téléphone + PIN', () => {
  const pepper = 'test-only-pepper-which-is-long-enough-32';

  it('n’enregistre un PIN qu’après un jeton Firebase téléphone vérifié et ne stocke jamais le PIN brut', async () => {
    const store = makeStore();
    const handlers = createMerchantPhonePinHandlers({
      pepper,
      store,
      verifyIdToken: async () => ({
        uid: 'uid-phone-01',
        phoneNumber: '+22670112233',
        emailVerified: false,
        signInProvider: 'phone',
      }),
      createCustomToken: async (uid, claims) => JSON.stringify({ uid, claims }),
      assertUserActive: async () => true,
      now: () => 1_800_000_000_000,
    });
    const res = response();
    await handlers.enroll({
      headers: { 'x-firebase-id-token': 'verified-phone-id-token' },
      body: { pin: '482615' },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(res.payload.ok).toBe(true);
    expect(res.payload.uid).toBe('uid-phone-01');
    expect(res.payload.phoneE164).toBe('+22670112233');
    expect(res.payload.phoneVerified).toBe(true);
    expect(String(res.payload.customToken)).toContain('pinVerified');
    expect(String(res.payload.customToken)).toContain('phoneVerified');
    const key = createMerchantPhoneKey('+22670112233', pepper);
    const saved = store.credentials.get(key);
    expect(saved?.uid).toBe('uid-phone-01');
    expect(saved?.pinHash).not.toContain('482615');
    expect(saved?.salt).toBeTruthy();
  });

  it('refuse une inscription PIN sans vérification SMS Firebase', async () => {
    const handlers = createMerchantPhonePinHandlers({
      pepper,
      store: makeStore(),
      verifyIdToken: async () => ({ uid: 'uid-email', emailVerified: true, signInProvider: 'google.com' }),
      createCustomToken: async () => 'unused',
      assertUserActive: async () => true,
    });
    const res = response();
    await handlers.enroll({ headers: { 'x-firebase-id-token': 'google-token' }, body: { pin: '482615' } }, res);
    expect(res.statusCode).toBe(403);
    expect(res.payload.code).toBe('PHONE_OTP_REQUIRED');
  });

  it('authentifie avec téléphone + PIN via Authorization Bearer sur enroll et phoneRaw + countryDialCode sur login', async () => {
    const store = makeStore();
    const key = createMerchantPhoneKey('+22670112233', pepper);
    const handlers = createMerchantPhonePinHandlers({
      pepper,
      store,
      verifyIdToken: async () => { throw new Error('not used'); },
      createCustomToken: async (uid, claims) => JSON.stringify({ uid, claims }),
      assertUserActive: async (uid, phone) => uid === 'uid-phone-01' && phone === '+22670112233',
      now: () => 1_800_000_000_000,
    });
    const enrollRes = response();
    const enrollHandlers = createMerchantPhonePinHandlers({
      pepper,
      store,
      verifyIdToken: async () => ({ uid: 'uid-phone-01', phoneNumber: '+22670112233', emailVerified: false, signInProvider: 'phone' }),
      createCustomToken: async (uid, claims) => JSON.stringify({ uid, claims }),
      assertUserActive: async () => true,
    });
    await enrollHandlers.enroll({ headers: { authorization: 'Bearer otp-token' }, body: { pin: '482615' } }, enrollRes);
    expect(enrollRes.statusCode).toBe(200);
    const loginRes = response();
    await handlers.login({
      headers: {},
      body: { phoneRaw: '70 11 22 33', countryDialCode: '+226', pin: '482615' },
    }, loginRes);
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.payload.ok).toBe(true);
    expect(loginRes.payload.uid).toBe('uid-phone-01');
    expect(loginRes.payload.phoneE164).toBe('+22670112233');
    expect(String(loginRes.payload.customToken)).toContain('uid-phone-01');
    expect(String(loginRes.payload.customToken)).toContain('"phoneVerified":true');
    expect(store.attempts.get(key)?.failedAttempts).toBe(0);
  });

  it('verrouille le numéro après cinq PIN incorrects et refuse ensuite le bon PIN pendant le délai', async () => {
    const store = makeStore();
    const enroll = createMerchantPhonePinHandlers({
      pepper, store,
      verifyIdToken: async () => ({ uid: 'uid-phone-01', phoneNumber: '+22670112233', emailVerified: false, signInProvider: 'phone' }),
      createCustomToken: async () => 'token',
      assertUserActive: async () => true,
    });
    const er = response();
    await enroll.enroll({ headers: { 'x-firebase-id-token': 'otp' }, body: { pin: '482615' } }, er);
    let nowMs = 1_800_000_000_000;
    const handlers = createMerchantPhonePinHandlers({
      pepper, store,
      verifyIdToken: async () => { throw new Error('not used'); },
      createCustomToken: async () => 'token',
      assertUserActive: async () => true,
      now: () => nowMs,
    });
    for (let i = 0; i < MERCHANT_PHONE_PIN_MAX_ATTEMPTS; i += 1) {
      const res = response();
      await handlers.login({ headers: {}, body: { phoneE164: '+22670112233', pin: '000000' } }, res);
      expect(res.statusCode).toBe(401);
    }
    const locked = response();
    await handlers.login({ headers: {}, body: { phoneE164: '+22670112233', pin: '482615' } }, locked);
    expect(locked.statusCode).toBe(429);
    nowMs += MERCHANT_PHONE_PIN_LOCKOUT_MS + 1;
    const unlocked = response();
    await handlers.login({ headers: {}, body: { phoneE164: '+22670112233', pin: '482615' } }, unlocked);
    expect(unlocked.statusCode).toBe(200);
  });

  it('refuse les PIN trop courts, les numéros invalides et les comptes désactivés', async () => {
    const store = makeStore();
    const handlers = createMerchantPhonePinHandlers({
      pepper, store,
      verifyIdToken: async () => ({ uid: 'uid-phone-01', phoneNumber: '+22670112233', emailVerified: false, signInProvider: 'phone' }),
      createCustomToken: async () => 'token',
      assertUserActive: async () => true,
    });
    const badPin = response();
    await handlers.enroll({ headers: { 'x-firebase-id-token': 'otp' }, body: { pin: '1234' } }, badPin);
    expect(badPin.statusCode).toBe(400);
    const badPhone = response();
    await handlers.login({ headers: {}, body: { phoneE164: '70112233', pin: '482615' } }, badPhone);
    expect(badPhone.statusCode).toBe(400);
    const e = response();
    await handlers.enroll({ headers: { 'x-firebase-id-token': 'otp' }, body: { pin: '482615' } }, e);
    const disabledHandlers = createMerchantPhonePinHandlers({
      pepper, store,
      verifyIdToken: async () => { throw new Error('not used'); },
      createCustomToken: async () => 'token',
      assertUserActive: async () => false,
    });
    const disabled = response();
    await disabledHandlers.login({ headers: {}, body: { phoneE164: '+22670112233', pin: '482615' } }, disabled);
    expect(disabled.statusCode).toBe(403);
    expect(disabled.payload.code).toBe('ACCOUNT_UNAVAILABLE');
  });
});
