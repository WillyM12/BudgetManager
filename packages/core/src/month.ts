/** Mois au format « AAAA-MM », clé des données mensuelles. */
export type MonthKey = `${number}-${string}`;

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: string): value is MonthKey {
  return MONTH_KEY.test(value);
}

export function parseMonthKey(key: string): { year: number; month: number } {
  const match = MONTH_KEY.exec(key);
  if (!match) throw new Error(`Mois invalide : « ${key} » (attendu AAAA-MM)`);
  return { year: Number(match[1]), month: Number(match[2]) };
}

export function toMonthKey(year: number, month: number): MonthKey {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Décale un mois de `delta` mois (positif ou négatif). */
export function addMonths(key: string, delta: number): MonthKey {
  const { year, month } = parseMonthKey(key);
  const index = year * 12 + (month - 1) + delta;
  return toMonthKey(Math.floor(index / 12), (index % 12) + 1);
}

/**
 * Le salaire versé en M finance le budget de M+1 (docs/01-specification.md §3).
 */
export function budgetMonthOfSalary(salaryMonth: string): MonthKey {
  return addMonths(salaryMonth, 1);
}

export function salaryMonthOfBudget(budgetMonth: string): MonthKey {
  return addMonths(budgetMonth, -1);
}

const monthFormatter = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** « décembre 2026 » */
export function formatMonth(key: string): string {
  const { year, month } = parseMonthKey(key);
  return monthFormatter.format(new Date(Date.UTC(year, month - 1, 1)));
}
