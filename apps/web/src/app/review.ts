import {
  lineOperations,
  lineParts,
  monthReview,
  type LineOperation,
  type MonthKey,
  type MonthReview,
  type ReviewPart,
} from '@budget/core';
import { useMemo } from 'react';
import { useMonthBudget } from './budget';
import { useClassified } from './classification';
import { useHousehold } from './HouseholdContext';

/**
 * Bilan du mois `month` : dépensé sur le compte joint face au prévu, par
 * catégorie. Celui d'un mois clôturé est figé, tickets restaurant compris.
 */
export function useMonthReview(month: MonthKey): MonthReview {
  const { data } = useHousehold();
  const closed = data.months.find((m) => m.month === month)?.review;
  const { items } = useClassified();
  const budget = useMonthBudget(month);
  const loanPayment =
    budget.status === 'ready' ? budget.assembly.input.household.loanPayment : undefined;
  return useMemo(
    () =>
      closed ??
      monthReview({
        month,
        categories: data.categories,
        charges: data.charges,
        items,
        ...(loanPayment === undefined ? {} : { loanPayment }),
      }),
    [closed, month, data.categories, data.charges, items, loanPayment],
  );
}

/** Opérations du mois par catégorie (`lineOperations`), pour déplier les lignes du bilan. */
export function useLineOperations(month: MonthKey): ReadonlyMap<string, readonly LineOperation[]> {
  const { data } = useHousehold();
  const { items } = useClassified();
  return useMemo(
    () => lineOperations({ month, categories: data.categories, charges: data.charges, items }),
    [month, data.categories, data.charges, items],
  );
}

/** Détail des lignes du bilan par charge (`lineParts`), puis « Autre ». */
export function useLineParts(month: MonthKey): ReadonlyMap<string, readonly ReviewPart[]> {
  const { data } = useHousehold();
  const { items } = useClassified();
  return useMemo(
    () => lineParts({ month, categories: data.categories, charges: data.charges, items }),
    [month, data.categories, data.charges, items],
  );
}
