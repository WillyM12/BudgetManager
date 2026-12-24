import { reminders, reminderText, type MonthKey, type Reminder } from '@budget/core';
import { useEffect, useMemo } from 'react';
import { transferPatterns } from './classification';
import { useHousehold } from './HouseholdContext';

export interface ReminderView {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
  /** Écran où agir. */
  readonly to: string;
  /** Mois à afficher sur cet écran, s'il n'est pas le mois en cours. */
  readonly month?: MonthKey;
}

/** Date du jour, AAAA-MM-JJ, à l'heure locale. */
export function todayKey(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function target(reminder: Reminder): Pick<ReminderView, 'to' | 'month'> {
  switch (reminder.kind) {
    case 'toClassify':
      return { to: '/operations?filtre=a-classer' };
    case 'closeMonth':
      return { to: '/bilan', month: reminder.month };
    case 'salaryMissing':
      return { to: '/revenus' };
    case 'transferMissing':
      return { to: '/' };
    case 'categoryOver':
      return { to: '/bilan' };
    case 'bankConsent':
      return { to: '/reglages' };
  }
}

/** Rappels du foyer (core/reminders.ts), prêts à afficher. */
export function useReminders(): ReminderView[] {
  const { household, data, members } = useHousehold();
  const today = todayKey();
  return useMemo(() => {
    const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'un membre';
    return reminders(
      {
        ...data,
        memberIds: household.members,
        transferPatterns: transferPatterns(household),
        loanPatterns: household.loanPatterns,
      },
      today,
    ).map((reminder, index) => ({
      key: `${reminder.kind}-${String(index)}`,
      ...reminderText(reminder, name),
      ...target(reminder),
    }));
  }, [household, data, members, today]);
}

/** Pastille sur l'icône de l'appli installée, quand le système la propose. */
export function useAppBadge(count: number): void {
  useEffect(() => {
    // Absente de certains navigateurs (Firefox, Safari hors appli installée).
    if (!('setAppBadge' in navigator)) return;
    const update = count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
    update.catch(() => undefined);
  }, [count]);
}
