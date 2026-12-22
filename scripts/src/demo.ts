/**
 * Remplit le foyer d'un compte avec des données fictives (demo-data.ts), pour
 * essayer l'appli en recette ou en prévisualisation. Jamais en production.
 *
 *   FIREBASE_PROJECT_ID=… pnpm --filter @budget/scripts demo --membre <uid> --confirm <projet>
 *
 * Le compte doit s'être connecté une fois et avoir créé son foyer, seul : le
 * conjoint fictif le rejoint. Rejouable : les documents de démonstration sont
 * remplacés, le reste du foyer est conservé.
 */
import { parseArgs } from 'node:util';
import { categoryFromDoc } from '@budget/core';
import { openFirestore } from './admin.ts';
import { cliArgs } from './cli.ts';
import { DEMO_PARTNER, planDemo } from './demo-data.ts';

async function main() {
  const { values } = parseArgs({
    args: cliArgs(),
    options: { membre: { type: 'string' }, confirm: { type: 'string' } },
  });
  if (!values.membre) throw new Error('Usage : demo --membre <uid> --confirm <projet>');

  const { db, projectId } = openFirestore();
  if (projectId.includes('prod')) throw new Error(`Refusé : ${projectId} est la production.`);
  if (values.confirm !== projectId) {
    throw new Error(`Écriture refusée : ajoutez --confirm ${projectId} pour confirmer le projet`);
  }

  const mine = await db
    .collection('households')
    .where('members', 'array-contains', values.membre)
    .get();
  const doc = mine.docs[0];
  if (mine.size !== 1 || !doc) {
    throw new Error(`Il faut exactement un foyer pour ce compte (trouvés : ${String(mine.size)})`);
  }
  const members = doc.data().members as string[];
  if (members.some((m) => m !== values.membre && m !== DEMO_PARTNER.id)) {
    throw new Error('Ce foyer a déjà un vrai conjoint : rien n’est modifié.');
  }

  const categories = (await doc.ref.collection('categories').get()).docs.map((d) =>
    categoryFromDoc(d.id, d.data()),
  );
  const plan = planDemo(values.membre, categories);
  const batch = db.batch();
  batch.update(doc.ref, plan.household);
  for (const write of plan.writes) {
    batch.set(doc.ref.collection(write.collection).doc(write.id), write.data);
  }
  await batch.commit();
  console.log(
    `✅ Foyer ${doc.id} (${projectId}) : ${DEMO_PARTNER.firstName} ajouté, ${String(plan.writes.length)} documents écrits.`,
  );
}

await main();
