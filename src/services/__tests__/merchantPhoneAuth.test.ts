import { describe, expect, it } from 'vitest';
import { formatMerchantPhoneAuthError } from '../merchantPhoneAuth';

describe('merchantPhoneAuth — diagnostics OTP', () => {
  it('explique quand le fournisseur Téléphone Firebase est désactivé', () => {
    expect(formatMerchantPhoneAuthError({ code: 'auth/operation-not-allowed' }))
      .toContain('n’est pas activée dans Firebase Authentication');
  });

  it('explique une région ou une politique SMS non configurée après expiration', () => {
    expect(formatMerchantPhoneAuthError({ code: 'auth/phone-code-timeout' }))
      .toContain('Burkina Faso (+226)');
  });

  it('explique un échec reCAPTCHA du Web', () => {
    expect(formatMerchantPhoneAuthError({ code: 'auth/captcha-check-failed' }))
      .toContain('reCAPTCHA');
  });

  it('explique un plugin Android manquant sans laisser le formulaire bloqué', () => {
    expect(formatMerchantPhoneAuthError({ code: 'auth/native-plugin-missing' }))
      .toContain('absente de cet APK');
  });

  it('ne masque pas les erreurs serveur de configuration API', () => {
    expect(formatMerchantPhoneAuthError(new Error('Le serveur central BOUTIKA n’est pas configuré')))
      .toContain('serveur central BOUTIKA');
  });
});
