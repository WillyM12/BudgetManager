/**
 * Classement des opérations du compte joint (spec §5.4 et §5.5).
 *
 * Le classement est calculé à l'affichage : une règle ajoutée ou modifiée
 * reclasse aussi les opérations passées. Seul le classement manuel est
 * enregistré, sur l'opération.
 */
import type { BankTransaction } from './bank.ts';
import type { DocData } from './documents.ts';
import type { Charge } from './model.ts';
import { addMonths, isMonthKey, type MonthKey } from './month.ts';

/** Destination d'une opération : une catégorie, une charge, ou ignorée (mouvement interne). */
export type ClassTarget =
  | { readonly kind: 'category'; readonly id: string }
  | { readonly kind: 'charge'; readonly id: string }
  | { readonly kind: 'ignore' };

/**
 * Part d'une opération répartie : un montant (positif) vers une catégorie, une
 * charge, ou ignoré (une part qui ne compte ni en dépense ni en entrée).
 */
export interface SplitPart {
  readonly target: ClassTarget;
  readonly amount: number;
}

/** Opération répartie à la main entre plusieurs destinations. */
export interface Split {
  readonly kind: 'split';
  readonly parts: readonly SplitPart[];
}

/**
 * Virement d'un membre vers le compte joint : il finance le budget, hors bilan.
 * `month` force le mois de budget, quand la règle du 20 ne convient pas.
 */
export interface Transfer {
  readonly kind: 'transfer';
  readonly memberId: string;
  readonly month?: MonthKey;
}

/**
 * Prélèvement du prêt immobilier : il paie la mensualité, suivie à part dans le
 * bilan, et fixe celle du budget suivant.
 */
export interface Loan {
  readonly kind: 'loan';
}

/** Destination d'une règle : une destination simple, un virement, ou le prêt. */
export type RuleTarget = ClassTarget | Transfer | Loan;

/** Classement manuel : une destination, une répartition, un virement, ou le prêt. */
export type ManualTarget = ClassTarget | Split | Transfer | Loan;

/** Nombre maximal de parts d'une répartition (vérifié aussi par les règles Firestore). */
export const MAX_SPLIT_PARTS = 20;

export type Direction = 'debit' | 'credit' | 'any';

export interface Rule {
  readonly id: string;
  /** Le libellé contient ce texte (sans tenir compte de la casse ni des accents). */
  readonly pattern: string;
  readonly direction: Direction;
  readonly target: ClassTarget;
}

/** Règle appliquée : une règle du foyer, d'une charge, ou le virement d'un membre. */
export type AppliedRule = Omit<Rule, 'target'> & { readonly target: RuleTarget };

/** Opération avec son classement manuel éventuel. */
export interface ClassifiedInput extends BankTransaction {
  readonly manual?: ManualTarget;
}

export type Classification =
  | { readonly status: 'manual'; readonly target: ManualTarget }
  | { readonly status: 'rule'; readonly target: RuleTarget; readonly ruleId: string }
  | { readonly status: 'unclassified' };

/** Majuscules, sans accents ni espaces superflus. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Préfixe des règles issues du motif bancaire d'une charge. */
export const CHARGE_RULE_PREFIX = 'charge:';

/** Préfixe des règles qui reconnaissent le virement d'un membre. */
export const TRANSFER_RULE_PREFIX = 'virement:';

/** Préfixe des règles qui reconnaissent les prélèvements du prêt immobilier. */
export const LOAN_RULE_PREFIX = 'pret:';

/** Mot qui identifie un membre dans le libellé de son virement vers le compte joint. */
export interface TransferPattern {
  readonly memberId: string;
  readonly pattern: string;
}

/**
 * Règles applicables : d'abord les virements des membres (un crédit qui porte
 * le nom d'un membre est son virement, quelle que soit la règle du foyer) et
 * les prélèvements du prêt (des débits), puis les motifs bancaires des charges
 * et les règles du foyer. Dans chaque groupe, le motif le plus long, donc le
 * plus précis, l'emporte ; à longueur égale, le motif d'une charge.
 */
export function effectiveRules(
  rules: readonly Rule[],
  charges: readonly Charge[],
  transfers: readonly TransferPattern[] = [],
  loans: readonly string[] = [],
): AppliedRule[] {
  const fromLoans: AppliedRule[] = loans.map((pattern, i) => ({
    id: `${LOAN_RULE_PREFIX}${String(i)}`,
    pattern,
    direction: 'debit',
    target: { kind: 'loan' },
  }));
  const fromTransfers: AppliedRule[] = transfers.map((t) => ({
    id: `${TRANSFER_RULE_PREFIX}${t.memberId}`,
    pattern: t.pattern,
    direction: 'credit',
    target: { kind: 'transfer', memberId: t.memberId },
  }));
  const fromCharges: Rule[] = charges.flatMap((c) =>
    c.bankPattern
      ? [
          {
            id: `${CHARGE_RULE_PREFIX}${c.id}`,
            pattern: c.bankPattern,
            direction: 'any' as const,
            target: { kind: 'charge' as const, id: c.id },
          },
        ]
      : [],
  );
  const byLength = (list: readonly AppliedRule[]) =>
    list
      .filter((r) => normalize(r.pattern) !== '')
      .toSorted((a, b) => normalize(b.pattern).length - normalize(a.pattern).length);
  return [...byLength([...fromTransfers, ...fromLoans]), ...byLength([...fromCharges, ...rules])];
}

export function matches(rule: AppliedRule, transaction: BankTransaction): boolean {
  if (rule.direction === 'debit' && transaction.amount >= 0) return false;
  if (rule.direction === 'credit' && transaction.amount <= 0) return false;
  return normalize(transaction.label).includes(normalize(rule.pattern));
}

/** `rules` : déjà passées par `effectiveRules`. */
export function classify(
  transaction: ClassifiedInput,
  rules: readonly AppliedRule[],
): Classification {
  if (transaction.manual) return { status: 'manual', target: transaction.manual };
  const rule = rules.find((r) => matches(r, transaction));
  return rule
    ? { status: 'rule', target: rule.target, ruleId: rule.id }
    : { status: 'unclassified' };
}

/** Nombre d'opérations classées par chaque règle (manuelles exclues). */
export function ruleCounts(
  transactions: readonly ClassifiedInput[],
  rules: readonly AppliedRule[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of transactions) {
    const c = classify(t, rules);
    if (c.status === 'rule') counts.set(c.ruleId, (counts.get(c.ruleId) ?? 0) + 1);
  }
  return counts;
}

/**
 * Classements faits par une règle, à garder sur les opérations quand on la
 * supprime : chacune devient un classement manuel, avec la même destination.
 */
export function classificationsOfRule(
  transactions: readonly ClassifiedInput[],
  rules: readonly AppliedRule[],
  ruleId: string,
): { readonly transactionId: string; readonly target: ManualTarget }[] {
  return transactions.flatMap((t) => {
    const c = classify(t, rules);
    return c.status === 'rule' && c.ruleId === ruleId
      ? [{ transactionId: t.id, target: c.target }]
      : [];
  });
}

/** Mots sans intérêt pour reconnaître un tiers dans un libellé bancaire. */
const NOISE = new Set([
  'CB',
  'CARTE',
  'PRLV',
  'PRELEVEMENT',
  'SEPA',
  'VIR',
  'VIREMENT',
  'INST',
  'RECU',
  'EMIS',
  'PAIEMENT',
  'ACHAT',
  'FACTURE',
  'DE',
  'DU',
  'DES',
  'LA',
  'LE',
  'LES',
  'EUR',
  'X',
]);

/**
 * Motif proposé pour une règle : un morceau continu du libellé, du premier mot
 * porteur (après les préfixes bancaires) jusqu'au troisième, en s'arrêtant au
 * premier numéro, date ou référence. Il est donc contenu dans le libellé.
 */
export function suggestPattern(label: string): string {
  const meaningful = (w: string) => w.length > 1 && !NOISE.has(w) && !/\d/.test(w);
  const tokens = normalize(label).split(' ');
  const start = tokens.findIndex(meaningful);
  if (start < 0) return '';
  const words: string[] = [];
  let count = 0;
  for (const token of tokens.slice(start)) {
    if (/\d/.test(token) || count === 3) break;
    words.push(token);
    if (meaningful(token)) count += 1;
  }
  // Le premier mot est porteur : on coupe après le dernier mot porteur.
  return words.slice(0, words.findLastIndex(meaningful) + 1).join(' ');
}

/**
 * Cible suggérée : celle d'une opération classée à la main dont le libellé
 * commence de la même façon (le motif suggéré est identique).
 */
export function suggestTarget(
  transaction: BankTransaction,
  history: readonly ClassifiedInput[],
): RuleTarget | undefined {
  const pattern = suggestPattern(transaction.label);
  if (!pattern) return undefined;
  const manual = history.find(
    (t) => t.manual && t.id !== transaction.id && suggestPattern(t.label) === pattern,
  )?.manual;
  // Une répartition dépend du montant : elle ne se propose pas.
  return manual?.kind === 'split' ? undefined : manual;
}

/** Ce qui revient à une destination ; `null` : non classé. Montant signé, comme l'opération. */
export interface Allocation {
  readonly target: RuleTarget | null;
  readonly amount: number;
}

const cents = (amount: number) => Math.round(amount * 100);

/**
 * Montants d'une opération par destination. Une répartition donne une part
 * par destination ; ce qu'elle ne couvre pas (ou dépasse) reste non classé,
 * pour que la somme égale toujours le montant de l'opération.
 */
export function allocations(
  transaction: BankTransaction,
  classification: Classification,
): Allocation[] {
  if (classification.status === 'unclassified') {
    return [{ target: null, amount: transaction.amount }];
  }
  const { target } = classification;
  if (target.kind !== 'split') return [{ target, amount: transaction.amount }];
  const sign = transaction.amount < 0 ? -1 : 1;
  const parts = target.parts.map((p) => ({ target: p.target, amount: sign * p.amount }));
  const rest = cents(transaction.amount) - parts.reduce((sum, p) => sum + cents(p.amount), 0);
  return rest === 0 ? parts : [...parts, { target: null, amount: rest / 100 }];
}

/** Une répartition est valide si ses parts sont positives et couvrent exactement le montant. */
export function isValidSplit(split: Split, amount: number): boolean {
  return (
    split.parts.length >= 2 &&
    split.parts.length <= MAX_SPLIT_PARTS &&
    split.parts.every((p) => p.amount > 0 && (p.target.kind === 'ignore' || p.target.id !== '')) &&
    split.parts.reduce((sum, p) => sum + cents(p.amount), 0) === cents(Math.abs(amount))
  );
}

const DIRECTIONS: readonly Direction[] = ['debit', 'credit', 'any'];

/** Jour du mois à partir duquel un virement finance le budget du mois suivant. */
export const TRANSFER_CUTOFF_DAY = 20;

/**
 * Mois de budget financé par un virement : le salaire de M−1 finance M, donc
 * un virement fait à partir du 20 compte pour le mois suivant.
 */
export function transferMonth(date: string, transfer: Transfer): MonthKey {
  if (transfer.month) return transfer.month;
  const month = addMonths(date.slice(0, 7), 0);
  return Number(date.slice(8, 10)) < TRANSFER_CUTOFF_DAY ? month : addMonths(month, 1);
}

function transferFromDoc(data: DocData): Transfer | undefined {
  const { memberId, month } = data;
  if (typeof memberId !== 'string' || !memberId) return undefined;
  if (month === undefined) return { kind: 'transfer', memberId };
  return typeof month === 'string' && isMonthKey(month)
    ? { kind: 'transfer', memberId, month }
    : undefined;
}

export function targetFromDoc(data: unknown): ClassTarget | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { kind, id } = data as DocData;
  if (kind === 'ignore') return { kind };
  if ((kind === 'category' || kind === 'charge') && typeof id === 'string' && id)
    return { kind, id };
  return undefined;
}

export function targetToDoc(target: ClassTarget): DocData {
  return target.kind === 'ignore' ? { kind: 'ignore' } : { kind: target.kind, id: target.id };
}

/** Classement manuel d'une opération, répartition comprise. */
export function manualFromDoc(data: unknown): ManualTarget | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { kind, parts } = data as DocData;
  if (kind === 'transfer') return transferFromDoc(data as DocData);
  if (kind === 'loan') return { kind: 'loan' };
  if (kind !== 'split') return targetFromDoc(data);
  if (!Array.isArray(parts)) return undefined;
  const read: SplitPart[] = [];
  for (const part of parts as unknown[]) {
    const { target, amount } = (part ?? {}) as DocData;
    const t = targetFromDoc(target);
    if (!t || typeof amount !== 'number' || !(amount > 0)) return undefined;
    read.push({ target: t, amount });
  }
  return read.length >= 2 ? { kind: 'split', parts: read } : undefined;
}

export function manualToDoc(manual: ManualTarget): DocData {
  if (manual.kind === 'loan') return { kind: 'loan' };
  if (manual.kind === 'transfer') {
    return manual.month
      ? { kind: 'transfer', memberId: manual.memberId, month: manual.month }
      : { kind: 'transfer', memberId: manual.memberId };
  }
  if (manual.kind !== 'split') return targetToDoc(manual);
  return {
    kind: 'split',
    parts: manual.parts.map((p) => ({ target: targetToDoc(p.target), amount: p.amount })),
  };
}

export function ruleFromDoc(id: string, data: DocData): Rule {
  const target = targetFromDoc(data.target);
  if (typeof data.pattern !== 'string' || !normalize(data.pattern)) throw new Error('Motif vide');
  if (!target) throw new Error('Destination invalide');
  const direction = DIRECTIONS.includes(data.direction as Direction)
    ? (data.direction as Direction)
    : 'any';
  return { id, pattern: data.pattern, direction, target };
}

export function ruleToDoc(rule: Rule): DocData {
  return { pattern: rule.pattern, direction: rule.direction, target: targetToDoc(rule.target) };
}
