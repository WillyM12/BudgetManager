/**
 * Clôture du mois dans l'appli (core/closing.ts) : ce qu'il faut pour figer
 * un mois terminé, et le mois clôturé s'il l'est déjà.
 */
import {
  isClosable,
  jointBalanceAt,
  lastDayOfMonth,
  memberTransfers,
  monthReview,
  previousCardBalances,
  totalMealVouchersUsed,
  valueAt,
  type MealVoucherCard,
  type MonthClosing,
  type MonthKey,
} from '@budget/core';
import { useMemo } from 'react';
import { useMonthBudget } from './budget';
import { useClassified } from './classification';
import { useHousehold } from './HouseholdContext';
import type { MemberView } from './members';

/** Aujourd'hui, AAAA-MM-JJ, dans le fuseau de l'appareil. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Carte TR d'un membre à saisir à la clôture. */
export interface CardToClose {
  readonly member: MemberView;
  /** TR reçus pour le budget du mois. */
  readonly received: number;
  /** Solde de fin du mois précédent clôturé ; `null` : à saisir. */
  readonly startBalance: number | null;
}

export interface ClosingState {
  readonly closing: MonthClosing | undefined;
  /** Le mois est terminé : il peut être clôturé. */
  readonly closable: boolean;
  /** Solde du compte joint au dernier jour du mois, d'après la banque. */
  readonly jointBalance: number | null;
  readonly cards: readonly CardToClose[];
  /** Catégorie proposée pour les courses payées en TR. */
  readonly defaultCategoryId: string | null;
  /** Fige le mois avec les soldes de carte saisis. */
  readonly build: (input: {
    readonly cards: Readonly<Record<string, MealVoucherCard>>;
    readonly categoryId: string | null;
    readonly closedBy: string;
  }) => MonthClosing;
}

export function useClosing(month: MonthKey): ClosingState {
  const { data, members } = useHousehold();
  const { items } = useClassified();
  const budget = useMonthBudget(month);

  return useMemo(() => {
    const closing = data.months.find((m) => m.month === month);
    const connection = data.bankConnections[0];
    const jointBalance = connection?.balance
      ? jointBalanceAt(connection.balance, data.transactions, month)
      : null;

    const results = budget.status === 'ready' ? budget.result.members : [];
    const previous = previousCardBalances(data.months, month);
    const cards = members
      .map((member): CardToClose => {
        const startBalance = previous[member.id];
        return {
          member,
          received: results.find((r) => r.id === member.id)?.mealVouchers ?? 0,
          startBalance: startBalance ?? null,
        };
      })
      .filter(({ member, received, startBalance }) => {
        const settings = valueAt(
          data.memberSettings.filter((s) => s.memberId === member.id),
          month,
        );
        return received > 0 || (startBalance ?? 0) > 0 || (settings?.mealVoucherValue ?? 0) > 0;
      });

    // La catégorie de la dernière clôture, sinon « Vie courante », sinon la première.
    const active = data.categories.filter((c) => !c.archived).toSorted((a, b) => a.order - b.order);
    const lastChoice = data.months
      .toSorted((a, b) => b.month.localeCompare(a.month))
      .find((m) => m.mealVoucherCategoryId)?.mealVoucherCategoryId;
    const defaultCategoryId =
      active.find((c) => c.id === lastChoice)?.id ??
      active.find((c) => c.name === 'Vie courante')?.id ??
      active[0]?.id ??
      null;

    const loanPayment = budget.status === 'ready' ? budget.assembly.input.household.loanPayment : 0;
    const expected = results.map((r) => ({ memberId: r.id, amount: r.transfer }));
    const received = memberTransfers(month, expected, items);

    const build: ClosingState['build'] = ({ cards: entered, categoryId, closedBy }) => {
      const used = totalMealVouchersUsed(entered);
      return {
        month,
        closedAt: new Date().toISOString(),
        closedBy,
        jointBalance,
        mealVoucherCategoryId: categoryId,
        mealVoucherCards: entered,
        transfers: Object.fromEntries(
          received.map((r) => [r.memberId, { expected: r.expected, received: r.received }]),
        ),
        loanPayment,
        review: monthReview({
          month,
          categories: data.categories,
          charges: data.charges,
          items,
          loanPayment,
          ...(categoryId && used !== 0 ? { mealVouchers: { categoryId, amount: used } } : {}),
        }),
      };
    };

    return {
      closing,
      closable: isClosable(month, today()),
      jointBalance,
      cards,
      defaultCategoryId,
      build,
    };
  }, [data, members, items, budget, month]);
}

/** Dernier jour du mois, en clair : « 30 nov. ». */
export function monthEndText(month: MonthKey): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${lastDayOfMonth(month)}T00:00:00Z`));
}
