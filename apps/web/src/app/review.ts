import { monthReview, type MonthKey, type MonthReview } from '@budget/core';
import { useMemo } from 'react';
import { useClassified } from './classification';
import { useHousehold } from './HouseholdContext';

/** Bilan du mois `month` : dépensé sur le compte joint face au prévu, par catégorie. */
export function useMonthReview(month: MonthKey): MonthReview {
  const { data } = useHousehold();
  const { items } = useClassified();
  return useMemo(
    () => monthReview({ month, categories: data.categories, charges: data.charges, items }),
    [month, data.categories, data.charges, items],
  );
}
