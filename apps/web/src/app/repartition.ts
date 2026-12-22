/**
 * Où vont les revenus du foyer dans le mois : la part des charges communes, de
 * l'emprunt, de l'épargne, des charges perso et du reste à vivre, puis le détail
 * des charges communes par catégorie.
 *
 * Le tout est la somme des disponibles (revenus et paiements directs, prélevés
 * sur le salaire) : il est exactement partagé entre `T`, `ΣP` et les deux restes
 * à vivre (spec §4.2).
 */
import type { Category } from '@budget/core';
import type { MonthBudget } from './budget';

export type PartKey = 'common' | 'loan' | 'savings' | 'personal' | 'remaining';

export interface Part {
  readonly key: PartKey;
  readonly label: string;
  readonly amount: number;
  /** Part du tout, entre 0 et 1. */
  readonly share: number;
}

export interface CategoryPart {
  readonly id: string;
  readonly name: string;
  readonly amount: number;
  /** Part des charges communes, entre 0 et 1. */
  readonly share: number;
}

export type Repartition =
  | {
      readonly status: 'ok';
      readonly total: number;
      readonly parts: readonly Part[];
      readonly categories: readonly CategoryPart[];
    }
  /** Revenus non saisis, ou équilibre impossible : pas de répartition à montrer. */
  | { readonly status: 'unavailable'; readonly reason: 'missingIncome' | 'deficit' };

type Ready = Extract<MonthBudget, { status: 'ready' }>;

export function repartition(budget: Ready, categories: readonly Category[]): Repartition {
  const { assembly, result } = budget;
  if (assembly.incomes.some((source) => source.kind === 'missing')) {
    return { status: 'unavailable', reason: 'missingIncome' };
  }
  if (result.remainingToLive < 0) return { status: 'unavailable', reason: 'deficit' };

  const { commonCharges, loanPayment, commonSavings } = assembly.input.household;
  const [a, b] = result.members;
  const total = a.available + b.available;
  const amounts: readonly [PartKey, string, number][] = [
    ['common', 'Charges communes', commonCharges],
    ['loan', 'Emprunt', loanPayment],
    ['savings', 'Épargne commune', commonSavings],
    ['personal', 'Charges perso', a.personalCharges + b.personalCharges],
    ['remaining', 'Reste à vivre', 2 * result.remainingToLive],
  ];
  const parts = amounts
    .filter(([, , amount]) => amount > 0)
    .map(([key, label, amount]) => ({ key, label, amount, share: amount / total }));

  const byCategory = new Map<string, number>();
  for (const { charge, monthlyAmount } of assembly.charges) {
    if (charge.owner !== 'common') continue;
    byCategory.set(charge.categoryId, (byCategory.get(charge.categoryId) ?? 0) + monthlyAmount);
  }
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const categoryParts = [...byCategory]
    .filter(([, amount]) => amount > 0)
    .map(([id, amount]) => ({
      id,
      name: names.get(id) ?? 'Sans catégorie',
      amount,
      share: amount / commonCharges,
    }))
    .sort((x, y) => y.amount - x.amount || x.name.localeCompare(y.name, 'fr'));

  return { status: 'ok', total, parts, categories: categoryParts };
}
