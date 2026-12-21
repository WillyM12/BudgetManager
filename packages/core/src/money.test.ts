import { formatEuro, roundCents } from './money';

// Intl utilise des espaces insécables : on les normalise pour la lisibilité des tests.
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('roundCents', () => {
  it.each([
    [1911.445, 1911.45],
    [1163.145, 1163.15],
    [870.2755, 870.28],
    [-34.935, -34.94],
    [0, 0],
    [12.5, 12.5],
  ])('arrondit %d à %d', (input, expected) => {
    expect(roundCents(input)).toBe(expected);
  });
});

describe('formatEuro', () => {
  it('affiche les centimes au format français', () => {
    expect(plain(formatEuro(1911.445))).toBe('1 911,45 €');
  });

  it('arrondit à l’euro sur demande', () => {
    expect(plain(formatEuro(763.575, { rounded: true }))).toBe('764 €');
  });

  it('gère les montants négatifs', () => {
    expect(plain(formatEuro(-43))).toBe('-43,00 €');
  });
});
