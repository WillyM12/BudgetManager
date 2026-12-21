import { formatEuro, roundCents } from './money';

// Intl utilise des espaces insécables : on les normalise pour la lisibilité des tests.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('roundCents', () => {
  it.each([
    [1980.455, 1980.46],
    [820.075, 820.08],
    [0, 0],
    [12.5, 12.5],
    // Demi-centimes mal représentés en flottant (x × 100 donne …,4999…)
    [1.005, 1.01],
    [0.285, 0.29],
    [10.075, 10.08],
    [-33.605, -33.61],
    // Résultat d'un calcul : 970,075 attendu, 970,07499999… obtenu
    [(5040.15 - 3100) / 2, 970.08],
  ])('arrondit %d à %d', (input, expected) => {
    expect(roundCents(input)).toBe(expected);
  });
});

describe('formatEuro', () => {
  it('affiche les centimes au format français', () => {
    expect(plain(formatEuro(1980.455))).toBe('1 980,46 €');
  });

  it('arrondit à l’euro sur demande', () => {
    expect(plain(formatEuro(820.5, { rounded: true }))).toBe('821 €');
  });

  it('gère les montants négatifs', () => {
    expect(plain(formatEuro(-40))).toBe('-40,00 €');
  });
});
