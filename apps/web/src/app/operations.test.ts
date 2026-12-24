import type { BankTransaction, Charge, Classification } from '@budget/core';
import {
  activeFilterCount,
  filteredAmount,
  filterOperations,
  filtersFromParams,
  filtersToSearch,
  groupByDay,
} from './operations';

const tx = (id: string, date: string, label: string, amount: number): BankTransaction => ({
  id,
  date,
  label,
  amount,
  currency: 'EUR',
});
const item = (t: BankTransaction, classification: Classification) => ({
  transaction: t,
  classification,
});
const rule = (target: Extract<Classification, { status: 'rule' }>['target']): Classification => ({
  status: 'rule',
  ruleId: 'r',
  target,
});

const charges: Charge[] = [
  {
    id: 'courses',
    label: 'Courses',
    categoryId: 'vie',
    periodicity: 'monthly',
    owner: 'common',
    payer: 'joint',
    versions: [{ from: '2026-01', amount: 500 }],
  },
];

const supermarket = item(tx('a', '2026-12-03', 'CB SUPERMARCHÉ', -60), {
  status: 'manual',
  target: {
    kind: 'split',
    parts: [
      { target: { kind: 'charge', id: 'courses' }, amount: 40 },
      { target: { kind: 'category', id: 'enfant' }, amount: 15 },
      { target: { kind: 'ignore' }, amount: 5 },
    ],
  },
});
const bakery = item(tx('b', '2026-12-05', 'CB Boulangerie', -4.8), { status: 'unclassified' });
const transfer = item(
  tx('c', '2026-12-02', 'VIR CAMILLE', 1980),
  rule({ kind: 'transfer', memberId: 'x' }),
);
const loan = item(tx('d', '2026-12-06', 'ECH PRET', -900), rule({ kind: 'loan' }));
const savings = item(tx('e', '2026-12-07', 'VIR LIVRET', -100), rule({ kind: 'ignore' }));
const pharmacy = item(
  tx('f', '2026-11-28', 'PHARMACIE', -12),
  rule({ kind: 'category', id: 'enfant' }),
);
const all = [supermarket, bakery, transfer, loan, savings, pharmacy];

const ids = (list: readonly { transaction: BankTransaction }[]) =>
  list.map((i) => i.transaction.id);

describe('filtres des opérations', () => {
  it('se lisent dans l’adresse et s’y réécrivent', () => {
    const params = new URLSearchParams(
      'filtre=classees&sens=debit&poste=categorie:vie&q=%20carre%20&du=2026-11-01&au=2026-12-31',
    );
    const filters = filtersFromParams(params, '2026-12');
    expect(filters).toEqual({
      period: { from: '2026-11-01', to: '2026-12-31' },
      status: 'classees',
      direction: 'debit',
      target: { kind: 'category', id: 'vie' },
      query: 'carre',
    });
    expect(filtersToSearch(filters)).toBe(
      '?filtre=classees&sens=debit&poste=categorie%3Avie&q=carre&du=2026-11-01&au=2026-12-31',
    );
    expect(activeFilterCount(filters)).toBe(4);

    // Valeurs inconnues ignorées ; sans dates, le mois affiché.
    const loose = filtersFromParams(
      new URLSearchParams('filtre=x&sens=y&poste=autre:z&au=2026-12-10&q=%20'),
      '2026-12',
    );
    expect(loose).toEqual({ period: { to: '2026-12-10' } });
    expect(filtersToSearch(loose)).toBe('?au=2026-12-10');
    expect(
      filtersFromParams(new URLSearchParams('du=2026-12-01&poste=charge:'), '2026-12'),
    ).toEqual({
      period: { from: '2026-12-01' },
    });
    const plain = filtersFromParams(new URLSearchParams('poste=charge:courses'), '2026-12');
    expect(plain).toEqual({
      period: { month: '2026-12' },
      target: { kind: 'charge', id: 'courses' },
    });
    expect(filtersToSearch(plain)).toBe('?poste=charge%3Acourses');
    expect(filtersToSearch({ period: { month: '2026-12' } })).toBe('');
    expect(activeFilterCount({ period: { month: '2026-12' }, query: 'x' })).toBe(0);
  });

  it('retiennent la période, le statut et le sens', () => {
    expect(ids(filterOperations(all, { period: { month: '2026-12' } }, charges))).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
    const range = { period: { from: '2026-11-28', to: '2026-12-03' } };
    expect(ids(filterOperations(all, range, charges))).toEqual(['a', 'c', 'f']);
    const dec = { month: '2026-12' } as const;
    const by = (status: Parameters<typeof filterOperations>[1]['status']) =>
      ids(filterOperations(all, { period: dec, ...(status ? { status } : {}) }, charges));
    expect(by('a-classer')).toEqual(['b']);
    expect(by('classees')).toEqual(['a']);
    expect(by('ignorees')).toEqual(['e']);
    expect(by('virements')).toEqual(['c']);
    expect(by('pret')).toEqual(['d']);
    expect(ids(filterOperations(all, { period: dec, direction: 'credit' }, charges))).toEqual([
      'c',
    ]);
    expect(ids(filterOperations(all, { period: dec, direction: 'debit' }, charges))).toEqual([
      'a',
      'b',
      'd',
      'e',
    ]);
  });

  it('cherchent dans le libellé sans tenir compte des accents ni de la casse', () => {
    const find = (query: string) =>
      ids(filterOperations(all, { period: { month: '2026-12' }, query }, charges));
    expect(find('supermarche')).toEqual(['a']);
    expect(find('BOULANG')).toEqual(['b']);
  });

  it('retiennent une catégorie, charges et parts comprises, et n’en comptent que la part', () => {
    const period = { from: '2026-11-01' };
    const life = { kind: 'category', id: 'vie' } as const;
    const child = { kind: 'category', id: 'enfant' } as const;
    const groceries = { kind: 'charge', id: 'courses' } as const;
    expect(ids(filterOperations(all, { period, target: life }, charges))).toEqual(['a']);
    expect(ids(filterOperations(all, { period, target: child }, charges))).toEqual(['a', 'f']);
    expect(ids(filterOperations(all, { period, target: groceries }, charges))).toEqual(['a']);

    expect(filteredAmount(supermarket, undefined, charges)).toBe(-55);
    expect(filteredAmount(supermarket, life, charges)).toBe(-40);
    expect(filteredAmount(supermarket, child, charges)).toBe(-15);
    expect(filteredAmount(supermarket, groceries, charges)).toBe(-40);
    expect(filteredAmount(pharmacy, groceries, charges)).toBe(0);
    expect(filteredAmount(bakery, child, charges)).toBe(0);
  });

  it('se groupent par jour, du plus récent au plus ancien', () => {
    expect(groupByDay([pharmacy, bakery, supermarket]).map(([day]) => day)).toEqual([
      '2026-12-05',
      '2026-12-03',
      '2026-11-28',
    ]);
  });
});
