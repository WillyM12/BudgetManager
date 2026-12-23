/** Conversion des opérations Enable Banking en opérations du compte joint. */
import type { BankTransaction } from '@budget/core';
import type { EbTransaction } from './enablebanking.ts';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function label(tx: EbTransaction): string {
  const remittance = (tx.remittance_information ?? []).join(' ').replace(/\s+/g, ' ').trim();
  if (remittance) return remittance;
  const party = tx.credit_debit_indicator === 'DBIT' ? tx.creditor?.name : tx.debtor?.name;
  return party?.trim() ?? '';
}

/**
 * Opérations comptabilisées uniquement (les opérations en attente changent ou
 * disparaissent). L'identifiant est stable d'une synchronisation à l'autre :
 * la référence de la banque si elle existe ; sinon le contenu de l'opération,
 * numéroté pour distinguer deux opérations identiques le même jour.
 */
export async function toBankTransactions(
  transactions: readonly EbTransaction[],
): Promise<BankTransaction[]> {
  const seen = new Map<string, number>();
  const result: BankTransaction[] = [];
  for (const tx of transactions) {
    if (tx.status !== 'BOOK') continue;
    const date = tx.booking_date ?? tx.value_date ?? tx.transaction_date;
    const value = Number(tx.transaction_amount.amount);
    if (!date || !Number.isFinite(value)) continue;
    const amount = tx.credit_debit_indicator === 'DBIT' ? -Math.abs(value) : Math.abs(value);
    const text = label(tx);
    const reference = tx.entry_reference ?? tx.transaction_id;
    let key: string;
    if (reference) {
      key = `ref:${reference}`;
    } else {
      const content = `${date}|${String(amount)}|${text}`;
      const occurrence = (seen.get(content) ?? 0) + 1;
      seen.set(content, occurrence);
      key = `${content}|${String(occurrence)}`;
    }
    result.push({
      id: (await sha256(key)).slice(0, 24),
      date: date.slice(0, 10),
      label: text,
      amount,
      currency: tx.transaction_amount.currency,
    });
  }
  return result;
}
