import {
  assembleMonth,
  computeMonth,
  loanDebits,
  type MonthAssembly,
  type MonthKey,
  type MonthResult,
} from '@budget/core';
import { useMemo } from 'react';
import { useClassified } from './classification';
import { useHousehold } from './HouseholdContext';

export type MonthBudget =
  | { status: 'waitingPartner' }
  | { status: 'incomplete'; assembly: Extract<MonthAssembly, { status: 'incomplete' }> }
  | {
      status: 'ready';
      assembly: Extract<MonthAssembly, { status: 'ready' }>;
      result: MonthResult;
    };

/** Prélèvements du prêt immobilier par mois : ceux de M−1 fixent la mensualité de M. */
export function useLoanDebits(): ReadonlyMap<MonthKey, number> {
  const { items } = useClassified();
  return useMemo(() => loanDebits(items), [items]);
}

/** Calcul du mois budgétaire `month` à partir des données du foyer. */
export function useMonthBudget(month: MonthKey): MonthBudget {
  const { household, data } = useHousehold();
  const loanDebits = useLoanDebits();
  return useMemo(() => {
    const [a, b] = household.members;
    if (!a || !b) return { status: 'waitingPartner' };
    const assembly = assembleMonth({ month, memberIds: [a, b], ...data, loanDebits });
    if (assembly.status === 'incomplete') return { status: 'incomplete', assembly };
    return { status: 'ready', assembly, result: computeMonth(assembly.input) };
  }, [household.members, data, month, loanDebits]);
}
