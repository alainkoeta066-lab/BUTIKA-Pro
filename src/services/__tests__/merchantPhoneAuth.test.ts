import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  signInWithCustomToken: vi.fn(),
  signInWithCredential: vi.fn(),
  signInWithPhoneNumber: vi.fn(),
  phoneCredential: vi.fn((verificationId: string, code: string) => ({ verificationId, code })),
  isNativePlatform: vi.fn(() => false),
  addListener: vi.fn(),
  nativeSignInWithPhoneNumber: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
  PhoneAuthProvider: { credential: mocks.phoneCredential },
  RecaptchaVerifier: class {
    clear = vi.fn();
  },
  signInWithCredential: mocks.signInWithCredential,
  signInWithCustomToken: mocks.signInWithCustomToken,
  signInWithPhoneNumber: mocks.signInWithPhoneNumber,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: mocks.isNativePlatform },
}));

vi.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: {
    addListener: mocks.addListener,
    signInWithPhoneNumber: mocks.nativeSignInWithPhoneNumber,
  },
}));

vi.mock('../../firebase', () => ({
  auth: { name: 'mock-auth' },
}));

import {
  loginMerchantWithPhonePin,
  validateMerchantPin,
} from '../merchantPhoneAuth';

describe('merchantPhoneAuth — client service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects PINs shorter than 6 digits or repeated digits', () => {
    expect(validateMerchantPin('1234').valid).toBe(false);
    expect(validateMerchantPin('222222').valid).toBe(false);
    expect(validateMerchantPin('258369').valid).toBe(true);
  });

  it('logs in via /api/auth/phone-pin/login and signs into Firebase with returned customToken', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        ok: true,
        uid: 'uid-bf-1',
        phoneE164: '+22670123456',
        customToken: 'signed-custom-token',
      }),
    }));
    vi.stubGlobal('fetch', mockFetch);
    mocks.signInWithCustomToken.mockResolvedValueOnce({
      user: { uid: 'uid-bf-1', phoneNumber: '+22670123456' },
    });

    const res = await loginMerchantWithPhonePin({
      phoneRaw: '70 12 34 56',
      countryDialCode: '+226',
      pin: '258369',
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.uid).toBe('uid-bf-1');
      expect(res.data.phoneE164).toBe('+22670123456');
    }
    expect(mocks.signInWithCustomToken).toHaveBeenCalledWith(
      { name: 'mock-auth' },
      'signed-custom-token',
    );
  });

  it('refuses login cleanly when central server returns empty customToken or is offline', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ ok: true, uid: 'uid-1', customToken: '' }),
      })),
    );
    const emptyRes = await loginMerchantWithPhonePin({
      phoneRaw: '70 12 34 56',
      countryDialCode: '+226',
      pin: '258369',
    });
    expect(emptyRes.ok).toBe(false);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('Failed to fetch');
      }),
    );
    const offlineRes = await loginMerchantWithPhonePin({
      phoneRaw: '70 12 34 56',
      countryDialCode: '+226',
      pin: '258369',
    });
    expect(offlineRes.ok).toBe(false);
    expect(mocks.signInWithCustomToken).not.toHaveBeenCalled();
  });
});
