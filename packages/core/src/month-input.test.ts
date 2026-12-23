import { computeMonth } from './budget.ts';
import type { Charge, Dated, HouseholdSettings, Income, MemberSettings } from './model.ts';
import { roundCents } from './money.ts';
import { assembleMonth, type MonthData } from './month-input.ts';

const A = 'uid-membre-a';
const B = 'uid-membre-b';

const householdSettings: Dated<HouseholdSettings>[] = [
  { from: '2026-01', householdTaxRate: 0.048, loanPayment: 1400, commonSavings: 200 },
];

const memberSettings: Dated<MemberSettings>[] = [
  {
    from: '2026-01',
    memberId: A,
    individualTaxRate: 0.06,
    mealVoucherValue: 0,
    mealVoucherEmployerShare: 0,
  },
  {
    from: '2026-01',
    memberId: B,
    individualTaxRate: 0.03,
    mealVoucherValue: 0,
    mealVoucherEmployerShare: 0,
  },
];

const common = (id: string, amount: number, overrides: Partial<Charge> = {}): Charge => ({
  id,
  label: id,
  categoryId: 'vie-courante',
  periodicity: 'monthly',
  owner: 'common',
  payer: 'joint',
  versions: [{ from: '2026-01', amount }],
  ...overrides,
});

/** Les charges du cas de référence §4.3 : C = 1 500 dont 40 payés par B, P = 200 et 100. */
const charges: Charge[] = [
  common('courses', 1100),
  common('electricite', 360, {
    versions: [{ from: '2026-01', amount: 4320 }],
    periodicity: 'yearly',
  }),
  common('mutuelle', 40, { payer: { memberId: B } }),
  common('transport-a', 200, { owner: { memberId: A } }),
  common('sport-b', 100, { owner: { memberId: B }, payer: { memberId: B } }),
  common('ancienne', 999, { versions: [{ from: '2025-01', to: '2025-12', amount: 999 }] }),
  common('cadeau', 500, { periodicity: 'once', versions: [{ from: '2027-01', amount: 500 }] }),
];

const novemberA: Income = {
  memberId: A,
  month: '2026-11',
  salary: 3000,
  taxableIncome: 2800,
  mealVoucherCount: 0,
};
const novemberB: Income = {
  memberId: B,
  month: '2026-11',
  salary: 2000,
  taxableIncome: 2200,
  mealVoucherCount: 0,
};

const incomes: Income[] = [
  novemberA,
  novemberB,
  { memberId: A, month: '2026-10', salary: 2900, taxableIncome: 2700, mealVoucherCount: 0 },
];

const data: MonthData = {
  month: '2026-12',
  memberIds: [A, B],
  householdSettings,
  memberSettings,
  charges,
  incomes,
};

describe('assembleMonth', () => {
  it('prend la mensualité dans les prélèvements du prêt du mois précédent', () => {
    const loanDebits = new Map([
      ['2026-11', 1443.83],
      ['2026-12', 1450],
    ] as const);
    const fromBank = assembleMonth({ ...data, loanDebits });
    if (fromBank.status !== 'ready') throw new Error('mois incomplet');
    expect(fromBank.input.household.loanPayment).toBe(1443.83);
    expect(fromBank.loanSource).toEqual({ kind: 'bank', month: '2026-11' });

    // Sans prélèvement en M−1 : la mensualité des paramètres.
    const fromSettings = assembleMonth({ ...data, month: '2026-11', loanDebits });
    if (fromSettings.status !== 'ready') throw new Error('mois incomplet');
    expect(fromSettings.input.household.loanPayment).toBe(1400);
    expect(fromSettings.loanSource).toEqual({ kind: 'settings' });
  });

  it('retrouve le cas de référence à partir des données saisies', () => {
    const assembly = assembleMonth(data);
    if (assembly.status !== 'ready') throw new Error('mois incomplet');

    expect(assembly.input.household).toEqual({
      householdTaxRate: 0.048,
      loanPayment: 1400,
      commonSavings: 200,
      commonCharges: 1500,
    });
    expect(assembly.input.members.map((m) => [m.personalCharges, m.directPayments])).toEqual([
      [200, 0],
      [100, 40],
    ]);
    expect(assembly.incomes.map((s) => s.kind)).toEqual(['entered', 'entered']);

    const result = computeMonth(assembly.input);
    expect(result.members.map((m) => roundCents(m.transfer))).toEqual([1980, 1080]);
    expect(roundCents(result.remainingToLive)).toBe(820);
  });

  it('transmet le passage aux taux individualisés, à partir de son mois', () => {
    const switched: MonthData = {
      ...data,
      householdSettings: [
        ...householdSettings,
        {
          ...householdSettings[0],
          from: '2026-12',
          taxMode: 'individual',
        } as Dated<HouseholdSettings>,
      ],
    };
    const assembly = assembleMonth(switched);
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.input.household.taxMode).toBe('individual');
    const before = assembleMonth({ ...switched, month: '2026-11' });
    if (before.status !== 'ready') throw new Error('mois incomplet');
    expect(before.input.household).not.toHaveProperty('taxMode');
  });

  it('ne garde que les charges actives, au montant mensualisé', () => {
    const assembly = assembleMonth(data);
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.charges.map((c) => [c.charge.id, c.monthlyAmount])).toEqual([
      ['courses', 1100],
      ['electricite', 360],
      ['mutuelle', 40],
      ['transport-a', 200],
      ['sport-b', 100],
    ]);
  });

  it('utilise le salaire versé le mois précédent', () => {
    const assembly = assembleMonth({ ...data, month: '2026-11' });
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.incomes[0]).toMatchObject({ kind: 'entered', income: { month: '2026-10' } });
    expect(assembly.input.members[0].salary).toBe(2900);
  });

  it('sans saisie, reprend le dernier revenu saisi comme estimation', () => {
    const assembly = assembleMonth({ ...data, month: '2027-02' });
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.incomes.map((s) => s.kind)).toEqual(['estimated', 'estimated']);
    expect(assembly.input.members.map((m) => m.salary)).toEqual([3000, 2000]);
  });

  it('sans aucun revenu, le signale et compte zéro', () => {
    const assembly = assembleMonth({ ...data, month: '2026-02', incomes: [] });
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.incomes.map((s) => s.kind)).toEqual(['missing', 'missing']);
    expect(assembly.input.members[1]).toMatchObject({
      salary: 0,
      taxableIncome: 0,
      mealVoucherCount: 0,
    });
  });

  it('reprend les paramètres TR du membre', () => {
    const withVouchers: MonthData = {
      ...data,
      memberSettings: [
        ...memberSettings,
        {
          from: '2026-06',
          memberId: A,
          individualTaxRate: 0.06,
          mealVoucherValue: 10,
          mealVoucherEmployerShare: 6,
        },
      ],
      incomes: [{ ...novemberA, mealVoucherCount: 18 }, novemberB],
    };
    const assembly = assembleMonth(withVouchers);
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.input.members[0]).toMatchObject({ mealVoucherCount: 18, mealVoucherValue: 10 });
  });

  it('signale les charges qui démarrent ou se terminent dans le mois', () => {
    const assembly = assembleMonth({
      ...data,
      charges: [
        common('nounou', 600, { versions: [{ from: '2026-12', amount: 600 }] }),
        common('credit-auto', 250, { versions: [{ from: '2024-01', to: '2026-12', amount: 250 }] }),
        common('courses', 1100),
        common('cadeau', 500, {
          periodicity: 'once',
          versions: [{ from: '2026-12', amount: 500 }],
        }),
        common('vide', 0, { versions: [] }),
      ],
    });
    if (assembly.status !== 'ready') throw new Error('mois incomplet');
    expect(assembly.events.map((e) => [e.kind, e.charge.id])).toEqual([
      ['starts', 'nounou'],
      ['ends', 'credit-auto'],
    ]);
  });

  it('mois antérieur aux paramètres : incomplet', () => {
    expect(assembleMonth({ ...data, month: '2025-06' })).toEqual({
      status: 'incomplete',
      missingSettings: ['household', { memberId: A }, { memberId: B }],
    });
  });

  it('paramètres d’un membre manquants : incomplet', () => {
    expect(assembleMonth({ ...data, memberSettings: memberSettings.slice(0, 1) })).toEqual({
      status: 'incomplete',
      missingSettings: [{ memberId: B }],
    });
  });
});
