import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
const cloudServiceText = readFileSync(
  resolve(process.cwd(), 'src/services/boutikaCloud.ts'),
  'utf8',
);
const adminViewText = readFileSync(
  resolve(process.cwd(), 'src/components/boutika/AdminConsoleView.tsx'),
  'utf8',
);

describe('Visibilité des boutiques dans la console administrateur', () => {
  it('autorise le compte propriétaire vérifié même si un ancien claim merchant/employee est présent', () => {
    const block = rulesText.match(/function isSuperAdmin\(\)\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';

    expect(block).toContain('isVerifiedSignedIn()');
    expect(block).toContain("request.auth.token.email == 'alainkoeta066@gmail.com'");
    expect(block).toContain('!hasExplicitNonOwnerClaim()');

    // L'adresse propriétaire doit être évaluée avant le filtre des rôles non-propriétaires.
    expect(block.indexOf("request.auth.token.email == 'alainkoeta066@gmail.com'")).toBeLessThan(
      block.indexOf('!hasExplicitNonOwnerClaim()'),
    );
  });

  it('conserve une règle de lecture globale des boutiques réservée au super-administrateur', () => {
    const boutiqueRules = rulesText.match(/match \/boutiques\/\{boutiqueId\}\s*\{([\s\S]*?)\n\s*match \/products/)?.[1] ?? '';
    expect(boutiqueRules).toContain('allow list: if isSuperAdmin()');
  });

  it('charge la collection boutiques sans orderBy afin de ne pas exclure les anciens documents sans updatedAt', () => {
    expect(cloudServiceText).toMatch(/onSnapshot\(\s*collection\(db, 'boutiques'\)/);
    expect(cloudServiceText).toContain('Do not use Firestore orderBy here');
  });

  
  it('explique pourquoi les boutiques strictement locales ne sont pas visibles', () => {
    expect(adminViewText).toContain('Aucune boutique Cloud enregistrée dans Firestore.');
    expect(adminViewText).toContain('mode local (téléphone/PIN stocké sur l’appareil)');
    expect(adminViewText).toContain('identité vérifiable');
  });

  it('permet de distinguer les formules standard, promotionnelles et personnalisées', () => {
    const typesText = readFileSync(resolve(process.cwd(), 'src/types/boutika.ts'), 'utf8');
    expect(typesText).toContain("export type SubscriptionPlanKind = 'standard' | 'promotion' | 'custom'");
    expect(typesText).toContain('originalPriceFCFA?: number');
    expect(adminViewText).toContain('Nature de l\'offre');
    expect(adminViewText).toContain("kind: newPlanDraft.kind");
    expect(adminViewText).toContain('originalPriceFCFA: originalPrice');
  });

  it('exige un tarif de référence supérieur au tarif réduit pour une promotion', () => {
    expect(adminViewText).toContain('originalPrice <= Math.round(Number(newPlanDraft.priceFCFA)');
    expect(adminViewText).toContain('tarif de référence doit être supérieur au prix promotionnel');
    expect(adminViewText).toContain('doit avoir un tarif de référence supérieur au tarif réduit');
  });

  it('conserve la catégorie promotionnelle et son tarif de référence lors de la sauvegarde', () => {
    expect(adminViewText).toContain('const kind = p.kind ?? (isBuiltInPlanId(p.id) ? \'standard\' : \'custom\')');
    expect(adminViewText).toContain('originalPriceFCFA: Math.max(0, Math.round(Number(originalPriceFCFA) || 0))');
  });
});
