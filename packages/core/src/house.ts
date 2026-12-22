/**
 * Maison et reconnaissance de dette (docs/01-specification.md §5.6).
 *
 * La maison est à 50/50 : tout ce que l'un paie au-delà de la moitié d'un
 * paiement (apport, mensualité, travaux) est dû par l'autre. Les mensualités
 * sont déduites du calcul de chaque mois (part d'emprunt `L_p`) ; une
 * mensualité saisie pour un mois remplace celle du calcul.
 */
import { computeMonth } from './budget.ts';
import { roundCents } from './money.ts';
import { assembleMonth, type MonthData } from './month-input.ts';
import { addMonths, type MonthKey } from './month.ts';
import type { Pair } from './pair.ts';

export type HousePaymentKind = 'downPayment' | 'loan' | 'works';

export const HOUSE_PAYMENT_KINDS: readonly HousePaymentKind[] = ['downPayment', 'loan', 'works'];

export interface HousePayment {
  readonly id: string;
  readonly kind: HousePaymentKind;
  readonly month: MonthKey;
  readonly label: string;
  /** Montant payé par chaque membre, par identifiant ; 0 ou absent : rien payé. */
  readonly amounts: Readonly<Record<string, number>>;
}

export interface HouseEntry extends HousePayment {
  /** `auto` : mensualité tirée du calcul du mois, non enregistrée. */
  readonly source: 'auto' | 'manual';
}

export interface HouseLedger {
  /** Paiements saisis et mensualités calculées, du plus récent au plus ancien. */
  readonly entries: readonly HouseEntry[];
  /**
   * Solde `Σ (part du premier membre − moitié du paiement)` : positif, le second
   * membre doit ce montant au premier ; négatif, l'inverse.
   */
  readonly balance: number;
  readonly balanceByKind: Readonly<Record<HousePaymentKind, number>>;
  /** Mois dont la mensualité n'a pas pu être calculée (paramètres manquants). */
  readonly uncomputed: readonly MonthKey[];
}

export type HouseData = Omit<MonthData, 'month'> & {
  readonly housePayments: readonly HousePayment[];
};

/** Identifiant de la mensualité calculée d'un mois. */
export const autoLoanId = (month: MonthKey) => `auto-${month}`;

/**
 * Mensualités calculées, du premier mois paramétré jusqu'à `upTo` inclus, sauf
 * pour les mois où une mensualité a été saisie.
 */
export function autoLoanPayments(
  data: HouseData,
  upTo: MonthKey,
): { payments: HousePayment[]; uncomputed: MonthKey[] } {
  const first = data.householdSettings.map((s) => s.from).sort()[0];
  const entered = new Set(data.housePayments.filter((p) => p.kind === 'loan').map((p) => p.month));
  const payments: HousePayment[] = [];
  const uncomputed: MonthKey[] = [];
  if (first === undefined) return { payments, uncomputed };

  for (let month = first; month <= upTo; month = addMonths(month, 1)) {
    if (entered.has(month)) continue;
    const assembly = assembleMonth({ ...data, month });
    // Sans salaire saisi ni estimable, la part d'emprunt n'aurait pas de sens.
    if (assembly.status !== 'ready' || assembly.incomes.some((i) => i.kind === 'missing')) {
      uncomputed.push(month);
      continue;
    }
    if (assembly.input.household.loanPayment <= 0) continue;
    const result = computeMonth(assembly.input);
    payments.push({
      id: autoLoanId(month),
      kind: 'loan',
      month,
      label: 'Mensualité',
      amounts: Object.fromEntries(result.members.map((m) => [m.id, roundCents(m.loanShare)])),
    });
  }
  return { payments, uncomputed };
}

/** Tous les paiements maison et le solde de la reconnaissance de dette. */
export function houseLedger(data: HouseData, upTo: MonthKey): HouseLedger {
  const [a, b] = data.memberIds;
  const auto = autoLoanPayments(data, upTo);
  const entries: HouseEntry[] = [
    ...data.housePayments.map((p) => ({ ...p, source: 'manual' as const })),
    ...auto.payments.map((p) => ({ ...p, source: 'auto' as const })),
  ].sort((x, y) =>
    x.month === y.month ? x.label.localeCompare(y.label, 'fr') : x.month < y.month ? 1 : -1,
  );

  const balanceByKind: Record<HousePaymentKind, number> = { downPayment: 0, loan: 0, works: 0 };
  for (const entry of entries) {
    balanceByKind[entry.kind] += excessOf(entry, [a, b]);
  }
  const balance = HOUSE_PAYMENT_KINDS.reduce((sum, kind) => sum + balanceByKind[kind], 0);
  return { entries, balance, balanceByKind, uncomputed: auto.uncomputed };
}

/** Total d'un paiement, toutes parts confondues. */
export function paymentTotal(payment: HousePayment, members: Pair<string>): number {
  return members.reduce((sum, id) => sum + (payment.amounts[id] ?? 0), 0);
}

/** Ce que le premier membre a payé au-delà de la moitié (négatif : en deçà). */
function excessOf(payment: HousePayment, members: Pair<string>): number {
  return (payment.amounts[members[0]] ?? 0) - paymentTotal(payment, members) / 2;
}
