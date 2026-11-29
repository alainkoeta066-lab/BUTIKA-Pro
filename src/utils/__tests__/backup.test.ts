import { describe, expect, it } from 'vitest';
import { INITIAL_BOUTIQUE, INITIAL_PRODUCTS, INITIAL_SALES } from '../../data/boutikaSeed';
import {
  buildBackupFilename,
  createBlankShopState,
  parseShopBackup,
  serializeShopBackup,
  type ShopBackupData,
} from '../backup';

describe('backup — boutique vierge et export/import JSON', () => {
  it('crée une boutique vierge sans aucun produit ni vente ni dépense fictive', () => {
    const blank = createBlankShopState({
      name: 'Alimentation Wendpanga',
      ownerName: 'Issa Sawadogo',
      phone: '+226 70 11 22 33',
      city: 'Ouahigouya',
      today: '2026-11-28',
    });

    expect(blank.boutique.name).toBe('Alimentation Wendpanga');
    expect(blank.boutique.ownerName).toBe('Issa Sawadogo');
    expect(blank.boutique.phone).toBe('+226 70 11 22 33');
    expect(blank.boutique.city).toBe('Ouahigouya');
    expect(blank.boutique.subdomainSlug).toBe('alimentation-wendpanga');
    expect(blank.products).toEqual([]);
    expect(blank.movements).toEqual([]);
    expect(blank.sales).toEqual([]);
    expect(blank.orders).toEqual([]);
    expect(blank.clients).toEqual([]);
    expect(blank.expenses).toEqual([]);
    expect(blank.memories).toEqual([]);
    expect(blank.unsupportedQuestions).toEqual([]);
    expect(blank.ownerProfile.fullName).toBe('Issa Sawadogo');
    expect(blank.digestSettings.recipientPhone).toBe('+226 70 11 22 33');
    expect(blank.subscription.status).toBe('Actif');
  });

  it('applique des valeurs par défaut propres si les champs sont vides', () => {
    const blank = createBlankShopState({
      name: '   ',
      ownerName: '',
      phone: '',
      city: '',
      today: '2026-11-28',
    });

    expect(blank.boutique.name).toBe('Ma Boutique Test');
    expect(blank.boutique.ownerName).toBe('Commerçant');
    expect(blank.boutique.city).toBe('Ouahigouya');
  });

  it('sérialise et relit fidèlement une sauvegarde JSON complète', () => {
    const input: ShopBackupData = {
      boutique: INITIAL_BOUTIQUE,
      products: INITIAL_PRODUCTS.slice(0, 2),
      movements: [],
      sales: INITIAL_SALES.slice(0, 1),
      orders: [],
      clients: [],
      expenses: [],
      memories: [],
      unsupportedQuestions: [],
    };

    const json = serializeShopBackup(input, '2026-11-28');
    const parsed = parseShopBackup(json);

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.backup.version).toBe(1);
      expect(parsed.backup.exportedAt).toBe('2026-11-28');
      expect(parsed.backup.data.boutique.name).toBe(INITIAL_BOUTIQUE.name);
      expect(parsed.backup.data.products).toHaveLength(2);
      expect(parsed.backup.data.sales).toHaveLength(1);
    }
  });

  it('rejette proprement un JSON corrompu ou une structure invalide sans lever d’exception', () => {
    const badJson = parseShopBackup('{pas du json');
    expect(badJson.ok).toBe(false);

    const badVersion = parseShopBackup(
      JSON.stringify({ version: 99, exportedAt: '2026-11-28', data: {} }),
    );
    expect(badVersion.ok).toBe(false);

    const missingProducts = parseShopBackup(
      JSON.stringify({
        version: 1,
        exportedAt: '2026-11-28',
        data: { boutique: INITIAL_BOUTIQUE },
      }),
    );
    expect(missingProducts.ok).toBe(false);
  });

  it('génère un nom de fichier sûr et horodaté', () => {
    expect(buildBackupFilename('Boutique Wend-Panga !', '2026-11-28')).toBe(
      'boutika-sauvegarde-boutique-wend-panga-2026-11-28.json',
    );
  });
});
