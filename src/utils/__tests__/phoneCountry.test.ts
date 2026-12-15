import { describe, expect, it } from 'vitest';
import { normalizePhoneWithCountry, PHONE_COUNTRY_OPTIONS } from '../phoneCountry';

describe('phoneCountry (+226 Burkina Faso et indicatifs UEMOA)', () => {
  it('définit +226 (Burkina Faso) comme premier choix avec 8 chiffres attendus', () => {
    expect(PHONE_COUNTRY_OPTIONS[0]).toMatchObject({
      code: 'BF',
      dialCode: '+226',
      expectedDigits: 8,
    });
  });

  it('normalise un numéro burkinabè à 8 chiffres saisi sans indicatif', () => {
    const res = normalizePhoneWithCountry('70 12 34 56', '+226');
    expect(res).toEqual({
      ok: true,
      e164: '+22670123456',
      nationalDigits: '70123456',
      dialCode: '+226',
      display: '+226 70 12 34 56',
    });
  });

  it('accepte la saisie avec +226 ou 00226 préfixé', () => {
    const plusRes = normalizePhoneWithCountry('+226 75998877', '+226');
    const zeroZeroRes = normalizePhoneWithCountry('0022675998877', '+226');
    expect(plusRes.ok).toBe(true);
    expect(zeroZeroRes.ok).toBe(true);
    if (plusRes.ok && zeroZeroRes.ok) {
      expect(plusRes.e164).toBe('+22675998877');
      expect(zeroZeroRes.e164).toBe('+22675998877');
    }
  });

  it('rejette un numéro BF incomplet ou contenant des lettres ou uniquement des zéros', () => {
    expect(normalizePhoneWithCountry('701234', '+226').ok).toBe(false);
    expect(normalizePhoneWithCountry('70AB3456', '+226').ok).toBe(false);
    expect(normalizePhoneWithCountry('00000000', '+226').ok).toBe(false);
  });

  it('accepte un autre pays UEMOA (+225 Côte d’Ivoire 10 chiffres) ou un indicatif libre (+)', () => {
    const ciRes = normalizePhoneWithCountry('07 12 34 56 78', '+225');
    expect(ciRes.ok).toBe(true);
    if (ciRes.ok) {
      expect(ciRes.e164).toBe('+2250712345678');
    }

    const intlRes = normalizePhoneWithCountry('+33 6 12 34 56 78', '+');
    expect(intlRes.ok).toBe(true);
    if (intlRes.ok) {
      expect(intlRes.e164).toBe('+33612345678');
    }
  });
});
