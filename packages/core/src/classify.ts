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

/** Destination d'une opération : une catégorie, une charge, ou ignorée (mouvement interne). */
export type ClassTarget =
  | { readonly kind: 'category'; readonly id: string }
  | { readonly kind: 'charge'; readonly id: string }
  | { readonly kind: 'ignore' };

export type Direction = 'debit' | 'credit' | 'any';

export interface Rule {
  readonly id: string;
  /** Le libellé contient ce texte (sans tenir compte de la casse ni des accents). */
  readonly pattern: string;
  readonly direction: Direction;
  readonly target: ClassTarget;
}

/** Opération avec son classement manuel éventuel. */
export interface ClassifiedInput extends BankTransaction {
  readonly manual?: ClassTarget;
}

export type Classification =
  | { readonly status: 'manual'; readonly target: ClassTarget }
  | { readonly status: 'rule'; readonly target: ClassTarget; readonly ruleId: string }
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

/**
 * Règles applicables : les motifs bancaires des charges (débits) et les règles
 * du foyer. Quand plusieurs correspondent, le motif le plus long, donc le plus
 * précis, l'emporte ; à longueur égale, le motif d'une charge.
 */
export function effectiveRules(rules: readonly Rule[], charges: readonly Charge[]): Rule[] {
  const fromCharges: Rule[] = charges.flatMap((c) =>
    c.bankPattern
      ? [
          {
            id: `${CHARGE_RULE_PREFIX}${c.id}`,
            pattern: c.bankPattern,
            direction: 'debit' as const,
            target: { kind: 'charge' as const, id: c.id },
          },
        ]
      : [],
  );
  return [...fromCharges, ...rules]
    .filter((r) => normalize(r.pattern) !== '')
    .toSorted((a, b) => normalize(b.pattern).length - normalize(a.pattern).length);
}

export function matches(rule: Rule, transaction: BankTransaction): boolean {
  if (rule.direction === 'debit' && transaction.amount >= 0) return false;
  if (rule.direction === 'credit' && transaction.amount <= 0) return false;
  return normalize(transaction.label).includes(normalize(rule.pattern));
}

/** `rules` : déjà passées par `effectiveRules`. */
export function classify(transaction: ClassifiedInput, rules: readonly Rule[]): Classification {
  if (transaction.manual) return { status: 'manual', target: transaction.manual };
  const rule = rules.find((r) => matches(r, transaction));
  return rule
    ? { status: 'rule', target: rule.target, ruleId: rule.id }
    : { status: 'unclassified' };
}

/** Nombre d'opérations classées par chaque règle (manuelles exclues). */
export function ruleCounts(
  transactions: readonly ClassifiedInput[],
  rules: readonly Rule[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of transactions) {
    const c = classify(t, rules);
    if (c.status === 'rule') counts.set(c.ruleId, (counts.get(c.ruleId) ?? 0) + 1);
  }
  return counts;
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
): ClassTarget | undefined {
  const pattern = suggestPattern(transaction.label);
  if (!pattern) return undefined;
  return history.find(
    (t) => t.manual && t.id !== transaction.id && suggestPattern(t.label) === pattern,
  )?.manual;
}

const DIRECTIONS: readonly Direction[] = ['debit', 'credit', 'any'];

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
