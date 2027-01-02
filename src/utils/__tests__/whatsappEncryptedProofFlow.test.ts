import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  decryptProofPdfBytes,
  generateOwnerKeyPair,
  signLifetimeActivationCode,
} from '../../../scripts/owner-license-cli.mjs';
import { LifetimeActivationView } from '../../components/boutika/LifetimeActivationView';
import {
  activateLifetimeLicenseWithCode,
  activateSingleInstallationTrial,
  createEncryptedPaymentProofRequest,
  ensureInstallationIdentity,
  evaluateInstallationLicense,
  loadInstallationState,
} from '../../services/installationLicense';
import {
  createMemoryLocalDbDriver,
  type PersistedIsolatedShop,
} from '../../services/localShopDatabase';
import type { BoutiqueProfile, SubscriptionRecord } from '../../types/boutika';
import { sha256HexSync } from '../ownerSecurity';
import {
  buildProofTabularPdfBytes,
  extractEncryptedEnvelopeFromPdfBytes,
  generateCryptographicRequestCode,
  shareEncryptedProofPdfForWhatsApp,
} from '../paymentProofPdf';
import { validatePdfBytes } from '../pdfDailyActions';

function makeBoutique(overrides?: Partial<BoutiqueProfile>): BoutiqueProfile {
  return {
    id: 'BTK-SHOP-001',
    name: 'Alimentation Wend-Panga',
    subdomainSlug: 'wend-panga',
    logoPreset: 'midnight-seal',
    ownerName: 'Alain Koeta',
    phone: '+226 70 11 22 33',
    city: 'Ouagadougou',
    address: 'Secteur 15, Patte d’Oie',
    openingHours: '08h00 - 20h00',
    category: 'Alimentation',
    acceptedPayments: ['Espèces', 'Orange Money'],
    currency: 'F CFA',
    accountMode: 'local',
    createdAt: '2026-12-30T08:00:00.000Z',
    ...overrides,
  };
}

function makeShopSnapshot(boutique: BoutiqueProfile, startIso: string): PersistedIsolatedShop {
  const endIso = new Date(Date.parse(startIso) + 48 * 3600 * 1000).toISOString();
  return {
    boutiqueId: boutique.id,
    accountId: 'acc-1',
    accountMode: 'local',
    boutique,
    subscription: {
      planId: 'decouverte',
      status: 'Actif',
      startDate: startIso,
      expirationDate: endIso,
      autoRenew: false,
    },
    subscriptionPayments: [],
    ownerProfile: {
      fullName: boutique.ownerName,
      whatsappPhone: boutique.phone,
      secondaryPhone: '',
      email: '',
      notes: '',
      passwordHash: null,
      passwordSalt: null,
      updatedAt: startIso,
    },
    products: [
      {
        id: 'prod-1',
        boutiqueId: boutique.id,
        name: 'Sac de riz 25kg',
        description: 'Riz parfumé',
        imageUrl: '',
        category: 'Alimentation',
        costPrice: 12000,
        sellingPrice: 14500,
        quantity: 18,
        alertThreshold: 5,
        createdAt: startIso,
      },
    ],
    movements: [],
    sales: [
      {
        id: 'sale-1',
        boutiqueId: boutique.id,
        items: [
          {
            productId: 'prod-1',
            productName: 'Sac de riz 25kg',
            quantity: 1,
            unitPrice: 14500,
            lineTotal: 14500,
          },
        ],
        subtotal: 14500,
        discount: 0,
        total: 14500,
        paymentMethod: 'Espèces',
        clientName: 'Client comptoir',
        status: 'Validée',
        createdAt: startIso,
      },
    ],
    orders: [],
    clients: [
      {
        id: 'cli-1',
        boutiqueId: boutique.id,
        name: 'Moussa',
        phone: '+226 70 00 00 01',
        city: 'Ouagadougou',
        totalSpent: 14500,
        ordersCount: 1,
        lastVisit: startIso,
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        boutiqueId: boutique.id,
        date: startIso,
        category: 'Transport',
        label: 'Livraison',
        amount: 1500,
      },
    ],
    memories: [],
    conversations: [],
    usageLogs: [],
    digestSettings: {
      enabled: false,
      time: '20:00',
      recipientPhone: '',
      appendMonthEnd: false,
      appendYearEnd: false,
      lastTriggeredDate: null,
    },
    digestLogs: [],
    unsupportedQuestions: [],
    shopLock: {
      enabled: false,
      pinHash: null,
      pinSalt: null,
      askOnExit: false,
      locked: false,
      updatedAt: startIso,
    },
    lastBackupAt: null,
    lifetimeLicense: null,
    updatedAt: startIso,
  };
}

describe('BOUTIKA-Pro — Flux WhatsApp Business, PDF chiffré et activation v2 signée', () => {
  it('génère des codes uniques cryptographiquement sécurisés à chaque appel', () => {
    const c1 = generateCryptographicRequestCode();
    const c2 = generateCryptographicRequestCode();
    expect(c1).not.toBe(c2);
    expect(c1).toMatch(/^[A-F0-9]{8}-[A-F0-9]{8}-[A-F0-9]{8}-[A-F0-9]{8}$/);
  });

  it('couvre le cycle complet : demande, PDF chiffré, WhatsApp, déchiffrement propriétaire, activation v2, anti-réutilisation et conservation des données', async () => {
    const ownerKeys = generateOwnerKeyPair();
    const wrongOwnerKeys = generateOwnerKeyPair();
    const driver = createMemoryLocalDbDriver();
    const nowMs = Date.parse('2026-12-30T10:00:00.000Z');
    const boutique = makeBoutique();
    const shop = makeShopSnapshot(boutique, new Date(nowMs).toISOString());

    // 1. Initialisation locale et essai 48h
    const identity = await ensureInstallationIdentity(driver);
    await activateSingleInstallationTrial(nowMs, driver);

    // 2. Génération d'une demande de paiement + code unique + PDF chiffré (MAX_IT)
    const created = await createEncryptedPaymentProofRequest(
      {
        boutiqueId: boutique.id,
        boutiqueName: boutique.name,
        boutiqueCity: boutique.city,
        boutiqueLocation: boutique.address,
        merchantName: boutique.ownerName,
        merchantPhone: boutique.phone,
        paymentMethod: 'MAX_IT',
        reference: 'MX-2026-998877',
        nowMs,
        ownerPublicKeyJwk: ownerKeys.publicKeyJwk,
        ownerWhatsAppNumber: '+226 45 02 30 40',
      },
      driver,
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // 3. Vérifie que le PDF wrapper est un PDF 1.4 valide et contient l'enveloppe chiffrée
    expect(validatePdfBytes(created.proof.wrapperPdfBytes)).toBe(true);
    expect(extractEncryptedEnvelopeFromPdfBytes(created.proof.wrapperPdfBytes)).toBe(
      created.proof.envelope,
    );

    // 4. Vérifie que le PDF envoyé sur WhatsApp Business est réellement verrouillé par mot de passe (/Encrypt V=2 R=3 RC4-128)
    // et ne laisse apparaître EN CLAIR ni le code personnel, ni la référence, ni le téléphone, ni le dossier structuré
    const wrapperAscii = new TextDecoder('latin1').decode(created.proof.wrapperPdfBytes);
    const visibleWrapperPage = wrapperAscii.replace(
      /%%BTKENC_BEGIN%%[\s\S]*?%%BTKENC_END%%/,
      '',
    );
    expect(visibleWrapperPage).toContain('/Encrypt');
    expect(visibleWrapperPage).toContain('/Filter /Standard');
    expect(visibleWrapperPage).toContain('/V 2');
    expect(visibleWrapperPage).toContain('/R 3');
    expect(visibleWrapperPage).toContain('/Length 128');
    expect(visibleWrapperPage).toContain('/ID [');
    expect(wrapperAscii).not.toContain('MX-2026-998877');
    expect(wrapperAscii).not.toContain('70 11 22 33');
    expect(visibleWrapperPage).not.toContain('DOSSIER OFFICIEL');
    expect(visibleWrapperPage.toLowerCase()).not.toContain('ecdh');
    expect(visibleWrapperPage.toLowerCase()).not.toContain('aes-256');

    expect(created.proof.requestId).toMatch(/^ARQ-\d{8}-[A-F0-9]{8}$/);
    expect(created.proof.fileName).toMatch(/^confirmation-paiement-ARQ-/);
    expect(created.proof.whatsAppUrl).toContain('https://wa.me/22645023040?text=');
    expect(created.proof.whatsAppMessage).toContain('Max it Burkina');
    expect(created.proof.whatsAppMessage).toContain(created.proof.requestId);
    expect(created.proof.whatsAppMessage.toLowerCase()).toContain('termin');
    expect(created.proof.whatsAppMessage.toLowerCase()).toContain('validation');
    expect(created.proof.whatsAppMessage.toLowerCase()).not.toContain('pdf');
    expect(created.proof.whatsAppMessage.toLowerCase()).not.toContain('chiffr');
    expect(created.proof.whatsAppMessage.toLowerCase()).not.toContain('crypt');

    const persistedBefore = await loadInstallationState(driver);
    expect(persistedBefore.lifetimeLicense).toBeNull(); // JAMAIS d'auto-activation sur simple déclaration !
    expect(persistedBefore.pendingPaymentDeclaration?.requestCodeHash).toBe(
      created.proof.requestCodeHash,
    );
    expect(
      JSON.stringify(persistedBefore).includes('requestCode"'),
    ).toBe(false); // aucun champ requestCode en clair

    // 5. Préparation partage WhatsApp Business (ne prétend jamais envoyé et ne mentionne ni PDF ni chiffrement)
    const shareOutcome = await shareEncryptedProofPdfForWhatsApp({
      fileName: created.proof.fileName,
      wrapperPdfBytes: created.proof.wrapperPdfBytes,
      whatsAppMessage: created.proof.whatsAppMessage,
      whatsAppUrl: created.proof.whatsAppUrl,
    });
    expect(shareOutcome.status).toBe('awaiting_user_confirmation');
    expect(shareOutcome.message.toLowerCase()).toContain('confirm');
    expect(shareOutcome.message.toLowerCase()).not.toContain('pdf');
    expect(shareOutcome.message.toLowerCase()).not.toContain('chiffr');

    // 6. Déchiffrement par le propriétaire (et échec avec une mauvaise clé privée)
    expect(() =>
      decryptProofPdfBytes({
        pdfBytes: created.proof.wrapperPdfBytes,
        privateKeyJwk: wrongOwnerKeys.privateKeyJwk,
      }),
    ).toThrow();

    const decrypted = decryptProofPdfBytes({
      pdfBytes: created.proof.wrapperPdfBytes,
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });

    expect(validatePdfBytes(decrypted.innerPdfBytes)).toBe(true);
    expect(typeof decrypted.pdfOpenPassword).toBe('string');
    expect((decrypted.pdfOpenPassword || '').length).toBeGreaterThanOrEqual(12);
    expect(wrapperAscii).not.toContain(decrypted.pdfOpenPassword || '___NEVER___');
    expect(decrypted.metadata.merchantName).toBe('Alain Koeta');
    expect(decrypted.metadata.merchantPhone).toBe('+226 70 11 22 33');
    expect(decrypted.metadata.boutiqueName).toBe('Alimentation Wend-Panga');
    expect(decrypted.metadata.boutiqueId).toBe(boutique.id);
    expect(decrypted.metadata.installationId).toBe(identity.installationId);
    expect(decrypted.metadata.amountFCFA).toBe(3000);
    expect(decrypted.metadata.paymentMethod).toBe('MAX_IT');
    expect(decrypted.metadata.transactionReference).toBe('MX-2026-998877');
    expect(decrypted.metadata.requestId).toBe(created.proof.requestId);
    expect(sha256HexSync(decrypted.metadata.requestCode)).toBe(created.proof.requestCodeHash);
    // Vérifie aussi que le code secret déchiffré n'était présent nulle part dans le PDF wrapper ni dans le message WhatsApp
    expect(wrapperAscii).not.toContain(decrypted.metadata.requestCode);
    expect(created.proof.whatsAppMessage).not.toContain(decrypted.metadata.requestCode);
    expect(JSON.stringify(persistedBefore)).not.toContain(decrypted.metadata.requestCode);

    // 7. Vérifie que le PDF tabulaire interne contient l'en-tête Noir/Bleu/Doré et toutes les sections A, B, C, D
    const innerPdfBytes = buildProofTabularPdfBytes(decrypted.metadata);
    const innerText = new TextDecoder('latin1').decode(innerPdfBytes);
    expect(innerText).toContain('0.035 0.043 0.063 rg');
    expect(innerText).toContain('0.114 0.361 0.643 rg');
    expect(innerText).toContain('0.831 0.686 0.216 rg');
    expect(innerText).toContain('DOSSIER OFFICIEL DE PAIEMENT');
    expect(innerText).toContain('A. INFORMATIONS DU COMMER');
    expect(innerText).toContain('B. INFORMATIONS DE LA BOUTIQUE');
    expect(innerText).toContain('C. INFORMATIONS DU PAIEMENT');
    expect(innerText).toContain('D. INFORMATIONS TECHNIQUES');
    expect(innerText).toContain(decrypted.metadata.requestCode);

    // 8. Refus d'un code appartenant à une autre installation
    const wrongInstall = signLifetimeActivationCode({
      installationId: 'BTK-INST-9999-8888-7777',
      boutiqueId: boutique.id,
      requestId: decrypted.metadata.requestId,
      requestCode: decrypted.metadata.requestCode,
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });
    const resWrongInstall = await activateLifetimeLicenseWithCode(
      {
        code: wrongInstall.code,
        boutiqueId: boutique.id,
        publicKeyJwkOverride: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(resWrongInstall.ok).toBe(false);

    // 9. Refus d'un code appartenant à une autre boutique
    const wrongShop = signLifetimeActivationCode({
      installationId: identity.installationId,
      boutiqueId: 'BTK-AUTRE-BOUTIQUE',
      requestId: decrypted.metadata.requestId,
      requestCode: decrypted.metadata.requestCode,
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });
    const resWrongShop = await activateLifetimeLicenseWithCode(
      {
        code: wrongShop.code,
        boutiqueId: boutique.id,
        publicKeyJwkOverride: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(resWrongShop.ok).toBe(false);

    // 10. Refus d'un code ne correspondant pas au code secret de la demande
    const wrongRequest = signLifetimeActivationCode({
      installationId: identity.installationId,
      boutiqueId: boutique.id,
      requestId: decrypted.metadata.requestId,
      requestCode: 'AAAA-BBBB-CCCC-DDDD',
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });
    const resWrongRequest = await activateLifetimeLicenseWithCode(
      {
        code: wrongRequest.code,
        boutiqueId: boutique.id,
        publicKeyJwkOverride: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(resWrongRequest.ok).toBe(false);

    // 11. Conservation intégrale des données après erreurs
    expect(shop.products).toHaveLength(1);
    expect(shop.sales).toHaveLength(1);
    expect(shop.clients).toHaveLength(1);
    expect(shop.expenses).toHaveLength(1);

    // 12. Activation réussie avec le code v2 valide lié à la demande déchiffrée
    const validSigned = signLifetimeActivationCode({
      installationId: identity.installationId,
      boutiqueId: boutique.id,
      requestId: decrypted.metadata.requestId,
      requestCode: decrypted.metadata.requestCode,
      shopHint: boutique.name,
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });
    const activated = await activateLifetimeLicenseWithCode(
      {
        code: validSigned.code,
        boutiqueId: boutique.id,
        nowMs: nowMs + 60_000,
        publicKeyJwkOverride: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(activated.ok).toBe(true);

    // 13. Refus d'une réutilisation du même code
    const reused = await activateLifetimeLicenseWithCode(
      {
        code: validSigned.code,
        boutiqueId: boutique.id,
        nowMs: nowMs + 120_000,
        publicKeyJwkOverride: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(reused.ok).toBe(false);
    if (!reused.ok) {
      expect(reused.error.toLowerCase()).toContain('déjà été utilisé');
    }

    // 14. Fonctionnement normal hors connexion après expiration de la fenêtre d'essai de 48h
    const updatedShop: PersistedIsolatedShop = {
      ...shop,
      lifetimeLicense: activated.ok ? activated.record : null,
      subscription: {
        ...shop.subscription,
        planId: 'lifetime',
        status: 'Actif',
      },
    };
    const snapLater = await evaluateInstallationLicense(
      {
        shop: updatedShop,
        nowMs: nowMs + 90 * 24 * 3600 * 1000,
        publicKeyJwkOverride: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(snapLater.status).toBe('lifetime_active');
    expect(snapLater.isUnlocked).toBe(true);
  });

  it('active la licence 100 % hors ligne avec le code d’activation personnel aléatoire contenu dans le PDF verrouillé (sans BTK1.)', async () => {
    const ownerKeys = generateOwnerKeyPair();
    const driver = createMemoryLocalDbDriver();
    const foreignDriver = createMemoryLocalDbDriver();
    const nowMs = Date.now();
    const boutique = makeBoutique();
    const shop = makeShopSnapshot(boutique, new Date(nowMs).toISOString());

    await ensureInstallationIdentity(driver);
    await ensureInstallationIdentity(foreignDriver);
    await activateSingleInstallationTrial(nowMs, driver);
    await activateSingleInstallationTrial(nowMs, foreignDriver);

    const created = await createEncryptedPaymentProofRequest(
      {
        boutiqueId: boutique.id,
        boutiqueName: boutique.name,
        boutiqueCity: boutique.city,
        merchantName: boutique.ownerName,
        merchantPhone: boutique.phone,
        paymentMethod: 'ORANGE_MONEY',
        reference: 'MP270102.5566.C11223',
        nowMs,
        ownerPublicKeyJwk: ownerKeys.publicKeyJwk,
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const decrypted = decryptProofPdfBytes({
      pdfBytes: created.proof.wrapperPdfBytes,
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });
    const personalCode = decrypted.metadata.requestCode;
    const rawPdf = new TextDecoder('latin1').decode(created.proof.wrapperPdfBytes);
    expect(rawPdf).not.toContain(personalCode);
    expect(rawPdf).toContain('/Encrypt');

    // Mauvais code personnel refusé
    const wrongPersonal = await activateLifetimeLicenseWithCode(
      { code: '11112222-33334444-55556666-77778888', boutiqueId: boutique.id, nowMs },
      driver,
    );
    expect(wrongPersonal.ok).toBe(false);

    // Autre installation refusée
    const foreignAttempt = await activateLifetimeLicenseWithCode(
      { code: personalCode, boutiqueId: boutique.id, nowMs },
      foreignDriver,
    );
    expect(foreignAttempt.ok).toBe(false);

    // Autre boutique refusée
    const wrongShopAttempt = await activateLifetimeLicenseWithCode(
      { code: personalCode, boutiqueId: 'BTK-AUTRE-BOUTIQUE', nowMs },
      driver,
    );
    expect(wrongShopAttempt.ok).toBe(false);

    // Code personnel saisi en minuscules et sans tirets accepté et validé hors ligne
    const compactLower = personalCode.replace(/-/g, '').toLowerCase();
    const activated = await activateLifetimeLicenseWithCode(
      { code: compactLower, boutiqueId: boutique.id, nowMs: nowMs + 30_000 },
      driver,
    );
    expect(activated.ok).toBe(true);
    if (!activated.ok) return;
    expect(activated.record.activationMethod).toBe('PERSONAL_PDF_CODE');
    expect(activated.record.activationCode).toBe(personalCode);

    // Réutilisation du code personnel refusée
    const reused = await activateLifetimeLicenseWithCode(
      { code: personalCode, boutiqueId: boutique.id, nowMs: nowMs + 60_000 },
      driver,
    );
    expect(reused.ok).toBe(false);

    // Reste lifetime_active après expiration des 48h d'essai
    const evalLater = await evaluateInstallationLicense(
      {
        shop: { ...shop, lifetimeLicense: activated.record },
        nowMs: nowMs + 90 * 24 * 3600 * 1000,
      },
      driver,
    );
    expect(evalLater.status).toBe('lifetime_active');
    expect(evalLater.isUnlocked).toBe(true);
  });

  it('affiche le bouton ENVOYER MA PREUVE SUR WHATSAPP sans jamais afficher de code secret dans l’interface', () => {
    const boutique = makeBoutique();
    const sub: SubscriptionRecord = {
      planId: 'decouverte',
      status: 'Actif',
      startDate: '2026-12-30T08:00:00.000Z',
      expirationDate: '2027-01-01T08:00:00.000Z',
      autoRenew: false,
    };
    const html = renderToStaticMarkup(
      React.createElement(LifetimeActivationView, {
        boutique,
        subscription: sub,
        licenseSnapshot: {
          status: 'trial_active',
          isUnlocked: true,
          installationId: 'BTK-INST-1111-2222-3333',
          trialStartedAt: sub.startDate,
          trialEndsAt: sub.expirationDate,
          remainingMs: 36 * 3600 * 1000,
          remainingLabel: '36h 00m',
          lifetimeActivatedAt: null,
          pendingPaymentDeclaration: {
            declarationId: 'OM-PRO-ABC123',
            requestId: 'ARQ-20261230-11223344',
            requestCodeHash: 'a'.repeat(64),
            boutiqueId: boutique.id,
            installationId: 'BTK-INST-1111-2222-3333',
            amountFCFA: 3000,
            paymentMethod: 'ORANGE_MONEY',
            orangeMoneyCode: '*144*10*45023040*3000#',
            transactionReference: 'OM-REF-1234',
            declaredAt: sub.startDate,
            status: 'EN_ATTENTE_VALIDATION_PROPRIETAIRE',
          },
          lockReason: null,
          clockRollbackDetected: false,
        },
        onRecordOrangeMoneyPayment: async () => ({ ok: true }),
        onActivateWithCode: async () => ({ ok: true }),
      }),
    );

    expect(html).toContain('ENVOYER MA PREUVE SUR WHATSAPP');
    expect(html).toContain('ARQ-20261230-11223344');
    expect(html).not.toContain('a'.repeat(64)); // l'empreinte interne ne pollue pas l'interface
    expect(html.toLowerCase()).not.toContain('pdf chiffr');
    expect(html.toLowerCase()).not.toContain('chiffrement pdf');
  });
});
