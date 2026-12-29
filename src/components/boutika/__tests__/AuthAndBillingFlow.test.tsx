import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { INITIAL_PLANS } from '../../../data/initialPlans';
import type { BoutiqueProfile } from '../../../types/boutika';
import { AuthAndBillingFlow } from '../AuthAndBillingFlow';

const TEST_BOUTIQUE: BoutiqueProfile = {
  id: 'BTK-VIERGE',
  name: 'Boutique Test',
  subdomainSlug: 'boutique-test',
  logoPreset: 'midnight-seal',
  ownerName: '',
  phone: '+226 70 00 00 00',
  city: 'Ouagadougou',
  address: 'Centre-ville',
  openingHours: '08h00 - 20h00',
  category: 'Commerce général',
  acceptedPayments: ['Espèces', 'Orange Money'],
  currency: 'F CFA',
  accountMode: 'google',
  createdAt: '2026-12-29',
};

describe('AuthAndBillingFlow — interfaces Inscription & Connexion', () => {
  const baseProps = {
    initialPlanId: 'decouverte' as const,
    plans: INITIAL_PLANS,
    initialBoutique: TEST_BOUTIQUE,
    onBackToPublic: vi.fn(),
    onCompleteOnboarding: vi.fn(),
    onLoginExisting: vi.fn(),
  };

  it('affiche les 3 méthodes dans l’ordre exigé sur l’écran d’inscription avec le bouton SMS désactivé', () => {
    const html = renderToStaticMarkup(
      <AuthAndBillingFlow {...baseProps} initialStep="auth" initialAuthMode="register" />,
    );

    const googleIdx = html.indexOf('Continuer avec Google');
    const orIdx = html.indexOf('>OU<');
    const emailIdx = html.indexOf('boutika-register-email');
    const passwordIdx = html.indexOf('boutika-register-password');
    const confirmIdx = html.indexOf('boutika-register-password-confirm');
    const createBtnIdx = html.indexOf('<span>Créer mon compte</span>');
    const smsIdx = html.indexOf('data-testid="sms-auth-disabled-button"');
    const loginLinkIdx = html.indexOf('Se connecter');

    expect(googleIdx).toBeGreaterThan(-1);
    expect(orIdx).toBeGreaterThan(googleIdx);
    expect(emailIdx).toBeGreaterThan(orIdx);
    expect(passwordIdx).toBeGreaterThan(emailIdx);
    expect(confirmIdx).toBeGreaterThan(passwordIdx);
    expect(createBtnIdx).toBeGreaterThan(confirmIdx);
    expect(smsIdx).toBeGreaterThan(createBtnIdx);
    expect(loginLinkIdx).toBeGreaterThan(smsIdx);

    // Identité visuelle Bleu nuit / Blanc / Or
    expect(html).toContain('bg-[#0B1F33]');
    expect(html).toContain('bg-[#DFBE6D]');

    // Bouton SMS strictement désactivé et sans simulation OTP
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('Bientôt disponible');
    expect(html).not.toContain('Envoyer le code de vérification SMS');
    expect(html).not.toContain('Code SMS envoyé');
  });

  it('affiche Google, E-mail/Mot de passe, Mot de passe oublié et SMS désactivé sur l’écran de connexion', () => {
    const html = renderToStaticMarkup(
      <AuthAndBillingFlow {...baseProps} initialStep="auth" initialAuthMode="login" />,
    );

    const googleIdx = html.indexOf('Continuer avec Google');
    const orIdx = html.indexOf('>OU<');
    const emailIdx = html.indexOf('boutika-login-email');
    const passwordIdx = html.indexOf('boutika-login-password');
    const forgotIdx = html.indexOf('Mot de passe oublié ?');
    const loginBtnIdx = html.indexOf('Se connecter');
    const smsIdx = html.indexOf('data-testid="sms-auth-disabled-button"');

    expect(googleIdx).toBeGreaterThan(-1);
    expect(orIdx).toBeGreaterThan(googleIdx);
    expect(emailIdx).toBeGreaterThan(orIdx);
    expect(passwordIdx).toBeGreaterThan(emailIdx);
    expect(forgotIdx).toBeGreaterThan(orIdx);
    expect(loginBtnIdx).toBeGreaterThan(passwordIdx);
    expect(smsIdx).toBeGreaterThan(loginBtnIdx);

    expect(html).toContain('Bientôt disponible');
    expect(html).toContain('Restaurer ma boutique');
    expect(html).toContain('Migrer une ancienne boutique');
  });
});
