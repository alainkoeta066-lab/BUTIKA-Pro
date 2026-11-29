import { describe, expect, it } from 'vitest';
import {
  createDefaultShopLockConfig,
  createShopLockConfig,
  isShopLockActive,
  shouldPromptLockOnExit,
  validateClosingPin,
  verifyClosingPin,
} from '../shopLock';

describe('shopLock (code de fermeture de la boutique à la sortie)', () => {
  it('valide un code de fermeture entre 4 et 12 caractères', () => {
    expect(validateClosingPin('123').valid).toBe(false);
    expect(validateClosingPin('1234567890123').valid).toBe(false);
    expect(validateClosingPin('2468').valid).toBe(true);
  });

  it('hache et vérifie le code de fermeture sans stocker le code en clair', async () => {
    const config = await createShopLockConfig('4820', {
      today: '2026-11-29',
      locked: true,
      askOnExit: true,
    });
    expect(config.enabled).toBe(true);
    expect(config.pinHash).not.toContain('4820');
    expect(isShopLockActive(config)).toBe(true);
    expect(await verifyClosingPin('4820', config)).toBe(true);
    expect(await verifyClosingPin('0000', config)).toBe(false);
  });

  it('gère correctement le déclenchement de la demande à la sortie', async () => {
    const def = createDefaultShopLockConfig();
    expect(isShopLockActive(def)).toBe(false);
    expect(shouldPromptLockOnExit(def)).toBe(true);

    const noPrompt = await createShopLockConfig('1234', {
      today: '2026-11-29',
      locked: false,
      askOnExit: false,
    });
    expect(shouldPromptLockOnExit(noPrompt)).toBe(false);
  });
});
