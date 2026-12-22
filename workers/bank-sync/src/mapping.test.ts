import type { EbTransaction } from './enablebanking.ts';
import { toBankTransactions } from './mapping.ts';

const base: EbTransaction = {
  transaction_amount: { amount: '12.50', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  status: 'BOOK',
  booking_date: '2026-12-03',
  remittance_information: ['BOULANGERIE'],
};

describe('conversion des opérations', () => {
  it('garde les opérations comptabilisées, signe les débits, distingue les doublons', async () => {
    const result = await toBankTransactions([
      base,
      base,
      { ...base, status: 'PDNG' },
      { ...base, booking_date: null, value_date: null, transaction_date: null },
      { ...base, transaction_amount: { amount: 'x', currency: 'EUR' } },
    ]);
    expect(result.map((t) => [t.amount, t.label])).toEqual([
      [-12.5, 'BOULANGERIE'],
      [-12.5, 'BOULANGERIE'],
    ]);
    expect(result[0]?.id).not.toBe(result[1]?.id);
    // Même opération, même identifiant d'une synchronisation à l'autre.
    expect((await toBankTransactions([base]))[0]?.id).toBe(result[0]?.id);
  });

  it('prend la référence de la banque, et le nom du tiers sans libellé', async () => {
    const [credit, debit] = await toBankTransactions([
      {
        ...base,
        entry_reference: 'R1',
        credit_debit_indicator: 'CRDT',
        remittance_information: null,
        debtor: { name: ' EMPLOYEUR ' },
      },
      {
        ...base,
        transaction_id: 'T9',
        remittance_information: [],
        creditor: null,
        value_date: '2026-12-04T00:00:00',
        booking_date: null,
      },
    ]);
    expect(credit).toMatchObject({ amount: 12.5, label: 'EMPLOYEUR' });
    expect(debit).toMatchObject({ label: '', date: '2026-12-04' });
    expect(
      (
        await toBankTransactions([{ ...base, entry_reference: 'R1', amount: 1 } as EbTransaction])
      )[0]?.id,
    ).toBe(credit?.id);
  });
});
