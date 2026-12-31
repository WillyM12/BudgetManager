/**
 * Bilan du mois (docs/01-specification.md §5.4) : par catégorie, ce qui a été
 * dépensé sur le compte joint face au budget prévu.
 *
 * - Prévu : charges communes payées par le compte joint, mensuelles ou
 *   ponctuelles du mois.
 * - Dépensé : opérations du mois, parts de répartition comprises. Une charge
 *   compte dans sa catégorie ; un crédit (remboursement) réduit la dépense.
 *   Les opérations et parts ignorées ne comptent pas.
 * - Les virements des membres financent le budget : ils restent hors bilan.
 * - Le prêt immobilier a sa propre ligne : mensualité prévue face aux prélèvements.
 * - Les tickets restaurant dépensés, connus à la clôture, s'ajoutent à la
 *   catégorie choisie : ils paient des courses prévues au budget commun.
 * - Les charges annuelles sont lissées dans le budget mais prélevées en une
 *   fois : elles sont suivies à part, pour ne pas faire « dépasser » leur
 *   catégorie le mois du prélèvement.
 * - Une catégorie sans budget prévu (« Autre ») apparaît dès qu'elle a des
 *   dépenses.
 */
import type { BankTransaction } from './bank.ts';
import { allocations, type Classification } from './classify.ts';
import type { Category, Charge } from './model.ts';
import { addMonths, type MonthKey } from './month.ts';
import { chargeAmountAt, chargeVersionAt } from './versions.ts';

export interface ReviewInput {
  readonly month: MonthKey;
  readonly categories: readonly Category[];
  readonly charges: readonly Charge[];
  readonly items: readonly {
    readonly transaction: BankTransaction;
    readonly classification: Classification;
  }[];
  /** Mensualité du prêt immobilier prévue pour le mois. */
  readonly loanPayment?: number;
  /**
   * Tickets restaurant dépensés dans le mois (connus à la clôture) : des
   * dépenses de la catégorie choisie, payées hors du compte joint.
   */
  readonly mealVouchers?: { readonly categoryId: string; readonly amount: number };
}

/** Prêt immobilier du mois : mensualité prévue face aux prélèvements. */
export interface LoanReview {
  readonly planned: number;
  readonly paid: number;
  readonly status: 'ok' | 'over';
}

/**
 * Dans le budget, proche de la limite (à partir de `REVIEW_WARNING_RATIO` du
 * prévu), au-delà, ou dépensé sans budget prévu.
 */
export type ReviewStatus = 'ok' | 'warning' | 'over' | 'unplanned';

/** Part du budget à partir de laquelle une catégorie est « à surveiller ». */
export const REVIEW_WARNING_RATIO = 0.8;

export interface ReviewLine {
  /** Catégorie ; `null` pour une destination disparue (catégorie ou charge supprimée). */
  readonly category: Category | null;
  readonly planned: number;
  /** Dépense nette : débits moins remboursements, tickets restaurant compris. */
  readonly spent: number;
  /** Part de la dépense payée en tickets restaurant, s'il y en a. */
  readonly mealVouchers?: number;
  readonly status: ReviewStatus;
}

export interface YearlyPayment {
  readonly charge: Charge;
  /** Montant annuel prévu. */
  readonly yearly: number;
  /** Payé ce mois-ci, net. */
  readonly spent: number;
}

export interface MonthReview {
  readonly lines: readonly ReviewLine[];
  readonly planned: number;
  readonly spent: number;
  /** Part de la dépense payée en tickets restaurant. */
  readonly mealVouchers: number;
  /** Catégories au-delà de leur budget, ou dépensées sans budget. */
  readonly overCount: number;
  readonly yearly: readonly YearlyPayment[];
  /** Opérations du mois pas encore classées, et leur dépense nette. */
  readonly toClassify: { readonly count: number; readonly spent: number };
  /** Montant écarté du bilan (opérations et parts ignorées), en valeur absolue. */
  readonly ignored: number;
  /** Absent sans mensualité prévue ni prélèvement. */
  readonly loan: LoanReview | null;
}

const cents = (amount: number) => Math.round(amount * 100);

/** Opération d'une ligne du bilan, avec sa part dans la catégorie (dépense positive). */
export interface LineOperation {
  readonly transaction: BankTransaction;
  readonly amount: number;
  /** Charge par laquelle l'opération arrive dans la catégorie, s'il y en a une. */
  readonly charge?: Charge;
}

/**
 * Opérations de chaque ligne du bilan, par identifiant de catégorie (`''` pour
 * une destination disparue), dans l'ordre des dates. Comme le bilan : les
 * charges annuelles restent à part.
 */
export function lineOperations(
  input: Pick<ReviewInput, 'month' | 'categories' | 'charges' | 'items'>,
): ReadonlyMap<string, readonly LineOperation[]> {
  const categoryIds = new Set(input.categories.map((c) => c.id));
  const chargeById = new Map(input.charges.map((c) => [c.id, c]));
  const known = (id: string) => (categoryIds.has(id) ? id : '');
  const result = new Map<string, LineOperation[]>();
  const sorted = input.items
    .filter(({ transaction }) => transaction.date.startsWith(`${input.month}-`))
    .toSorted((a, b) => a.transaction.date.localeCompare(b.transaction.date));
  for (const { transaction, classification } of sorted) {
    for (const { target, amount } of allocations(transaction, classification)) {
      let key: string;
      let charge: Charge | undefined;
      if (target?.kind === 'category') key = known(target.id);
      else if (target?.kind === 'charge') {
        charge = chargeById.get(target.id);
        if (charge?.periodicity === 'yearly') continue;
        key = charge ? known(charge.categoryId) : '';
      } else continue;
      const list = result.get(key) ?? [];
      list.push({ transaction, amount: -cents(amount) / 100, ...(charge ? { charge } : {}) });
      result.set(key, list);
    }
  }
  return result;
}

/** Sous-ligne d'une catégorie du bilan : une charge, ou le reste (« Autre »). */
export interface ReviewPart {
  /** `null` : dépenses classées directement dans la catégorie, sans charge. */
  readonly charge: Charge | null;
  readonly planned: number;
  readonly spent: number;
}

/**
 * Détail de chaque ligne du bilan par charge, par identifiant de catégorie
 * (`''` pour une destination disparue) : prévu et dépensé de chaque charge, par
 * ordre alphabétique, puis « Autre » pour ce qui est classé directement dans la
 * catégorie. Comme le bilan : les charges annuelles restent à part.
 */
export function lineParts(
  input: Pick<ReviewInput, 'month' | 'categories' | 'charges' | 'items'>,
): ReadonlyMap<string, readonly ReviewPart[]> {
  const categoryIds = new Set(input.categories.map((c) => c.id));
  const chargeById = new Map(input.charges.map((c) => [c.id, c]));
  const known = (id: string) => (categoryIds.has(id) ? id : '');
  // Montants en centimes, par catégorie puis par charge (null : « Autre »).
  const totals = new Map<string, Map<Charge | null, { planned: number; spent: number }>>();
  const add = (key: string, charge: Charge | null, field: 'planned' | 'spent', amount: number) => {
    const parts = totals.get(key) ?? new Map<Charge | null, { planned: number; spent: number }>();
    const part = parts.get(charge) ?? { planned: 0, spent: 0 };
    part[field] += amount;
    parts.set(charge, part);
    totals.set(key, parts);
  };

  for (const charge of input.charges) {
    if (!isJointCharge(charge) || charge.periodicity === 'yearly') continue;
    const amount = cents(chargeAmountAt(charge, input.month));
    if (amount !== 0) add(known(charge.categoryId), charge, 'planned', amount);
  }
  for (const { transaction, classification } of input.items) {
    if (!transaction.date.startsWith(`${input.month}-`)) continue;
    for (const { target, amount } of allocations(transaction, classification)) {
      const expense = -cents(amount);
      if (target?.kind === 'category') add(known(target.id), null, 'spent', expense);
      else if (target?.kind === 'charge') {
        const charge = chargeById.get(target.id);
        if (!charge) add('', null, 'spent', expense);
        else if (charge.periodicity !== 'yearly') {
          add(known(charge.categoryId), charge, 'spent', expense);
        }
      }
    }
  }

  const result = new Map<string, ReviewPart[]>();
  for (const [key, parts] of totals) {
    const entries = [...parts].filter(([, t]) => t.planned !== 0 || t.spent !== 0);
    const list = [
      ...entries
        .filter((e): e is [Charge, { planned: number; spent: number }] => e[0] !== null)
        .toSorted(([a], [b]) => a.label.localeCompare(b.label, 'fr')),
      ...entries.filter(([charge]) => charge === null),
    ].map(([charge, t]) => ({ charge, planned: t.planned / 100, spent: t.spent / 100 }));
    if (list.length > 0) result.set(key, list);
  }
  return result;
}

/** Opérations du mois écartées du bilan, avec le montant ignoré (positif), par date. */
export function ignoredOperations(
  items: ReviewInput['items'],
  month: MonthKey,
): { readonly transaction: BankTransaction; readonly amount: number }[] {
  return items
    .filter(({ transaction }) => transaction.date.startsWith(`${month}-`))
    .flatMap(({ transaction, classification }) => {
      const ignored = allocations(transaction, classification)
        .filter(({ target }) => target?.kind === 'ignore')
        .reduce((sum, { amount }) => sum + Math.abs(cents(amount)), 0);
      return ignored === 0 ? [] : [{ transaction, amount: ignored / 100 }];
    })
    .toSorted((a, b) => a.transaction.date.localeCompare(b.transaction.date));
}

/** Charge prise en compte dans le bilan du compte joint. */
export const isJointCharge = (charge: Charge) =>
  charge.owner === 'common' && charge.payer === 'joint';

/**
 * Charges proposées pour classer une opération du compte joint de ce mois :
 * communes, payées par le compte joint, en cours (une charge ponctuelle à un
 * mois près), par ordre alphabétique. Une charge scindée lors d'un changement
 * n'apparaît ainsi qu'une fois.
 */
export function jointChargesAt(charges: readonly Charge[], month: MonthKey): Charge[] {
  const near = [addMonths(month, -1), month, addMonths(month, 1)];
  return charges
    .filter(
      (c) =>
        isJointCharge(c) &&
        (c.periodicity === 'once'
          ? c.versions.some((v) => near.includes(v.from))
          : chargeVersionAt(c, month) !== undefined),
    )
    .toSorted((a, b) => a.label.localeCompare(b.label, 'fr'));
}

function statusOf(planned: number, spent: number): ReviewStatus {
  if (spent > planned) return planned === 0 ? 'unplanned' : 'over';
  return planned > 0 && spent >= planned * REVIEW_WARNING_RATIO ? 'warning' : 'ok';
}

export function monthReview({
  month,
  categories,
  charges,
  items,
  loanPayment = 0,
  mealVouchers,
}: ReviewInput): MonthReview {
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const chargeById = new Map(charges.map((c) => [c.id, c]));
  // Montants en centimes, par catégorie (clé '' : destination disparue).
  const planned = new Map<string, number>();
  const spent = new Map<string, number>();
  const yearlySpent = new Map<Charge, number>();
  const add = <K>(map: Map<K, number>, key: K, amount: number) =>
    map.set(key, (map.get(key) ?? 0) + amount);
  const known = (categoryId: string) => (categoryById.has(categoryId) ? categoryId : '');

  for (const charge of charges) {
    if (!isJointCharge(charge) || charge.periodicity === 'yearly') continue;
    const amount = cents(chargeAmountAt(charge, month));
    if (amount !== 0) add(planned, known(charge.categoryId), amount);
  }

  let ignored = 0;
  let loanPaid = 0;
  let toClassifyCount = 0;
  let toClassifySpent = 0;
  for (const { transaction, classification } of items) {
    if (!transaction.date.startsWith(`${month}-`)) continue;
    if (classification.status === 'unclassified') toClassifyCount += 1;
    for (const { target, amount } of allocations(transaction, classification)) {
      // Dépense positive : un débit est négatif sur le compte.
      const expense = -cents(amount);
      if (target === null) {
        toClassifySpent += expense;
      } else if (target.kind === 'ignore') {
        ignored += Math.abs(expense);
      } else if (target.kind === 'loan') {
        loanPaid += expense;
      } else if (target.kind === 'transfer') {
        // Virement d'un membre : il finance le budget, il n'en est pas une dépense.
        continue;
      } else if (target.kind === 'category') {
        add(spent, known(target.id), expense);
      } else {
        const charge = chargeById.get(target.id);
        if (charge?.periodicity === 'yearly') add(yearlySpent, charge, expense);
        else add(spent, charge ? known(charge.categoryId) : '', expense);
      }
    }
  }

  const vouchers = mealVouchers ? cents(mealVouchers.amount) : 0;
  const voucherKey = mealVouchers ? known(mealVouchers.categoryId) : '';
  if (vouchers !== 0) add(spent, voucherKey, vouchers);

  const order = (key: string) => categoryById.get(key)?.order ?? Number.MAX_SAFE_INTEGER;
  const lines = [...new Set([...planned.keys(), ...spent.keys()])]
    .map((key) => ({ key, p: planned.get(key) ?? 0, s: spent.get(key) ?? 0 }))
    .filter(({ p, s }) => p !== 0 || s !== 0)
    .toSorted((a, b) => order(a.key) - order(b.key))
    .map(({ key, p, s }): ReviewLine => ({
      category: categoryById.get(key) ?? null,
      planned: p / 100,
      spent: s / 100,
      ...(vouchers !== 0 && key === voucherKey ? { mealVouchers: vouchers / 100 } : {}),
      status: statusOf(p, s),
    }));

  const yearly = [...yearlySpent].map(([charge, amount]): YearlyPayment => ({
    charge,
    // 0 pour une charge terminée qui est encore prélevée.
    yearly: chargeVersionAt(charge, month)?.amount ?? 0,
    spent: amount / 100,
  }));

  return {
    lines,
    planned: lines.reduce((sum, l) => sum + cents(l.planned), 0) / 100,
    spent: lines.reduce((sum, l) => sum + cents(l.spent), 0) / 100,
    mealVouchers: vouchers / 100,
    overCount: lines.filter((l) => l.status === 'over' || l.status === 'unplanned').length,
    yearly,
    toClassify: { count: toClassifyCount, spent: toClassifySpent / 100 },
    ignored: ignored / 100,
    loan:
      loanPayment === 0 && loanPaid === 0
        ? null
        : {
            planned: loanPayment,
            paid: loanPaid / 100,
            // Une mensualité se prélève telle quelle : pas de seuil « Attention ».
            status: loanPaid > cents(loanPayment) ? 'over' : 'ok',
          },
  };
}
