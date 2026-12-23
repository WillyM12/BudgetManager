/**
 * Rapprochement des virements des membres vers le compte joint (spec §5.4) :
 * pour un mois de budget, ce que chacun a versé face à ce qui était attendu.
 * Un virement fait à partir du 20 finance le budget du mois suivant
 * (`transferMonth`).
 */
import type { BankTransaction } from './bank.ts';
import { allocations, transferMonth, type Classification } from './classify.ts';
import type { MonthKey } from './month.ts';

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

const cents = (amount: number) => Math.round(amount * 100);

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
