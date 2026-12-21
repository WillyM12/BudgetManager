import {
  assembleMonth,
  computeMonth,
  type MonthAssembly,
  type MonthKey,
  type MonthResult,
} from '@budget/core';
import { useMemo } from 'react';
import { useHousehold } from './HouseholdContext';

export type MonthBudget =
  | { status: 'waitingPartner' }
  | { status: 'incomplete'; assembly: Extract<MonthAssembly, { status: 'incomplete' }> }
  | {
      status: 'ready';
      assembly: Extract<MonthAssembly, { status: 'ready' }>;
      result: MonthResult;
    };

/** Calcul du mois budgétaire `month` à partir des données du foyer. */
export function useMonthBudget(month: MonthKey): MonthBudget {
  const { household, data } = useHousehold();
  return useMemo(() => {
    const [a, b] = household.members;
    if (!a || !b) return { status: 'waitingPartner' };
    const assembly = assembleMonth({ month, memberIds: [a, b], ...data });
    if (assembly.status === 'incomplete') return { status: 'incomplete', assembly };
    return { status: 'ready', assembly, result: computeMonth(assembly.input) };
  }, [household.members, data, month]);
}
