/**
 * Migrations des données d'un foyer (docs/02-architecture.md §8.3).
 *
 * Chaque foyer porte un `schemaVersion`. Une migration fait passer un foyer de
 * la version N−1 à N ; le script `pnpm --filter @budget/scripts migrate` les
 * applique au déploiement, en recette puis en production.
 *
 * Règles d'écriture d'une migration :
 * - en deux temps : la version N ajoute (nouveau champ, double écriture), la
 *   version N+1 retire l'ancien champ, pour que la version précédente de
 *   l'appli reste compatible (retour arrière) ;
 * - rejouable : si le script s'interrompt, la migration est relancée en entier
 *   sur des données en partie migrées ;
 * - accompagnée d'un test, sur des données fictives.
 */
import type { DocData } from './documents.ts';

export interface StoredDoc {
  readonly id: string;
  readonly data: DocData;
}

/** Accès aux documents d'un foyer : Firestore dans le script, mémoire dans les tests. */
export interface HouseholdStore {
  readonly hid: string;
  /** Champs du document du foyer lui-même. */
  readHousehold(): Promise<DocData>;
  updateHousehold(fields: DocData): Promise<void>;
  /** Documents d'une sous-collection du foyer (voir COLLECTIONS). */
  list(collection: string): Promise<StoredDoc[]>;
  set(collection: string, id: string, data: DocData): Promise<void>;
  remove(collection: string, id: string): Promise<void>;
}

export interface Migration {
  /** Version atteinte après la migration : 2, 3… (la version 1 est le schéma initial). */
  readonly version: number;
  /** Ce que fait la migration, en une phrase, pour le journal de déploiement. */
  readonly description: string;
  readonly up: (store: HouseholdStore) => Promise<void>;
}

/** Les migrations, dans l'ordre. Ajouter la suivante à la fin. */
export const MIGRATIONS: readonly Migration[] = [];

/** Version du schéma qu'atteint une liste de migrations, après en avoir vérifié la numérotation. */
export function latestVersion(migrations: readonly Migration[]): number {
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 2) {
      throw new Error(
        `Migration « ${migration.description} » : version ${String(migration.version)} attendue ${String(index + 2)}`,
      );
    }
  });
  return migrations.length + 1;
}

/** Version du schéma écrite par ce code : celle des nouveaux foyers. */
export const SCHEMA_VERSION = latestVersion(MIGRATIONS);

/** Version d'un foyer ; les tout premiers foyers n'en portaient pas. */
export function schemaVersionOf(household: DocData): number {
  const version = household.schemaVersion;
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : 1;
}

/** Migrations à appliquer à un foyer en version `current`. */
export function pendingMigrations(
  current: number,
  migrations: readonly Migration[] = MIGRATIONS,
): Migration[] {
  const latest = latestVersion(migrations);
  if (current > latest) {
    // Un code plus ancien que les données : ne surtout rien écrire.
    throw new Error(
      `Foyer en version ${String(current)}, plus récente que ce code (${String(latest)})`,
    );
  }
  return migrations.filter((migration) => migration.version > current);
}

/**
 * Applique au foyer les migrations en attente, une à une. La version est
 * enregistrée après chacune : une reprise après interruption repart de là.
 */
export async function migrateHousehold(
  store: HouseholdStore,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<Migration[]> {
  const pending = pendingMigrations(schemaVersionOf(await store.readHousehold()), migrations);
  for (const migration of pending) {
    await migration.up(store);
    await store.updateHousehold({ schemaVersion: migration.version });
  }
  return pending;
}
