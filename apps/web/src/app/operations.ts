import {
  allocations,
  type BankTransaction,
  type Charge,
  type Classification,
  type MonthKey,
} from '@budget/core';

interface Item {
  readonly transaction: BankTransaction;
  readonly classification: Classification;
}

/** Éléments par jour, du plus récent au plus ancien. */
export function groupByDay<T extends { readonly transaction: BankTransaction }>(
  items: readonly T[],
): [string, T[]][] {
  const days = new Map<string, T[]>();
  const sorted = items.toSorted(
    (a, b) =>
      b.transaction.date.localeCompare(a.transaction.date) ||
      a.transaction.amount - b.transaction.amount,
  );
  for (const i of sorted)
    days.set(i.transaction.date, [...(days.get(i.transaction.date) ?? []), i]);
  return [...days];
}

/** Statuts proposés par le filtre, tels qu'écrits dans l'adresse. */
export const STATUS_FILTERS = {
  'a-classer': 'À classer',
  classees: 'Classées',
  ignorees: 'Ignorées',
  virements: 'Virements',
  pret: 'Prêt immobilier',
} as const;
export type StatusFilter = keyof typeof STATUS_FILTERS;

export interface OperationFilters {
  /** Période : le mois affiché, ou des dates incluses (AAAA-MM-JJ). */
  readonly period: { readonly month: MonthKey } | { readonly from?: string; readonly to?: string };
  readonly status?: StatusFilter;
  readonly direction?: 'debit' | 'credit';
  /** Une catégorie (charges de la catégorie comprises) ou une charge. */
  readonly target?: { readonly kind: 'category' | 'charge'; readonly id: string };
  /** Texte cherché dans le libellé, sans tenir compte des accents ni de la casse. */
  readonly query?: string;
}

const PARAMS = {
  status: 'filtre',
  direction: 'sens',
  target: 'poste',
  query: 'q',
  from: 'du',
  to: 'au',
};

/** Filtres lus dans l'adresse (`?filtre=a-classer&sens=debit&poste=categorie:x&q=…&du=…&au=…`). */
export function filtersFromParams(params: URLSearchParams, month: MonthKey): OperationFilters {
  const status = params.get(PARAMS.status);
  const direction = params.get(PARAMS.direction);
  const [kind, ...rest] = (params.get(PARAMS.target) ?? '').split(':');
  const id = rest.join(':');
  const query = params.get(PARAMS.query)?.trim();
  const from = params.get(PARAMS.from);
  const to = params.get(PARAMS.to);
  return {
    period: from || to ? { ...(from ? { from } : {}), ...(to ? { to } : {}) } : { month },
    ...(status && status in STATUS_FILTERS ? { status: status as StatusFilter } : {}),
    ...(direction === 'debit' || direction === 'credit' ? { direction } : {}),
    ...(id && (kind === 'categorie' || kind === 'charge')
      ? { target: { kind: kind === 'categorie' ? 'category' : 'charge', id } }
      : {}),
    ...(query ? { query } : {}),
  };
}

/** Adresse de l'écran avec ces filtres ; le mois affiché n'y figure pas. */
export function filtersToSearch(filters: OperationFilters): string {
  const params = new URLSearchParams();
  if (filters.status) params.set(PARAMS.status, filters.status);
  if (filters.direction) params.set(PARAMS.direction, filters.direction);
  if (filters.target)
    params.set(
      PARAMS.target,
      `${filters.target.kind === 'category' ? 'categorie' : 'charge'}:${filters.target.id}`,
    );
  if (filters.query) params.set(PARAMS.query, filters.query);
  if (!('month' in filters.period)) {
    if (filters.period.from) params.set(PARAMS.from, filters.period.from);
    if (filters.period.to) params.set(PARAMS.to, filters.period.to);
  }
  const search = params.toString();
  return search ? `?${search}` : '';
}

/** Nombre de filtres actifs en plus de la période du mois et de la recherche. */
export function activeFilterCount(filters: OperationFilters): number {
  return [
    filters.status,
    filters.direction,
    filters.target,
    'month' in filters.period ? undefined : filters.period,
  ].filter(Boolean).length;
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function inPeriod({ date }: BankTransaction, period: OperationFilters['period']): boolean {
  if ('month' in period) return date.startsWith(`${period.month}-`);
  return (!period.from || date >= period.from) && (!period.to || date <= period.to);
}

function hasStatus({ classification }: Item, status: StatusFilter): boolean {
  if (classification.status === 'unclassified') return status === 'a-classer';
  const { kind } = classification.target;
  if (kind === 'ignore') return status === 'ignorees';
  if (kind === 'transfer') return status === 'virements';
  if (kind === 'loan') return status === 'pret';
  return status === 'classees';
}

/**
 * Montant d'une opération retenu par les filtres : hors parts ignorées et,
 * avec une catégorie ou une charge, ses seules parts concernées.
 */
export function filteredAmount(
  item: Item,
  target: OperationFilters['target'],
  charges: readonly Charge[],
): number {
  const cents = allocations(item.transaction, item.classification)
    .filter((a) => a.target?.kind !== 'ignore')
    .filter((a) => !target || matchesTarget(a.target, target, charges))
    .reduce((sum, a) => sum + Math.round(a.amount * 100), 0);
  return cents / 100;
}

function matchesTarget(
  target: ReturnType<typeof allocations>[number]['target'],
  wanted: NonNullable<OperationFilters['target']>,
  charges: readonly Charge[],
): boolean {
  if (target?.kind !== 'category' && target?.kind !== 'charge') return false;
  if (wanted.kind === 'charge') return target.kind === 'charge' && target.id === wanted.id;
  if (target.kind === 'category') return target.id === wanted.id;
  return charges.find((c) => c.id === target.id)?.categoryId === wanted.id;
}

/** Opérations qui passent tous les filtres. */
export function filterOperations<T extends Item>(
  items: readonly T[],
  filters: OperationFilters,
  charges: readonly Charge[],
): T[] {
  const query = filters.query ? normalize(filters.query) : '';
  return items.filter((item) => {
    const { transaction } = item;
    if (!inPeriod(transaction, filters.period)) return false;
    if (filters.status && !hasStatus(item, filters.status)) return false;
    if (filters.direction === 'debit' && transaction.amount >= 0) return false;
    if (filters.direction === 'credit' && transaction.amount <= 0) return false;
    if (query && !normalize(transaction.label).includes(query)) return false;
    const { target } = filters;
    if (
      target &&
      !allocations(transaction, item.classification).some((a) =>
        matchesTarget(a.target, target, charges),
      )
    )
      return false;
    return true;
  });
}
