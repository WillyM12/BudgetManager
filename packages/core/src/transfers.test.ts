import type { BankTransaction } from './bank.ts';
import {
  classify,
  effectiveRules,
  manualFromDoc,
  manualToDoc,
  transferMonth,
  type Classification,
  type ClassifiedInput,
  type Rule,
} from './classify.ts';
import { monthReview } from './review.ts';
import { keepLargestTransfers, loanDebits, memberTransfers } from './transfers.ts';

const A = 'uid-membre-a';
const B = 'uid-membre-b';
const PATTERNS = [
  { memberId: A, pattern: 'CAMILLE' },
  { memberId: B, pattern: 'DOMINIQUE BUDGET' },
];

const tx = (id: string, date: string, label: string, amount: number): ClassifiedInput => ({
  id,
  date,
  label,
  amount,
  currency: 'EUR',
});

describe('reconnaissance des virements des membres', () => {
  it('passe avant toute règle du foyer, et seulement pour un crédit', () => {
    const ignore: Rule = {
      id: 'r1',
      pattern: 'VIR CAMILLE DURAND BUDGET COMMUN',
      direction: 'any',
      target: { kind: 'ignore' },
    };
    const rules = effectiveRules([ignore], [], PATTERNS);
    expect(rules.map((r) => r.id)).toEqual([
      'virement:uid-membre-b',
      'virement:uid-membre-a',
      'r1',
    ]);

    expect(
      classify(tx('a', '2026-12-28', 'VIR CAMILLE DURAND BUDGET COMMUN', 1980), rules),
    ).toEqual({
      status: 'rule',
      ruleId: 'virement:uid-membre-a',
      target: { kind: 'transfer', memberId: A },
    });
    // Un débit au même nom n'est pas un virement vers le compte joint.
    expect(
      classify(tx('b', '2026-12-28', 'VIR CAMILLE DURAND BUDGET COMMUN', -50), rules),
    ).toMatchObject({ ruleId: 'r1' });
    // Motif précis : un virement ponctuel sans le motif reste à classer.
    expect(classify(tx('c', '2026-12-10', 'VIR DOMINIQUE MARTIN', 30), rules)).toEqual({
      status: 'unclassified',
    });
  });

  it('ignore un mot vide (reconnaissance désactivée)', () => {
    expect(effectiveRules([], [], [{ memberId: A, pattern: '  ' }])).toEqual([]);
  });
});

describe('mois de budget d’un virement', () => {
  const transfer = { kind: 'transfer' as const, memberId: A };

  it('compte pour le mois suivant à partir du 20', () => {
    expect(transferMonth('2026-12-19', transfer)).toBe('2026-12');
    expect(transferMonth('2026-12-20', transfer)).toBe('2027-01');
    expect(transferMonth('2026-11-28', transfer)).toBe('2026-12');
  });

  it('suit le mois choisi à la main', () => {
    expect(transferMonth('2026-12-28', { ...transfer, month: '2026-12' })).toBe('2026-12');
  });
});

describe('virement classé à la main', () => {
  it('s’enregistre avec ou sans mois de budget', () => {
    const plain = { kind: 'transfer' as const, memberId: A };
    const forced = { ...plain, month: '2027-01' as const };
    expect(manualToDoc(plain)).toEqual({ kind: 'transfer', memberId: A });
    expect(manualToDoc(forced)).toEqual({ kind: 'transfer', memberId: A, month: '2027-01' });
    expect(manualFromDoc(manualToDoc(plain))).toEqual(plain);
    expect(manualFromDoc(manualToDoc(forced))).toEqual(forced);
  });

  it('refuse un document invalide', () => {
    expect(manualFromDoc({ kind: 'transfer' })).toBeUndefined();
    expect(manualFromDoc({ kind: 'transfer', memberId: '' })).toBeUndefined();
    expect(manualFromDoc({ kind: 'transfer', memberId: A, month: '2027-13' })).toBeUndefined();
    expect(manualFromDoc({ kind: 'transfer', memberId: A, month: 202701 })).toBeUndefined();
  });
});

describe('rapprochement des virements du mois', () => {
  const item = (
    transaction: BankTransaction,
    classification: Classification,
  ): { transaction: BankTransaction; classification: Classification } => ({
    transaction,
    classification,
  });
  const auto = (memberId: string): Classification => ({
    status: 'rule',
    ruleId: `virement:${memberId}`,
    target: { kind: 'transfer', memberId },
  });
  const expected = [
    { memberId: A, amount: 1980 },
    { memberId: B, amount: 1080 },
  ];

  it('additionne les virements de chacun pour le mois de budget qu’ils financent', () => {
    const items = [
      item(tx('a1', '2026-11-28', 'VIR CAMILLE', 1500), auto(A)),
      item(tx('a2', '2026-12-03', 'VIR CAMILLE', 480), auto(A)),
      // Pour janvier : ne compte pas en décembre.
      item(tx('a3', '2026-12-27', 'VIR CAMILLE', 1980), auto(A)),
      // Fait le 22 novembre mais rattaché à la main à novembre.
      item(tx('b1', '2026-11-22', 'VIR DOMINIQUE', 1080), {
        status: 'manual',
        target: { kind: 'transfer', memberId: B, month: '2026-11' },
      }),
      item(tx('b2', '2026-12-02', 'VIR DOMINIQUE', 1000), auto(B)),
      item(tx('c', '2026-12-05', 'CB SUPERMARCHE', -54.2), { status: 'unclassified' }),
    ];

    expect(memberTransfers('2026-12', expected, items)).toEqual([
      {
        memberId: A,
        expected: 1980,
        received: 1980,
        dates: ['2026-11-28', '2026-12-03'],
        status: 'received',
      },
      { memberId: B, expected: 1080, received: 1000, dates: ['2026-12-02'], status: 'partial' },
    ]);
    expect(memberTransfers('2026-10', expected, items).map((m) => m.status)).toEqual([
      'missing',
      'missing',
    ]);
  });

  it('reste hors du bilan des dépenses', () => {
    const review = monthReview({
      month: '2026-12',
      categories: [],
      charges: [],
      items: [item(tx('a', '2026-12-03', 'VIR CAMILLE', 1980), auto(A))],
    });
    expect(review).toMatchObject({ lines: [], ignored: 0, toClassify: { count: 0, spent: 0 } });
  });
});

describe('virement principal du mois', () => {
  const auto = (memberId: string): Classification => ({
    status: 'rule',
    ruleId: `virement:${memberId}`,
    target: { kind: 'transfer', memberId },
  });
  const entry = (t: BankTransaction, classification: Classification) => ({
    transaction: t,
    classification,
  });

  it('ne garde que le plus gros virement reconnu de chacun par mois de budget', () => {
    const monthly = entry(tx('a1', '2026-12-02', 'VIR CAMILLE', 1747), auto(A));
    const refund = entry(tx('a2', '2026-12-06', 'VIR CAMILLE', 54), auto(A));
    const before = entry(tx('a3', '2026-12-09', 'VIR CAMILLE', 27), auto(A));
    // Pour janvier : un autre mois de budget, gardé.
    const january = entry(tx('a4', '2026-12-27', 'VIR CAMILLE', 30), auto(A));
    const other = entry(tx('b1', '2026-12-03', 'VIR DOMINIQUE', 20), auto(B));
    const manual = entry(tx('a5', '2026-12-10', 'VIR CAMILLE', 10), {
      status: 'manual',
      target: { kind: 'transfer', memberId: A },
    });
    const purchase = entry(tx('c', '2026-12-04', 'CB SUPERMARCHE', -40), {
      status: 'unclassified',
    });

    const kept = keepLargestTransfers([refund, monthly, before, january, other, manual, purchase]);
    expect(kept.map((i) => i.classification.status)).toEqual([
      'unclassified',
      'rule',
      'unclassified',
      'rule',
      'rule',
      'manual',
      'unclassified',
    ]);
    expect(kept[1]).toBe(monthly);
  });
});

describe('prélèvements du prêt immobilier', () => {
  const LOANS = ['ECH PRET 03', 'ECH PRET 02'];

  it('sont reconnus avant les règles du foyer, en débit seulement', () => {
    const rules = effectiveRules(
      [{ id: 'r1', pattern: 'ECH PRET', direction: 'any', target: { kind: 'ignore' } }],
      [],
      [],
      LOANS,
    );
    expect(classify(tx('p', '2026-12-05', 'ECH PRET 03 CAP', -1185.7), rules)).toEqual({
      status: 'rule',
      ruleId: 'pret:0',
      target: { kind: 'loan' },
    });
    expect(classify(tx('q', '2026-12-05', 'ECH PRET 03 REGUL', 10), rules)).toMatchObject({
      ruleId: 'r1',
    });
  });

  it('s’enregistrent à la main', () => {
    expect(manualToDoc({ kind: 'loan' })).toEqual({ kind: 'loan' });
    expect(manualFromDoc({ kind: 'loan' })).toEqual({ kind: 'loan' });
  });

  it('s’additionnent par mois, et ont leur ligne dans le bilan', () => {
    const loan: Classification = { status: 'rule', ruleId: 'pret:0', target: { kind: 'loan' } };
    const items = [
      { transaction: tx('p1', '2026-11-06', 'ECH PRET 03', -1185.7), classification: loan },
      { transaction: tx('p2', '2026-11-06', 'ECH PRET 02', -258.13), classification: loan },
      { transaction: tx('p3', '2026-12-05', 'ECH PRET 03', -1185.7), classification: loan },
      {
        transaction: tx('c', '2026-12-04', 'CB SUPERMARCHE', -40),
        classification: { status: 'unclassified' } as Classification,
      },
    ];
    expect(loanDebits(items)).toEqual(
      new Map([
        ['2026-11', 1443.83],
        ['2026-12', 1185.7],
      ]),
    );

    const review = (month: '2026-11' | '2026-12' | '2027-01', loanPayment?: number) =>
      monthReview({
        month,
        categories: [],
        charges: [],
        items,
        ...(loanPayment === undefined ? {} : { loanPayment }),
      }).loan;
    expect(review('2026-12', 1443.83)).toEqual({ planned: 1443.83, paid: 1185.7, status: 'ok' });
    expect(review('2026-11', 1400)).toEqual({ planned: 1400, paid: 1443.83, status: 'over' });
    expect(review('2027-01')).toBeNull();
  });
});
