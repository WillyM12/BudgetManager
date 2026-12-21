/**
 * Migrations des données de tous les foyers (docs/02-architecture.md §8.3).
 * Lancé par deploy.yml avant le déploiement des règles et de l'appli.
 *
 *   FIREBASE_PROJECT_ID=… GOOGLE_APPLICATION_CREDENTIALS=…
 *   pnpm --filter @budget/scripts migrate [-- --dry-run]
 *
 * S'arrête à la première erreur : le déploiement s'arrête avec lui.
 */
import { parseArgs } from 'node:util';
import { migrateHousehold, pendingMigrations, SCHEMA_VERSION, schemaVersionOf } from '@budget/core';
import { householdStore, openFirestore } from './admin.ts';
import { cliArgs } from './cli.ts';

async function main() {
  const { values } = parseArgs({
    args: cliArgs(),
    options: { 'dry-run': { type: 'boolean', default: false } },
  });
  const dryRun = values['dry-run'];
  const { db, projectId } = openFirestore();
  console.log(`Migrations vers la version ${String(SCHEMA_VERSION)} sur ${projectId}`);

  let migrated = 0;
  const households = await db.collection('households').get();
  for (const household of households.docs) {
    const current = schemaVersionOf(household.data());
    const pending = pendingMigrations(current);
    if (pending.length === 0) continue;
    for (const m of pending)
      console.log(`  ${household.id} → v${String(m.version)} : ${m.description}`);
    if (!dryRun) await migrateHousehold(householdStore(db, household.id));
    migrated += 1;
  }

  const verb = dryRun ? 'à migrer (simulation, rien n’est écrit)' : 'migrés';
  console.log(`✅ Foyers : ${String(households.size)}, dont ${String(migrated)} ${verb}`);
}

await main();
