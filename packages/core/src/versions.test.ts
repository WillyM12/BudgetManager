import type { Charge, Dated } from './model.ts';
import {
  changeChargeAmount,
  chargeAmountAt,
  chargeSpan,
  chargeVersionAt,
  endCharge,
  splitCharge,
  valueAt,
  withBankPattern,
} from './versions.ts';

const charge = (overrides: Partial<Charge> = {}): Charge => ({
  id: 'internet',
  label: 'Box internet',
  categoryId: 'logement',
  periodicity: 'monthly',
  owner: 'common',
  payer: 'joint',
  versions: [{ from: '2026-01', amount: 30 }],
  ...overrides,
});

describe('valueAt', () => {
  const versions: Dated<{ rate: number }>[] = [
    { from: '2026-06', rate: 0.05 },
    { from: '2026-01', rate: 0.04 },
    { from: '2027-01', rate: 0.06 },
  ];

  it.each([
    ['2025-12', undefined],
    ['2026-01', 0.04],
    ['2026-05', 0.04],
    ['2026-06', 0.05],
    ['2026-12', 0.05],
    ['2027-03', 0.06],
  ])('en %s, retient la version la plus récente commencée', (month, rate) => {
    expect(valueAt(versions, month as '2026-01')?.rate).toBe(rate);
  });

  it('retient la dernière déclarée si deux versions commencent le même mois', () => {
    const same: Dated<{ rate: number }>[] = [
      { from: '2026-01', rate: 0.04 },
      { from: '2026-01', rate: 0.045 },
    ];
    expect(valueAt(same, '2026-02')?.rate).toBe(0.045);
  });
});

describe('montant d’une charge dans un mois', () => {
  it('mensuelle : montant entier tant qu’elle est active, bornes incluses', () => {
    const c = charge({ versions: [{ from: '2026-03', to: '2026-08', amount: 30 }] });
    expect(chargeAmountAt(c, '2026-02')).toBe(0);
    expect(chargeAmountAt(c, '2026-03')).toBe(30);
    expect(chargeAmountAt(c, '2026-08')).toBe(30);
    expect(chargeAmountAt(c, '2026-09')).toBe(0);
  });

  it('annuelle : lissée sur 12 mois', () => {
    const c = charge({ periodicity: 'yearly', versions: [{ from: '2026-01', amount: 600 }] });
    expect(chargeAmountAt(c, '2026-07')).toBe(50);
  });

  it('ponctuelle : uniquement le mois prévu', () => {
    const c = charge({ periodicity: 'once', versions: [{ from: '2026-12', amount: 250 }] });
    expect(chargeAmountAt(c, '2026-11')).toBe(0);
    expect(chargeAmountAt(c, '2026-12')).toBe(250);
    expect(chargeAmountAt(c, '2027-01')).toBe(0);
  });

  it('suit la version en vigueur', () => {
    const c = charge({
      versions: [
        { from: '2026-01', to: '2026-05', amount: 30 },
        { from: '2026-06', amount: 35 },
      ],
    });
    expect(chargeVersionAt(c, '2026-05')?.amount).toBe(30);
    expect(chargeAmountAt(c, '2026-06')).toBe(35);
  });
});

describe('chargeSpan', () => {
  it('sans version : aucune période', () => {
    expect(chargeSpan(charge({ versions: [] }))).toBeUndefined();
  });

  it('sans fin', () => {
    expect(chargeSpan(charge())).toEqual({ first: '2026-01' });
  });

  it('avec fin sur la dernière version', () => {
    const c = charge({
      versions: [
        { from: '2026-01', to: '2026-05', amount: 30 },
        { from: '2026-06', to: '2027-02', amount: 35 },
      ],
    });
    expect(chargeSpan(c)).toEqual({ first: '2026-01', last: '2027-02' });
  });

  it('ponctuelle : un seul mois', () => {
    const c = charge({ periodicity: 'once', versions: [{ from: '2026-12', amount: 250 }] });
    expect(chargeSpan(c)).toEqual({ first: '2026-12', last: '2026-12' });
  });
});

describe('changeChargeAmount', () => {
  it('ferme la version en cours et ne change pas les mois passés', () => {
    const before = charge();
    const after = changeChargeAmount(before, '2026-12', 35);

    expect(after.versions).toEqual([
      { from: '2026-01', to: '2026-11', amount: 30 },
      { from: '2026-12', amount: 35 },
    ]);
    for (const month of ['2026-01', '2026-06', '2026-11'] as const) {
      expect(chargeAmountAt(after, month)).toBe(chargeAmountAt(before, month));
    }
    expect(chargeAmountAt(after, '2027-04')).toBe(35);
  });

  it('conserve la fin prévue de la charge', () => {
    const c = charge({ versions: [{ from: '2026-01', to: '2027-06', amount: 30 }] });
    expect(changeChargeAmount(c, '2026-12', 35).versions).toEqual([
      { from: '2026-01', to: '2026-11', amount: 30 },
      { from: '2026-12', to: '2027-06', amount: 35 },
    ]);
  });

  it('remplace les versions qui commencent à partir du mois', () => {
    const c = charge({
      versions: [
        { from: '2026-01', to: '2026-11', amount: 30 },
        { from: '2026-12', to: '2027-02', amount: 35 },
        { from: '2027-03', amount: 40 },
      ],
    });
    expect(changeChargeAmount(c, '2026-12', 33).versions).toEqual([
      { from: '2026-01', to: '2026-11', amount: 30 },
      { from: '2026-12', amount: 33 },
    ]);
  });

  it('garde intactes les versions déjà terminées', () => {
    const c = charge({
      versions: [
        { from: '2025-01', to: '2025-06', amount: 20 },
        { from: '2026-01', amount: 30 },
      ],
    });
    expect(changeChargeAmount(c, '2026-12', 35).versions[0]).toEqual({
      from: '2025-01',
      to: '2025-06',
      amount: 20,
    });
  });

  it('reprend une charge terminée, sans fin', () => {
    const c = charge({ versions: [{ from: '2026-01', to: '2026-03', amount: 30 }] });
    expect(changeChargeAmount(c, '2026-12', 35).versions).toEqual([
      { from: '2026-01', to: '2026-03', amount: 30 },
      { from: '2026-12', amount: 35 },
    ]);
  });

  it('ponctuelle : déplace le montant unique', () => {
    const c = charge({ periodicity: 'once', versions: [{ from: '2026-12', amount: 250 }] });
    expect(changeChargeAmount(c, '2027-01', 300).versions).toEqual([
      { from: '2027-01', amount: 300 },
    ]);
  });
});

describe('endCharge', () => {
  it('fixe le dernier mois et supprime les versions ultérieures', () => {
    const c = charge({
      versions: [
        { from: '2025-01', to: '2025-06', amount: 20 },
        { from: '2026-01', to: '2026-11', amount: 30 },
        { from: '2026-12', amount: 35 },
        { from: '2027-06', amount: 40 },
      ],
    });
    expect(endCharge(c, '2027-02').versions).toEqual([
      { from: '2025-01', to: '2025-06', amount: 20 },
      { from: '2026-01', to: '2026-11', amount: 30 },
      { from: '2026-12', to: '2027-02', amount: 35 },
    ]);
  });
});

describe('splitCharge', () => {
  const evolving = charge({
    versions: [
      { from: '2026-01', to: '2026-05', amount: 30 },
      { from: '2026-06', amount: 35 },
      // Version future : passe telle quelle dans la nouvelle charge.
    ],
  });

  it('garde les mois passés dans la charge d’origine et reprend les suivants', () => {
    const { before, after } = splitCharge(evolving, '2026-03', 'nouvelle');
    expect(before?.id).toBe('internet');
    expect(before?.versions).toEqual([{ from: '2026-01', to: '2026-02', amount: 30 }]);
    expect(after.id).toBe('nouvelle');
    expect(after.versions).toEqual([
      { from: '2026-03', to: '2026-05', amount: 30 },
      { from: '2026-06', amount: 35 },
    ]);
    // Aucun mois perdu ni compté deux fois.
    for (const month of ['2026-02', '2026-03', '2026-06', '2027-01'] as const) {
      const total = (before ? chargeAmountAt(before, month) : 0) + chargeAmountAt(after, month);
      expect(total).toBe(chargeAmountAt(evolving, month));
    }
  });

  it('conserve la fin prévue', () => {
    const ending = charge({ versions: [{ from: '2026-01', to: '2026-12', amount: 30 }] });
    expect(splitCharge(ending, '2026-06', 'n').after.versions).toEqual([
      { from: '2026-06', to: '2026-12', amount: 30 },
    ]);
    expect(() => splitCharge(ending, '2027-01', 'n')).toThrow('terminée');
  });

  it('ne coupe pas une charge qui commence ce mois-là ou plus tard', () => {
    expect(splitCharge(evolving, '2026-01', 'n')).toEqual({ after: evolving });
    expect(splitCharge(evolving, '2025-06', 'n')).toEqual({ after: evolving });
  });
});

describe('withBankPattern', () => {
  it('fixe le motif sans espaces superflus', () => {
    expect(withBankPattern(charge(), '  PRLV BOX ').bankPattern).toBe('PRLV BOX');
  });

  it('retire le motif quand il est vide', () => {
    expect(withBankPattern(charge({ bankPattern: 'PRLV BOX' }), ' ')).not.toHaveProperty(
      'bankPattern',
    );
  });
});
