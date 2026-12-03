import { describe, expect, it } from 'vitest';
import {
  createDefaultShopLockConfig,
  createShopLockConfig,
  isShopLockActive,
  shouldPromptLockOnExit,
  validateClosingPin,
  verifyClosingPin,
  verifyShopRecoveryFields,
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

  it('valide les champs obligatoires de récupération sans exposer les valeurs attendues', () => {
    const reference = {
      boutiqueName: 'Épicerie Wend-Panga',
      ownerName: 'Oumarou Ouédraogo',
      ownerProfileName: 'Oumarou Ouedraogo',
      phone: '+226 70 12 34 56',
      ownerProfilePhone: '70123456',
      city: 'Ouagadougou',
    };

    expect(
      verifyShopRecoveryFields(
        {
          boutiqueName: 'epicerie wend-panga',
          ownerName: 'OUMAROU OUEDRAOGO',
          phone: '70 12 34 56',
          city: 'ouagadougou',
        },
        reference,
      ),
    ).toEqual({ ok: true });

    const missing = verifyShopRecoveryFields(
      {
        boutiqueName: 'Épicerie Wend-Panga',
        ownerName: '',
        phone: '70123456',
        city: 'Ouagadougou',
      },
      reference,
    );
    expect(missing.ok).toBe(false);

    const mismatch = verifyShopRecoveryFields(
      {
        boutiqueName: 'Épicerie Wend-Panga',
        ownerName: 'Oumarou Ouedraogo',
        phone: '70999999',
        city: 'Ouagadougou',
      },
      reference,
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.error).not.toContain('70 12 34 56');
    }
  });
});

