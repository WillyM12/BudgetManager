import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

let env: RulesTestEnvironment;

const HID = 'foyer';
const W = 'uid-membre-a';
const L = 'uid-membre-b';
const STRANGER = 'uid-autre';

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-budgetmanager',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});

afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'households', HID), { members: [W, L], schemaVersion: 1 });
    await setDoc(doc(db, 'households', HID, 'charges', 'edf'), { label: 'Électricité' });
    await setDoc(doc(db, 'households', HID, 'transactions', 't1'), { amount: -32.99 });
    await setDoc(doc(db, 'households', HID, 'months', '2026-11'), { closed: true });
  });
});

const as = (uid: string | null) =>
  (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

describe('foyer', () => {
  it('est lisible par ses deux membres', async () => {
    await assertSucceeds(getDoc(doc(as(W), 'households', HID)));
    await assertSucceeds(getDoc(doc(as(L), 'households', HID)));
  });

  it('est invisible pour un autre utilisateur ou sans connexion', async () => {
    await assertFails(getDoc(doc(as(STRANGER), 'households', HID)));
    await assertFails(getDoc(doc(as(null), 'households', HID)));
  });

  it('peut être créé par un utilisateur seul, avec son profil', async () => {
    await assertSucceeds(
      setDoc(doc(as(STRANGER), 'households', 'neuf'), {
        members: [STRANGER],
        profiles: { [STRANGER]: { firstName: 'Camille' } },
      }),
    );
  });

  it('peut être créé avec ses catégories initiales en un seul lot', async () => {
    const db = as(STRANGER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'households', 'neuf'), {
      members: [STRANGER],
      profiles: { [STRANGER]: { firstName: 'Camille' } },
    });
    batch.set(doc(db, 'households', 'neuf', 'categories', 'logement'), { name: 'Logement' });
    await assertSucceeds(batch.commit());
  });

  it('ne permet pas d’écrire dans le foyer d’un autre en créant le sien', async () => {
    const db = as(STRANGER);
    const batch = writeBatch(db);
    batch.set(doc(db, 'households', 'neuf'), {
      members: [STRANGER],
      profiles: { [STRANGER]: { firstName: 'Intrus' } },
    });
    batch.set(doc(db, 'households', HID, 'charges', 'intrus'), { label: 'piratage' });
    await assertFails(batch.commit());
  });

  it('ne peut pas être créé au nom d’autres personnes ni à deux d’emblée', async () => {
    const neuf = doc(as(STRANGER), 'households', 'neuf');
    await assertFails(setDoc(neuf, { members: [W], profiles: {} }));
    await assertFails(setDoc(neuf, { members: [STRANGER, W], profiles: {} }));
    await assertFails(
      setDoc(neuf, { members: [STRANGER], profiles: { [W]: { firstName: 'Intrus' } } }),
    );
  });

  it('se retrouve par la requête « mes foyers »', async () => {
    const mine = query(collection(as(W), 'households'), where('members', 'array-contains', W));
    await assertSucceeds(getDocs(mine));
    const all = query(collection(as(STRANGER), 'households'));
    await assertFails(getDocs(all));
  });

  it('ne permet pas de changer les membres ni de supprimer le foyer', async () => {
    await assertFails(updateDoc(doc(as(W), 'households', HID), { members: [W] }));
    await assertFails(updateDoc(doc(as(W), 'households', HID), { members: [W, STRANGER] }));
    await assertFails(deleteDoc(doc(as(W), 'households', HID)));
  });

  it('permet aux membres de modifier les autres champs', async () => {
    await assertSucceeds(updateDoc(doc(as(L), 'households', HID), { schemaVersion: 2 }));
    await assertSucceeds(
      updateDoc(doc(as(W), 'households', HID), { dismissedAlerts: ['starts:box:2026-12'] }),
    );
    await assertFails(
      updateDoc(doc(as(STRANGER), 'households', HID), { dismissedAlerts: ['starts:box:2026-12'] }),
    );
  });
});

describe('données du foyer', () => {
  it('sont lisibles et modifiables par les membres', async () => {
    const charge = doc(as(L), 'households', HID, 'charges', 'edf');
    await assertSucceeds(getDoc(charge));
    await assertSucceeds(setDoc(charge, { label: 'Électricité', amount: 120 }));
    await assertSucceeds(deleteDoc(charge));
  });

  it('sont inaccessibles aux autres', async () => {
    const charge = doc(as(STRANGER), 'households', HID, 'charges', 'edf');
    await assertFails(getDoc(charge));
    await assertFails(setDoc(charge, { label: 'piratage' }));
  });

  it('refusent les collections inconnues', async () => {
    await assertFails(setDoc(doc(as(W), 'households', HID, 'inconnu', 'x'), { a: 1 }));
  });
});

describe('opérations bancaires', () => {
  it('sont lisibles par les membres mais jamais écrites par le client', async () => {
    const tx = doc(as(W), 'households', HID, 'transactions', 't1');
    await assertSucceeds(getDoc(tx));
    await assertFails(setDoc(tx, { amount: 0 }));
    await assertFails(setDoc(doc(as(W), 'households', HID, 'bankConnections', 'cm'), {}));
  });

  it('ne se modifient que dans leur classement manuel, par un membre', async () => {
    const tx = (uid: string) => doc(as(uid), 'households', HID, 'transactions', 't1');
    await assertSucceeds(updateDoc(tx(W), { manual: { kind: 'category', id: 'cat-1' } }));
    await assertSucceeds(updateDoc(tx(L), { manual: { kind: 'ignore' } }));
    await assertSucceeds(updateDoc(tx(W), { manual: deleteField() }));
    await assertFails(updateDoc(tx(W), { amount: 1 }));
    await assertFails(updateDoc(tx(W), { manual: { kind: 'category', id: 'c' }, label: 'x' }));
    await assertFails(updateDoc(tx(W), { manual: { kind: 'category' } }));
    await assertFails(updateDoc(tx(W), { manual: { kind: 'ignore', id: 'x' } }));
    await assertFails(updateDoc(tx(W), { manual: 'ignore' }));
    const part = { target: { kind: 'category', id: 'cat-1' }, amount: 10 };
    await assertSucceeds(updateDoc(tx(W), { manual: { kind: 'split', parts: [part, part] } }));
    await assertFails(updateDoc(tx(W), { manual: { kind: 'split', parts: [part] } }));
    await assertFails(
      updateDoc(tx(W), {
        manual: { kind: 'split', parts: Array.from({ length: 21 }, () => part) },
      }),
    );
    await assertFails(updateDoc(tx(W), { manual: { kind: 'split', parts: [part, part], x: 1 } }));
    // Prélèvement du prêt immobilier.
    await assertSucceeds(updateDoc(tx(W), { manual: { kind: 'loan' } }));
    await assertFails(updateDoc(tx(W), { manual: { kind: 'loan', id: 'x' } }));
    // Virement d'un membre, avec ou sans mois de budget.
    await assertSucceeds(
      updateDoc(tx(W), { manual: { kind: 'transfer', memberId: 'uid-membre-a' } }),
    );
    await assertSucceeds(
      updateDoc(tx(W), {
        manual: { kind: 'transfer', memberId: 'uid-membre-a', month: '2027-01' },
      }),
    );
    await assertFails(updateDoc(tx(W), { manual: { kind: 'transfer', memberId: '' } }));
    await assertFails(
      updateDoc(tx(W), {
        manual: { kind: 'transfer', memberId: 'uid-membre-a', month: '2027-13' },
      }),
    );
    await assertFails(
      updateDoc(tx(W), { manual: { kind: 'transfer', memberId: 'uid-membre-a', montant: 10 } }),
    );
    await assertFails(updateDoc(tx(STRANGER), { manual: { kind: 'ignore' } }));
    await assertFails(deleteDoc(tx(W)));
  });
});

describe('mois clôturés', () => {
  const closing = (closedBy: string) => ({
    closedAt: '2027-01-02T08:00:00.000Z',
    closedBy,
    jointBalance: 812.4,
    mealVoucherCategoryId: 'vie',
    mealVoucherCards: {},
    transfers: {},
    loanPayment: 900,
    review: { lines: [] },
  });

  it('sont créés par le membre qui clôture, puis figés', async () => {
    await assertSucceeds(setDoc(doc(as(W), 'households', HID, 'months', '2026-12'), closing(W)));
    // Au nom de l'autre, avec un champ inconnu, sans bilan ou hors format de mois : refusé.
    await assertFails(setDoc(doc(as(W), 'households', HID, 'months', '2027-01'), closing(L)));
    await assertFails(
      setDoc(doc(as(W), 'households', HID, 'months', '2027-01'), { ...closing(W), autre: 1 }),
    );
    await assertFails(
      setDoc(doc(as(W), 'households', HID, 'months', '2027-01'), { ...closing(W), review: 1 }),
    );
    await assertFails(setDoc(doc(as(W), 'households', HID, 'months', 'janvier'), closing(W)));
    await assertFails(
      setDoc(doc(as(STRANGER), 'households', HID, 'months', '2027-01'), closing(STRANGER)),
    );

    const closed = doc(as(W), 'households', HID, 'months', '2026-11');
    await assertSucceeds(getDoc(closed));
    await assertFails(setDoc(closed, closing(W)));
    await assertFails(getDoc(doc(as(STRANGER), 'households', HID, 'months', '2026-11')));
  });

  it('se rouvrent par un membre en supprimant le document', async () => {
    await assertFails(deleteDoc(doc(as(STRANGER), 'households', HID, 'months', '2026-11')));
    await assertSucceeds(deleteDoc(doc(as(L), 'households', HID, 'months', '2026-11')));
  });
});

describe('invitation', () => {
  const SOLO = 'foyer-solo';
  const CODE = 'code-secret-0123456789';
  const inDays = (days: number) => Timestamp.fromMillis(Date.now() + days * 86_400_000);

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'households', SOLO), {
        members: [W],
        profiles: { [W]: { firstName: 'Camille' } },
        schemaVersion: 1,
      });
      await setDoc(doc(db, 'invitations', CODE), {
        hid: SOLO,
        createdBy: W,
        inviterName: 'Camille',
        expiresAt: inDays(7),
      });
    });
  });

  const join = (uid: string, overrides: Record<string, unknown> = {}) =>
    updateDoc(doc(as(uid), 'households', SOLO), {
      members: [W, uid],
      [`profiles.${uid}`]: { firstName: 'Dominique' },
      invitation: CODE,
      ...overrides,
    });

  it('est créée par le seul membre d’un foyer, pour au plus 8 jours', async () => {
    const create = (uid: string, data: Record<string, unknown>) =>
      setDoc(doc(as(uid), 'invitations', 'autre-code'), {
        hid: SOLO,
        createdBy: uid,
        expiresAt: inDays(7),
        ...data,
      });
    await assertSucceeds(create(W, {}));
    await assertFails(create(STRANGER, {}));
    await assertFails(create(W, { expiresAt: inDays(30) }));
    // Foyer déjà complet
    await assertFails(create(W, { hid: HID }));
  });

  it('se lit avec son code, mais ne se liste pas', async () => {
    await assertSucceeds(getDoc(doc(as(L), 'invitations', CODE)));
    await assertFails(getDocs(collection(as(L), 'invitations')));
    await assertFails(getDoc(doc(as(null), 'invitations', CODE)));
  });

  it('permet au conjoint de rejoindre le foyer et de supprimer l’invitation', async () => {
    const db = as(L);
    const batch = writeBatch(db);
    batch.update(doc(db, 'households', SOLO), {
      members: [W, L],
      [`profiles.${L}`]: { firstName: 'Dominique' },
      invitation: CODE,
    });
    batch.delete(doc(db, 'invitations', CODE));
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(db, 'households', SOLO)));
  });

  it('refuse un code inconnu ou expiré', async () => {
    await assertFails(join(L, { invitation: 'mauvais-code' }));
    await env.withSecurityRulesDisabled((ctx) =>
      updateDoc(doc(ctx.firestore(), 'invitations', CODE), { expiresAt: inDays(-1) }),
    );
    await assertFails(join(L));
  });

  it('refuse d’ajouter quelqu’un d’autre que soi ou de toucher aux autres champs', async () => {
    await assertFails(join(L, { members: [W, STRANGER] }));
    await assertFails(join(L, { members: [L, W] }));
    await assertFails(join(L, { schemaVersion: 9 }));
    await assertFails(join(L, { [`profiles.${W}`]: { firstName: 'Modifié' } }));
  });

  it('ne sert pas pour un foyer déjà complet', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'invitations', 'code-foyer-plein'), {
        hid: HID,
        createdBy: W,
        expiresAt: inDays(7),
      }),
    );
    await assertFails(
      updateDoc(doc(as(STRANGER), 'households', HID), {
        members: [W, L, STRANGER],
        invitation: 'code-foyer-plein',
      }),
    );
  });

  it('ne peut pas être supprimée par un tiers', async () => {
    await assertFails(deleteDoc(doc(as(STRANGER), 'invitations', CODE)));
    await assertSucceeds(deleteDoc(doc(as(W), 'invitations', CODE)));
  });
});

describe('abonnements aux notifications', () => {
  const subscription = (memberId: string, over: Record<string, unknown> = {}) => ({
    memberId,
    endpoint: 'https://push.example/abc',
    p256dh: 'BCVx',
    auth: 'BTBZ',
    createdAt: serverTimestamp(),
    ...over,
  });
  const path = (uid: string, id = 'tel') =>
    doc(as(uid), 'households', HID, 'pushSubscriptions', id);

  it('chaque membre enregistre, relit et supprime le sien', async () => {
    await assertSucceeds(setDoc(path(W), subscription(W)));
    await assertSucceeds(getDoc(path(W)));
    await assertSucceeds(setDoc(path(W), subscription(W, { auth: 'neuf' })));
    await assertSucceeds(deleteDoc(path(W)));
    // Déjà supprimé : sans effet, sans erreur.
    await assertSucceeds(deleteDoc(path(W)));
  });

  it('le conjoint ne voit ni ne touche celui de l’autre', async () => {
    await assertSucceeds(setDoc(path(W), subscription(W)));
    await assertFails(getDoc(path(L)));
    await assertFails(getDocs(collection(as(L), 'households', HID, 'pushSubscriptions')));
    await assertFails(setDoc(path(L), subscription(L)));
    await assertFails(deleteDoc(path(L)));
  });

  it('refuse un abonnement au nom d’un autre, mal formé, ou hors du foyer', async () => {
    await assertFails(setDoc(path(W), subscription(L)));
    await assertFails(setDoc(path(W), subscription(W, { endpoint: 'http://push.example/a' })));
    await assertFails(setDoc(path(W), subscription(W, { extra: true })));
    await assertFails(setDoc(path(W), subscription(W, { createdAt: Timestamp.now() })));
    await assertFails(
      setDoc(
        doc(as(STRANGER), 'households', HID, 'pushSubscriptions', 'x'),
        subscription(STRANGER),
      ),
    );
  });
});

describe('autres chemins', () => {
  it('sont refusés par défaut', async () => {
    await assertFails(setDoc(doc(as(W), 'users', W), { a: 1 }));
  });

  it('protègent la session bancaire, réservée au service de synchronisation', async () => {
    await assertFails(getDoc(doc(as(W), 'bankSessions', HID)));
    await assertFails(setDoc(doc(as(W), 'bankSessions', HID), { sessionId: 'x' }));
    // Rappels déjà notifiés : réservés au service de synchronisation.
    await assertFails(getDoc(doc(as(W), 'pushStates', HID)));
    await assertFails(getDoc(doc(as(W), 'bankStates', 'etat')));
    await assertFails(setDoc(doc(as(W), 'bankStates', 'etat'), { hid: HID }));
  });
});
