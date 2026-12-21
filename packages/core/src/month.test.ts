import {
  addMonths,
  budgetMonthOfSalary,
  formatMonth,
  isMonthKey,
  parseMonthKey,
  salaryMonthOfBudget,
  toMonthKey,
} from './month.ts';

describe('clés de mois', () => {
  it('reconnaît le format AAAA-MM', () => {
    expect(isMonthKey('2026-12')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey('2026-1')).toBe(false);
  });

  it('refuse une clé invalide', () => {
    expect(() => parseMonthKey('déc. 2026')).toThrow('Mois invalide');
  });

  it('construit une clé avec zéro initial', () => {
    expect(toMonthKey(2027, 2)).toBe('2027-02');
  });
});

describe('addMonths', () => {
  it.each([
    ['2026-12', 1, '2027-01'],
    ['2027-01', -1, '2026-12'],
    ['2025-07', 17, '2026-12'],
    ['2026-03', 0, '2026-03'],
    ['2026-01', -13, '2024-12'],
  ])('%s + %d = %s', (from, delta, expected) => {
    expect(addMonths(from, delta)).toBe(expected);
  });
});

describe('décalage salaire → budget', () => {
  it('le salaire de novembre finance décembre', () => {
    expect(budgetMonthOfSalary('2026-11')).toBe('2026-12');
    expect(salaryMonthOfBudget('2026-12')).toBe('2026-11');
  });
});

describe('formatMonth', () => {
  it('affiche le mois en toutes lettres', () => {
    expect(formatMonth('2026-12')).toBe('décembre 2026');
  });
});
