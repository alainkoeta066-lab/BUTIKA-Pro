import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  verifyLifetimeActivationCode,
  parseLifetimeActivationPayload,
} from '../lifetimeLicenseCrypto';
import {
  LIFETIME_OFFER_PRODUCT_CODE,
  LIFETIME_PRICE_FCFA,
  OFFICIAL_MAXIT_QR_PATH,
  OFFICIAL_ORANGE_MONEY_CODE,
  OFFICIAL_ORANGE_MONEY_NUMBER,
  OFFICIAL_OWNER_PHONE_E164,
  TRIAL_DURATION_HOURS,
  buildOwnerWhatsAppUrl,
} from '../lifetimeLicensePublicKey';
import {
  activateLifetimeLicenseWithCode,
  activateSingleInstallationTrial,
  applyRemoteSignedLicenseResponse,
  checkRemoteLicenseActivation,
  ensureInstallationIdentity,
  evaluateInstallationLicense,
  recordLifetimePaymentDeclaration,
  recordOrangeMoneyPaymentDeclaration,
  TRIAL_DURATION_MS,
} from '../../services/installationLicense';
import { createMemoryLocalDbDriver, type PersistedIsolatedShop } from '../../services/localShopDatabase';
import type { BoutiqueProfile } from '../../types/boutika';
import { AboutBoutikaView } from '../../components/boutika/AboutBoutikaView';
import { LifetimeActivationView } from '../../components/boutika/LifetimeActivationView';

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function generateTestKeyPair() {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  return { keyPair, publicJwk };
}

async function signTestActivationCode(params: {
  privateKey: CryptoKey;
  installId: string;
  product?: string;
  issuedAt?: string;
  nonce?: string;
}): Promise<string> {
  const payloadObj = {
    v: 1,
    product: params.product ?? LIFETIME_OFFER_PRODUCT_CODE,
    installId: params.installId,
    issuedAt: params.issuedAt ?? '2026-12-30T10:00:00.000Z',
    nonce: params.nonce ?? 'test-nonce-001',
  };
  const encodedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const signingInput = `BTK1.${encodedPayload}`;
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    params.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

function makeMinimalShop(boutiqueId: string, nowIso: string): PersistedIsolatedShop {
  const boutique: BoutiqueProfile = {
    id: boutiqueId,
    subdomainSlug: boutiqueId.toLowerCase(),
    name: 'Boutique Test Autonome',
    logoPreset: 'midnight-seal',
    ownerName: 'Aïcha Ouédraogo',
    phone: '+226 70 00 00 01',
    city: 'Ouagadougou',
    address: 'Secteur 15',
    openingHours: '08:00 - 20:00',
    category: 'Commerce général',
    acceptedPayments: ['Espèces', 'Orange Money'],
    currency: 'FCFA',
    accountMode: 'local',
    createdAt: nowIso,
  };
  return {
    boutiqueId,
    accountId: 'acc-test-1',
    accountMode: 'local',
    boutique,
    subscription: {
      planId: 'decouverte',
      status: 'Actif',
      startDate: nowIso,
      expirationDate: new Date(Date.parse(nowIso) + TRIAL_DURATION_MS).toISOString(),
      autoRenew: false,
    },
    subscriptionPayments: [],
    ownerProfile: {
      fullName: 'Aïcha Ouédraogo',
      email: '',
      whatsappPhone: '+22670000001',
      secondaryPhone: '',
      notes: '',
      passwordHash: null,
      passwordSalt: null,
      updatedAt: nowIso,
    },
    products: [
      {
        id: 'PRD-1',
        boutiqueId,
        name: 'Pagne Wax Test',
        description: '',
        category: 'Tissus',
        costPrice: 8000,
        sellingPrice: 12000,
        quantity: 5,
        alertThreshold: 2,
        imageUrl: '',
        createdAt: '2026-12-30',
      },
    ],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    memories: [],
    conversations: [],
    usageLogs: [],
    digestSettings: {
      enabled: false,
      time: '20:00',
      recipientPhone: '+22670000001',
      appendMonthEnd: false,
      appendYearEnd: false,
      includePdf: false,
      lastTriggeredDate: null,
    },
    digestLogs: [],
    unsupportedQuestions: [],
    shopLock: {
      enabled: false,
      locked: false,
      askOnExit: false,
      pinHash: null,
      pinSalt: null,
      updatedAt: '2026-12-30',
    },
    lastBackupAt: null,
    updatedAt: nowIso,
  };
}

describe('BOUTIKA-Pro — Essai 48h, accès à vie 3 000 F CFA et sécurité cryptographique', () => {
  it('expose les constantes officielles Orange Money, Max it QR et WhatsApp 1 clic', () => {
    expect(LIFETIME_PRICE_FCFA).toBe(3000);
    expect(TRIAL_DURATION_HOURS).toBe(48);
    expect(OFFICIAL_ORANGE_MONEY_NUMBER).toBe('45023040');
    expect(OFFICIAL_ORANGE_MONEY_CODE).toBe('*144*10*45023040*3000#');
    expect(OFFICIAL_OWNER_PHONE_E164).toBe('+22645023040');
    expect(OFFICIAL_MAXIT_QR_PATH).toBe('/assets/aistudio/image_3646f2ef.png');
    expect(buildOwnerWhatsAppUrl('Bonjour')).toContain('https://wa.me/22645023040?text=Bonjour');
  });

  it('valide un code ECDSA P-256 authentique et rejette tout code falsifié ou destiné à un autre appareil', async () => {
    const { keyPair, publicJwk } = await generateTestKeyPair();
    const otherKeys = await generateTestKeyPair();
    const installId = 'BTK-INST-ABCD-1234-EF56';

    const validCode = await signTestActivationCode({
      privateKey: keyPair.privateKey,
      installId,
    });
    const okRes = await verifyLifetimeActivationCode({
      code: validCode,
      expectedInstallationId: installId,
      publicKeyJwkOverride: publicJwk,
    });
    expect(okRes.ok).toBe(true);

    const wrongInstall = await verifyLifetimeActivationCode({
      code: validCode,
      expectedInstallationId: 'BTK-INST-9999-8888-7777',
      publicKeyJwkOverride: publicJwk,
    });
    expect(wrongInstall.ok).toBe(false);
    if (!wrongInstall.ok) expect(wrongInstall.code).toBe('WRONG_INSTALLATION');

    const wrongSignerCode = await signTestActivationCode({
      privateKey: otherKeys.keyPair.privateKey,
      installId,
    });
    const badSig = await verifyLifetimeActivationCode({
      code: wrongSignerCode,
      expectedInstallationId: installId,
      publicKeyJwkOverride: publicJwk,
    });
    expect(badSig.ok).toBe(false);
    if (!badSig.ok) expect(badSig.code).toBe('INVALID_SIGNATURE');

    const badFormat = parseLifetimeActivationPayload('FAUX-CODE-1234');
    expect(badFormat.ok).toBe(false);
  });

  it('active un seul essai de 48h, bloque après expiration sans supprimer les données, et ne débloque jamais sur simple déclaration Orange Money', async () => {
    const driver = createMemoryLocalDbDriver();
    const startMs = Date.parse('2026-12-30T08:00:00.000Z');
    const shop = makeMinimalShop('BTK-TEST-01', new Date(startMs).toISOString());

    const trial = await activateSingleInstallationTrial(startMs, driver);
    expect(trial.trialConsumed).toBe(true);
    const originalEnd = trial.trialEndsAt;

    // 2e tentative : essai déjà consommé, fenêtre inchangée
    const secondTrial = await activateSingleInstallationTrial(
      startMs + 3600 * 1000,
      driver,
    );
    expect(secondTrial.trialConsumed).toBe(true);
    expect(secondTrial.trialEndsAt).toBe(originalEnd);

    // Pendant l'essai : accès ouvert
    const activeSnap = await evaluateInstallationLicense(
      { shop, nowMs: startMs + 2 * 3600 * 1000 },
      driver,
    );
    expect(activeSnap.status).toBe('trial_active');
    expect(activeSnap.isUnlocked).toBe(true);

    // Après 48h + 1 min : verrouillé sans supprimer les produits
    const expiredSnap = await evaluateInstallationLicense(
      { shop, nowMs: startMs + TRIAL_DURATION_MS + 60_000 },
      driver,
    );
    expect(expiredSnap.status).toBe('trial_expired');
    expect(expiredSnap.isUnlocked).toBe(false);
    expect(shop.products).toHaveLength(1);

    // Déclaration manuelle Orange Money : NE DOIT JAMAIS activer l'accès à vie
    const decl = await recordOrangeMoneyPaymentDeclaration(
      {
        boutiqueId: shop.boutiqueId,
        reference: 'OM-2026-999111',
        nowMs: startMs + TRIAL_DURATION_MS + 120_000,
      },
      driver,
    );
    expect(decl.ok).toBe(true);
    const afterDecl = await evaluateInstallationLicense(
      { shop, nowMs: startMs + TRIAL_DURATION_MS + 180_000 },
      driver,
    );
    expect(afterDecl.status).toBe('trial_expired');
    expect(afterDecl.isUnlocked).toBe(false);
    expect(afterDecl.pendingPaymentDeclaration?.transactionReference).toBe('OM-2026-999111');
  });

  it('active l’accès à vie avec un code signé valide et détecte une licence étrangère (clone_locked) sans perte de données', async () => {
    const { keyPair, publicJwk } = await generateTestKeyPair();
    const driverA = createMemoryLocalDbDriver();
    const driverB = createMemoryLocalDbDriver();
    const nowMs = Date.parse('2026-12-30T10:00:00.000Z');

    const idA = await ensureInstallationIdentity(driverA);
    const shopA = makeMinimalShop('BTK-SHOP-A', new Date(nowMs).toISOString());

    const validCodeA = await signTestActivationCode({
      privateKey: keyPair.privateKey,
      installId: idA.installationId,
    });

    const activation = await activateLifetimeLicenseWithCode(
      {
        code: validCodeA,
        boutiqueId: shopA.boutiqueId,
        nowMs,
        publicKeyJwkOverride: publicJwk,
      },
      driverA,
    );
    expect(activation.ok).toBe(true);
    if (!activation.ok) return;

    const shopAWithLicense: PersistedIsolatedShop = {
      ...shopA,
      lifetimeLicense: activation.record,
    };

    const snapA = await evaluateInstallationLicense(
      { shop: shopAWithLicense, nowMs: nowMs + 1000, publicKeyJwkOverride: publicJwk },
      driverA,
    );
    expect(snapA.status).toBe('lifetime_active');
    expect(snapA.isUnlocked).toBe(true);

    // Copie brute vers une autre installation (driverB) -> clone_locked, données intactes
    const snapClone = await evaluateInstallationLicense(
      { shop: shopAWithLicense, nowMs: nowMs + 2000, publicKeyJwkOverride: publicJwk },
      driverB,
    );
    expect(snapClone.status).toBe('clone_locked');
    expect(snapClone.isUnlocked).toBe(false);
    expect(shopAWithLicense.products).toHaveLength(1);
  });

  it('distingue strictement les déclarations de paiement ORANGE_MONEY et MAX_IT', async () => {
    const driver = createMemoryLocalDbDriver();
    const nowMs = Date.parse('2026-12-30T11:00:00.000Z');
    const shop = makeMinimalShop('BTK-PAY-DIST', new Date(nowMs).toISOString());

    const om = await recordLifetimePaymentDeclaration(
      {
        boutiqueId: shop.boutiqueId,
        reference: 'OM-REF-1234',
        paymentMethod: 'ORANGE_MONEY',
        proofFileName: 'recu-om.jpg',
        nowMs,
      },
      driver,
    );
    expect(om.ok).toBe(true);
    if (om.ok) {
      expect(om.declaration.paymentMethod).toBe('ORANGE_MONEY');
      expect(om.declaration.declarationId.startsWith('OM-PRO-')).toBe(true);
      expect(om.declaration.proofFileName).toBe('recu-om.jpg');
    }

    const maxIt = await recordLifetimePaymentDeclaration(
      {
        boutiqueId: shop.boutiqueId,
        reference: 'MX-REF-5678',
        paymentMethod: 'MAX_IT',
        proofFileName: 'recu-maxit.png',
        nowMs: nowMs + 60_000,
      },
      driver,
    );
    expect(maxIt.ok).toBe(true);
    if (maxIt.ok) {
      expect(maxIt.declaration.paymentMethod).toBe('MAX_IT');
      expect(maxIt.declaration.declarationId.startsWith('MX-PRO-')).toBe(true);
      expect(maxIt.declaration.orangeMoneyCode).toContain('MAXIT-');
      expect(maxIt.declaration.proofFileName).toBe('recu-maxit.png');
    }

    const snap = await evaluateInstallationLicense({ shop, nowMs: nowMs + 120_000 }, driver);
    expect(snap.status).toBe('trial_active');
    expect(snap.lifetimeActivatedAt).toBeNull();
    expect(snap.pendingPaymentDeclaration?.paymentMethod).toBe('MAX_IT');
    expect(snap.pendingPaymentDeclaration?.transactionReference).toBe('MX-REF-5678');

    const expiredSnap = await evaluateInstallationLicense(
      { shop, nowMs: nowMs + 49 * 60 * 60 * 1000 },
      driver,
    );
    expect(expiredSnap.status).toBe('trial_expired');
    expect(expiredSnap.isUnlocked).toBe(false);
  });

  it('supporte l’activation individuelle à distance signée sans code maître et rejette une autre installation', async () => {
    const { keyPair, publicJwk } = await generateTestKeyPair();
    const driver = createMemoryLocalDbDriver();
    const nowMs = Date.parse('2026-12-30T12:00:00.000Z');
    const id = await ensureInstallationIdentity(driver);
    const shop = makeMinimalShop('BTK-REM-01', new Date(nowMs).toISOString());

    const wrongCode = await signTestActivationCode({
      privateKey: keyPair.privateKey,
      installId: 'BTK-INST-OTHER-DEVICE',
    });
    const rejected = await applyRemoteSignedLicenseResponse(
      {
        response: {
          ok: true,
          status: 'issued',
          installationId: 'BTK-INST-OTHER-DEVICE',
          activationCode: wrongCode,
        },
        boutiqueId: shop.boutiqueId,
        nowMs,
        publicKeyJwkOverride: publicJwk,
      },
      driver,
    );
    expect(rejected.ok).toBe(false);

    const pending = await checkRemoteLicenseActivation(
      {
        boutiqueId: shop.boutiqueId,
        fetchImpl: async () =>
          new Response(JSON.stringify({ ok: false, status: 'pending' }), { status: 200 }),
        publicKeyJwkOverride: publicJwk,
      },
      driver,
    );
    expect(pending.ok).toBe(false);
    if (!pending.ok) expect(pending.status).toBe('pending');

    const validCode = await signTestActivationCode({
      privateKey: keyPair.privateKey,
      installId: id.installationId,
    });
    const issued = await checkRemoteLicenseActivation(
      {
        boutiqueId: shop.boutiqueId,
        nowMs,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              ok: true,
              status: 'issued',
              installationId: id.installationId,
              activationCode: validCode,
            }),
            { status: 200 },
          ),
        publicKeyJwkOverride: publicJwk,
      },
      driver,
    );
    expect(issued.ok).toBe(true);
    if (issued.ok) {
      expect(issued.record.installationId).toBe(id.installationId);
    }
  });

  it('rend la page À propos de BOUTIKA-Pro dans le design commercial existant avec toutes les sections exigées', () => {
    const html = renderToStaticMarkup(
      React.createElement(AboutBoutikaView, {
        appVersion: '1.1.4',
        licenseSnapshot: {
          status: 'lifetime_active',
          isUnlocked: true,
          installationId: 'BTK-INST-ABOUT-01',
          trialStartedAt: '2026-12-30T08:00:00Z',
          trialEndsAt: '2027-01-01T08:00:00Z',
          remainingMs: Number.POSITIVE_INFINITY,
          remainingLabel: 'Illimité · À vie',
          lifetimeActivatedAt: '2026-12-30T09:00:00Z',
          pendingPaymentDeclaration: null,
          lockReason: null,
          clockRollbackDetected: false,
        },
        onGoToSettings: vi.fn(),
        onGoToSubscription: vi.fn(),
      }),
    );

    expect(html).toContain('À propos de BOUTIKA-Pro');
    expect(html).toContain(
      'BOUTIKA-Pro est une application de gestion commerciale conçue pour aider les commerçants à organiser leur boutique, suivre leurs ventes, gérer leurs stocks et mieux comprendre leurs activités.',
    );
    expect(html).toContain("Combien ai-je vendu aujourd&#x27;hui ?");
    expect(html).toContain('Quels sont mes produits les plus vendus ?');
    expect(html).toContain('Quels produits dois-je réapprovisionner ?');
    expect(html).toContain('Quel est le montant de mes dépenses ?');
    expect(html).toContain('Fais-moi un bilan commercial.');
    expect(html).toContain('.boutika');
    expect(html).toContain('ne transfère pas automatiquement une licence à vie');
    expect(html).toContain('Alain Koeta');
    expect(html).toContain('alainkoeta066@gmail.com');
    expect(html).toContain('mailto:alainkoeta066@gmail.com');
    expect(html).toContain('com.boutika');
    expect(html).toContain('1.1.4');
    expect(html).toContain('Accès à vie actif');
    // Design commercial existant (#071B3A / #FFD400) — pas le thème sombre #090B10 d'inscription
    expect(html).toContain('#071B3A');
    expect(html).not.toContain('bg-[#090B10]');
  });

  it('rend LifetimeActivationView avec le nouveau design noir/bleu/doré et le numéro Orange Money officiel', () => {
    const shop = makeMinimalShop('BTK-ACT-UI', '2026-12-30T08:00:00.000Z');
    const html = renderToStaticMarkup(
      React.createElement(LifetimeActivationView, {
        boutique: shop.boutique,
        subscription: shop.subscription,
        licenseSnapshot: {
          status: 'trial_active',
          isUnlocked: true,
          installationId: 'BTK-INST-UI-01',
          trialStartedAt: '2026-12-30T08:00:00Z',
          trialEndsAt: '2027-01-01T08:00:00Z',
          remainingMs: 36 * 3600 * 1000,
          remainingLabel: '36h 00m',
          lifetimeActivatedAt: null,
          pendingPaymentDeclaration: {
            declarationId: 'MX-PRO-001',
            boutiqueId: shop.boutiqueId,
            installationId: 'BTK-INST-UI-01',
            amountFCFA: 3000,
            paymentMethod: 'MAX_IT',
            orangeMoneyCode: 'MAXIT-0007471773',
            transactionReference: 'MX-TEST-9988',
            declaredAt: '2026-12-30T09:00:00Z',
            status: 'EN_ATTENTE_VALIDATION_PROPRIETAIRE',
          },
          lockReason: null,
          clockRollbackDetected: false,
        },
        onRecordOrangeMoneyPayment: vi.fn(),
        onActivateWithCode: vi.fn(),
        onCheckRemoteActivation: vi.fn(),
      }),
    );

    expect(html).toContain('bg-[#090B10]');
    expect(html).toContain('#D4AF37');
    expect(html).toContain('ACTIVER MON ACCÈS À VIE');
    expect(html).toContain('45023040');
    expect(html).toContain('Max it Burkina');
    expect(html).toContain('MAX_IT');
    expect(html).toContain('MX-TEST-9988');
  });
});
