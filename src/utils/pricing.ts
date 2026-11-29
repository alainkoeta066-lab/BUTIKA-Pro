import type { BoutikaProduct } from '../types/boutika';

export type PriceTierMode = 'auto' | 'detail' | 'gros';

export interface ResolvedUnitPrice {
  unitPrice: number;
  priceTier: 'detail' | 'gros';
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function hasWholesalePrice(product: Pick<BoutikaProduct, 'wholesalePrice'>): boolean {
  return (
    typeof product.wholesalePrice === 'number' &&
    Number.isFinite(product.wholesalePrice) &&
    product.wholesalePrice > 0
  );
}

export function resolveUnitPrice(
  product: Pick<BoutikaProduct, 'sellingPrice' | 'wholesalePrice' | 'wholesaleMinQty'>,
  quantity: number,
  mode: PriceTierMode,
): ResolvedUnitPrice {
  const retail = Math.max(0, Math.round(Number(product.sellingPrice) || 0));
  const hasWholesale = hasWholesalePrice(product);
  const wholesale = hasWholesale ? Math.max(0, Math.round(Number(product.wholesalePrice) || 0)) : retail;
  const minQty =
    typeof product.wholesaleMinQty === 'number' &&
    Number.isFinite(product.wholesaleMinQty) &&
    product.wholesaleMinQty > 0
      ? Math.floor(product.wholesaleMinQty)
      : 0;

  if (mode === 'detail' || !hasWholesale) {
    return { unitPrice: retail, priceTier: 'detail' };
  }

  if (mode === 'gros') {
    return { unitPrice: wholesale, priceTier: 'gros' };
  }

  // Mode 'auto' : applique le prix de gros dès que la quantité atteint le seuil configuré (> 0)
  if (minQty > 0 && quantity >= minQty) {
    return { unitPrice: wholesale, priceTier: 'gros' };
  }

  return { unitPrice: retail, priceTier: 'detail' };
}

export function calculateLineTotal(unitPrice: number, quantity: number): number {
  if (!Number.isFinite(unitPrice) || !Number.isFinite(quantity)) return 0;
  const safePrice = Math.max(0, Math.round(unitPrice));
  const safeQty = Math.max(0, Math.floor(quantity));
  return safePrice * safeQty;
}

export function filterProductsForSale(
  products: BoutikaProduct[],
  query: string,
  categoryFilter: string,
): BoutikaProduct[] {
  const q = normalizeSearchText(query);
  const catFilter = categoryFilter.trim();

  return products
    .filter((p) => {
      const matchesCat = catFilter === 'Tous' || p.category.trim() === catFilter;
      if (!matchesCat) return false;
      if (!q) return true;

      const name = normalizeSearchText(p.name);
      const category = normalizeSearchText(p.category);
      const id = normalizeSearchText(p.id);
      const detailPrice = String(Math.round(p.sellingPrice));
      const wholesalePrice = hasWholesalePrice(p) ? String(Math.round(p.wholesalePrice ?? 0)) : '';

      return (
        name.includes(q) ||
        category.includes(q) ||
        id.includes(q) ||
        detailPrice.includes(q) ||
        (wholesalePrice.length > 0 && wholesalePrice.includes(q))
      );
    })
    .sort((a, b) => {
      const aStock = a.quantity > 0 ? 1 : 0;
      const bStock = b.quantity > 0 ? 1 : 0;
      if (aStock !== bStock) return bStock - aStock;
      return a.name.localeCompare(b.name, 'fr');
    });
}
