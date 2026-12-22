import {
  computeMonth,
  type MemberMonthInput,
  type MonthInput,
  type MonthResult,
} from './budget.ts';
import { roundCents } from './money.ts';

/** Cas de référence fictif, docs/01-specification.md §4.3. */
const memberA: MemberMonthInput = {
  id: 'uid-membre-a',
  salary: 3000,
  taxableIncome: 2800,
  mealVoucherCount: 0,
  mealVoucherValue: 0,
  individualTaxRate: 0.06,
  personalCharges: 200,
  directPayments: 0,
};

const memberB: MemberMonthInput = {
  id: 'uid-membre-b',
  salary: 2000,
  taxableIncome: 2200,
  mealVoucherCount: 0,
  mealVoucherValue: 0,
  individualTaxRate: 0.03,
  personalCharges: 100,
  directPayments: 40,
};

const reference: MonthInput = {
  members: [memberA, memberB],
  household: {
    householdTaxRate: 0.048,
    commonCharges: 1500,
    loanPayment: 1400,
    commonSavings: 200,
  },
};

const cents = (amount: number) => roundCents(amount);

/** Invariants de la spec §4.3, valables pour toute entrée. */
function expectInvariants(input: MonthInput, result: MonthResult) {
  const [a, b] = result.members;
  const { commonCharges, loanPayment, commonSavings } = input.household;
  const total = commonCharges + loanPayment + commonSavings;

  expect(result.commonTotal).toBeCloseTo(total, 9);
  expect(
    a.transfer + b.transfer + a.directPayments + b.directPayments + a.mealVouchers + b.mealVouchers,
  ).toBeCloseTo(total, 9);
  expect(a.contribution + b.contribution).toBeCloseTo(total, 9);
  expect(a.remainingToLive).toBe(b.remainingToLive);
  expect(a.loanShare + b.loanShare).toBeCloseTo(loanPayment, 9);
  expect(a.taxCompensation + b.taxCompensation).toBeCloseTo(0, 9);
  for (const m of result.members) {
    expect(m.income - m.personalCharges - (m.contribution - m.directPayments)).toBeCloseTo(
      m.remainingToLive,
      9,
    );
  }
}

describe('cas de référence (§4.3)', () => {
  const result = computeMonth(reference);
  const [a, b] = result.members;

  it('calcule le disponible et le prorata', () => {
    expect([a.available, b.available]).toEqual([3000, 2040]);
    expect([a.share, b.share]).toEqual([0.6, 0.4]);
  });

  it('répartit charges et épargne au prorata', () => {
    expect([cents(a.commonChargesShare), cents(b.commonChargesShare)]).toEqual([900, 600]);
    expect([cents(a.savingsShare), cents(b.savingsShare)]).toEqual([120, 80]);
  });

  it('applique la compensation d’impôt dans le bon sens', () => {
    expect([cents(a.taxCompensation), cents(b.taxCompensation)]).toEqual([33.6, -33.6]);
  });

  it('en déduit la part d’emprunt', () => {
    expect([cents(a.loanShare), cents(b.loanShare)]).toEqual([926.4, 473.6]);
    expect(a.loanShareRatio).toBeCloseTo(0.6617, 4);
  });

  it('calcule les virements et un reste à vivre identique', () => {
    expect([cents(a.transfer), cents(b.transfer)]).toEqual([1980, 1080]);
    expect(cents(result.remainingToLive)).toBe(820);
    expect(cents(b.remainingToLive)).toBe(820);
  });

  it('constate la dette du mois : B doit 226,40 à A', () => {
    expect(result.debt).toMatchObject({ creditorId: 'uid-membre-a', debtorId: 'uid-membre-b' });
    expect(cents(result.debt?.amount ?? 0)).toBe(226.4);
  });

  it('ne lève aucune alerte et respecte les invariants', () => {
    expect(result.alerts).toEqual([]);
    expectInvariants(reference, result);
  });
});

describe('tickets restaurant', () => {
  const input: MonthInput = {
    ...reference,
    members: [{ ...memberA, mealVoucherCount: 18, mealVoucherValue: 10 }, memberB],
  };
  const [a, b] = computeMonth(input).members;

  it('comptent dans le revenu et réduisent le virement', () => {
    expect(a.mealVouchers).toBe(180);
    expect(a.income).toBe(3180);
    expect(cents(a.transfer)).toBe(cents(a.contribution - 180));
    expect(b.mealVouchers).toBe(0);
  });

  it('respectent les invariants', () => {
    expectInvariants(input, computeMonth(input));
  });
});

describe('cas limites (§4.4)', () => {
  it('revenus égaux : prorata 50/50, emprunt selon les charges perso', () => {
    const equal: MonthInput = {
      members: [
        { ...memberA, salary: 2500, taxableIncome: 2500, individualTaxRate: 0.048 },
        {
          ...memberB,
          salary: 2500,
          taxableIncome: 2500,
          individualTaxRate: 0.048,
          directPayments: 0,
        },
      ],
      household: reference.household,
    };
    const result = computeMonth(equal);
    const [a, b] = result.members;

    expect([a.share, b.share]).toEqual([0.5, 0.5]);
    expect([a.taxCompensation, b.taxCompensation]).toEqual([0, 0]);
    // A a 100 de charges perso de plus : il paie 50 de moins d'emprunt.
    expect([cents(a.loanShare), cents(b.loanShare)]).toEqual([650, 750]);
    expect(result.debt).toMatchObject({ creditorId: 'uid-membre-b' });
    expect(cents(result.debt?.amount ?? 0)).toBe(50);
    expectInvariants(equal, result);
  });

  it('revenus inversés : la compensation et la dette changent de sens', () => {
    const inverted: MonthInput = {
      members: [
        { ...memberB, id: 'uid-membre-a' },
        { ...memberA, id: 'uid-membre-b' },
      ],
      household: reference.household,
    };
    const result = computeMonth(inverted);
    const [a, b] = result.members;

    expect([cents(a.taxCompensation), cents(b.taxCompensation)]).toEqual([-33.6, 33.6]);
    expect(result.debt).toMatchObject({ creditorId: 'uid-membre-b', debtorId: 'uid-membre-a' });
    expect(cents(result.debt?.amount ?? 0)).toBe(226.4);
    expectInvariants(inverted, result);
  });

  it('part d’emprunt hors de [0, E] : alerte, sans plafond silencieux', () => {
    const impossible: MonthInput = {
      ...reference,
      members: [{ ...memberA, personalCharges: 2500 }, memberB],
    };
    const result = computeMonth(impossible);
    const [a, b] = result.members;

    expect(cents(a.loanShare)).toBe(-223.6);
    expect(cents(b.loanShare)).toBe(1623.6);
    expect(result.alerts).toEqual([
      { kind: 'equilibreImpossible', memberId: 'uid-membre-a' },
      { kind: 'equilibreImpossible', memberId: 'uid-membre-b' },
    ]);
    expectInvariants(impossible, result);
  });

  it('sans emprunt ni écart : pas de dette ni de ratio', () => {
    const noLoan: MonthInput = {
      members: [
        { ...memberA, salary: 2000, individualTaxRate: 0.048, personalCharges: 100 },
        { ...memberB, salary: 2000, individualTaxRate: 0.048, directPayments: 0 },
      ],
      household: { ...reference.household, loanPayment: 0 },
    };
    const result = computeMonth(noLoan);

    expect(result.debt).toBeNull();
    expect(result.members.map((m) => m.loanShareRatio)).toEqual([null, null]);
    expect(result.alerts).toEqual([]);
    expectInvariants(noLoan, result);
  });

  it('revenus nuls : prorata 50/50 et alerte', () => {
    const zero: MonthInput = {
      ...reference,
      members: [
        { ...memberA, salary: 0 },
        { ...memberB, salary: 0, directPayments: 0 },
      ],
    };
    const result = computeMonth(zero);

    expect(result.members.map((m) => m.share)).toEqual([0.5, 0.5]);
    expect(result.alerts).toContainEqual({ kind: 'revenusNuls' });
  });
});

describe('compensation d’impôt', () => {
  const withRates = (rateA: number, rateB: number): MonthInput => ({
    ...reference,
    members: [
      { ...memberA, individualTaxRate: rateA },
      { ...memberB, individualTaxRate: rateB },
    ],
  });

  it('deux taux au-dessus du taux du foyer : le plus grand écart verse, avec alerte', () => {
    const result = computeMonth(withRates(0.05, 0.08));
    // B : 2 200 × (8 % − 4,8 %) = 70,40
    expect(result.members.map((m) => cents(m.taxCompensation))).toEqual([-70.4, 70.4]);
    expect(result.alerts).toEqual([{ kind: 'tauxIncoherents' }]);
  });

  it('deux taux en dessous : aucune compensation, avec alerte', () => {
    const result = computeMonth(withRates(0.02, 0.03));
    expect(result.members.map((m) => m.taxCompensation)).toEqual([0, 0]);
    expect(result.alerts).toEqual([{ kind: 'tauxIncoherents' }]);
  });

  it('taux individualisés sur les fiches de paie : chacun paie déjà son impôt', () => {
    const input = {
      ...withRates(0.05, 0.08),
      household: { ...reference.household, taxMode: 'individual' as const },
    };
    const result = computeMonth(input);
    expect(result.members.map((m) => m.taxCompensation)).toEqual([0, 0]);
    expect(result.alerts).toEqual([]);
    expectInvariants(input, result);
    // Sans compensation, l'écart d'impôt ne déplace plus la part d'emprunt.
    const reference2 = computeMonth({
      ...reference,
      household: { ...reference.household, taxMode: 'individual' },
    });
    const base = computeMonth(reference);
    expect(cents(reference2.members[0].loanShare)).toBe(
      cents(base.members[0].loanShare + base.members[0].taxCompensation),
    );
  });

  it('taux égaux au taux du foyer : rien à compenser', () => {
    const result = computeMonth(withRates(0.048, 0.048));
    expect(result.members.map((m) => m.taxCompensation)).toEqual([0, 0]);
    expect(result.alerts).toEqual([]);
  });
});
