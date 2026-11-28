import { describe, expect, it } from 'vitest';
import {
  generateSalt,
  hashOwnerPassword,
  sha256HexSync,
  subscriptionDaysRemaining,
  validateOwnerPassword,
  verifyOwnerPassword,
} from '../ownerSecurity';

describe('ownerSecurity', () => {
  it('validates owner password length constraints cleanly', () => {
    expect(validateOwnerPassword('123').valid).toBe(false);
    expect(validateOwnerPassword('   ').valid).toBe(false);
    expect(validateOwnerPassword('1234').valid).toBe(true);
    expect(validateOwnerPassword('a'.repeat(65)).valid).toBe(false);
  });

  it('hashes and verifies passwords deterministically with salt', async () => {
    const salt = generateSalt((buf) => {
      buf.fill(0xab);
    });
    expect(salt).toBe('abababababababab');

    const hash = await hashOwnerPassword('Boutika2026', salt);
    expect(hash).toHaveLength(64);
    expect(await verifyOwnerPassword('Boutika2026', salt, hash)).toBe(true);
    expect(await verifyOwnerPassword('MauvaisMotDePasse', salt, hash)).toBe(false);
    expect(await verifyOwnerPassword('Boutika2026', null, hash)).toBe(false);
    expect(await verifyOwnerPassword('', salt, hash)).toBe(false);
  });

  it('computes pure SHA-256 fallback digest accurately', () => {
    expect(sha256HexSync('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('computes exact subscription days remaining via UTC dates', () => {
    expect(subscriptionDaysRemaining('2026-12-01', '2026-11-27')).toBe(4);
    expect(subscriptionDaysRemaining('2026-11-27', '2026-11-27')).toBe(0);
    expect(subscriptionDaysRemaining('2026-11-25', '2026-11-27')).toBe(-2);
    expect(subscriptionDaysRemaining('invalid', '2026-11-27')).toBeNull();
  });
});
