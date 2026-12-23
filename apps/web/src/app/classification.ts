import {
  allocations,
  formatEuro,
  formatMonth,
  classify,
  effectiveRules,
  keepLargestTransfers,
  transferMonth,
  type AppliedRule,
  type BankTransaction,
  type Classification,
  type ManualTarget,
  type TransferPattern,
} from '@budget/core';
import { useCallback, useMemo } from 'react';
import type { Household } from '../data/model';
import { useHousehold } from './HouseholdContext';

export interface ClassifiedTransaction {
  readonly transaction: BankTransaction;
  readonly classification: Classification;
}

/**
 * Mot qui identifie chaque membre dans le libellé de son virement : celui
 * saisi dans son profil, sinon son prénom. Un mot vide désactive la
 * reconnaissance.
 */
export function transferPatterns(household: Household): TransferPattern[] {
  return household.members.map((memberId) => {
    const profile = household.profiles[memberId];
    return { memberId, pattern: profile?.transferPattern ?? profile?.firstName ?? '' };
  });
}

/** Opérations du foyer avec leur classement, et les règles appliquées. */
export function useClassified(): {
  rules: AppliedRule[];
  items: ClassifiedTransaction[];
  toClassify: number;
} {
  const { household, data } = useHousehold();
  return useMemo(() => {
    const rules = effectiveRules(
      data.rules,
      data.charges,
      transferPatterns(household),
      household.loanPatterns,
    );
    const items = keepLargestTransfers(
      data.transactions.map((transaction) => ({
        transaction,
        classification: classify(transaction, rules),
      })),
    );
    const toClassify = items.filter((i) => i.classification.status === 'unclassified').length;
    return { rules, items, toClassify };
  }, [household, data.rules, data.charges, data.transactions]);
}

/**
 * Libellé d'une destination de classement. Pour un virement, avec la date de
 * l'opération, le mois de budget est précisé s'il n'est pas celui de l'opération.
 */
export function useTargetLabel(): (target: ManualTarget, date?: string) => string {
  const { data, members } = useHousehold();
  return useCallback(
    function label(target: ManualTarget, date?: string): string {
      if (target.kind === 'ignore') return 'Ignorée';
      if (target.kind === 'loan') return 'Prêt immobilier';
      if (target.kind === 'split') {
        return target.parts.map((p) => `${label(p.target)} ${formatEuro(p.amount)}`).join(' · ');
      }
      if (target.kind === 'transfer') {
        const name = members.find((m) => m.id === target.memberId)?.name ?? 'un ancien membre';
        const month = date === undefined ? undefined : transferMonth(date, target);
        return month && !date?.startsWith(month)
          ? `Virement de ${name} · budget de ${formatMonth(month)}`
          : `Virement de ${name}`;
      }
      if (target.kind === 'charge') {
        return data.charges.find((c) => c.id === target.id)?.label ?? 'Charge supprimée';
      }
      return data.categories.find((c) => c.id === target.id)?.name ?? 'Catégorie supprimée';
    },
    [data.categories, data.charges, members],
  );
}

/**
 * Montant qui compte en dépense ou en entrée : sans les parts ignorées
 * (mouvement interne, avance pour un tiers…). Signé, comme l'opération.
 */
export function countedAmount(item: ClassifiedTransaction): number {
  const cents = allocations(item.transaction, item.classification)
    .filter((a) => a.target?.kind !== 'ignore')
    .reduce((sum, a) => sum + Math.round(a.amount * 100), 0);
  return cents / 100;
}
