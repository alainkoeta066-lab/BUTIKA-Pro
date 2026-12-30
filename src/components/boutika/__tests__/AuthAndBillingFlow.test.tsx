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

  it('affiche le formulaire d’inscription 100 % local avec PIN, essai 48h et nouveau thème noir/bleu/doré sans Google ni SMS', () => {
    const html = renderToStaticMarkup(
      <AuthAndBillingFlow {...baseProps} initialStep="auth" initialAuthMode="register" />,
    );

    expect(html).toContain('bg-[#090B10]');
    expect(html).toContain('#D4AF37');
    expect(html).not.toContain('Continuer avec Google');
    expect(html).not.toContain('data-testid="sms-auth-disabled-button"');
    expect(html).toContain('48');
    expect(html).toContain('PIN');
    expect(html).toContain('boutique');
  });

  it('affiche la connexion locale par téléphone et PIN avec restauration .boutika et migration locale', () => {
    const html = renderToStaticMarkup(
      <AuthAndBillingFlow {...baseProps} initialStep="auth" initialAuthMode="login" />,
    );

    expect(html).not.toContain('Continuer avec Google');
    expect(html).not.toContain('data-testid="sms-auth-disabled-button"');
    expect(html).toContain('Connexion PIN');
    expect(html).toContain('Ouvrir ma boutique');
    expect(html).toContain('Restaurer');
    expect(html).toContain('PIN');
  });
});
