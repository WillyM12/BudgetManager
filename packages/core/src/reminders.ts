/**
 * Rappels du foyer (docs/01-specification.md §5.8) : ce qui attend une action.
 * Calculés ici, à partir des seules données du foyer et de la date du jour,
 * pour que l'appli (cloche) et le service de synchronisation (notifications)
 * disent exactement la même chose.
 */
import type { BankConnection, BankTransaction } from './bank.ts';
import { computeMonth } from './budget.ts';
import {
  classify,
  effectiveRules,
  TRANSFER_CUTOFF_DAY,
  type Classification,
  type Rule,
  type TransferPattern,
} from './classify.ts';
import type { Category } from './model.ts';
import { assembleMonth, type MonthData } from './month-input.ts';
import { formatEuro } from './money.ts';
import { addMonths, formatMonth, type MonthKey } from './month.ts';
import type { Pair } from './pair.ts';
import { monthReview } from './review.ts';
import { keepLargestTransfers, loanDebits, memberTransfers } from './transfers.ts';

/** Jour du mois à partir duquel un virement attendu et absent est rappelé. */
export const TRANSFER_REMINDER_DAY = 5;
/** Nombre de jours avant la fin de l'autorisation bancaire où elle est rappelée. */
export const CONSENT_REMINDER_DAYS = 7;

export type Reminder =
  | {
      readonly kind: 'toClassify';
      readonly count: number;
      /** Opération à classer la plus récente. */
      readonly latestId: string;
    }
  | { readonly kind: 'closeMonth'; readonly month: MonthKey }
  | { readonly kind: 'salaryMissing'; readonly memberId: string; readonly month: MonthKey }
  | {
      readonly kind: 'transferMissing';
      readonly memberId: string;
      readonly month: MonthKey;
      /** Reste attendu, en euros. */
      readonly missing: number;
    }
  | { readonly kind: 'categoryOver'; readonly month: MonthKey; readonly count: number }
  | { readonly kind: 'bankConsent'; readonly expired: boolean; readonly validUntil: string };

export interface ReminderData extends Omit<MonthData, 'month' | 'memberIds' | 'loanDebits'> {
  /** Membres du foyer : un seul tant que le conjoint n'a pas rejoint le foyer. */
  readonly memberIds: readonly string[];
  readonly transferPatterns: readonly TransferPattern[];
  readonly loanPatterns: readonly string[];
  readonly rules: readonly Rule[];
  readonly categories: readonly Category[];
  readonly transactions: readonly BankTransaction[];
  /** Mois clôturés. */
  readonly months: readonly { readonly month: MonthKey }[];
  readonly bankConnections: readonly Pick<BankConnection, 'status' | 'validUntil'>[];
}

/** Opérations avec leur classement, comme l'écran Opérations les montre. */
export function classifyTransactions(
  data: Pick<
    ReminderData,
    'rules' | 'charges' | 'transferPatterns' | 'loanPatterns' | 'transactions'
  >,
): { transaction: BankTransaction; classification: Classification }[] {
  const rules = effectiveRules(data.rules, data.charges, data.transferPatterns, data.loanPatterns);
  return keepLargestTransfers(
    data.transactions.map((transaction) => ({
      transaction,
      classification: classify(transaction, rules),
    })),
  );
}

const DAY = 86_400_000;
const cents = (amount: number) => Math.round(amount * 100);

/**
 * Rappels du jour `today` (AAAA-MM-JJ), dans un ordre stable : opérations à
 * classer, mois à clôturer, salaires, virements, dépassements, banque.
 */
export function reminders(data: ReminderData, today: string): Reminder[] {
  const month = today.slice(0, 7) as MonthKey;
  const day = Number(today.slice(8, 10));
  const items = classifyTransactions(data);
  const result: Reminder[] = [];

  const toClassify = items
    .filter((i) => i.classification.status === 'unclassified')
    .map((i) => i.transaction)
    .sort((x, y) => y.date.localeCompare(x.date) || y.id.localeCompare(x.id));
  const [latest] = toClassify;
  if (latest) result.push({ kind: 'toClassify', count: toClassify.length, latestId: latest.id });

  const previous = addMonths(month, -1);
  if (
    !data.months.some((m) => m.month === previous) &&
    data.transactions.some((t) => t.date.startsWith(`${previous}-`))
  ) {
    result.push({ kind: 'closeMonth', month: previous });
  }

  const [a, b] = data.memberIds;
  if (a !== undefined && b !== undefined) {
    const memberIds: Pair<string> = [a, b];
    const assembly = assembleMonth({ ...data, month, memberIds, loanDebits: loanDebits(items) });
    if (assembly.status === 'ready') {
      const [incomeA, incomeB] = assembly.incomes;
      for (const [memberId, source] of [
        [a, incomeA],
        [b, incomeB],
      ] as const) {
        if (source.kind === 'missing') result.push({ kind: 'salaryMissing', memberId, month });
      }
      // Les virements de M arrivent avant le jour de bascule : rappelés entre les deux.
      if (
        data.transactions.length > 0 &&
        day >= TRANSFER_REMINDER_DAY &&
        day <= TRANSFER_CUTOFF_DAY
      ) {
        const expected = computeMonth(assembly.input).members.map((m) => ({
          memberId: m.id,
          amount: m.transfer,
        }));
        for (const t of memberTransfers(month, expected, items)) {
          if (t.status !== 'received' && t.expected > 0) {
            const missing = (cents(t.expected) - cents(t.received)) / 100;
            result.push({ kind: 'transferMissing', memberId: t.memberId, month, missing });
          }
        }
      }
    }
  }

  if (data.transactions.length > 0) {
    const review = monthReview({
      month,
      categories: data.categories,
      charges: data.charges,
      items,
    });
    if (review.overCount > 0) {
      result.push({ kind: 'categoryOver', month, count: review.overCount });
    }
  }

  const connection = data.bankConnections[0];
  if (connection) {
    const left = Date.parse(connection.validUntil) - Date.parse(`${today}T00:00:00Z`);
    const expired = connection.status === 'expired' || left <= 0;
    if (expired || left <= CONSENT_REMINDER_DAYS * DAY) {
      result.push({ kind: 'bankConsent', expired, validUntil: connection.validUntil });
    }
  }
  return result;
}

/**
 * Clé d'un rappel masqué. Elle change avec ce qui le motive : le rappel
 * revient pour une nouvelle opération à classer, une catégorie de plus
 * dépassée, un autre mois ou une nouvelle autorisation bancaire.
 */
export function reminderKey(reminder: Reminder): string {
  const parts = ((): (string | number | boolean)[] => {
    switch (reminder.kind) {
      case 'toClassify':
        return [reminder.latestId];
      case 'closeMonth':
        return [reminder.month];
      case 'salaryMissing':
      case 'transferMissing':
        return [reminder.memberId, reminder.month];
      case 'categoryOver':
        return [reminder.month, reminder.count];
      case 'bankConsent':
        return [reminder.expired, reminder.validUntil];
    }
  })();
  return ['rappel', reminder.kind, ...parts].join(':');
}

export interface ReminderText {
  readonly title: string;
  readonly detail: string;
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (n: number, word: string) => `${String(n)} ${word}${n > 1 ? 's' : ''}`;
const dayText = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

/** Texte d'un rappel, pour la cloche de l'appli comme pour une notification. */
export function reminderText(reminder: Reminder, name: (memberId: string) => string): ReminderText {
  switch (reminder.kind) {
    case 'toClassify':
      return {
        title: `${plural(reminder.count, 'opération')} à classer`,
        detail: 'Le compte joint a des opérations que les règles ne reconnaissent pas.',
      };
    case 'closeMonth':
      return {
        title: `${capitalized(formatMonth(reminder.month))} à clôturer`,
        detail: 'Figez son bilan, le solde du compte joint et les tickets restaurant.',
      };
    case 'salaryMissing':
      return {
        title: `Salaire de ${name(reminder.memberId)} à saisir`,
        detail: `Sans lui, le budget de ${formatMonth(reminder.month)} compte un revenu nul.`,
      };
    case 'transferMissing':
      return {
        title: `Virement de ${name(reminder.memberId)} attendu`,
        detail: `Il manque ${formatEuro(reminder.missing)} sur le compte joint pour ${formatMonth(reminder.month)}.`,
      };
    case 'categoryOver':
      return {
        title: `${plural(reminder.count, 'catégorie')} au-delà du budget`,
        detail: `Dépenses de ${formatMonth(reminder.month)} plus élevées que prévu.`,
      };
    case 'bankConsent':
      return reminder.expired
        ? {
            title: 'Autorisation bancaire expirée',
            detail: 'Reconnectez le compte joint pour reprendre la synchronisation.',
          }
        : {
            title: 'Autorisation bancaire bientôt expirée',
            detail: `Elle prend fin le ${dayText.format(new Date(reminder.validUntil))} : renouvelez-la dans les réglages.`,
          };
  }
}
