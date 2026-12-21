import type { Charge } from '@budget/core';
import {
  categoryFromDoc,
  chargeFromDoc,
  chargeToDoc,
  docIds,
  householdFromDoc,
  householdSettingsFromDoc,
  incomeFromDoc,
  memberSettingsFromDoc,
  readAll,
} from './converters';

const charge: Charge = {
  id: 'mutuelle',
  label: 'Mutuelle famille',
  categoryId: 'sante',
  periodicity: 'monthly',
  owner: 'common',
  payer: { memberId: 'uid-membre-b' },
  versions: [
    { from: '2026-01', to: '2026-11', amount: 38 },
    { from: '2026-12', amount: 40 },
  ],
  bankPattern: 'PRLV MUTUELLE',
};

describe('charges', () => {
  it('font l’aller-retour sans perte', () => {
    const doc = chargeToDoc(charge);
    expect(doc).toMatchObject({ owner: 'common', payer: 'uid-membre-b' });
    expect(chargeFromDoc('mutuelle', doc)).toEqual(charge);
  });

  it('ignorent le payeur d’une charge perso et un motif vide', () => {
    const perso: Charge = {
      ...charge,
      owner: { memberId: 'uid-membre-a' },
      payer: { memberId: 'uid-membre-a' },
      bankPattern: '',
    };
    const doc = chargeToDoc(perso);
    expect(doc).toMatchObject({ owner: 'uid-membre-a', payer: 'joint' });
    const back = chargeFromDoc('x', doc);
    expect(back.payer).toBe('joint');
    expect(back).not.toHaveProperty('bankPattern');
    expect(
      chargeToDoc({ ...charge, bankPattern: undefined } as unknown as Charge).bankPattern,
    ).toBeNull();
  });

  it('refusent un document invalide', () => {
    const doc = chargeToDoc(charge);
    expect(() => chargeFromDoc('x', { ...doc, periodicity: 'weekly' })).toThrow('Périodicité');
    expect(() => chargeFromDoc('x', { ...doc, label: 3 })).toThrow('label');
    expect(() =>
      chargeFromDoc('x', { ...doc, versions: [{ from: '2026-13', amount: 1 }] }),
    ).toThrow('Mois invalide');
    expect(() =>
      chargeFromDoc('x', { ...doc, versions: [{ from: '2026-01', amount: 'a' }] }),
    ).toThrow('amount');
    expect(chargeFromDoc('x', { ...doc, versions: 'aucune' }).versions).toEqual([]);
  });
});

describe('autres documents', () => {
  it('foyer : membres et profils', () => {
    expect(
      householdFromDoc('f', {
        members: ['a', 'b', 3],
        profiles: { a: { firstName: 'Camille' } },
      }),
    ).toEqual({
      id: 'f',
      members: ['a', 'b'],
      profiles: { a: { firstName: 'Camille' }, b: { firstName: '' } },
    });
    expect(householdFromDoc('f', {})).toEqual({ id: 'f', members: [], profiles: {} });
  });

  it('paramètres, revenus et catégories', () => {
    expect(
      householdSettingsFromDoc({
        from: '2026-01',
        householdTaxRate: 0.048,
        loanPayment: 1400,
        commonSavings: 200,
      }),
    ).toEqual({ from: '2026-01', householdTaxRate: 0.048, loanPayment: 1400, commonSavings: 200 });

    const settings = memberSettingsFromDoc({
      from: '2026-01',
      memberId: 'a',
      individualTaxRate: 0.06,
      mealVoucherValue: 10,
      mealVoucherEmployerShare: 0.6,
    });
    expect(docIds.memberSettings(settings)).toBe('a_2026-01');

    const income = incomeFromDoc({
      memberId: 'a',
      month: '2026-11',
      salary: 3000,
      taxableIncome: 2800,
      mealVoucherCount: 18,
      mealVoucherCardBalance: 42,
    });
    expect(income.mealVoucherCardBalance).toBe(42);
    expect(docIds.income(income)).toBe('2026-11_a');
    expect(incomeFromDoc({ ...income, mealVoucherCardBalance: null })).not.toHaveProperty(
      'mealVoucherCardBalance',
    );

    expect(categoryFromDoc('c', { name: 'Logement', order: 0 })).toEqual({
      id: 'c',
      name: 'Logement',
      order: 0,
      archived: false,
    });
    expect(() =>
      householdSettingsFromDoc({ from: '2026-01', householdTaxRate: Number.NaN }),
    ).toThrow();
  });
});

describe('readAll', () => {
  it('ignore les documents invalides en les signalant', () => {
    const onInvalid = vi.fn();
    const result = readAll(
      [
        { id: 'ok', data: { name: 'Logement', order: 0 } },
        { id: 'ko', data: { order: 1 } },
      ],
      categoryFromDoc,
      onInvalid,
    );
    expect(result.map((c) => c.id)).toEqual(['ok']);
    expect(onInvalid).toHaveBeenCalledWith('ko', expect.any(Error));
  });
});
