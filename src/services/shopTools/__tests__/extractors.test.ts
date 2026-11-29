import { describe, expect, it } from 'vitest';
import {
  INITIAL_BOUTIQUE,
  INITIAL_CLIENTS,
  INITIAL_ORDERS,
  INITIAL_PRODUCTS,
  INITIAL_SALES,
} from '../../../data/boutikaSeed';
import {
  assertSameBoutique,
  levenshtein,
  normalizeText,
  parseAmountFCFA,
  parsePeriod,
  readBoutiqueRows,
  resolveClient,
  resolveProduct,
} from '../extractors';

describe('shopTools extractors', () => {
  it('normalizes accents, punctuation and whitespace deterministically', () => {
    expect(normalizeText("  Qu'a-t-elle acheté à Élégance Mode ? ")).toBe(
      'qu a t elle achete a elegance mode',
    );
  });

  it('computes Levenshtein distance accurately', () => {
    expect(levenshtein('pagne', 'pagnes')).toBe(1);
    expect(levenshtein('mariam', 'maryam')).toBe(1);
    expect(levenshtein('boubou', 'boubou')).toBe(0);
  });

  it('parses integer F CFA amounts strictly', () => {
    expect(parseAmountFCFA('Ajoute 3 000 F CFA pour transport')).toBe(3000);
    expect(parseAmountFCFA('prix 15000 fcfa')).toBe(15000);
    expect(parseAmountFCFA('aucun montant ici')).toBeNull();
  });

  it('parses periods manually with Date.UTC without YYYY-MM-DD local drift', () => {
    expect(parsePeriod("ventes d'aujourd'hui", '2026-11-26')).toEqual({
      kind: 'range',
      start: '2026-11-26',
      end: '2026-11-26',
      label: "aujourd'hui (2026-11-26)",
    });

    expect(parsePeriod('ventes de hier', '2026-03-01')).toEqual({
      kind: 'range',
      start: '2026-02-28',
      end: '2026-02-28',
      label: 'hier (2026-02-28)',
    });

    expect(parsePeriod('dépenses du mois dernier', '2026-01-15')).toEqual({
      kind: 'range',
      start: '2025-12-01',
      end: '2025-12-31',
      label: 'décembre 2025',
    });

    expect(parsePeriod('ventes de novembre 2026', '2026-11-26')).toEqual({
      kind: 'range',
      start: '2026-11-01',
      end: '2026-11-30',
      label: 'novembre 2026',
    });
  });

  it('resolves exact, fuzzy and ambiguous products properly', () => {
    const exact = resolveProduct('quel est le prix de Pagne Wax Prestige ?', INITIAL_PRODUCTS);
    expect(exact.status).toBe('matched');
    if (exact.status === 'matched') {
      expect(exact.product.id).toBe('PRD-001');
    }

    const ambiguous = resolveProduct('quel est le prix du sac ?', INITIAL_PRODUCTS);
    expect(ambiguous.status).toBe('ambiguous');
    if (ambiguous.status === 'ambiguous') {
      expect(ambiguous.candidates.length).toBe(2);
    }

    const absent = resolveProduct('quel est le prix du téléphone iPhone ?', INITIAL_PRODUCTS);
    expect(absent.status).toBe('none');
  });

  it('resolves known and unknown client names cleanly', () => {
    const mariam = resolveClient(
      'est-ce que Mariam a acheté quelque chose ?',
      INITIAL_CLIENTS,
      INITIAL_SALES,
      INITIAL_ORDERS,
    );
    expect(mariam.status).toBe('matched');
    if (mariam.status === 'matched') {
      expect(mariam.displayName).toBe('Mariam Kaboré');
    }

    const ami = resolveClient(
      "dit moi est ce que le client Ami a fait ses achats ?",
      INITIAL_CLIENTS,
      INITIAL_SALES,
      INITIAL_ORDERS,
    );
    expect(ami.status).toBe('none');
    if (ami.status === 'none') {
      expect(ami.extractedName).toBe('Ami');
    }
  });

  it('enforces assertSameBoutique and filters foreign rows in readBoutiqueRows', () => {
    const foreignProduct = {
      ...INITIAL_PRODUCTS[0],
      id: 'PRD-FOREIGN',
      boutiqueId: 'BTQ-AUTRE-9999',
      name: 'Article Secret Concurrent',
    };

    expect(() =>
      assertSameBoutique(INITIAL_BOUTIQUE.id, foreignProduct, 'product'),
    ).toThrow(/Violation d'isolation boutique/);

    const scoped = readBoutiqueRows(
      INITIAL_BOUTIQUE.id,
      [...INITIAL_PRODUCTS, foreignProduct],
      'product',
    );
    expect(scoped).toHaveLength(INITIAL_PRODUCTS.length);
    expect(scoped.some((p) => p.id === 'PRD-FOREIGN')).toBe(false);
  });
});
