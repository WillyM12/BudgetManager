/** Synchronisation du compte joint d'un foyer. */
import { bankTransactionToDoc, COLLECTIONS } from '@budget/core';
import { EbError, type EnableBanking, type PsuHeaders } from './enablebanking.ts';
import type { Firestore } from './firestore.ts';
import { toBankTransactions } from './mapping.ts';

/** Session Enable Banking d'un foyer : illisible par l'appli (règles Firestore). */
export const sessionPath = (hid: string) => `bankSessions/${hid}`;
export const connectionPath = (hid: string) =>
  `households/${hid}/${COLLECTIONS.bankConnections}/joint`;

export interface StoredSession {
  readonly sessionId: string;
  readonly accountUid: string;
  readonly validUntil: string;
}

const DAY = 86_400_000;
/** Première synchronisation : 90 jours d'historique. Ensuite, 10 jours de recouvrement. */
const FIRST_SYNC_DAYS = 90;
const OVERLAP_DAYS = 10;

const day = (time: number) => new Date(time).toISOString().slice(0, 10);

/** Soldes comptables d'abord : ils correspondent aux opérations comptabilisées importées. */
const BALANCE_TYPES = ['CLBD', 'ITBD', 'XPCD', 'CLAV', 'ITAV'];

/**
 * Solde du compte joint, pour la clôture du mois (core/closing.ts). Facultatif :
 * une banque qui ne le donne pas n'empêche pas la synchronisation.
 */
async function readBalance(
  bank: EnableBanking,
  accountUid: string,
  today: string,
  psu?: PsuHeaders,
): Promise<{ balance: number; balanceDate: string } | null> {
  try {
    const balances = await bank.balances(accountUid, psu);
    const rank = (type: string) => {
      const i = BALANCE_TYPES.indexOf(type);
      return i === -1 ? BALANCE_TYPES.length : i;
    };
    const best = balances.toSorted((a, b) => rank(a.balance_type) - rank(b.balance_type))[0];
    const amount = Number(best?.balance_amount.amount);
    if (!best || !Number.isFinite(amount)) return null;
    const date = best.reference_date ?? '';
    return { balance: amount, balanceDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today };
  } catch {
    return null;
  }
}

/** Champs écrits par la synchronisation ; le classement fait dans l'appli est conservé. */
const TRANSACTION_FIELDS = ['date', 'label', 'amount', 'currency'];

export async function syncHousehold(
  deps: { db: Firestore; bank: EnableBanking; now: () => number },
  hid: string,
  psu?: PsuHeaders,
): Promise<{ count: number }> {
  const { db, bank, now } = deps;
  const session = (await db.get(sessionPath(hid))) as StoredSession | null;
  if (!session) return { count: 0 };
  const connection = await db.get(connectionPath(hid));

  if (Date.parse(session.validUntil) <= now()) {
    await db.commit([{ path: connectionPath(hid), data: { status: 'expired' }, mask: ['status'] }]);
    return { count: 0 };
  }

  const lastSync =
    typeof connection?.lastSyncAt === 'string' ? Date.parse(connection.lastSyncAt) : NaN;
  const from = Number.isNaN(lastSync)
    ? now() - FIRST_SYNC_DAYS * DAY
    : lastSync - OVERLAP_DAYS * DAY;

  try {
    const transactions = await toBankTransactions(
      await bank.transactions(session.accountUid, day(from), psu),
    );
    const balance = await readBalance(bank, session.accountUid, day(now()), psu);
    await db.commit([
      ...transactions.map((t) => ({
        path: `households/${hid}/${COLLECTIONS.transactions}/${t.id}`,
        data: bankTransactionToDoc(t),
        mask: TRANSACTION_FIELDS,
      })),
      {
        path: connectionPath(hid),
        data: { status: 'active', lastSyncAt: new Date(now()).toISOString(), ...balance },
        mask: ['status', 'lastSyncAt', 'lastError', ...(balance ? ['balance', 'balanceDate'] : [])],
      },
    ]);
    return { count: transactions.length };
  } catch (error) {
    const lost = error instanceof EbError && error.consentLost;
    await db.commit([
      {
        path: connectionPath(hid),
        data: {
          status: lost ? 'expired' : 'error',
          lastError: lost
            ? 'Autorisation de la banque expirée ou retirée : reconnectez le compte.'
            : 'La banque n’a pas répondu. Nouvel essai à la prochaine synchronisation.',
        },
        mask: ['status', 'lastError'],
      },
    ]);
    throw error;
  }
}
