import { describe, expect, it } from 'vitest';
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
  ensureInstallationIdentity,
  evaluateInstallationLicense,
  recordOrangeMoneyPaymentDeclaration,
  TRIAL_DURATION_MS,
} from '../../services/installationLicense';
import { createMemoryLocalDbDriver, type PersistedIsolatedShop } from '../../services/localShopDatabase';
import type { BoutiqueProfile } from '../../types/boutika';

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
});
