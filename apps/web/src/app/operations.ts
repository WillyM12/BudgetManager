import type { BankTransaction, MonthKey } from '@budget/core';

/** Opérations du mois, par jour, de la plus récente à la plus ancienne. */
export function groupByDay(
  transactions: readonly BankTransaction[],
  month: MonthKey,
): [string, BankTransaction[]][] {
  const days = new Map<string, BankTransaction[]>();
  const sorted = transactions
    .filter((t) => t.date.startsWith(`${month}-`))
    .toSorted((a, b) => b.date.localeCompare(a.date) || a.amount - b.amount);
  for (const t of sorted) days.set(t.date, [...(days.get(t.date) ?? []), t]);
  return [...days];
}
