import {
  formatEuro,
  formatPercent,
  parseAmount,
  parsePercent,
  roundCents,
  toInputValue,
} from './money.ts';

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

describe('parseAmount', () => {
  it.each([
    ['2 500,50', 2500.5],
    ['2500.5', 2500.5],
    ['1\u00a0500 €', 1500],
    ['  42 ', 42],
    ['-12,3', -12.3],
    ['0', 0],
  ])('lit « %s »', (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it.each(['', 'abc', '12,3,4', '1e3', ','])('refuse « %s »', (input) => {
    expect(parseAmount(input)).toBeNull();
  });
});

describe('pourcentages', () => {
  it('lit un taux saisi en pourcentage', () => {
    expect(parsePercent('4,8')).toBe(0.048);
    expect(parsePercent('6 %')).toBe(0.06);
    expect(parsePercent('taux')).toBeNull();
  });

  it('affiche un taux', () => {
    expect(plain(formatPercent(0.048))).toBe('4,8 %');
    expect(plain(formatPercent(0.6617))).toBe('66,17 %');
  });
});

describe('toInputValue', () => {
  it('prépare un montant pour un champ de saisie', () => {
    expect(toInputValue(2500.5)).toBe('2500,5');
    expect(toInputValue(1980)).toBe('1980');
  });
});
