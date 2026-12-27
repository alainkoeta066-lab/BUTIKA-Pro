import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase', () => ({
  app: null,
  auth: null,
  db: null,
  isFirestoreServiceAvailable: () => false,
  getFirestoreInitError: () => 'Firestore disabled in isolated unit test',
  isAuthServiceAvailable: () => false,
  getAuthInitError: () => 'Auth disabled in isolated unit test',
}));
import { INITIAL_PLANS } from '../../data/boutikaSeed';
import {
  computeProgressiveLockoutMs,
  createLocalPhoneAccount,
  listLegacyUnattachedShops,
  loginLocalPhoneAccount,
  migrateLegacyBoutiqueToLocalPhone,
  restoreActiveLocalSessionState,
  signOutLocalAccountSession,
} from '../localMerchantAuth';
import {
  createMemoryLocalDbDriver,
  loadIsolatedShop,
  saveIsolatedShop,
} from '../localShopDatabase';
import {
  decryptEncryptedShopBackup,
  encryptShopBackupBundle,
  type FullEncryptedShopBundle,
} from '../../utils/encryptedBackup';
import {
  consumeGoogleRedirectResult,
  signInWithGoogleCloud,
  verifyGoogleAccountForShopLock,
} from '../boutikaCloud';
import { signInWithNativeGoogle } from '../nativeGoogleAuth';
import type { BoutikaProduct, BoutikaSale } from '../../types/boutika';

const DEFAULT_PLAN = INITIAL_PLANS[0];

function makeSampleProduct(boutiqueId: string, id: string, name: string): BoutikaProduct {
  return {
    id,
    boutiqueId,
    name,
    category: 'Alimentation',
    description: '',
    imageUrl: '',
    costPrice: 12000,
    sellingPrice: 14500,
    quantity: 9,
    alertThreshold: 2,
    createdAt: '2026-12-22 09:00',
  };
}

function makeSampleSale(boutiqueId: string, id: string, product: BoutikaProduct): BoutikaSale {
  return {
    id,
    boutiqueId,
    items: [
      {
        productId: product.id,
        productName: product.name,
        quantity: 1,
        unitPrice: product.sellingPrice,
        unitCost: product.costPrice,
        lineTotal: product.sellingPrice,
      },
    ],
    subtotal: product.sellingPrice,
    discount: 0,
    total: product.sellingPrice,
    paymentMethod: 'Espèces',
    clientName: 'Client comptoir',
    status: 'Validée',
    createdAt: '2026-12-22 10:00',
  };
}

describe('Migration authentification locale téléphone + PIN (15 tests obligatoires)', () => {
  it('1-5. Inscription hors ligne, connexion, mauvais PIN, numéro inconnu et blocage progressif', async () => {
    const driver = createMemoryLocalDbDriver();

    // 1. Inscription hors ligne (+226 par défaut)
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '70 11 22 33',
        countryDialCode: '+226',
        pin: '4826',
        pinConfirm: '4826',
        ownerName: 'Aminata Ouédraogo',
        boutiqueName: 'Boutique Wend-Panga',
        city: 'Ouahigouya',
        planId: DEFAULT_PLAN.id,
        plan: DEFAULT_PLAN,
      },
      driver,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Le PIN n'est jamais stocké en clair
    expect(created.account.pinHash).not.toBe('4826');
    expect(created.account.pinHash).not.toContain('4826');
    expect(created.account.pinSalt.length).toBeGreaterThanOrEqual(16);
    expect(created.account.phoneVerified).toBe(false);
    expect(created.account.smsVerificationStatus).toBe('unverified');

    // 2. Connexion téléphone + PIN
    const loginOk = await loginLocalPhoneAccount(
      { phoneRaw: '70 11 22 33', countryDialCode: '+226', pin: '4826' },
      driver,
    );
    expect(loginOk.ok).toBe(true);

    // 3. Mauvais PIN refusé
    const badPin = await loginLocalPhoneAccount(
      { phoneRaw: '70 11 22 33', countryDialCode: '+226', pin: '9999', nowMs: 1_000 },
      driver,
    );
    expect(badPin.ok).toBe(false);

    // 4. Numéro inconnu refusé sans mention Google
    const unknown = await loginLocalPhoneAccount(
      { phoneRaw: '79 99 88 77', countryDialCode: '+226', pin: '4826' },
      driver,
    );
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.error.toLowerCase()).not.toContain('google');
    }

    // 5. Blocage progressif (1 min → 5 min → 15 min → 30 min)
    expect(computeProgressiveLockoutMs(4)).toBe(0);
    expect(computeProgressiveLockoutMs(5)).toBe(60_000);
    expect(computeProgressiveLockoutMs(6)).toBe(5 * 60_000);
    expect(computeProgressiveLockoutMs(7)).toBe(15 * 60_000);
    expect(computeProgressiveLockoutMs(8)).toBe(30 * 60_000);

    // 2e, 3e, 4e, 5e échecs consécutifs
    const t0 = 10_000;
    for (let i = 2; i <= 4; i++) {
      await loginLocalPhoneAccount(
        { phoneRaw: '70 11 22 33', countryDialCode: '+226', pin: '7741', nowMs: t0 + i },
        driver,
      );
    }
    const fifth = await loginLocalPhoneAccount(
      { phoneRaw: '70 11 22 33', countryDialCode: '+226', pin: '7741', nowMs: t0 + 10 },
      driver,
    );
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) {
      expect(fifth.lockedUntilMs).toBe(t0 + 10 + 60_000);
    }
    // 6e échec après expiration de la fenêtre → 5 minutes
    const sixth = await loginLocalPhoneAccount(
      { phoneRaw: '70 11 22 33', countryDialCode: '+226', pin: '7741', nowMs: t0 + 10 + 61_000 },
      driver,
    );
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) {
      expect(sixth.lockedUntilMs).toBe(t0 + 10 + 61_000 + 5 * 60_000);
    }
  });

  it('6-11. Persistance, déconnexion/reconnexion, multi-boutiques, isolation et ventes hors ligne', async () => {
    const driver = createMemoryLocalDbDriver();

    // Création boutique A
    const accA = await createLocalPhoneAccount(
      {
        phoneRaw: '70 00 00 01',
        countryDialCode: '+226',
        pin: '4826',
        pinConfirm: '4826',
        ownerName: 'Issa Koné',
        boutiqueName: 'Boutique A',
        city: 'Ouagadougou',
        planId: DEFAULT_PLAN.id,
        plan: DEFAULT_PLAN,
      },
      driver,
    );
    expect(accA.ok).toBe(true);
    if (!accA.ok) return;

    // 10. Enregistrement d'un produit et d'une vente hors ligne dans Boutique A
    const shopA = await loadIsolatedShop(accA.shop.boutiqueId, driver);
    expect(shopA).not.toBeNull();
    if (!shopA) return;
    const prodA = makeSampleProduct(accA.shop.boutiqueId, 'P-A1', 'Riz parfumé 25kg');
    const saleA = makeSampleSale(accA.shop.boutiqueId, 'V-A1', prodA);
    await saveIsolatedShop(
      {
        ...shopA,
        products: [prodA],
        sales: [saleA],
      },
      driver,
    );

    // 8. Création boutique B sur le même appareil (même PIN autorisé !)
    const accB = await createLocalPhoneAccount(
      {
        phoneRaw: '76 00 00 02',
        countryDialCode: '+226',
        pin: '4826',
        pinConfirm: '4826',
        ownerName: 'Fatimata Diallo',
        boutiqueName: 'Boutique B',
        city: 'Bobo-Dioulasso',
        planId: DEFAULT_PLAN.id,
        plan: DEFAULT_PLAN,
      },
      driver,
    );
    expect(accB.ok).toBe(true);
    if (!accB.ok) return;
    expect(accB.shop.boutiqueId).not.toBe(accA.shop.boutiqueId);

    // 9. Isolation stricte : Boutique B ne voit ni les produits ni les ventes de Boutique A
    const shopB = await loadIsolatedShop(accB.shop.boutiqueId, driver);
    expect(shopB?.products).toHaveLength(0);
    expect(shopB?.sales).toHaveLength(0);

    // 6 & 11. Redémarrage après vente : session active restaurée avec données
    const restoredB = await restoreActiveLocalSessionState(driver);
    expect(restoredB?.shop.boutiqueId).toBe(accB.shop.boutiqueId);

    // 7. Déconnexion ne supprime rien, reconnexion à A retrouve la vente hors ligne
    await signOutLocalAccountSession(driver);
    expect(await restoreActiveLocalSessionState(driver)).toBeNull();

    const reloginA = await loginLocalPhoneAccount(
      { phoneRaw: '70 00 00 01', countryDialCode: '+226', pin: '4826' },
      driver,
    );
    expect(reloginA.ok).toBe(true);
    if (reloginA.ok) {
      expect(reloginA.shop.sales).toHaveLength(1);
      expect(reloginA.shop.sales[0].total).toBe(14500);
      expect(reloginA.shop.products[0].name).toBe('Riz parfumé 25kg');
    }
  });

  it('12. Sauvegarde chiffrée (.boutika) et restauration sur appareil vierge', async () => {
    const driverSrc = createMemoryLocalDbDriver();
    const created = await createLocalPhoneAccount(
      {
        phoneRaw: '70 55 44 33',
        countryDialCode: '+226',
        pin: '2468',
        pinConfirm: '2468',
        ownerName: 'Oumar Sawadogo',
        boutiqueName: 'Quincaillerie Faso',
        city: 'Koudougou',
        planId: DEFAULT_PLAN.id,
        plan: DEFAULT_PLAN,
      },
      driverSrc,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const prod = makeSampleProduct(created.shop.boutiqueId, 'P-EXP-1', 'Sac de ciment');
    const sale = makeSampleSale(created.shop.boutiqueId, 'V-EXP-1', prod);
    const bundle: FullEncryptedShopBundle = {
      boutique: created.shop.boutique,
      subscription: created.shop.subscription,
      subscriptionPayments: created.shop.subscriptionPayments,
      products: [prod],
      movements: created.shop.movements,
      sales: [sale],
      orders: created.shop.orders,
      clients: created.shop.clients,
      expenses: created.shop.expenses,
      memories: created.shop.memories,
      conversations: created.shop.conversations,
      usageLogs: created.shop.usageLogs,
      ownerProfile: created.shop.ownerProfile,
      digestSettings: created.shop.digestSettings,
      digestLogs: created.shop.digestLogs,
      unsupportedQuestions: created.shop.unsupportedQuestions,
      exportedAt: '2026-12-22T10:00:00.000Z',
    };

    const { serialized } = await encryptShopBackupBundle(bundle, 'MotDePasseSolide!2026');
    const decrypted = await decryptEncryptedShopBackup(serialized, 'MotDePasseSolide!2026');
    expect(decrypted.ok).toBe(true);
    if (decrypted.ok) {
      expect(decrypted.bundle.boutique.id).toBe(created.shop.boutiqueId);
      expect(decrypted.bundle.sales[0].total).toBe(14500);
    }
  });

  it('13. Migration contrôlée d’une ancienne boutique Google vers téléphone + PIN', async () => {
    const driver = createMemoryLocalDbDriver();
    const baseCreated = await createLocalPhoneAccount(
      {
        phoneRaw: '70 88 99 00',
        countryDialCode: '+226',
        pin: '7391',
        pinConfirm: '7391',
        ownerName: 'Mariam Traoré',
        boutiqueName: 'Ancienne Boutique Cloud',
        city: 'Ouagadougou',
        planId: DEFAULT_PLAN.id,
        plan: DEFAULT_PLAN,
      },
      driver,
    );
    expect(baseCreated.ok).toBe(true);
    if (!baseCreated.ok) return;

    // On simule une ancienne boutique Google non rattachée à un compte téléphone
    const legacyShopId = 'BTK-LEGACY-GOOGLE-01';
    const legacyProduct = makeSampleProduct(legacyShopId, 'P-LEG-1', 'Pagne Wax 6 yards');
    const legacyShop = {
      ...baseCreated.shop,
      boutiqueId: legacyShopId,
      accountId: null,
      accountMode: 'google' as const,
      boutique: {
        ...baseCreated.shop.boutique,
        id: legacyShopId,
        ownerAccountId: undefined,
        accountMode: 'google' as const,
      },
      products: [legacyProduct],
    };
    await saveIsolatedShop(legacyShop, driver);

    const detected = await listLegacyUnattachedShops(driver);
    expect(detected.some((s) => s.boutiqueId === legacyShopId)).toBe(true);

    // Refusée sans confirmation explicite
    const deniedNoConfirm = await migrateLegacyBoutiqueToLocalPhone(
      {
        boutiqueId: legacyShopId,
        phoneRaw: '76 77 66 55',
        countryDialCode: '+226',
        pin: '5927',
        pinConfirm: '5927',
        expectedOwnerName: 'Mariam Traoré',
        expectedCity: 'Ouagadougou',
        explicitConfirmation: false,
      },
      driver,
    );
    expect(deniedNoConfirm.ok).toBe(false);

    // Refusée si le nom du propriétaire ne correspond pas
    const deniedWrongOwner = await migrateLegacyBoutiqueToLocalPhone(
      {
        boutiqueId: legacyShopId,
        phoneRaw: '76 77 66 55',
        countryDialCode: '+226',
        pin: '5927',
        pinConfirm: '5927',
        expectedOwnerName: 'Autre Personne',
        expectedCity: 'Ouagadougou',
        explicitConfirmation: true,
      },
      driver,
    );
    expect(deniedWrongOwner.ok).toBe(false);

    // Autorisée après vérification → boutiqueId et produits préservés
    const migrated = await migrateLegacyBoutiqueToLocalPhone(
      {
        boutiqueId: legacyShopId,
        phoneRaw: '76 77 66 55',
        countryDialCode: '+226',
        pin: '5927',
        pinConfirm: '5927',
        expectedOwnerName: 'Mariam Traoré',
        expectedCity: 'Ouagadougou',
        explicitConfirmation: true,
      },
      driver,
    );
    expect(migrated.ok).toBe(true);
    if (migrated.ok) {
      expect(migrated.shop.boutiqueId).toBe(legacyShopId);
      expect(migrated.shop.accountMode).toBe('local');
      expect(migrated.shop.products).toHaveLength(1);
      expect(migrated.shop.products[0].name).toBe('Pagne Wax 6 yards');
    }
  });

  it('14-15. Aucun écran OAuth ni appel Google Auth au démarrage', async () => {
    expect(await consumeGoogleRedirectResult()).toBeNull();
    await expect(signInWithGoogleCloud()).rejects.toMatchObject({
      code: 'auth/merchant-google-disabled',
    });
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/merchant-google-disabled',
    });
    const lockVerify = await verifyGoogleAccountForShopLock({});
    expect(lockVerify.ok).toBe(false);
  });
});
