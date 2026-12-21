import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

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

  it('peut être créé par un utilisateur qui en fait partie', async () => {
    await assertSucceeds(setDoc(doc(as(STRANGER), 'households', 'neuf'), { members: [STRANGER] }));
  });

  it('ne peut pas être créé au nom d’autres personnes ou à plus de deux', async () => {
    await assertFails(setDoc(doc(as(STRANGER), 'households', 'neuf'), { members: [W] }));
    await assertFails(
      setDoc(doc(as(STRANGER), 'households', 'neuf'), { members: [STRANGER, W, L] }),
    );
  });

  it('ne permet pas de changer les membres ni de supprimer le foyer', async () => {
    await assertFails(updateDoc(doc(as(W), 'households', HID), { members: [W] }));
    await assertFails(updateDoc(doc(as(W), 'households', HID), { members: [W, STRANGER] }));
    await assertFails(deleteDoc(doc(as(W), 'households', HID)));
  });

  it('permet aux membres de modifier les autres champs', async () => {
    await assertSucceeds(updateDoc(doc(as(L), 'households', HID), { schemaVersion: 2 }));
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
});

describe('mois clôturés', () => {
  it('peuvent être créés mais plus modifiés ni supprimés', async () => {
    await assertSucceeds(
      setDoc(doc(as(W), 'households', HID, 'months', '2026-12'), { closed: true }),
    );
    const closed = doc(as(W), 'households', HID, 'months', '2026-11');
    await assertSucceeds(getDoc(closed));
    await assertFails(setDoc(closed, { closed: false }));
    await assertFails(deleteDoc(closed));
  });
});

describe('autres chemins', () => {
  it('sont refusés par défaut', async () => {
    await assertFails(setDoc(doc(as(W), 'users', W), { a: 1 }));
  });
});
