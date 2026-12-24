/**
 * Accès Firestore (docs/02-architecture.md §4). Les règles d'accès sont dans
 * firebase/firestore.rules ; le format des documents dans @budget/core (documents.ts).
 */
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import {
  bankConnectionFromDoc,
  bankTransactionFromDoc,
  categoryFromDoc,
  categoryToDoc,
  closingFromDoc,
  closingToDoc,
  chargeFromDoc,
  chargeToDoc,
  housePaymentFromDoc,
  housePaymentToDoc,
  COLLECTIONS,
  docIds,
  householdSettingsFromDoc,
  householdSettingsToDoc,
  incomeFromDoc,
  incomeToDoc,
  memberSettingsFromDoc,
  PUSH_SUBSCRIPTIONS,
  memberSettingsToDoc,
  readAll,
  ruleFromDoc,
  ruleToDoc,
  SCHEMA_VERSION,
  manualToDoc,
  type DocData,
} from '@budget/core';
import { householdFromDoc, pickHousehold } from './converters';

/** Identifiant stable d'un abonnement : l'empreinte de son adresse d'envoi. */
async function subscriptionId(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
import { reportingWrites } from './writeErrors';
import {
  EMPTY_DATA,
  INITIAL_CATEGORIES,
  type BankApi,
  type HouseholdData,
  type Invitation,
  type Repository,
} from './model';

/** Durée de validité d'une invitation. */
const INVITATION_DAYS = 7;

/** Code d'invitation : 20 caractères aléatoires (environ 119 bits). */
/** Collections écoutées par `watchData` : une par clé de HouseholdData. */
const COLLECTION_COUNT = Object.keys(EMPTY_DATA).length;

export function newInvitationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/**
 * Écoute une requête en se réabonnant après une erreur. Firestore arrête
 * définitivement un écouteur refusé, or un refus peut n'être que passager :
 * juste après la création du foyer, le serveur ne le connaît pas encore.
 */
function resilientSnapshot(
  target: Query,
  onNext: (snapshot: QuerySnapshot) => void,
  label: string,
): () => void {
  let stop: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  const subscribe = () => {
    stop = onSnapshot(
      target,
      { includeMetadataChanges: false },
      (snapshot) => {
        attempt = 0;
        onNext(snapshot);
      },
      (error) => {
        console.warn(`Écoute interrompue (${label}), nouvelle tentative`, error);
        attempt += 1;
        timer = setTimeout(subscribe, Math.min(30_000, 500 * 2 ** attempt));
      },
    );
  };
  subscribe();
  return () => {
    clearTimeout(timer);
    stop?.();
  };
}

const warnInvalid = (path: string) => (id: string, error: unknown) => {
  console.warn(`Document ignoré : ${path}/${id}`, error);
};

export function firestoreRepository(db: Firestore, bank: BankApi | null = null): Repository {
  const household = (hid: string) => doc(db, 'households', hid);
  const sub = (hid: string, name: string) => collection(db, 'households', hid, name);

  return reportingWrites({
    bank,

    watchHousehold(uid, onChange) {
      const mine = query(collection(db, 'households'), where('members', 'array-contains', uid));
      return resilientSnapshot(
        mine,
        (snapshot) => {
          // Une réponse vide du cache local (appareil neuf, hors ligne) ne prouve pas
          // l'absence de foyer : on attend le serveur, sans quoi l'appli proposerait
          // d'en créer un second.
          if (snapshot.empty && snapshot.metadata.fromCache) return;
          const chosen = pickHousehold(snapshot.docs.map((d) => ({ id: d.id, data: d.data() })));
          const pending = snapshot.docs.find((d) => d.id === chosen?.id)?.metadata.hasPendingWrites;
          // Foyer en cours de création : on attend la confirmation du serveur
          // avant d'écouter ses données.
          if (chosen && pending && !chosen.data.createdAt) return;
          onChange(chosen ? householdFromDoc(chosen.id, chosen.data) : null);
        },
        'foyer',
      );
    },

    watchData(hid, onChange) {
      // On ne publie qu'une fois chaque collection reçue : les écrans lisent
      // des données complètes dès leur ouverture.
      let data: HouseholdData = EMPTY_DATA;
      const received = new Set<string>();
      const listen = <K extends keyof HouseholdData>(
        key: K,
        read: (id: string, d: DocData) => HouseholdData[K][number],
      ) => {
        const name = COLLECTIONS[key];
        return resilientSnapshot(
          sub(hid, name),
          (snapshot) => {
            const docs = snapshot.docs.map((d) => ({ id: d.id, data: d.data() }));
            data = { ...data, [key]: readAll(docs, read, warnInvalid(name)) };
            received.add(name);
            if (received.size === COLLECTION_COUNT) onChange(data);
          },
          name,
        );
      };

      const stops = [
        listen('householdSettings', (_, d) => householdSettingsFromDoc(d)),
        listen('memberSettings', (_, d) => memberSettingsFromDoc(d)),
        listen('categories', categoryFromDoc),
        listen('charges', chargeFromDoc),
        listen('incomes', (_, d) => incomeFromDoc(d)),
        listen('housePayments', housePaymentFromDoc),
        listen('transactions', bankTransactionFromDoc),
        listen('bankConnections', (_, d) => bankConnectionFromDoc(d)),
        listen('rules', ruleFromDoc),
        listen('months', closingFromDoc),
      ];
      return () => {
        stops.forEach((stop) => {
          stop();
        });
      };
    },

    async createHousehold(uid, firstName) {
      const ref = doc(collection(db, 'households'));
      const batch = writeBatch(db);
      batch.set(ref, {
        members: [uid],
        profiles: { [uid]: { firstName } },
        schemaVersion: SCHEMA_VERSION,
        createdAt: serverTimestamp(),
      });
      INITIAL_CATEGORIES.forEach((name, order) => {
        batch.set(doc(sub(ref.id, COLLECTIONS.categories)), { name, order, archived: false });
      });
      await batch.commit();
      return ref.id;
    },

    setAlertsDismissed(hid, keys, dismissed) {
      return updateDoc(household(hid), {
        dismissedAlerts: dismissed ? arrayUnion(...keys) : arrayRemove(...keys),
      });
    },

    async savePushSubscription(hid, uid, subscription) {
      await setDoc(
        doc(household(hid), PUSH_SUBSCRIPTIONS, await subscriptionId(subscription.endpoint)),
        { memberId: uid, ...subscription, createdAt: serverTimestamp() },
      );
    },

    async deletePushSubscription(hid, endpoint) {
      await deleteDoc(doc(household(hid), PUSH_SUBSCRIPTIONS, await subscriptionId(endpoint)));
    },

    saveLoanPatterns(hid, patterns) {
      return updateDoc(household(hid), { loanPatterns: [...patterns] });
    },

    updateProfile(hid, uid, profile) {
      return updateDoc(household(hid), { [`profiles.${uid}`]: profile });
    },

    async createInvitation(hid, uid, inviterName) {
      const code = newInvitationCode();
      const expiresAt = new Date(Date.now() + INVITATION_DAYS * 86_400_000);
      await setDoc(doc(db, 'invitations', code), {
        hid,
        createdBy: uid,
        inviterName,
        expiresAt: Timestamp.fromDate(expiresAt),
      });
      return { code, hid, createdBy: uid, inviterName, expiresAt };
    },

    async getInvitation(code) {
      const snapshot = await getDoc(doc(db, 'invitations', code));
      const data = snapshot.data();
      if (!data) return null;
      const expiresAt = (data.expiresAt as Timestamp).toDate();
      return {
        code,
        hid: String(data.hid),
        createdBy: String(data.createdBy),
        inviterName: String(data.inviterName ?? ''),
        expiresAt,
      };
    },

    async joinHousehold(invitation: Invitation, uid, firstName) {
      const batch = writeBatch(db);
      const ref = household(invitation.hid);
      // Le foyer n'est pas lisible avant l'adhésion : la liste vient de l'invitation.
      batch.update(ref, {
        members: [invitation.createdBy, uid],
        [`profiles.${uid}`]: { firstName },
        invitation: invitation.code,
      });
      batch.delete(doc(db, 'invitations', invitation.code));
      await batch.commit();
    },

    saveHouseholdSettings(hid, settings) {
      return setDoc(
        doc(sub(hid, COLLECTIONS.householdSettings), docIds.householdSettings(settings)),
        householdSettingsToDoc(settings),
      );
    },

    saveMemberSettings(hid, settings) {
      return setDoc(
        doc(sub(hid, COLLECTIONS.memberSettings), docIds.memberSettings(settings)),
        memberSettingsToDoc(settings),
      );
    },

    saveIncome(hid, income) {
      return setDoc(doc(sub(hid, COLLECTIONS.incomes), docIds.income(income)), incomeToDoc(income));
    },

    saveCategory(hid, category) {
      return setDoc(doc(sub(hid, COLLECTIONS.categories), category.id), categoryToDoc(category));
    },

    saveCharge(hid, charge) {
      return setDoc(doc(sub(hid, COLLECTIONS.charges), charge.id), chargeToDoc(charge));
    },

    deleteCharge(hid, chargeId) {
      return deleteDoc(doc(sub(hid, COLLECTIONS.charges), chargeId));
    },

    saveHousePayment(hid, payment) {
      return setDoc(
        doc(sub(hid, COLLECTIONS.housePayments), payment.id),
        housePaymentToDoc(payment),
      );
    },

    deleteHousePayment(hid, paymentId) {
      return deleteDoc(doc(sub(hid, COLLECTIONS.housePayments), paymentId));
    },

    saveRule(hid, rule) {
      return setDoc(doc(sub(hid, COLLECTIONS.rules), rule.id), ruleToDoc(rule));
    },

    async deleteRule(hid, ruleId, keep) {
      // Par lots (500 écritures au plus) ; la règle part avec le dernier.
      const SIZE = 400;
      for (let start = 0; start === 0 || start < keep.length; start += SIZE) {
        const batch = writeBatch(db);
        for (const { transactionId, target } of keep.slice(start, start + SIZE)) {
          batch.update(doc(sub(hid, COLLECTIONS.transactions), transactionId), {
            manual: manualToDoc(target),
          });
        }
        if (start + SIZE >= keep.length) batch.delete(doc(sub(hid, COLLECTIONS.rules), ruleId));
        await batch.commit();
      }
    },

    closeMonth(hid, closing) {
      return setDoc(doc(sub(hid, COLLECTIONS.months), closing.month), closingToDoc(closing));
    },

    reopenMonth(hid, month) {
      return deleteDoc(doc(sub(hid, COLLECTIONS.months), month));
    },

    classifyTransaction(hid, transactionId, target) {
      return updateDoc(doc(sub(hid, COLLECTIONS.transactions), transactionId), {
        manual: target ? manualToDoc(target) : deleteField(),
      });
    },

    newId() {
      return doc(collection(db, 'ids')).id;
    },
  });
}
