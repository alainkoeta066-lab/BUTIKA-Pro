import { describe, expect, it } from 'vitest';
import {
  decryptProofPdfBytes,
  generateOwnerKeyPair,
} from '../../../scripts/owner-license-cli.mjs';
import {
  createEncryptedPaymentProofRequest,
  ensureInstallationIdentity,
  loadInstallationState,
} from '../../services/installationLicense';
import { createMemoryLocalDbDriver } from '../../services/localShopDatabase';
import {
  NEW_YEAR_PROMO_END_ISO,
  NEW_YEAR_PROMO_MAX_SLOTS,
  NEW_YEAR_PROMO_START_ISO,
  getEffectiveLifetimePriceFCFA,
  getNewYearPromoSnapshot,
  isNewYearPromoActive,
} from '../newYearPromo';
import { LIFETIME_PRICE_FCFA, OFFICIAL_ORANGE_MONEY_CODE } from '../lifetimeLicensePublicKey';

describe('Offre Spéciale Nouvel An 2027 (−50 %, 1 semaine, 10 premiers)', () => {
  it('reste inactive avant le 1er janvier 2027 et conserve le tarif officiel de 3 000 F CFA', () => {
    const beforeMs = Date.parse('2026-12-31T23:59:59.999Z');
    const snap = getNewYearPromoSnapshot(beforeMs);

    expect(isNewYearPromoActive(beforeMs)).toBe(false);
    expect(snap.active).toBe(false);
    expect(snap.effectivePriceFCFA).toBe(LIFETIME_PRICE_FCFA);
    expect(snap.orangeMoneyUssdCode).toBe(OFFICIAL_ORANGE_MONEY_CODE);
    expect(getEffectiveLifetimePriceFCFA(beforeMs)).toBe(3000);
  });

  it('applique -50 % (1 500 F CFA) du 1er au 7 janvier 2027 inclus pour les 10 premiers', () => {
    const startMs = Date.parse(NEW_YEAR_PROMO_START_ISO);
    const midMs = Date.parse('2027-01-03T12:00:00.000Z');
    const lastMs = Date.parse(NEW_YEAR_PROMO_END_ISO) - 1;

    for (const ts of [startMs, midMs, lastMs]) {
      const snap = getNewYearPromoSnapshot(ts);
      expect(isNewYearPromoActive(ts)).toBe(true);
      expect(snap.active).toBe(true);
      expect(snap.discountPercent).toBe(50);
      expect(snap.maxSlots).toBe(NEW_YEAR_PROMO_MAX_SLOTS);
      expect(snap.maxSlots).toBe(10);
      expect(snap.originalPriceFCFA).toBe(3000);
      expect(snap.promoPriceFCFA).toBe(1500);
      expect(snap.effectivePriceFCFA).toBe(1500);
      expect(snap.orangeMoneyUssdCode).toBe('*144*10*45023040*1500#');
      expect(snap.remainingMs).toBeGreaterThan(0);
      expect(snap.remainingLabel).not.toBe('Expirée');
      expect(getEffectiveLifetimePriceFCFA(ts)).toBe(1500);
    }
  });

  it('revient automatiquement au tarif officiel de 3 000 F CFA dès le 8 janvier 2027', () => {
    const endMs = Date.parse(NEW_YEAR_PROMO_END_ISO);
    const afterMs = Date.parse('2027-01-10T09:00:00.000Z');

    for (const ts of [endMs, afterMs]) {
      const snap = getNewYearPromoSnapshot(ts);
      expect(isNewYearPromoActive(ts)).toBe(false);
      expect(snap.active).toBe(false);
      expect(snap.effectivePriceFCFA).toBe(3000);
      expect(snap.orangeMoneyUssdCode).toBe('*144*10*45023040*3000#');
      expect(snap.remainingLabel).toBe('Expirée');
      expect(getEffectiveLifetimePriceFCFA(ts)).toBe(3000);
    }
  });

  it('enregistre 1 500 F CFA et la mention des 10 premiers dans le flux de paiement pendant la promo', async () => {
    const ownerKeys = generateOwnerKeyPair();
    const driver = createMemoryLocalDbDriver();
    const nowMs = Date.parse('2027-01-01T10:00:00.000Z');

    await ensureInstallationIdentity(driver);

    const created = await createEncryptedPaymentProofRequest(
      {
        boutiqueId: 'BTK-PROMO-001',
        boutiqueName: 'Boutique Espoir',
        boutiqueCity: 'Bobo-Dioulasso',
        boutiqueLocation: 'Secteur 5',
        merchantName: 'Aminata Ouedraogo',
        merchantPhone: '+226 70 22 33 44',
        paymentMethod: 'ORANGE_MONEY',
        reference: 'OM-NY-2027-001',
        nowMs,
        ownerPublicKeyJwk: ownerKeys.publicKeyJwk,
        ownerWhatsAppNumber: '+226 45 02 30 40',
      },
      driver,
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.proof.whatsAppMessage.replace(/\s+/g, ' ')).toContain('1 500');
    expect(created.proof.whatsAppMessage.toLowerCase()).toContain('10 premiers');
    expect(created.proof.whatsAppMessage.toLowerCase()).not.toContain('pdf');
    expect(created.proof.whatsAppMessage.toLowerCase()).not.toContain('chiffr');
    expect(created.proof.whatsAppMessage.toLowerCase()).not.toContain('code secret');

    const persisted = await loadInstallationState(driver);
    expect(persisted.pendingPaymentDeclaration?.amountFCFA).toBe(1500);
    expect(persisted.pendingPaymentDeclaration?.orangeMoneyCode).toBe('*144*10*45023040*1500#');

    const decrypted = decryptProofPdfBytes({
      pdfBytes: created.proof.wrapperPdfBytes,
      privateKeyJwk: ownerKeys.privateKeyJwk,
    });
    expect(decrypted.metadata.amountFCFA).toBe(1500);
  });
});
