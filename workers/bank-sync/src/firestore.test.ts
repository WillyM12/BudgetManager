import { fromFields, toFields, toValue } from './firestore.ts';

describe('valeurs Firestore', () => {
  it('font l’aller-retour', () => {
    const data = {
      texte: 'a',
      entier: 3,
      decimal: -54.2,
      vrai: true,
      rien: null,
      liste: [1, 'b'],
      objet: { x: 1 },
    };
    expect(fromFields(toFields(data))).toEqual(data);
    expect(fromFields({ quand: { timestampValue: '2026-12-22T10:00:00Z' } })).toEqual({
      quand: '2026-12-22T10:00:00Z',
    });
    expect(fromFields({ vide: { arrayValue: {} }, objet: { mapValue: {} } })).toEqual({
      vide: [],
      objet: {},
    });
    expect(toValue(undefined)).toEqual({ nullValue: null });
    expect(() => toValue(() => 1)).toThrow();
  });
});
