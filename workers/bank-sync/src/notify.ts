/**
 * Notifications des rappels d'un foyer (docs/01-specification.md §5.8), après
 * chaque synchronisation : les mêmes rappels que la cloche de l'appli, envoyés
 * une seule fois, sauf ceux qu'un membre a masqués.
 */
import {
  bankConnectionFromDoc,
  bankTransactionFromDoc,
  categoryFromDoc,
  chargeFromDoc,
  closingFromDoc,
  COLLECTIONS,
  householdSettingsFromDoc,
  incomeFromDoc,
  memberSettingsFromDoc,
  PUSH_SUBSCRIPTIONS,
  readAll,
  reminderKey,
  reminders,
  reminderText,
  ruleFromDoc,
  type DocData,
} from '@budget/core';
import type { Data, Firestore } from './firestore.ts';
import type { Fetch } from './google.ts';
import { sendPush, type PushMessage, type PushTarget, type VapidKeys } from './webpush.ts';

/** Rappels déjà envoyés à un foyer : illisible par l'appli (règles Firestore). */
export const pushStatePath = (hid: string) => `pushStates/${hid}`;

export interface NotifyDeps {
  readonly db: Firestore;
  readonly fetchFn: Fetch;
  readonly now: () => number;
  readonly vapid: VapidKeys;
}

/** Date du jour à Paris, AAAA-MM-JJ. */
export function parisDay(time: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(time);
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

function target(data: Data): PushTarget | null {
  const { endpoint, p256dh, auth } = data;
  return typeof endpoint === 'string' && typeof p256dh === 'string' && typeof auth === 'string'
    ? { endpoint, p256dh, auth }
    : null;
}

/** Un seul message, même pour plusieurs rappels nouveaux. Aucun montant. */
export function pushMessage(titles: readonly string[], count: number): PushMessage {
  const [first] = titles;
  return titles.length === 1 && first !== undefined
    ? { title: first, body: 'Touchez pour voir les rappels.', url: '/rappels', count }
    : {
        title: `${String(titles.length)} nouveaux rappels`,
        body: titles.join(' · '),
        url: '/rappels',
        count,
      };
}

async function householdReminders(db: Firestore, hid: string, today: string) {
  const household = await db.get(`households/${hid}`);
  if (!household) return [];
  const members = strings(household.members);
  const profiles = (household.profiles ?? {}) as Record<
    string,
    { firstName?: unknown; transferPattern?: unknown } | undefined
  >;
  const firstName = (uid: string) => {
    const name = profiles[uid]?.firstName;
    return typeof name === 'string' && name !== '' ? name : 'un membre';
  };
  const dismissed = strings(household.dismissedAlerts);

  const read = async <T>(collection: string, fromDoc: (id: string, data: DocData) => T) =>
    readAll(await db.list(`households/${hid}/${collection}`), fromDoc, (id, error) => {
      console.warn(`Foyer ${hid}, ${collection}/${id} ignoré :`, error);
    });
  const [
    householdSettings,
    memberSettings,
    incomes,
    categories,
    charges,
    transactions,
    bankConnections,
    rules,
    months,
  ] = await Promise.all([
    read(COLLECTIONS.householdSettings, (_, d) => householdSettingsFromDoc(d)),
    read(COLLECTIONS.memberSettings, (_, d) => memberSettingsFromDoc(d)),
    read(COLLECTIONS.incomes, (_, d) => incomeFromDoc(d)),
    read(COLLECTIONS.categories, categoryFromDoc),
    read(COLLECTIONS.charges, chargeFromDoc),
    read(COLLECTIONS.transactions, bankTransactionFromDoc),
    read(COLLECTIONS.bankConnections, (_, d) => bankConnectionFromDoc(d)),
    read(COLLECTIONS.rules, ruleFromDoc),
    read(COLLECTIONS.months, closingFromDoc),
  ]);

  return reminders(
    {
      memberIds: members,
      transferPatterns: members.map((memberId) => {
        const { transferPattern, firstName: name } = profiles[memberId] ?? {};
        const pattern = typeof transferPattern === 'string' ? transferPattern : name;
        return { memberId, pattern: typeof pattern === 'string' ? pattern : '' };
      }),
      loanPatterns: strings(household.loanPatterns).filter((p) => p.trim() !== ''),
      householdSettings,
      memberSettings,
      incomes,
      categories,
      charges,
      transactions,
      bankConnections,
      rules,
      months,
    },
    today,
  )
    .map((reminder) => ({
      key: reminderKey(reminder),
      title: reminderText(reminder, firstName).title,
    }))
    .filter((r) => !dismissed.includes(r.key));
}

/**
 * Envoie les rappels nouveaux du foyer à ses téléphones abonnés. Les
 * abonnements disparus sont supprimés.
 */
export async function notifyHousehold(deps: NotifyDeps, hid: string): Promise<{ sent: number }> {
  const { db, fetchFn, now, vapid } = deps;
  const subscriptions = (await db.list(`households/${hid}/${PUSH_SUBSCRIPTIONS}`)).flatMap(
    ({ id, data }) => {
      const t = target(data);
      return t ? [{ id, target: t }] : [];
    },
  );
  if (subscriptions.length === 0) return { sent: 0 };

  const current = await householdReminders(db, hid, parisDay(now()));
  const state = await db.get(pushStatePath(hid));
  const already = strings(state?.sent);
  const fresh = current.filter((r) => !already.includes(r.key));

  let sent = 0;
  let delivered = fresh.length === 0;
  if (fresh.length > 0) {
    const message = pushMessage(
      fresh.map((r) => r.title),
      current.length,
    );
    for (const { id, target: t } of subscriptions) {
      try {
        const status = await sendPush(t, message, vapid, fetchFn, now());
        if (status === 404 || status === 410) {
          await db.remove(`households/${hid}/${PUSH_SUBSCRIPTIONS}/${id}`);
        } else if (status >= 200 && status < 300) {
          sent += 1;
          delivered = true;
        } else {
          console.error(`Foyer ${hid} : service de push en erreur (${String(status)})`);
        }
      } catch (error) {
        console.error(`Foyer ${hid} : envoi impossible`, error);
      }
    }
  }
  // Un échec de tous les envois laisse les rappels à envoyer au prochain passage.
  if (delivered) {
    await db.commit([
      {
        path: pushStatePath(hid),
        data: { sent: current.map((r) => r.key), updatedAt: new Date(now()).toISOString() },
      },
    ]);
  }
  return { sent };
}
