import { describe, expect, it } from 'vitest';
import { parseBilanRequest } from '../bilanRequest';

const TODAY = '2026-11-27';

describe('bilanRequest — parseBilanRequest', () => {
  it('reconnaît toutes les périodes demandées sans ambiguïté', () => {
    expect(parseBilanRequest('fais-moi le bilan de la journée', TODAY)).toEqual({
      kind: 'day',
      date: '2026-11-27',
    });
    expect(parseBilanRequest("bilan d'hier", TODAY)).toEqual({
      kind: 'day',
      date: '2026-11-26',
    });
    expect(parseBilanRequest('bilan du mois', TODAY)).toEqual({
      kind: 'month',
      year: 2026,
      month: 11,
    });
    expect(parseBilanRequest('bilan du mois dernier', TODAY)).toEqual({
      kind: 'month',
      year: 2026,
      month: 10,
    });
    expect(parseBilanRequest('bilan de février', TODAY)).toEqual({
      kind: 'month',
      year: 2026,
      month: 2,
    });
    expect(parseBilanRequest('bilan de décembre', TODAY)).toEqual({
      kind: 'month',
      year: 2025,
      month: 12,
    });
    expect(parseBilanRequest('bilan de mars 2025', TODAY)).toEqual({
      kind: 'month',
      year: 2025,
      month: 3,
    });
    expect(parseBilanRequest('bilan 2025', TODAY)).toEqual({
      kind: 'year',
      year: 2025,
    });
    expect(parseBilanRequest('bilan de cette année', TODAY)).toEqual({
      kind: 'year',
      year: 2026,
    });
  });

  it('retourne null si la période est absente ou hors bilan', () => {
    expect(parseBilanRequest('bilan', TODAY)).toBeNull();
    expect(parseBilanRequest('combien de sacs ?', TODAY)).toBeNull();
  });
});
