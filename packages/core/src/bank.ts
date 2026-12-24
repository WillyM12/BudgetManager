/**
 * Suivi bancaire (docs/02-architecture.md §5) : opérations du compte joint,
 * écrites par le service de synchronisation et lues par l'appli.
 */
import type { ManualTarget } from './classify.ts';
import { manualFromDoc } from './classify.ts';
import type { DocData } from './documents.ts';

/** Opération du compte joint. Montant signé : négatif pour un débit. */
export interface BankTransaction {
  readonly id: string;
  /** Date de comptabilisation, AAAA-MM-JJ. */
  readonly date: string;
  readonly label: string;
  readonly amount: number;
  readonly currency: string;
  /** Classement manuel, fait dans l'appli (le seul champ que le client écrit). */
  readonly manual?: ManualTarget;
}

/** État de la connexion au compte joint, sans aucun jeton. */
export interface BankConnection {
  readonly status: 'active' | 'expired' | 'error';
  readonly accountName: string;
  /** IBAN réduit à ses 4 derniers caractères, ex. « •••• 1234 ». */
  readonly ibanMasked: string;
  /** Fin de l'autorisation donnée à la banque, ISO 8601. */
  readonly validUntil: string;
  readonly lastSyncAt?: string;
  readonly lastError?: string;
  /** Dernier solde comptable lu à la banque, et sa date (AAAA-MM-JJ). */
  readonly balance?: { readonly amount: number; readonly date: string };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function bankTransactionFromDoc(id: string, data: DocData): BankTransaction {
  const { date, label, amount, currency } = data;
  if (typeof date !== 'string' || !DATE.test(date))
    throw new Error(`Date invalide : ${String(date)}`);
  if (typeof amount !== 'number' || !Number.isFinite(amount)) throw new Error('Montant invalide');
  const manual = manualFromDoc(data.manual);
  return {
    id,
    date,
    label: typeof label === 'string' ? label : '',
    amount,
    currency: typeof currency === 'string' ? currency : 'EUR',
    ...(manual ? { manual } : {}),
  };
}

export function bankTransactionToDoc(transaction: BankTransaction): DocData {
  return {
    date: transaction.date,
    label: transaction.label,
    amount: transaction.amount,
    currency: transaction.currency,
  };
}

const STATUSES: readonly BankConnection['status'][] = ['active', 'expired', 'error'];

export function bankConnectionFromDoc(data: DocData): BankConnection {
  const status = STATUSES.includes(data.status as BankConnection['status'])
    ? (data.status as BankConnection['status'])
    : 'error';
  const text = (key: string) => (typeof data[key] === 'string' ? data[key] : '');
  const connection: BankConnection = {
    status,
    accountName: text('accountName'),
    ibanMasked: text('ibanMasked'),
    validUntil: text('validUntil'),
  };
  return {
    ...connection,
    ...(text('lastSyncAt') ? { lastSyncAt: text('lastSyncAt') } : {}),
    ...(text('lastError') ? { lastError: text('lastError') } : {}),
    ...(typeof data.balance === 'number' &&
    Number.isFinite(data.balance) &&
    DATE.test(text('balanceDate'))
      ? { balance: { amount: data.balance, date: text('balanceDate') } }
      : {}),
  };
}

/** Délai d'alerte avant la fin de l'autorisation bancaire (docs/02-architecture.md §5). */
export const CONSENT_WARNING_DAYS = 15;

/** Jours restants avant la fin de l'autorisation (arrondi vers le bas). */
export function consentDaysLeft(connection: BankConnection, now: Date): number {
  const end = Date.parse(connection.validUntil);
  if (Number.isNaN(end)) return 0;
  return Math.floor((end - now.getTime()) / 86_400_000);
}

/** « •••• 1234 » à partir d'un IBAN. */
export function maskIban(iban: string): string {
  const compact = iban.replace(/\s/g, '');
  return compact.length >= 4 ? `•••• ${compact.slice(-4)}` : '••••';
}
