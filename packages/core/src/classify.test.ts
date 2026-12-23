import { bankTransactionFromDoc } from './bank.ts';
import {
  classify,
  effectiveRules,
  normalize,
  ruleCounts,
  ruleFromDoc,
  ruleToDoc,
  suggestPattern,
  suggestTarget,
  targetFromDoc,
  type ClassifiedInput,
  type Rule,
} from './classify.ts';
import type { Charge } from './model.ts';

const tx = (id: string, label: string, amount: number, extra: Partial<ClassifiedInput> = {}) => ({
  id,
  date: '2026-12-03',
  label,
  amount,
  currency: 'EUR',
  ...extra,
});

const charge = (id: string, bankPattern?: string): Charge => ({
  id,
  label: id,
  categoryId: 'cat-logement',
  periodicity: 'monthly',
  owner: 'common',
  payer: 'joint',
  versions: [{ from: '2026-01', amount: 40 }],
  ...(bankPattern === undefined ? {} : { bankPattern }),
});

const rule = (id: string, pattern: string, extra: Partial<Rule> = {}): Rule => ({
  id,
  pattern,
  direction: 'any',
  target: { kind: 'category', id: 'cat-courses' },
  ...extra,
});

describe('classement', () => {
  const rules = effectiveRules(
    [
      rule('courses', 'supermarché'),
      rule('centre', 'SUPERMARCHE DU CENTRE', { target: { kind: 'category', id: 'cat-bio' } }),
      rule('virements', 'VIR CAMILLE', { direction: 'credit', target: { kind: 'ignore' } }),
      rule('vide', '  '),
    ],
    [charge('assurance', 'ASSURANCE HABITATION'), charge('sans-motif')],
  );

  it('applique la règle la plus précise, sans tenir compte de la casse ni des accents', () => {
    expect(classify(tx('a', 'CB SUPERMARCHE DU CENTRE 03/12', -84), rules)).toEqual({
      status: 'rule',
      target: { kind: 'category', id: 'cat-bio' },
      ruleId: 'centre',
    });
    expect(classify(tx('b', 'cb  Supermarché  Nord', -12), rules)).toMatchObject({
      ruleId: 'courses',
    });
  });

  it('reconnaît le motif bancaire d’une charge, remboursement compris', () => {
    expect(classify(tx('c', 'PRLV ASSURANCE HABITATION', -38.5), rules)).toEqual({
      status: 'rule',
      target: { kind: 'charge', id: 'assurance' },
      ruleId: 'charge:assurance',
    });
    expect(classify(tx('d', 'REMB ASSURANCE HABITATION', 20), rules)).toMatchObject({
      ruleId: 'charge:assurance',
    });
  });

  it('respecte le sens de la règle et le classement manuel', () => {
    expect(classify(tx('e', 'VIR CAMILLE', 1980), rules)).toMatchObject({ ruleId: 'virements' });
    expect(classify(tx('f', 'VIR CAMILLE', -50), rules)).toEqual({ status: 'unclassified' });
    const manual = { kind: 'category', id: 'cat-sante' } as const;
    expect(classify(tx('g', 'CB SUPERMARCHE', -5, { manual }), rules)).toEqual({
      status: 'manual',
      target: manual,
    });
    const debit = effectiveRules([rule('d', 'PHARMACIE', { direction: 'debit' })], []);
    expect(classify(tx('h', 'PHARMACIE', -9), debit)).toMatchObject({ ruleId: 'd' });
    expect(classify(tx('i', 'PHARMACIE', 9), debit)).toEqual({ status: 'unclassified' });
  });

  it('compte les opérations classées par chaque règle', () => {
    const counts = ruleCounts(
      [
        tx('1', 'SUPERMARCHE NORD', -1),
        tx('2', 'SUPERMARCHE SUD', -1),
        tx('3', 'SUPERMARCHE SUD', -1, { manual: { kind: 'ignore' } }),
        tx('4', 'BOULANGERIE', -1),
      ],
      rules,
    );
    expect([...counts]).toEqual([['courses', 2]]);
  });
});

describe('suggestions', () => {
  it('proposent un motif à partir du libellé', () => {
    expect(suggestPattern('CB SUPERMARCHE DU CENTRE 03/12')).toBe('SUPERMARCHE DU CENTRE');
    expect(suggestPattern('VIR INST DE CAMILLE')).toBe('CAMILLE');
    expect(suggestPattern('PRLV ASSURANCE DE LA MAISON')).toBe('ASSURANCE DE LA MAISON');
    expect(suggestPattern('CB PAYPAL*NETFLIX X')).toBe('PAYPAL*NETFLIX');
    expect(suggestPattern('PRLV SEPA Énergie Plus FR12ZZZ123 ECH/051226')).toBe('ENERGIE PLUS');
    expect(suggestPattern('CARTE X1234 12/12 BOULANGERIE DES HALLES PARIS 2')).toBe(
      'BOULANGERIE DES HALLES PARIS',
    );
    expect(suggestPattern('CB ABC DEF GHI JKL')).toBe('ABC DEF GHI');
    expect(suggestPattern('CB 12/12')).toBe('');
  });

  it('reprennent le classement manuel d’une opération semblable', () => {
    const history = [
      tx('old', 'CB BOULANGERIE 01/12', -4, { manual: { kind: 'category', id: 'cat-courses' } }),
      tx('other', 'CB PHARMACIE 01/12', -4),
    ];
    expect(suggestTarget(tx('new', 'CB BOULANGERIE 05/12', -3), history)).toEqual({
      kind: 'category',
      id: 'cat-courses',
    });
    expect(suggestTarget(tx('p', 'CB PHARMACIE 05/12', -3), history)).toBeUndefined();
    expect(suggestTarget(tx('q', 'CB 05/12', -3), history)).toBeUndefined();
  });
});

describe('documents', () => {
  it('font l’aller-retour des règles et refusent les invalides', () => {
    const r = rule('r', 'PHARMACIE', { direction: 'debit', target: { kind: 'charge', id: 'c' } });
    expect(ruleFromDoc('r', ruleToDoc(r))).toEqual(r);
    const ignore = rule('i', 'VIR', { target: { kind: 'ignore' } });
    expect(ruleFromDoc('i', ruleToDoc(ignore))).toEqual(ignore);
    expect(ruleFromDoc('x', { pattern: 'A', direction: '?', target: { kind: 'ignore' } })).toEqual({
      id: 'x',
      pattern: 'A',
      direction: 'any',
      target: { kind: 'ignore' },
    });
    expect(() => ruleFromDoc('x', { pattern: ' ', target: { kind: 'ignore' } })).toThrow('Motif');
    expect(() => ruleFromDoc('x', { pattern: 'A', target: { kind: 'category' } })).toThrow(
      'Destination',
    );
    expect(targetFromDoc(null)).toBeUndefined();
    expect(targetFromDoc({ kind: 'autre', id: 'x' })).toBeUndefined();
  });

  it('lisent le classement manuel d’une opération', () => {
    expect(
      bankTransactionFromDoc('t', {
        date: '2026-12-03',
        amount: -1,
        manual: { kind: 'charge', id: 'c' },
      }).manual,
    ).toEqual({ kind: 'charge', id: 'c' });
    expect(normalize('  Été   à  Noël ')).toBe('ETE A NOEL');
  });
});
