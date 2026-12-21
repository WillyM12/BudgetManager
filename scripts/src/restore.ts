/**
 * Restauration d'une sauvegarde (docs/02-architecture.md §8.4).
 *
 *   age --decrypt -i cle-privee.txt sauvegarde.json.age > sauvegarde.json
 *   FIREBASE_PROJECT_ID=… GOOGLE_APPLICATION_CREDENTIALS=… \
 *   pnpm --filter @budget/scripts restore --file sauvegarde.json --confirm <projet>
 *
 * Les documents sont réécrits à l'identique ; ceux créés depuis la sauvegarde
 * ne sont pas supprimés. `--confirm` doit reprendre le nom du projet cible.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { countDocuments, decode, type Dump, type DumpedDocument } from './serialize.ts';
import { cliArgs } from './cli.ts';

async function restoreCollection(db: Firestore, path: string, docs: DumpedDocument[]) {
  const writer = db.bulkWriter();
  const pending: Promise<void>[] = [];
  for (const d of docs) {
    const data = decode(d.data, (s, n) => new Timestamp(s, n)) as Record<string, unknown>;
    void writer.set(db.doc(`${path}/${d.id}`), data);
    for (const [name, sub] of Object.entries(d.collections)) {
      pending.push(restoreCollection(db, `${path}/${d.id}/${name}`, sub));
    }
  }
  await writer.close();
  await Promise.all(pending);
}

async function main() {
  const { values } = parseArgs({
    args: cliArgs(),
    options: { file: { type: 'string' }, confirm: { type: 'string' } },
  });
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (!projectId || !values.file)
    throw new Error('Usage : --file <sauvegarde.json> --confirm <projet>');
  if (values.confirm !== projectId) {
    throw new Error(
      `Restauration refusée : ajoutez --confirm ${projectId} pour confirmer le projet cible.`,
    );
  }

  const dump = JSON.parse(readFileSync(values.file, 'utf8')) as Partial<Dump>;
  if (dump.format !== 'budgetmanager-backup' || dump.version !== 1 || !dump.collections) {
    throw new Error('Fichier non reconnu comme une sauvegarde BudgetManager (version 1).');
  }

  initializeApp({ credential: applicationDefault(), projectId });
  const db = getFirestore();
  for (const [name, docs] of Object.entries(dump.collections))
    await restoreCollection(db, name, docs);
  console.log(
    `✅ ${String(countDocuments(dump.collections))} documents restaurés dans ${projectId} (sauvegarde du ${dump.createdAt ?? '?'}, projet d'origine ${dump.projectId ?? '?'})`,
  );
}

await main();
