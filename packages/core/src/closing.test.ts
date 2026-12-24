import type { BankTransaction } from './bank.ts';
import {
  closingFromDoc,
  closingToDoc,
  isClosable,
  jointBalanceAt,
  lastDayOfMonth,
  mealVouchersUsed,
  previousCardBalances,
  totalMealVouchersUsed,
  type MonthClosing,
} from './closing.ts';
import type { Charge } from './model.ts';
import { monthReview } from './review.ts';

const A = 'uid-membre-a';
const B = 'uid-membre-b';

const tx = (date: string, amount: number): BankTransaction => ({
  id: `${date}-${String(amount)}`,
  date,
  label: 'OPERATION',
  amount,
  currency: 'EUR',
});

describe('clôture du mois', () => {
  it('se fait une fois le mois terminé', () => {
    expect(lastDayOfMonth('2026-11')).toBe('2026-11-30');
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29');
    expect(isClosable('2026-11', '2026-11-30')).toBe(false);
    expect(isClosable('2026-11', '2026-12-01')).toBe(true);
  });

  it('retrouve le solde du compte joint au dernier jour du mois', () => {
    const transactions = [
      tx('2026-11-28', -40), // avant la fin du mois : déjà dans le solde de fin
      tx('2026-12-02', 1500), // après : à retirer
      tx('2026-12-05', -300),
      tx('2026-12-20', -99), // après la date du solde : pas dedans
    ];
    // Solde lu le 10 décembre.
    expect(jointBalanceAt({ amount: 2000, date: '2026-12-10' }, transactions, '2026-11')).toBe(800);
    // Solde plus ancien que la fin du mois : on ajoute les opérations manquantes.
    expect(jointBalanceAt({ amount: 1000, date: '2026-11-27' }, transactions, '2026-11')).toBe(960);
  });

  it('déduit les tickets restaurant dépensés des soldes de carte', () => {
    const cards = {
      [A]: { startBalance: 35.5, received: 180, endBalance: 20 },
      [B]: { startBalance: 0, received: 0, endBalance: 0 },
    };
    expect(mealVouchersUsed(cards[A])).toBe(195.5);
    expect(totalMealVouchersUsed(cards)).toBe(195.5);
  });

  it('fait l’aller-retour en base et reprend les soldes de carte du mois précédent', () => {
    const charges: Charge[] = [
      {
        id: 'energie',
        label: 'Énergie',
        categoryId: 'vie',
        periodicity: 'yearly',
        owner: 'common',
        payer: 'joint',
        versions: [{ from: '2026-01', amount: 1200 }],
      },
    ];
    const review = monthReview({
      month: '2026-11',
      categories: [{ id: 'vie', name: 'Vie courante', order: 1, archived: false }],
      charges,
      items: [
        {
          transaction: tx('2026-11-04', -1200),
          classification: {
            status: 'rule',
            ruleId: 'r',
            target: { kind: 'charge', id: 'energie' },
          },
        },
        {
          transaction: tx('2026-11-06', -50),
          classification: { status: 'rule', ruleId: 'r', target: { kind: 'category', id: 'x' } },
        },
      ],
      loanPayment: 900,
      mealVouchers: { categoryId: 'vie', amount: 120 },
    });
    const closing: MonthClosing = {
      month: '2026-11',
      closedAt: '2026-12-02T08:00:00.000Z',
      closedBy: A,
      jointBalance: 812.4,
      mealVoucherCategoryId: 'vie',
      mealVoucherCards: { [A]: { startBalance: 0, received: 140, endBalance: 20 } },
      transfers: { [A]: { expected: 1980, received: 1980 }, [B]: { expected: 1080, received: 0 } },
      loanPayment: 900,
      review,
    };
    const back = closingFromDoc('2026-11', closingToDoc(closing));
    expect(back).toEqual({
      ...closing,
      review: {
        ...review,
        // Catégories et charges réduites à ce qu'affiche le bilan.
        lines: [
          {
            ...review.lines[0],
            category: { id: 'vie', name: 'Vie courante', order: 0, archived: false },
          },
          review.lines[1],
        ],
        yearly: [
          {
            charge: { ...charges[0], categoryId: '', versions: [] },
            yearly: 1200,
            spent: 1200,
          },
        ],
      },
    });
    expect(previousCardBalances([back], '2026-12')).toEqual({ [A]: 20 });
    expect(previousCardBalances([back], '2027-01')).toEqual({});
  });

  it('lit un document incomplet avec des valeurs sûres', () => {
    expect(() => closingFromDoc('novembre', {})).toThrow('Mois invalide');
    const empty = closingFromDoc('2026-11', {
      review: {
        lines: [{ categoryId: 'x', planned: 'beaucoup', status: 'bizarre' }, 'rien'],
        yearly: [{}],
        loan: { planned: 10, paid: 12, status: 'over' },
      },
      mealVoucherCards: { [A]: {} },
      transfers: { [A]: null },
    });
    expect(empty).toEqual({
      month: '2026-11',
      closedAt: '',
      closedBy: '',
      jointBalance: null,
      mealVoucherCategoryId: null,
      mealVoucherCards: { [A]: { startBalance: 0, received: 0, endBalance: 0 } },
      transfers: { [A]: { expected: 0, received: 0 } },
      loanPayment: 0,
      review: {
        lines: [
          {
            category: { id: 'x', name: '', order: 0, archived: false },
            planned: 0,
            spent: 0,
            status: 'ok',
          },
          { category: null, planned: 0, spent: 0, status: 'ok' },
        ],
        planned: 0,
        spent: 0,
        mealVouchers: 0,
        overCount: 0,
        yearly: [
          {
            charge: {
              id: '',
              label: '',
              categoryId: '',
              periodicity: 'yearly',
              owner: 'common',
              payer: 'joint',
              versions: [],
            },
            yearly: 0,
            spent: 0,
          },
        ],
        toClassify: { count: 0, spent: 0 },
        ignored: 0,
        loan: { planned: 10, paid: 12, status: 'over' },
      },
    });
    expect(closingFromDoc('2026-11', { review: { loan: null } }).review.loan).toBeNull();
    expect(closingFromDoc('2026-11', { review: { loan: { status: 'x' } } }).review.loan).toEqual({
      planned: 0,
      paid: 0,
      status: 'ok',
    });
  });
});
