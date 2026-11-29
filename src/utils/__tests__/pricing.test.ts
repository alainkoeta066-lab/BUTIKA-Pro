import { describe, expect, it } from 'vitest';
import type { BoutikaProduct } from '../../types/boutika';
import {
  calculateLineTotal,
  filterProductsForSale,
  resolveUnitPrice,
} from '../pricing';

const SAMPLE_PRODUCTS: BoutikaProduct[] = [
  {
    id: 'PRD-01',
    boutiqueId: 'BTQ-1',
    name: 'Riz Parfumé 25kg',
    description: 'Sac de riz blanc importé',
    imageUrl: '',
    category: 'Alimentation',
    costPrice: 11000,
    sellingPrice: 13500,
    wholesalePrice: 12000,
    wholesaleMinQty: 5,
    quantity: 40,
    alertThreshold: 5,
    createdAt: '2026-11-20',
  },
  {
    id: 'PRD-02',
    boutiqueId: 'BTQ-1',
    name: 'Huile Bidon 5L',
    description: 'Huile végétale raffinée',
    imageUrl: '',
    category: 'Alimentation',
    costPrice: 4800,
    sellingPrice: 5500,
    wholesalePrice: 5000,
    quantity: 0,
    alertThreshold: 4,
    createdAt: '2026-11-21',
  },
  {
    id: 'PRD-03',
    boutiqueId: 'BTQ-1',
    name: 'Savon Citron',
    description: 'Carton ou unité',
    imageUrl: '',
    category: 'Hygiène',
    costPrice: 250,
    sellingPrice: 350,
    quantity: 120,
    alertThreshold: 15,
    createdAt: '2026-11-22',
  },
];

describe('pricing (vente en gros / détail & recherche rapide)', () => {
  it('applique le tarif détail ou gros automatiquement selon la quantité minimale', () => {
    const rice = SAMPLE_PRODUCTS[0];
    expect(resolveUnitPrice(rice, 2, 'auto')).toEqual({
      unitPrice: 13500,
      priceTier: 'detail',
    });
    expect(resolveUnitPrice(rice, 5, 'auto')).toEqual({
      unitPrice: 12000,
      priceTier: 'gros',
    });
  });

  it('respecte le choix explicite détail ou gros quand un prix de gros existe', () => {
    const rice = SAMPLE_PRODUCTS[0];
    expect(resolveUnitPrice(rice, 1, 'gros')).toEqual({
      unitPrice: 12000,
      priceTier: 'gros',
    });
    expect(resolveUnitPrice(rice, 10, 'detail')).toEqual({
      unitPrice: 13500,
      priceTier: 'detail',
    });
  });

  it('revient au prix détail si aucun prix de gros n est défini sur le produit', () => {
    const soap = SAMPLE_PRODUCTS[2];
    expect(resolveUnitPrice(soap, 20, 'gros')).toEqual({
      unitPrice: 350,
      priceTier: 'detail',
    });
  });

  it('calcule un sous-total de ligne entier positif sans erreur de virgule flottante', () => {
    expect(calculateLineTotal(12000, 5)).toBe(60000);
    expect(calculateLineTotal(-500, 3)).toBe(0);
    expect(calculateLineTotal(350, 0)).toBe(0);
  });

  it('filtre rapidement par nom sans accent, code ou prix et place les articles en stock devant les ruptures', () => {
    const byName = filterProductsForSale(SAMPLE_PRODUCTS, 'parfume', 'Tous');
    expect(byName.map((p) => p.id)).toEqual(['PRD-01']);

    const byPrice = filterProductsForSale(SAMPLE_PRODUCTS, '5000', 'Tous');
    expect(byPrice.map((p) => p.id)).toEqual(['PRD-02']);

    const allFood = filterProductsForSale(SAMPLE_PRODUCTS, '', 'Alimentation');
    expect(allFood.map((p) => p.id)).toEqual(['PRD-01', 'PRD-02']);
  });
});
