export interface PhoneCountryOption {
  code: string;
  name: string;
  dialCode: string;
  expectedDigits: number | null;
  placeholder: string;
}

export const PHONE_COUNTRY_OPTIONS: PhoneCountryOption[] = [
  {
    code: 'BF',
    name: 'Burkina Faso',
    dialCode: '+226',
    expectedDigits: 8,
    placeholder: '70 12 34 56',
  },
  {
    code: 'CI',
    name: 'Côte d’Ivoire',
    dialCode: '+225',
    expectedDigits: 10,
    placeholder: '07 12 34 56 78',
  },
  {
    code: 'ML',
    name: 'Mali',
    dialCode: '+223',
    expectedDigits: 8,
    placeholder: '70 12 34 56',
  },
  {
    code: 'NE',
    name: 'Niger',
    dialCode: '+227',
    expectedDigits: 8,
    placeholder: '90 12 34 56',
  },
  {
    code: 'TG',
    name: 'Togo',
    dialCode: '+228',
    expectedDigits: 8,
    placeholder: '90 12 34 56',
  },
  {
    code: 'BJ',
    name: 'Bénin',
    dialCode: '+229',
    expectedDigits: 10,
    placeholder: '01 97 12 34 56',
  },
  {
    code: 'SN',
    name: 'Sénégal',
    dialCode: '+221',
    expectedDigits: 9,
    placeholder: '77 123 45 67',
  },
  {
    code: 'OTHER',
    name: 'Autre indicatif (+)',
    dialCode: '+',
    expectedDigits: null,
    placeholder: '+33 6 12 34 56 78',
  },
];

export type NormalizePhoneResult =
  | {
      ok: true;
      e164: string;
      nationalDigits: string;
      dialCode: string;
      display: string;
    }
  | {
      ok: false;
      error: string;
    };

function formatPairDigits(digits: string): string {
  return digits.replace(/(\d{2})(?=\d)/g, '$1 ').trim();
}

export function normalizePhoneWithCountry(
  rawPhone: string,
  selectedDialCode: string = '+226',
): NormalizePhoneResult {
  if (typeof rawPhone !== 'string' || !rawPhone.trim()) {
    return { ok: false, error: 'Veuillez saisir un numéro de téléphone.' };
  }

  const trimmed = rawPhone.trim();
  // Rejeter toute lettre ou caractère alphabétique
  if (/[a-zA-Z]/.test(trimmed)) {
    return { ok: false, error: 'Le numéro de téléphone ne doit contenir que des chiffres.' };
  }

  const digits = trimmed.replace(/\D/g, '');
  if (!digits) {
    return { ok: false, error: 'Veuillez saisir un numéro de téléphone valide.' };
  }

  // Cas international libre (« +... » ou « 00... ») lorsque « Autre indicatif » est choisi
  if (selectedDialCode === '+') {
    let intlDigits = digits;
    if (intlDigits.startsWith('00')) {
      intlDigits = intlDigits.slice(2);
    }
    if (intlDigits.length < 8 || intlDigits.length > 15) {
      return {
        ok: false,
        error: 'Le numéro international doit comporter entre 8 et 15 chiffres avec indicatif (ex. +33 6 12 34 56 78).',
      };
    }
    if (/^0+$/.test(intlDigits)) {
      return { ok: false, error: 'Numéro de téléphone invalide.' };
    }
    return {
      ok: true,
      e164: `+${intlDigits}`,
      nationalDigits: intlDigits,
      dialCode: '+',
      display: `+${intlDigits}`,
    };
  }

  const country =
    PHONE_COUNTRY_OPTIONS.find((c) => c.dialCode === selectedDialCode) ?? PHONE_COUNTRY_OPTIONS[0];
  const dialDigits = country.dialCode.replace(/\D/g, '');

  let national = digits;
  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    const without00 = trimmed.startsWith('00') ? digits.slice(2) : digits;
    if (without00.startsWith(dialDigits)) {
      national = without00.slice(dialDigits.length);
    } else {
      // Si l'utilisateur a tapé un autre indicatif explicite en commençant par +
      const matchedOther = PHONE_COUNTRY_OPTIONS.find(
        (c) => c.dialCode !== '+' && without00.startsWith(c.dialCode.replace(/\D/g, '')),
      );
      if (matchedOther) {
        const otherDialDigits = matchedOther.dialCode.replace(/\D/g, '');
        const otherNational = without00.slice(otherDialDigits.length);
        if (
          matchedOther.expectedDigits !== null &&
          otherNational.length !== matchedOther.expectedDigits
        ) {
          return {
            ok: false,
            error: `Pour ${matchedOther.name} (${matchedOther.dialCode}), saisissez exactement ${matchedOther.expectedDigits} chiffres après l’indicatif.`,
          };
        }
        if (/^0+$/.test(otherNational)) {
          return { ok: false, error: 'Numéro de téléphone invalide.' };
        }
        return {
          ok: true,
          e164: `${matchedOther.dialCode}${otherNational}`,
          nationalDigits: otherNational,
          dialCode: matchedOther.dialCode,
          display: `${matchedOther.dialCode} ${formatPairDigits(otherNational)}`,
        };
      }
      if (without00.length >= 8 && without00.length <= 15 && !/^0+$/.test(without00)) {
        return {
          ok: true,
          e164: `+${without00}`,
          nationalDigits: without00,
          dialCode: '+',
          display: `+${without00}`,
        };
      }
      return {
        ok: false,
        error: `Le numéro ne correspond pas à l’indicatif sélectionné (${country.dialCode}).`,
      };
    }
  } else if (
    country.expectedDigits !== null &&
    national.length === dialDigits.length + country.expectedDigits &&
    national.startsWith(dialDigits)
  ) {
    national = national.slice(dialDigits.length);
  }

  if (country.expectedDigits !== null && national.length !== country.expectedDigits) {
    return {
      ok: false,
      error: `Pour ${country.name} (${country.dialCode}), le numéro doit contenir exactement ${country.expectedDigits} chiffres (ex. ${country.placeholder}).`,
    };
  }

  if (/^0+$/.test(national)) {
    return { ok: false, error: 'Numéro de téléphone invalide.' };
  }

  return {
    ok: true,
    e164: `${country.dialCode}${national}`,
    nationalDigits: national,
    dialCode: country.dialCode,
    display: `${country.dialCode} ${formatPairDigits(national)}`,
  };
}
