import {
  classify,
  effectiveRules,
  type BankTransaction,
  type Category,
  type Charge,
  type Classification,
  type ManualTarget,
  type Rule,
} from '@budget/core';
import { useMemo } from 'react';
import { useHousehold } from './HouseholdContext';

export interface ClassifiedTransaction {
  readonly transaction: BankTransaction;
  readonly classification: Classification;
}

/** Opérations du foyer avec leur classement, et les règles appliquées. */
export function useClassified(): {
  rules: Rule[];
  items: ClassifiedTransaction[];
  toClassify: number;
} {
  const { data } = useHousehold();
  return useMemo(() => {
    const rules = effectiveRules(data.rules, data.charges);
    const items = data.transactions.map((transaction) => ({
      transaction,
      classification: classify(transaction, rules),
    }));
    const toClassify = items.filter((i) => i.classification.status === 'unclassified').length;
    return { rules, items, toClassify };
  }, [data.rules, data.charges, data.transactions]);
}

/** Libellé d'une destination de classement. */
export function targetLabel(
  target: ManualTarget,
  categories: readonly Category[],
  charges: readonly Charge[],
): string {
  if (target.kind === 'ignore') return 'Ignorée';
  if (target.kind === 'split') {
    return target.parts.map((p) => targetLabel(p.target, categories, charges)).join(' · ');
  }
  if (target.kind === 'charge') {
    return charges.find((c) => c.id === target.id)?.label ?? 'Charge supprimée';
  }
  return categories.find((c) => c.id === target.id)?.name ?? 'Catégorie supprimée';
}

/** Une opération ignorée (mouvement interne) ne compte ni en dépense ni en entrée. */
export const isCounted = (item: ClassifiedTransaction) =>
  item.classification.status === 'unclassified' || item.classification.target.kind !== 'ignore';
