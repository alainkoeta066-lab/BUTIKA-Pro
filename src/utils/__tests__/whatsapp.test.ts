import { describe, expect, it } from 'vitest';
import { BoutikaProduct } from '../../types/boutika';
import { computeBilan } from '../bilan';
import {
  buildWhatsAppLink,
  formatBilanMessage,
  normalizeBfPhone,
  WHATSAPP_MAX_CHARS,
} from '../whatsapp';

describe('whatsapp — normalisation téléphone BF et lien', () => {
  it('normalise tous les formats burkinabè valides vers 226XXXXXXXX', () => {
    expect(normalizeBfPhone('70123456')).toBe('22670123456');
    expect(normalizeBfPhone('+226 70 12 34 56')).toBe('22670123456');
    expect(normalizeBfPhone('0022670123456')).toBe('22670123456');
    expect(normalizeBfPhone('226 70 12 34 56')).toBe('22670123456');
  });

  it('rejette les numéros invalides et renvoie null pour buildWhatsAppLink', () => {
    expect(normalizeBfPhone('1234567')).toBeNull();
    expect(normalizeBfPhone('abc')).toBeNull();
    expect(buildWhatsAppLink('1234567', 'Bilan')).toBeNull();
    expect(buildWhatsAppLink('abc', 'Bilan')).toBeNull();

    const link = buildWhatsAppLink('+226 70 12 34 56', 'Bonjour BOUTIKA');
    expect(link).toBe('https://wa.me/22670123456?text=Bonjour%20BOUTIKA');
  });
});

describe('whatsapp — formatBilanMessage', () => {
  it('respecte WHATSAPP_MAX_CHARS même avec 50 produits en stock bas et affiche la mention Mode local', () => {
    const fiftyProducts: BoutikaProduct[] = Array.from({ length: 50 }, (_, idx) => ({
      id: `P-${idx}`,
      boutiqueId: 'BTQ',
      name: `Article très long numéro ${idx + 1} de Ouahigouya`,
      description: '',
      imageUrl: '',
      category: 'Divers',
      costPrice: 1000,
      sellingPrice: 1500,
      quantity: idx % 2 === 0 ? 0 : 1,
      alertThreshold: 3,
      createdAt: '2026-11-01',
    }));

    const dayReport = computeBilan(
      { kind: 'day', date: '2026-11-27' },
      { sales: [], expenses: [], products: fiftyProducts },
    );

    const msg = formatBilanMessage([dayReport], {
      boutiqueName: 'Boutique Wend-Panga',
      isLocalMode: true,
    });

    expect(msg.length).toBeLessThanOrEqual(WHATSAPP_MAX_CHARS);
    expect(msg).toContain('Mode local');
    expect(msg).toContain('Ventes : 0 F CFA');
  });
});
