import { addMonths, toMonthKey, type MonthKey } from '@budget/core';
import { createContext, use, useMemo, useState, type ReactNode } from 'react';

interface MonthValue {
  /** Mois budgétaire affiché. */
  month: MonthKey;
  /** Mois budgétaire en cours (aujourd'hui). */
  currentMonth: MonthKey;
  setMonth: (month: MonthKey) => void;
  shift: (delta: number) => void;
}

const MonthContext = createContext<MonthValue | null>(null);

export function currentMonthKey(now = new Date()): MonthKey {
  return toMonthKey(now.getFullYear(), now.getMonth() + 1);
}

export function MonthProvider({ children }: { children: ReactNode }) {
  const currentMonth = currentMonthKey();
  const [month, setMonth] = useState<MonthKey>(currentMonth);
  const value = useMemo(
    () => ({
      month,
      currentMonth,
      setMonth,
      shift: (delta: number) => {
        setMonth((m) => addMonths(m, delta));
      },
    }),
    [month, currentMonth],
  );
  return <MonthContext value={value}>{children}</MonthContext>;
}

export function useMonth(): MonthValue {
  const value = use(MonthContext);
  if (!value) throw new Error('useMonth doit être utilisé dans <MonthProvider>');
  return value;
}
