/**
 * Clôture du mois (docs/01-specification.md §5.4 et §6) : le bilan, les
 * virements, la mensualité, le solde du compte joint et les cartes de tickets
 * restaurant sont figés dans un document `months/{AAAA-MM}`. Rouvrir le mois
 * supprime ce document ; le calcul redevient vivant.
 */
import type { BankTransaction } from './bank.ts';
import type { DocData } from './documents.ts';
import type { Category, Charge } from './model.ts';
import { isMonthKey, type MonthKey } from './month.ts';
import type { LoanReview, MonthReview, ReviewLine, ReviewStatus, YearlyPayment } from './review.ts';

/** Carte de tickets restaurant d'un membre sur le mois. */
export interface MealVoucherCard {
  /** Solde au début du mois : celui de la clôture précédente, ou saisi. */
  readonly startBalance: number;
  /** TR reçus pour le budget du mois. */
  readonly received: number;
  /** Solde de la carte à la fin du mois, saisi à la clôture. */
  readonly endBalance: number;
}

export interface MonthClosing {
  readonly month: MonthKey;
  /** ISO 8601. */
  readonly closedAt: string;
  /** Uid du membre qui a clôturé. */
  readonly closedBy: string;
  /** Solde du compte joint le dernier jour du mois ; `null` sans donnée bancaire. */
  readonly jointBalance: number | null;
  /** Catégorie des courses payées en tickets restaurant. */
  readonly mealVoucherCategoryId: string | null;
  readonly mealVoucherCards: Readonly<Record<string, MealVoucherCard>>;
  /** Virements de chacun : attendu par le calcul, reçu sur le compte joint. */
  readonly transfers: Readonly<
    Record<string, { readonly expected: number; readonly received: number }>
  >;
  readonly loanPayment: number;
  /** Bilan figé, tickets restaurant compris. */
  readonly review: MonthReview;
}

const cents = (amount: number) => Math.round(amount * 100);

/** TR dépensés : solde de début + reçus − solde de fin. */
export function mealVouchersUsed(card: MealVoucherCard): number {
  return (cents(card.startBalance) + cents(card.received) - cents(card.endBalance)) / 100;
}

/** Total des TR dépensés par le foyer sur le mois. */
export function totalMealVouchersUsed(cards: Readonly<Record<string, MealVoucherCard>>): number {
  return Object.values(cards).reduce((sum, card) => sum + cents(mealVouchersUsed(card)), 0) / 100;
}

/** Dernier jour d'un mois, AAAA-MM-JJ. */
export function lastDayOfMonth(month: MonthKey): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const day = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, '0')}`;
}

/** Un mois se clôture une fois terminé : à partir du 1er du mois suivant. */
export function isClosable(month: MonthKey, today: string): boolean {
  return today > lastDayOfMonth(month);
}

/**
 * Solde du compte joint le dernier jour du mois, à partir d'un solde connu à
 * une date : on retire les opérations passées entre la fin du mois et cette
 * date (ou on ajoute celles d'avant, si le solde est plus ancien).
 */
export function jointBalanceAt(
  balance: { readonly amount: number; readonly date: string },
  transactions: readonly BankTransaction[],
  month: MonthKey,
): number {
  const end = lastDayOfMonth(month);
  let total = cents(balance.amount);
  for (const { date, amount } of transactions) {
    if (date > end && date <= balance.date) total -= cents(amount);
    else if (date > balance.date && date <= end) total += cents(amount);
  }
  return total / 100;
}

/** Verdict d'un mois clôturé : sa dépense face au prévu. */
export interface MonthVerdict {
  readonly month: MonthKey;
  readonly status: 'ok' | 'over';
  readonly spent: number;
  readonly planned: number;
  /** Prévu − dépensé : positif s'il reste du budget, négatif s'il est dépassé. */
  readonly margin: number;
  readonly mealVouchers: number;
  readonly overCount: number;
}

export function monthVerdict(closing: MonthClosing): MonthVerdict {
  const { spent, planned, mealVouchers, overCount } = closing.review;
  const margin = (Math.round(planned * 100) - Math.round(spent * 100)) / 100;
  return {
    month: closing.month,
    status: margin < 0 ? 'over' : 'ok',
    spent,
    planned,
    margin,
    mealVouchers,
    overCount,
  };
}

/** Historique : les mois clôturés, du plus récent au plus ancien, et leur bilan. */
export function history(closings: readonly MonthClosing[]): {
  readonly months: readonly MonthVerdict[];
  readonly ok: number;
  readonly over: number;
  /** Somme des marges : ce qui reste (ou manque) sur l'ensemble des mois. */
  readonly margin: number;
} {
  const months = closings.toSorted((a, b) => b.month.localeCompare(a.month)).map(monthVerdict);
  const ok = months.filter((m) => m.status === 'ok').length;
  const margin = months.reduce((sum, m) => sum + Math.round(m.margin * 100), 0) / 100;
  return { months, ok, over: months.length - ok, margin };
}

// Format en base : le bilan est stocké tel quel, catégories et charges réduites
// à leur identifiant et leur nom (elles peuvent changer ou disparaître ensuite).

const STATUSES: readonly ReviewStatus[] = ['ok', 'warning', 'over', 'unplanned'];

function lineToDoc(line: ReviewLine): DocData {
  return {
    categoryId: line.category?.id ?? null,
    name: line.category?.name ?? null,
    planned: line.planned,
    spent: line.spent,
    ...(line.mealVouchers === undefined ? {} : { mealVouchers: line.mealVouchers }),
    status: line.status,
  };
}

export function closingToDoc(closing: MonthClosing): DocData {
  const { review } = closing;
  return {
    closedAt: closing.closedAt,
    closedBy: closing.closedBy,
    jointBalance: closing.jointBalance,
    mealVoucherCategoryId: closing.mealVoucherCategoryId,
    mealVoucherCards: closing.mealVoucherCards,
    transfers: closing.transfers,
    loanPayment: closing.loanPayment,
    review: {
      lines: review.lines.map(lineToDoc),
      planned: review.planned,
      spent: review.spent,
      mealVouchers: review.mealVouchers,
      overCount: review.overCount,
      yearly: review.yearly.map((y) => ({
        chargeId: y.charge.id,
        label: y.charge.label,
        yearly: y.yearly,
        spent: y.spent,
      })),
      toClassify: review.toClassify,
      ignored: review.ignored,
      loan: review.loan,
    },
  };
}

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

function lineFromDoc(raw: unknown, order: number): ReviewLine {
  const data = record(raw);
  const id = str(data.categoryId);
  const category: Category | null =
    id === null ? null : { id, name: str(data.name) ?? '', order, archived: false };
  const status = STATUSES.find((s) => s === data.status) ?? 'ok';
  return {
    category,
    planned: num(data.planned),
    spent: num(data.spent),
    ...(typeof data.mealVouchers === 'number' ? { mealVouchers: data.mealVouchers } : {}),
    status,
  };
}

function yearlyFromDoc(raw: unknown): YearlyPayment {
  const data = record(raw);
  // Charge réduite à ce qu'affiche le bilan.
  const charge: Charge = {
    id: str(data.chargeId) ?? '',
    label: str(data.label) ?? '',
    categoryId: '',
    periodicity: 'yearly',
    owner: 'common',
    payer: 'joint',
    versions: [],
  };
  return { charge, yearly: num(data.yearly), spent: num(data.spent) };
}

function loanFromDoc(raw: unknown): LoanReview | null {
  if (raw === null || typeof raw !== 'object') return null;
  const data = record(raw);
  return {
    planned: num(data.planned),
    paid: num(data.paid),
    status: data.status === 'over' ? 'over' : 'ok',
  };
}

export function closingFromDoc(month: string, data: DocData): MonthClosing {
  if (!isMonthKey(month)) throw new Error(`Mois invalide : ${month}`);
  const review = record(data.review);
  const toClassify = record(review.toClassify);
  const cards = Object.fromEntries(
    Object.entries(record(data.mealVoucherCards)).map(([uid, raw]) => {
      const card = record(raw);
      return [
        uid,
        {
          startBalance: num(card.startBalance),
          received: num(card.received),
          endBalance: num(card.endBalance),
        },
      ];
    }),
  );
  const transfers = Object.fromEntries(
    Object.entries(record(data.transfers)).map(([uid, raw]) => {
      const transfer = record(raw);
      return [uid, { expected: num(transfer.expected), received: num(transfer.received) }];
    }),
  );
  return {
    month,
    closedAt: str(data.closedAt) ?? '',
    closedBy: str(data.closedBy) ?? '',
    jointBalance: typeof data.jointBalance === 'number' ? data.jointBalance : null,
    mealVoucherCategoryId: str(data.mealVoucherCategoryId),
    mealVoucherCards: cards,
    transfers,
    loanPayment: num(data.loanPayment),
    review: {
      lines: list(review.lines).map(lineFromDoc),
      planned: num(review.planned),
      spent: num(review.spent),
      mealVouchers: num(review.mealVouchers),
      overCount: num(review.overCount),
      yearly: list(review.yearly).map(yearlyFromDoc),
      toClassify: { count: num(toClassify.count), spent: num(toClassify.spent) },
      ignored: num(review.ignored),
      loan: loanFromDoc(review.loan),
    },
  };
}
