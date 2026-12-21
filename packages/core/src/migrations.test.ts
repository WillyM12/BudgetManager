import type { DocData } from './documents.ts';
import {
  latestVersion,
  migrateHousehold,
  MIGRATIONS,
  pendingMigrations,
  SCHEMA_VERSION,
  schemaVersionOf,
  type HouseholdStore,
  type Migration,
  type StoredDoc,
} from './migrations.ts';

/** Foyer en mémoire, avec des données fictives. */
function memoryStore(household: DocData, collections: Record<string, StoredDoc[]> = {}) {
  let fields = { ...household };
  const data = new Map(
    Object.entries(collections).map(([name, docs]) => [
      name,
      new Map(docs.map((d) => [d.id, d.data])),
    ]),
  );
  const col = (name: string) => {
    const existing = data.get(name);
    if (existing) return existing;
    const created = new Map<string, DocData>();
    data.set(name, created);
    return created;
  };
  const store: HouseholdStore = {
    hid: 'foyer-test',
    readHousehold: () => Promise.resolve(fields),
    updateHousehold: (update) => {
      fields = { ...fields, ...update };
      return Promise.resolve();
    },
    list: (name) => Promise.resolve([...col(name)].map(([id, d]) => ({ id, data: d }))),
    set: (name, id, d) => {
      col(name).set(id, d);
      return Promise.resolve();
    },
    remove: (name, id) => {
      col(name).delete(id);
      return Promise.resolve();
    },
  };
  return { store, fields: () => fields, docs: (name: string) => Object.fromEntries(col(name)) };
}

// Exemple de migration en deux temps : on ajoute `note` (v2), puis on retire `memo` (v3).
const addNote: Migration = {
  version: 2,
  description: 'Recopie memo dans note',
  async up(store) {
    for (const { id, data } of await store.list('charges')) {
      if (typeof data.memo === 'string' && data.note === undefined) {
        await store.set('charges', id, { ...data, note: data.memo });
      }
    }
  },
};
const dropMemo: Migration = {
  version: 3,
  description: 'Retire memo',
  async up(store) {
    for (const { id, data } of await store.list('charges')) {
      const rest = { ...data };
      delete rest.memo;
      await store.set('charges', id, rest);
    }
  },
};

describe('numérotation', () => {
  it('le schéma courant suit la liste des migrations', () => {
    expect(SCHEMA_VERSION).toBe(MIGRATIONS.length + 1);
    expect(latestVersion([addNote, dropMemo])).toBe(3);
  });

  it('refuse une numérotation qui saute ou se répète', () => {
    expect(() => latestVersion([dropMemo])).toThrow('version 3 attendue 2');
    expect(() => latestVersion([addNote, addNote])).toThrow('attendue 3');
  });

  it('lit la version d’un foyer, 1 par défaut', () => {
    expect(schemaVersionOf({ schemaVersion: 3 })).toBe(3);
    expect(schemaVersionOf({})).toBe(1);
    expect(schemaVersionOf({ schemaVersion: '2' })).toBe(1);
    expect(schemaVersionOf({ schemaVersion: 0 })).toBe(1);
  });
});

describe('migrations en attente', () => {
  it('ne garde que les versions supérieures à celle du foyer', () => {
    expect(pendingMigrations(1, [addNote, dropMemo])).toEqual([addNote, dropMemo]);
    expect(pendingMigrations(2, [addNote, dropMemo])).toEqual([dropMemo]);
    expect(pendingMigrations(3, [addNote, dropMemo])).toEqual([]);
    expect(pendingMigrations(SCHEMA_VERSION)).toEqual([]);
  });

  it('refuse de toucher à des données plus récentes que le code', () => {
    expect(() => pendingMigrations(4, [addNote, dropMemo])).toThrow('plus récente');
  });
});

describe('migrateHousehold', () => {
  const charges = [
    { id: 'a', data: { label: 'Courses', memo: 'marché' } },
    { id: 'b', data: { label: 'Box' } },
  ];

  it('applique les migrations dans l’ordre et enregistre la version', async () => {
    const { store, fields, docs } = memoryStore({ members: ['m1'] }, { charges });
    const applied = await migrateHousehold(store, [addNote, dropMemo]);
    expect(applied.map((m) => m.version)).toEqual([2, 3]);
    expect(fields()).toEqual({ members: ['m1'], schemaVersion: 3 });
    expect(docs('charges')).toEqual({
      a: { label: 'Courses', note: 'marché' },
      b: { label: 'Box' },
    });
  });

  it('ne refait rien sur un foyer à jour, et reprend là où il s’était arrêté', async () => {
    const { store, docs } = memoryStore({ schemaVersion: 2 }, { charges });
    expect((await migrateHousehold(store, [addNote, dropMemo])).map((m) => m.version)).toEqual([3]);
    expect(docs('charges').a).toEqual({ label: 'Courses' });
    expect(await migrateHousehold(store, [addNote, dropMemo])).toEqual([]);
  });

  it('enregistre la version après chaque migration, pour reprendre après une panne', async () => {
    const failing: Migration = {
      version: 3,
      description: 'Échoue',
      up: () => Promise.reject(new Error('réseau')),
    };
    const { store, fields } = memoryStore({}, { charges });
    await expect(migrateHousehold(store, [addNote, failing])).rejects.toThrow('réseau');
    expect(fields().schemaVersion).toBe(2);
    await store.remove('charges', 'a');
    expect(await store.list('charges')).toHaveLength(1);
  });

  it('sans migration, ne touche pas au foyer', async () => {
    const { store, fields } = memoryStore({ schemaVersion: 1 });
    expect(await migrateHousehold(store)).toEqual([]);
    expect(fields()).toEqual({ schemaVersion: 1 });
  });
});
