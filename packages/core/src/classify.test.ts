import { bankTransactionFromDoc } from './bank.ts';
import {
  allocations,
  isValidSplit,
  manualFromDoc,
  manualToDoc,
  type Split,
  classify,
  effectiveRules,
  normalize,
  classificationsOfRule,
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

  it('retrouve les classements d’une règle, à garder quand elle est supprimée', () => {
    const kept = classificationsOfRule(
      [
        tx('1', 'SUPERMARCHE NORD', -1),
        tx('2', 'SUPERMARCHE SUD', -1, { manual: { kind: 'ignore' } }),
        tx('3', 'BOULANGERIE', -1),
      ],
      rules,
      'courses',
    );
    expect(kept).toEqual([
      { transactionId: '1', target: rules.find((r) => r.id === 'courses')?.target },
    ]);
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

describe('répartition', () => {
  const courses = { target: { kind: 'category', id: 'cat-courses' }, amount: 64.27 } as const;
  const enfant = { target: { kind: 'category', id: 'cat-enfant' }, amount: 20 } as const;
  const split: Split = { kind: 'split', parts: [courses, enfant] };

  it('répartit le montant signé entre les destinations', () => {
    const t = tx('a', 'CB SUPERMARCHE', -84.27, { manual: split });
    expect(allocations(t, classify(t, []))).toEqual([
      { target: { kind: 'category', id: 'cat-courses' }, amount: -64.27 },
      { target: { kind: 'category', id: 'cat-enfant' }, amount: -20 },
    ]);
    const credit = tx('b', 'REMBOURSEMENT', 84.27, { manual: split });
    expect(allocations(credit, classify(credit, [])).map((a) => a.amount)).toEqual([64.27, 20]);
  });

  it('laisse non classé ce que la répartition ne couvre pas', () => {
    const t = tx('a', 'CB SUPERMARCHE', -100, { manual: split });
    expect(allocations(t, classify(t, [])).at(-1)).toEqual({ target: null, amount: -15.73 });
    expect(allocations(tx('u', 'X', -5), { status: 'unclassified' })).toEqual([
      { target: null, amount: -5 },
    ]);
    expect(allocations(tx('i', 'X', -5), { status: 'manual', target: { kind: 'ignore' } })).toEqual(
      [{ target: { kind: 'ignore' }, amount: -5 }],
    );
  });

  it('est valide si ses parts positives couvrent exactement le montant', () => {
    expect(isValidSplit(split, -84.27)).toBe(true);
    expect(isValidSplit(split, -84.28)).toBe(false);
    expect(isValidSplit({ kind: 'split', parts: split.parts.slice(0, 1) }, -64.27)).toBe(false);
    const zero = {
      kind: 'split' as const,
      parts: [...split.parts, { ...courses, amount: 0 }],
    };
    expect(isValidSplit(zero, -84.27)).toBe(false);
    const noTarget = {
      kind: 'split' as const,
      parts: [courses, { target: { kind: 'category' as const, id: '' }, amount: 20 }],
    };
    expect(isValidSplit(noTarget, -84.27)).toBe(false);
    const ignored = {
      kind: 'split' as const,
      parts: [courses, { target: { kind: 'ignore' as const }, amount: 20 }],
    };
    expect(isValidSplit(ignored, -84.27)).toBe(true);
  });

  it('fait l’aller-retour en document et refuse les répartitions invalides', () => {
    expect(manualFromDoc(manualToDoc(split))).toEqual(split);
    expect(manualFromDoc(manualToDoc({ kind: 'ignore' }))).toEqual({ kind: 'ignore' });
    expect(manualFromDoc(null)).toBeUndefined();
    expect(manualFromDoc({ kind: 'split', parts: 'x' })).toBeUndefined();
    expect(manualFromDoc({ kind: 'split', parts: [manualToDoc(split).parts] })).toBeUndefined();
    const doc = manualToDoc(split) as { parts: unknown[] };
    expect(manualFromDoc({ kind: 'split', parts: doc.parts.slice(0, 1) })).toBeUndefined();
    expect(
      manualFromDoc({
        kind: 'split',
        parts: [...doc.parts, { target: { kind: 'ignore' }, amount: 1 }],
      }),
    ).toEqual({
      kind: 'split',
      parts: [courses, enfant, { target: { kind: 'ignore' }, amount: 1 }],
    });
    expect(
      manualFromDoc({
        kind: 'split',
        parts: [...doc.parts, { target: { kind: 'autre' }, amount: 1 }],
      }),
    ).toBeUndefined();
    expect(
      manualFromDoc({
        kind: 'split',
        parts: [...doc.parts, { target: { kind: 'category', id: 'c' }, amount: -1 }],
      }),
    ).toBeUndefined();
    expect(manualFromDoc({ kind: 'split', parts: [...doc.parts, null] })).toBeUndefined();
  });

  it('ne se propose pas pour une opération semblable', () => {
    const history = [tx('old', 'CB SUPERMARCHE 01/12', -40, { manual: split })];
    expect(suggestTarget(tx('new', 'CB SUPERMARCHE 05/12', -30), history)).toBeUndefined();
  });
});
