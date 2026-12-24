import {
  bankConnectionFromDoc,
  bankTransactionFromDoc,
  bankTransactionToDoc,
  consentDaysLeft,
  maskIban,
} from './bank.ts';

describe('opérations bancaires', () => {
  it('font l’aller-retour et refusent les données invalides', () => {
    const transaction = {
      id: 't',
      date: '2026-12-03',
      label: 'CB SUPERMARCHE',
      amount: -54.2,
      currency: 'EUR',
    };
    expect(bankTransactionFromDoc('t', bankTransactionToDoc(transaction))).toEqual(transaction);
    expect(bankTransactionFromDoc('t', { date: '2026-12-03', amount: 10 })).toEqual({
      id: 't',
      date: '2026-12-03',
      label: '',
      amount: 10,
      currency: 'EUR',
    });
    expect(() => bankTransactionFromDoc('t', { date: '03/12/2026', amount: 1 })).toThrow('Date');
    expect(() => bankTransactionFromDoc('t', { date: '2026-12-03', amount: '1' })).toThrow(
      'Montant',
    );
  });
});

describe('connexion bancaire', () => {
  it('lit l’état, avec des valeurs sûres par défaut', () => {
    expect(
      bankConnectionFromDoc({
        status: 'active',
        accountName: 'Compte joint',
        ibanMasked: '•••• 1234',
        validUntil: '2027-06-20T00:00:00Z',
        lastSyncAt: '2026-12-22T07:00:00Z',
        balance: 2310.45,
        balanceDate: '2026-12-22',
      }),
    ).toEqual({
      status: 'active',
      accountName: 'Compte joint',
      ibanMasked: '•••• 1234',
      validUntil: '2027-06-20T00:00:00Z',
      lastSyncAt: '2026-12-22T07:00:00Z',
      balance: { amount: 2310.45, date: '2026-12-22' },
    });
    // Solde sans date valide : ignoré.
    expect(
      bankConnectionFromDoc({ status: 'active', balance: 10, balanceDate: 'hier' }),
    ).not.toHaveProperty('balance');
    expect(
      bankConnectionFromDoc({ status: 'active', balance: Infinity, balanceDate: '2026-12-22' }),
    ).not.toHaveProperty('balance');
    expect(bankConnectionFromDoc({ status: 'inconnu', lastError: 'refus' })).toEqual({
      status: 'error',
      accountName: '',
      ibanMasked: '',
      validUntil: '',
      lastError: 'refus',
    });
  });

  it('compte les jours avant la fin de l’autorisation', () => {
    const connection = bankConnectionFromDoc({
      status: 'active',
      validUntil: '2027-01-06T12:00:00Z',
    });
    expect(consentDaysLeft(connection, new Date('2026-12-22T12:00:00Z'))).toBe(15);
    expect(consentDaysLeft({ ...connection, validUntil: '' }, new Date())).toBe(0);
  });

  it('masque l’IBAN', () => {
    expect(maskIban('FR76 3000 6000 0112 3456 7890 189')).toBe('•••• 0189');
    expect(maskIban('FR')).toBe('••••');
  });
});
