import type { BankTransaction, MonthKey } from '@budget/core';

/** Éléments du mois, par jour, du plus récent au plus ancien. */
export function groupByDay<T extends { readonly transaction: BankTransaction }>(
  items: readonly T[],
  month: MonthKey,
): [string, T[]][] {
  const days = new Map<string, T[]>();
  const sorted = items
    .filter((i) => i.transaction.date.startsWith(`${month}-`))
    .toSorted(
      (a, b) =>
        b.transaction.date.localeCompare(a.transaction.date) ||
        a.transaction.amount - b.transaction.amount,
    );
  for (const i of sorted)
    days.set(i.transaction.date, [...(days.get(i.transaction.date) ?? []), i]);
  return [...days];
}
