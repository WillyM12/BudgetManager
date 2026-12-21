/**
 * Sauvegarde chiffrée de toute la base Firestore (docs/02-architecture.md §8.4).
 *
 *   FIREBASE_PROJECT_ID=… GOOGLE_APPLICATION_CREDENTIALS=… BACKUP_AGE_RECIPIENT=age1…
 *   pnpm --filter @budget/scripts backup --out ./sauvegardes
 *
 * Le fichier en clair n'est jamais écrit sur disque : le JSON est transmis
 * directement à `age`, qui chiffre avec la clé publique.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import {
  getFirestore,
  type CollectionReference,
  type DocumentReference,
} from 'firebase-admin/firestore';
import { countDocuments, encode, type Dump, type DumpedDocument } from './serialize.ts';
import { cliArgs } from './cli.ts';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

async function dumpCollection(ref: CollectionReference): Promise<DumpedDocument[]> {
  const refs = await ref.listDocuments();
  return Promise.all(refs.map(dumpDocument));
}

async function dumpDocument(ref: DocumentReference): Promise<DumpedDocument> {
  const [snapshot, subcollections] = await Promise.all([ref.get(), ref.listCollections()]);
  const collections: Record<string, DumpedDocument[]> = {};
  for (const sub of subcollections) collections[sub.id] = await dumpCollection(sub);
  return {
    id: ref.id,
    data: encode(snapshot.data() ?? {}) as Record<string, unknown>,
    collections,
  };
}

function encrypt(json: string, recipient: string, output: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const age = spawn('age', ['--encrypt', '--recipient', recipient, '--output', output], {
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    age.on('error', reject);
    age.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`age a échoué (code ${String(code)})`));
    });
    age.stdin.end(json);
  });
}

async function main() {
  const { values } = parseArgs({
    args: cliArgs(),
    options: { out: { type: 'string', default: 'sauvegardes' } },
  });
  const projectId = requireEnv('FIREBASE_PROJECT_ID');
  const recipient = requireEnv('BACKUP_AGE_RECIPIENT');

  initializeApp({ credential: applicationDefault(), projectId });
  const db = getFirestore();

  const collections: Record<string, DumpedDocument[]> = {};
  for (const ref of await db.listCollections()) collections[ref.id] = await dumpCollection(ref);

  const createdAt = new Date().toISOString();
  const dump: Dump = {
    format: 'budgetmanager-backup',
    version: 1,
    projectId,
    createdAt,
    collections,
  };

  mkdirSync(values.out, { recursive: true });
  const file = join(values.out, `${projectId}-${createdAt.replace(/[:.]/g, '-')}.json.age`);
  await encrypt(JSON.stringify(dump), recipient, file);
  console.log(`✅ ${String(countDocuments(collections))} documents sauvegardés dans ${file}`);
}

await main();
