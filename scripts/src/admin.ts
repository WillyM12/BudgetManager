/**
 * Accès Firestore des scripts, avec le SDK d'administration (qui ignore les
 * règles d'accès). Sur l'émulateur (FIRESTORE_EMULATOR_HOST), aucun
 * identifiant n'est nécessaire.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { HouseholdStore } from '@budget/core';

export function openFirestore(): { db: Firestore; projectId: string } {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("Variable d'environnement manquante : FIREBASE_PROJECT_ID");
  const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  initializeApp(emulator ? { projectId } : { credential: applicationDefault(), projectId });
  return { db: getFirestore(), projectId };
}

export function householdStore(db: Firestore, hid: string): HouseholdStore {
  const household = db.collection('households').doc(hid);
  return {
    hid,
    async readHousehold() {
      return (await household.get()).data() ?? {};
    },
    async updateHousehold(fields) {
      await household.update(fields);
    },
    async list(collection) {
      const snapshot = await household.collection(collection).get();
      return snapshot.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
    async set(collection, id, data) {
      await household.collection(collection).doc(id).set(data);
    },
    async remove(collection, id) {
      await household.collection(collection).doc(id).delete();
    },
  };
}
