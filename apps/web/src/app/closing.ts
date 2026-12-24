/**
 * Clôture du mois dans l'appli (core/closing.ts) : ce qu'il faut pour figer
 * un mois terminé, et le mois clôturé s'il l'est déjà.
 */
import {
  addMonths,
  isClosable,
  jointBalanceAt,
  lastDayOfMonth,
  memberTransfers,
  monthReview,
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

/**
 * Carte TR d'un membre, d'après ses revenus (écran Revenus) : solde de fin du
 * mois précédent, TR reçus dans le mois et solde de fin du mois.
 */
export interface CardToClose {
  readonly member: MemberView;
  /** Soldes et TR reçus ; `null` : solde de fin de mois pas encore saisi. */
  readonly card: MealVoucherCard | null;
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
  /** Fige le mois. */
  readonly build: (input: {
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

    // Comme l'écran Revenus : solde précédent + TR reçus − solde de fin du mois.
    const income = (memberId: string, m: MonthKey) =>
      data.incomes.find((i) => i.memberId === memberId && i.month === m);
    const cards = members
      .map((member): CardToClose & { value: number } => {
        const value =
          valueAt(
            data.memberSettings.filter((s) => s.memberId === member.id),
            month,
          )?.mealVoucherValue ?? 0;
        const current = income(member.id, month);
        const endBalance = current?.mealVoucherCardBalance;
        return {
          member,
          value,
          card:
            endBalance === undefined
              ? null
              : {
                  startBalance:
                    income(member.id, addMonths(month, -1))?.mealVoucherCardBalance ?? 0,
                  received: (current?.mealVoucherCount ?? 0) * value,
                  endBalance,
                },
        };
      })
      .filter(({ value, card }) => value > 0 || card !== null)
      .map(({ member, card }) => ({ member, card }));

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
    const results = budget.status === 'ready' ? budget.result.members : [];
    const expected = results.map((r) => ({ memberId: r.id, amount: r.transfer }));
    const received = memberTransfers(month, expected, items);

    const entered = Object.fromEntries(
      cards.flatMap(({ member, card }) => (card ? [[member.id, card] as const] : [])),
    );
    const build: ClosingState['build'] = ({ categoryId, closedBy }) => {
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
