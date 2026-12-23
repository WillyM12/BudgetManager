/**
 * Rapprochement des virements des membres vers le compte joint (spec §5.4) :
 * pour un mois de budget, ce que chacun a versé face à ce qui était attendu.
 * Un virement fait à partir du 20 finance le budget du mois suivant
 * (`transferMonth`).
 */
import type { BankTransaction } from './bank.ts';
import { allocations, transferMonth, type Classification } from './classify.ts';
import { addMonths, type MonthKey } from './month.ts';

/**
 * Seul le plus gros virement reconnu au libellé compte comme le virement du
 * mois d'un membre : les autres (remboursement d'une dépense, complément)
 * redeviennent à classer. Un virement classé à la main compte toujours.
 */
export function keepLargestTransfers<
  T extends { readonly transaction: BankTransaction; readonly classification: Classification },
>(items: readonly T[]): T[] {
  const largest = new Map<string, BankTransaction>();
  for (const { transaction, classification } of items) {
    if (classification.status !== 'rule' || classification.target.kind !== 'transfer') continue;
    const key = `${classification.target.memberId}|${transferMonth(transaction.date, classification.target)}`;
    const best = largest.get(key);
    if (!best || transaction.amount > best.amount) largest.set(key, transaction);
  }
  return items.map((item) => {
    const { transaction, classification } = item;
    if (classification.status !== 'rule' || classification.target.kind !== 'transfer') return item;
    const key = `${classification.target.memberId}|${transferMonth(transaction.date, classification.target)}`;
    return largest.get(key) === transaction
      ? item
      : { ...item, classification: { status: 'unclassified' } };
  });
}

/**
 * Prélèvements du prêt immobilier par mois (positifs), parts de répartition
 * comprises. Ils fixent la mensualité du budget suivant (`assembleMonth`).
 */
export function loanDebits(
  items: readonly {
    readonly transaction: BankTransaction;
    readonly classification: Classification;
  }[],
): Map<MonthKey, number> {
  const debits = new Map<MonthKey, number>();
  for (const { transaction, classification } of items) {
    for (const { target, amount } of allocations(transaction, classification)) {
      if (target?.kind !== 'loan') continue;
      const month = addMonths(transaction.date.slice(0, 7), 0);
      debits.set(month, (debits.get(month) ?? 0) - cents(amount));
    }
  }
  return new Map([...debits].map(([month, total]) => [month, total / 100]));
}

const cents = (amount: number) => Math.round(amount * 100);

/** Versé en entier (ou plus), en partie, ou rien encore. */
export type TransferStatus = 'received' | 'partial' | 'missing';

export interface MemberTransfers {
  readonly memberId: string;
  readonly expected: number;
  readonly received: number;
  /** Dates des virements comptés, de la plus ancienne à la plus récente. */
  readonly dates: readonly string[];
  readonly status: TransferStatus;
}

export function memberTransfers(
  month: MonthKey,
  expected: readonly { readonly memberId: string; readonly amount: number }[],
  items: readonly {
    readonly transaction: BankTransaction;
    readonly classification: Classification;
  }[],
): MemberTransfers[] {
  const received = new Map<string, { cents: number; dates: string[] }>();
  for (const { transaction, classification } of items) {
    for (const { target, amount } of allocations(transaction, classification)) {
      if (target?.kind !== 'transfer') continue;
      if (transferMonth(transaction.date, target) !== month) continue;
      const entry = received.get(target.memberId) ?? { cents: 0, dates: [] };
      received.set(target.memberId, {
        cents: entry.cents + cents(amount),
        dates: [...entry.dates, transaction.date],
      });
    }
  }
  return expected.map(({ memberId, amount }) => {
    const entry = received.get(memberId) ?? { cents: 0, dates: [] };
    const status: TransferStatus =
      entry.cents >= cents(amount) ? 'received' : entry.cents > 0 ? 'partial' : 'missing';
    return {
      memberId,
      expected: amount,
      received: entry.cents / 100,
      dates: entry.dates.toSorted(),
      status,
    };
  });
}
