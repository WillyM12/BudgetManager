/**
 * Reprise initiale des charges et des paramètres d'un foyer (spec §5.2),
 * depuis un fichier de reprise tenu hors du dépôt (format : reprise.exemple.json).
 *
 *   FIREBASE_PROJECT_ID=… GOOGLE_APPLICATION_CREDENTIALS=…
 *   pnpm --filter @budget/scripts reprise --fichier chemin/reprise.json
 *
 * Par défaut, simule : affiche le récapitulatif sans rien écrire. Pour écrire,
 * ajouter `--apply --confirm <projet>`. Le foyer doit déjà compter ses deux
 * membres. S'il y a plusieurs foyers dans le projet, préciser `--foyer <id>`.
 * La reprise est rejouable : elle remplace ses propres documents.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { categoryFromDoc, type DocData } from '@budget/core';
import { openFirestore } from './admin.ts';
import { parseReprise, planReprise, type TargetHousehold } from './reprise-plan.ts';
import { cliArgs } from './cli.ts';

async function main() {
  const { values } = parseArgs({
    args: cliArgs(),
    options: {
      fichier: { type: 'string' },
      foyer: { type: 'string' },
      apply: { type: 'boolean', default: false },
      confirm: { type: 'string' },
    },
  });
  if (!values.fichier) throw new Error('Usage : reprise -- --fichier reprise.json [--foyer id]');

  // pnpm lance le script depuis scripts/ : le chemin est relatif au dossier d'appel.
  const path = resolve(process.env.INIT_CWD ?? process.cwd(), values.fichier);
  const parsed = parseReprise(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  if ('errors' in parsed) {
    console.error(`✗ Fichier de reprise invalide (${path}) :`);
    for (const error of parsed.errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  const { db, projectId } = openFirestore();
  const households = db.collection('households');
  let hid = values.foyer;
  if (!hid) {
    const all = await households.select().get();
    if (all.size !== 1) {
      const ids = all.docs.map((d) => d.id).join(', ') || 'aucun';
      throw new Error(`Précisez --foyer : ${String(all.size)} foyers dans ${projectId} (${ids})`);
    }
    hid = all.docs[0]?.id ?? '';
  }
  const household = households.doc(hid);
  const data = (await household.get()).data() as DocData | undefined;
  if (!data) throw new Error(`Foyer ${hid} introuvable dans ${projectId}`);

  const ids = async (name: string) =>
    (await household.collection(name).select().get()).docs.map((d) => d.id);
  const categories = (await household.collection('categories').get()).docs.map((d) =>
    categoryFromDoc(d.id, d.data()),
  );
  const target: TargetHousehold = {
    members: Array.isArray(data.members) ? (data.members as string[]) : [],
    profiles: (data.profiles ?? {}) as TargetHousehold['profiles'],
    categories,
    chargeIds: await ids('charges'),
    settingsIds: await ids('settings'),
    memberSettingsIds: await ids('memberSettings'),
  };
  const plan = planReprise(parsed.reprise, target);

  console.log(
    `Reprise dans le foyer ${hid} du projet ${projectId}, à partir de ${parsed.reprise.from}`,
  );
  for (const line of plan.summary) console.log(`  ${line}`);
  for (const warning of plan.warnings) console.log(`  ⚠ ${warning}`);

  if (!values.apply) {
    console.log(`Simulation : ${String(plan.writes.length)} documents à écrire, rien n'est écrit.`);
    console.log(`Pour écrire : ajoutez --apply --confirm ${projectId}`);
    return;
  }
  if (values.confirm !== projectId) {
    throw new Error(
      `Écriture refusée : ajoutez --confirm ${projectId} pour confirmer le projet cible`,
    );
  }
  const batch = db.batch();
  for (const write of plan.writes)
    batch.set(household.collection(write.collection).doc(write.id), write.data);
  await batch.commit();
  console.log(`✅ ${String(plan.writes.length)} documents écrits.`);
}

await main();
