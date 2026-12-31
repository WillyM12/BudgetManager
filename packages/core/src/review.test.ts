import type { BankTransaction } from './bank.ts';
import type { Classification } from './classify.ts';
import type { Category, Charge } from './model.ts';
import {
  ignoredOperations,
  jointChargesAt,
  lineOperations,
  lineParts,
  monthReview,
} from './review.ts';

const MONTH = '2026-12';

const category = (id: string, order: number): Category => ({
  id,
  name: id,
  order,
  archived: false,
});
const CATEGORIES = [category('courses', 1), category('enfant', 2), category('autre', 3)];

const charge = (id: string, amount: number, extra: Partial<Charge> = {}): Charge => ({
  id,
  label: id,
  categoryId: 'courses',
  periodicity: 'monthly',
  owner: 'common',
  payer: 'joint',
  versions: [{ from: '2026-01', amount }],
  ...extra,
});

const item = (
  amount: number,
  classification: Classification,
  date = `${MONTH}-10`,
): { transaction: BankTransaction; classification: Classification } => ({
  transaction: {
    id: `${date}-${String(amount)}`,
    date,
    label: 'OPERATION',
    amount,
    currency: 'EUR',
  },
  classification,
});
const to = (id: string): Classification => ({
  status: 'manual',
  target: { kind: 'category', id },
});
const toCharge = (id: string): Classification => ({
  status: 'rule',
  ruleId: `charge:${id}`,
  target: { kind: 'charge', id },
});

describe('bilan du mois', () => {
  it('compare par catégorie le prévu des charges du compte joint et le dépensé', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [
        charge('courses', 600),
        charge('cantine', 80, { categoryId: 'enfant' }),
        // Prévue, rien dépensé encore : la catégorie apparaît.
        charge('cadeaux', 50, { categoryId: 'autre' }),
        // Hors compte joint : charge perso, et charge commune payée directement.
        charge('perso', 50, { owner: { memberId: 'uid-membre-a' } }),
        charge('directe', 40, { payer: { memberId: 'uid-membre-b' } }),
        // Terminée avant le mois : rien de prévu.
        charge('ancienne', 30, { versions: [{ from: '2026-01', to: '2026-06', amount: 30 }] }),
      ],
      items: [
        item(-412.5, to('courses')),
        item(-250.3, to('courses')),
        item(12.8, to('courses')), // remboursement : réduit la dépense
        item(-80, toCharge('cantine')),
        item(-25, to('courses'), '2026-11-28'), // autre mois
      ],
    });

    expect(review.lines).toEqual([
      { category: CATEGORIES[0], planned: 600, spent: 650, status: 'over' },
      { category: CATEGORIES[1], planned: 80, spent: 80, status: 'warning' },
      { category: CATEGORIES[2], planned: 50, spent: 0, status: 'ok' },
    ]);
    expect(review).toMatchObject({ planned: 730, spent: 730, overCount: 1 });
  });

  it('affiche une catégorie sans budget dès qu’elle a des dépenses', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [charge('courses', 600)],
      items: [
        item(-84.27, {
          status: 'manual',
          target: {
            kind: 'split',
            parts: [
              { target: { kind: 'category', id: 'courses' }, amount: 64.27 },
              { target: { kind: 'category', id: 'autre' }, amount: 15 },
              { target: { kind: 'ignore' }, amount: 5 },
            ],
          },
        }),
      ],
    });

    expect(review.lines).toEqual([
      { category: CATEGORIES[0], planned: 600, spent: 64.27, status: 'ok' },
      { category: CATEGORIES[2], planned: 0, spent: 15, status: 'unplanned' },
    ]);
    expect(review).toMatchObject({ overCount: 1, ignored: 5 });
  });

  it('écarte les opérations ignorées et compte à part celles à classer', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [],
      items: [
        item(1980, { status: 'manual', target: { kind: 'ignore' } }),
        item(-17.9, { status: 'unclassified' }),
        item(-38.5, { status: 'unclassified' }),
        item(-6.4, {
          status: 'manual',
          target: {
            kind: 'split',
            parts: [{ target: { kind: 'category', id: 'enfant' }, amount: 4.4 }],
          },
        }),
      ],
    });

    expect(review.ignored).toBe(1980);
    // Le reste d'une répartition incomplète est à classer, sans compter l'opération deux fois.
    expect(review.toClassify).toEqual({ count: 2, spent: 58.4 });
    expect(review.lines).toEqual([
      { category: CATEGORIES[1], planned: 0, spent: 4.4, status: 'unplanned' },
    ]);
  });

  it('suit à part les charges annuelles, lissées dans le budget mais prélevées en une fois', () => {
    const fonciere = charge('fonciere', 1270, { periodicity: 'yearly', categoryId: 'autre' });
    const ancienne = charge('ancienne', 300, {
      periodicity: 'yearly',
      versions: [{ from: '2025-01', to: '2025-12', amount: 300 }],
    });
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [
        fonciere,
        ancienne,
        charge('cadeaux', 150, { periodicity: 'once', versions: [{ from: MONTH, amount: 150 }] }),
      ],
      items: [
        item(-1270, toCharge('fonciere')),
        item(-300, toCharge('ancienne')),
        item(-120, toCharge('cadeaux')),
      ],
    });

    expect(review.lines).toEqual([
      { category: CATEGORIES[0], planned: 150, spent: 120, status: 'warning' },
    ]);
    expect(review.yearly).toEqual([
      { charge: fonciere, yearly: 1270, spent: 1270 },
      { charge: ancienne, yearly: 0, spent: 300 },
    ]);
  });

  it('regroupe en fin de liste ce qui vise une catégorie ou une charge disparue', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [charge('orpheline', 20, { categoryId: 'supprimee' })],
      items: [
        item(-10, to('supprimee')),
        item(-5, toCharge('supprimee')),
        item(-30, to('enfant')),
        // Remboursement sans budget : la catégorie reste dans les clous.
        item(4, to('courses')),
      ],
    });

    expect(review.lines).toEqual([
      { category: CATEGORIES[0], planned: 0, spent: -4, status: 'ok' },
      { category: CATEGORIES[1], planned: 0, spent: 30, status: 'unplanned' },
      { category: null, planned: 20, spent: 15, status: 'ok' },
    ]);
  });

  it('signale une catégorie à partir de 80 % de son budget', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [charge('courses', 100), charge('cantine', 100, { categoryId: 'enfant' })],
      items: [item(-79.99, to('courses')), item(-80, to('enfant'))],
    });
    expect(review.lines.map((l) => l.status)).toEqual(['ok', 'warning']);
    // « Attention » n'est pas un dépassement.
    expect(review.overCount).toBe(0);
  });

  it('ne garde pas une catégorie dont les mouvements s’annulent', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [],
      items: [item(-20, to('autre')), item(20, to('autre'))],
    });
    expect(review.lines).toEqual([]);
    expect(review).toMatchObject({ planned: 0, spent: 0, overCount: 0 });
  });
});

describe('opérations des lignes du bilan', () => {
  it('rangent chaque opération dans sa catégorie, par date', () => {
    const map = lineOperations({
      month: MONTH,
      categories: CATEGORIES,
      charges: [
        charge('cantine', 80, { categoryId: 'enfant' }),
        charge('energie', 1200, { periodicity: 'yearly' }),
        charge('orpheline', 10, { categoryId: 'disparue' }),
      ],
      items: [
        item(-412.5, to('courses'), `${MONTH}-12`),
        item(12.8, to('courses'), `${MONTH}-03`),
        item(-80, toCharge('cantine')),
        item(-100, toCharge('energie')), // annuelle : à part
        item(-10, toCharge('orpheline')),
        item(-5, toCharge('supprimee')),
        item(-7, to('disparue')),
        item(-9, { status: 'unclassified' }),
        item(-25, to('courses'), '2026-11-28'), // autre mois
      ],
    });
    expect([...map.keys()]).toEqual(['courses', 'enfant', '']);
    expect(map.get('courses')?.map((o) => [o.transaction.date, o.amount])).toEqual([
      [`${MONTH}-03`, -12.8],
      [`${MONTH}-12`, 412.5],
    ]);
    expect(map.get('enfant')?.[0]?.charge?.id).toBe('cantine');
    expect(map.get('')?.map((o) => [o.amount, o.charge?.id])).toEqual([
      [10, 'orpheline'],
      [5, undefined],
      [7, undefined],
    ]);
  });
});

describe('charges proposées au classement', () => {
  it('ne gardent que les charges communes du compte joint, en cours ce mois-ci', () => {
    const list = jointChargesAt(
      [
        charge('frais bancaires', 8),
        charge('frais bancaires perso', 4, { owner: { memberId: 'uid-membre-a' } }),
        charge('mutuelle', 55, { payer: { memberId: 'uid-membre-b' } }),
        // Scindée en novembre : l'ancienne version n'est plus proposée.
        charge('assurance', 30, { versions: [{ from: '2026-01', to: '2026-10', amount: 30 }] }),
        charge('assurance bis', 32, {
          label: 'assurance',
          versions: [{ from: '2026-11', amount: 32 }],
        }),
        charge('cadeaux', 300, {
          periodicity: 'once',
          versions: [{ from: '2027-01', amount: 300 }],
        }),
        charge('voyage', 900, {
          periodicity: 'once',
          versions: [{ from: '2026-08', amount: 900 }],
        }),
      ],
      MONTH,
    );
    expect(list.map((c) => c.id)).toEqual(['assurance bis', 'cadeaux', 'frais bancaires']);
  });
});

describe('opérations ignorées', () => {
  it('listent par date celles du mois, avec la part ignorée d’une répartition', () => {
    const split = item(
      -84.27,
      {
        status: 'manual',
        target: {
          kind: 'split',
          parts: [
            { target: { kind: 'category', id: 'courses' }, amount: 64.27 },
            { target: { kind: 'ignore' }, amount: 20 },
          ],
        },
      },
      `${MONTH}-15`,
    );
    const ignore = { status: 'manual', target: { kind: 'ignore' } } as const;
    const list = ignoredOperations(
      [
        split,
        item(1980, ignore, `${MONTH}-03`),
        item(-250, ignore, '2026-11-30'), // autre mois
        item(-12, { status: 'unclassified' }),
        item(-9, { status: 'manual', target: { kind: 'category', id: 'courses' } }),
      ],
      MONTH,
    );
    expect(list.map((i) => [i.transaction.date, i.amount])).toEqual([
      [`${MONTH}-03`, 1980],
      [`${MONTH}-15`, 20],
    ]);
  });
});

describe('tickets restaurant dans le bilan', () => {
  it('ajoutent les TR dépensés à la catégorie choisie, et les montrent à part', () => {
    const review = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [charge('courses', 600)],
      items: [item(-412.5, to('courses'))],
      mealVouchers: { categoryId: 'courses', amount: 150 },
    });
    expect(review.lines).toEqual([
      { category: CATEGORIES[0], planned: 600, spent: 562.5, mealVouchers: 150, status: 'warning' },
    ]);
    expect(review.spent).toBe(562.5);
    expect(review.mealVouchers).toBe(150);
  });

  it('se rangent sous « catégorie supprimée » si la catégorie a disparu, et rien sans TR', () => {
    const lost = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [],
      items: [],
      mealVouchers: { categoryId: 'disparue', amount: 20 },
    });
    expect(lost.lines).toEqual([
      { category: null, planned: 0, spent: 20, mealVouchers: 20, status: 'unplanned' },
    ]);
    const none = monthReview({
      month: MONTH,
      categories: CATEGORIES,
      charges: [charge('courses', 600)],
      items: [],
      mealVouchers: { categoryId: 'courses', amount: 0 },
    });
    expect(none.lines[0]).not.toHaveProperty('mealVouchers');
    expect(none.mealVouchers).toBe(0);
  });
});

describe('détail du bilan par charge', () => {
  it('donne, par catégorie, chaque charge puis « Autre » pour le reste', () => {
    const plein = charge('Plein d’essence', 120, { categoryId: 'autre' });
    const supermarche = charge('Supermarché', 500);
    const marche = charge('Marché', 100);
    const parts = lineParts({
      month: MONTH,
      categories: CATEGORIES,
      charges: [
        supermarche,
        marche,
        plein,
        // Hors bilan : annuelle, perso, ou sans montant ce mois-ci.
        charge('fonciere', 1270, { periodicity: 'yearly' }),
        charge('perso', 50, { owner: { memberId: 'uid-membre-a' } }),
        charge('ancienne', 30, { versions: [{ from: '2026-01', to: '2026-06', amount: 30 }] }),
      ],
      items: [
        item(-312.4, toCharge('Supermarché')),
        item(-45, to('courses')),
        item(5, to('courses')), // remboursement
        item(-1270, toCharge('fonciere')),
        item(-60, {
          status: 'manual',
          target: {
            kind: 'split',
            parts: [
              { target: { kind: 'charge', id: 'Marché' }, amount: 40 },
              { target: { kind: 'ignore' }, amount: 20 },
            ],
          },
        }),
        item(-9.9, toCharge('supprimee')), // charge disparue
        item(-8, to('disparue')), // catégorie disparue
        item(-20, toCharge('Marché'), '2026-11-30'), // autre mois
        item(-7, { status: 'unclassified' }),
      ],
    });

    expect(Object.fromEntries(parts)).toEqual({
      courses: [
        { charge: marche, planned: 100, spent: 40 },
        { charge: supermarche, planned: 500, spent: 312.4 },
        { charge: null, planned: 0, spent: 40 },
      ],
      autre: [{ charge: plein, planned: 120, spent: 0 }],
      '': [{ charge: null, planned: 0, spent: 17.9 }],
    });
  });

  it('omet une charge revenue à zéro, et une catégorie sans rien', () => {
    const parts = lineParts({
      month: MONTH,
      categories: CATEGORIES,
      charges: [charge('zero', 0)],
      items: [item(-10, to('enfant')), item(10, to('enfant'))],
    });
    expect(parts.size).toBe(0);
  });
});
