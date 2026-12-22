import {
  autoLoanId,
  houseLedger,
  paymentTotal,
  type HouseData,
  type HousePayment,
} from './house.ts';
import type { Charge, Income } from './model.ts';
import { addMonths, type MonthKey } from './month.ts';

const A = 'membre-a';
const B = 'membre-b';

const incomes: Income[] = Array.from({ length: 12 }, (_, i) => addMonths('2025-12', i)).flatMap(
  (month) => [
    { memberId: A, month, salary: 3000, taxableIncome: 2800, mealVoucherCount: 0 },
    { memberId: B, month, salary: 2000, taxableIncome: 2200, mealVoucherCount: 0 },
  ],
);
const courses: Charge = {
  id: 'courses',
  label: 'Courses',
  categoryId: 'c',
  periodicity: 'monthly',
  owner: 'common',
  payer: 'joint',
  versions: [{ from: '2026-01', amount: 1500 }],
};

const data = (housePayments: HousePayment[] = [], loanPayment = 1400): HouseData => ({
  memberIds: [A, B],
  householdSettings: [
    { from: '2026-10', householdTaxRate: 0.048, loanPayment, commonSavings: 200 },
  ],
  memberSettings: [
    {
      from: '2026-10',
      memberId: A,
      individualTaxRate: 0.06,
      mealVoucherValue: 0,
      mealVoucherEmployerShare: 0,
    },
    // Paramètres de B à partir de novembre : octobre ne peut pas être calculé.
    {
      from: '2026-11',
      memberId: B,
      individualTaxRate: 0.03,
      mealVoucherValue: 0,
      mealVoucherEmployerShare: 0,
    },
  ],
  charges: [courses],
  incomes,
  housePayments,
});

const payment = (
  id: string,
  kind: HousePayment['kind'],
  month: MonthKey,
  label: string,
  amounts: Record<string, number>,
): HousePayment => ({ id, kind, month, label, amounts });

describe('houseLedger', () => {
  it('calcule les mensualités de chaque mois à partir de la part d’emprunt', () => {
    const ledger = houseLedger(data(), '2026-12');
    expect(ledger.uncomputed).toEqual(['2026-10']);
    const auto = ledger.entries.filter((e) => e.source === 'auto');
    expect(auto.map((e) => e.id)).toEqual([autoLoanId('2026-12'), autoLoanId('2026-11')]);
    for (const entry of auto) {
      expect(paymentTotal(entry, [A, B])).toBeCloseTo(1400, 2);
      expect(entry.amounts[A]).toBeGreaterThan(700);
    }
    const excess = auto.reduce((sum, e) => sum + (e.amounts[A] ?? 0) - 700, 0);
    expect(ledger.balance).toBeCloseTo(excess, 9);
    expect(ledger.balanceByKind.loan).toBeCloseTo(excess, 9);
  });

  it('ne calcule pas la mensualité d’un mois sans salaire', () => {
    const ledger = houseLedger({ ...data(), incomes: [] }, '2026-12');
    expect(ledger.uncomputed).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(ledger.entries).toEqual([]);
  });

  it('une mensualité saisie remplace celle du calcul', () => {
    const manual = payment('m', 'loan', '2026-11', 'Remboursement anticipé', {
      [A]: 5000,
      [B]: 1000,
    });
    const ledger = houseLedger(data([manual]), '2026-11');
    expect(ledger.entries).toEqual([{ ...manual, source: 'manual' }]);
    expect(ledger.balance).toBe(2000);
  });

  it('additionne apport et travaux, avec le détail par type', () => {
    const ledger = houseLedger(
      data([
        payment('j', 'works', '2026-10', 'Jardin', { [B]: 300 }),
        payment('f', 'works', '2026-09', 'Fenêtres', { [A]: 100, [B]: 100 }),
        payment('a', 'downPayment', '2026-10', 'Apport', { [A]: 12000, [B]: 0 }),
      ]),
      '2026-10',
    );
    expect(ledger.entries.map((e) => e.label)).toEqual(['Apport', 'Jardin', 'Fenêtres']);
    expect(ledger.balanceByKind).toEqual({ downPayment: 6000, loan: 0, works: -150 });
    expect(ledger.balance).toBe(5850);
  });

  it('sans mensualité d’emprunt ni paramètres : rien à générer', () => {
    expect(houseLedger(data([], 0), '2026-12').entries).toEqual([]);
    expect(houseLedger({ ...data(), householdSettings: [] }, '2026-12')).toEqual({
      entries: [],
      balance: 0,
      balanceByKind: { downPayment: 0, loan: 0, works: 0 },
      uncomputed: [],
    });
  });
});
