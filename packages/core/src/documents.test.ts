import {
  categoryFromDoc,
  categoryToDoc,
  chargeFromDoc,
  chargeToDoc,
  docIds,
  householdSettingsFromDoc,
  housePaymentFromDoc,
  housePaymentToDoc,
  householdSettingsToDoc,
  incomeFromDoc,
  incomeToDoc,
  memberSettingsFromDoc,
  memberSettingsToDoc,
  readAll,
} from './documents.ts';
import type { Charge } from './model.ts';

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

describe('écriture', () => {
  it('fait l’aller-retour des paramètres, revenus et catégories sans champ superflu', () => {
    const household = {
      from: '2026-01',
      householdTaxRate: 0.048,
      loanPayment: 1400,
      commonSavings: 200,
    } as const;
    const extra = { ...household, inconnu: true } as typeof household;
    expect(householdSettingsToDoc(extra)).toEqual(household);
    expect(householdSettingsFromDoc(householdSettingsToDoc(household))).toEqual(household);
    expect(docIds.householdSettings(household)).toBe('2026-01');
    const individual = { ...household, taxMode: 'individual' } as const;
    expect(householdSettingsFromDoc(householdSettingsToDoc(individual))).toEqual(individual);
    expect(householdSettingsFromDoc({ ...household, taxMode: 'autre' })).toEqual(household);

    const member = {
      from: '2026-01',
      memberId: 'a',
      individualTaxRate: 0.06,
      mealVoucherValue: 0,
      mealVoucherEmployerShare: 0,
    } as const;
    expect(memberSettingsFromDoc(memberSettingsToDoc(member))).toEqual(member);

    const income = {
      memberId: 'a',
      month: '2026-11',
      salary: 3000,
      taxableIncome: 2800,
      mealVoucherCount: 0,
    } as const;
    expect(incomeFromDoc(incomeToDoc(income))).toEqual(income);

    const category = { id: 'c', name: 'Logement', order: 2, archived: true };
    expect(categoryToDoc(category)).toEqual({ name: 'Logement', order: 2, archived: true });
    expect(categoryFromDoc('c', categoryToDoc(category))).toEqual(category);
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

describe('paiements maison', () => {
  it('font l’aller-retour et refusent les données invalides', () => {
    const payment = {
      id: 'p',
      kind: 'works',
      month: '2026-10',
      label: 'Jardin',
      amounts: { a: 300, b: 0 },
    } as const;
    expect(housePaymentFromDoc('p', housePaymentToDoc(payment))).toEqual(payment);
    expect(
      housePaymentFromDoc('p', { kind: 'loan', month: '2026-10', label: 'x' }).amounts,
    ).toEqual({});
    expect(() => housePaymentFromDoc('p', { ...payment, kind: 'cadeau' })).toThrow('Type');
    expect(() => housePaymentFromDoc('p', { ...payment, amounts: { a: 'beaucoup' } })).toThrow(
      'Montant',
    );
  });
});
