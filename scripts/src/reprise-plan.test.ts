import { readFileSync } from 'node:fs';
import { chargeFromDoc, COLLECTIONS, type Category } from '@budget/core';
import {
  normalize,
  parseReprise,
  planReprise,
  slug,
  type Reprise,
  type TargetHousehold,
} from './reprise-plan.ts';

// Données fictives : le fichier d'exemple reprend le cas de référence de la spec (§4.3).
const example = JSON.parse(
  readFileSync(new URL('../reprise.exemple.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const categories: Category[] = [
  'Logement',
  'Vie courante',
  'Enfant',
  'Banque & santé',
  'Crédits',
].map((name, order) => ({ id: `cat-${String(order)}`, name, order, archived: false }));

const target: TargetHousehold = {
  members: ['uid-membre-a', 'uid-membre-b'],
  profiles: {
    'uid-membre-a': { firstName: 'Camille' },
    'uid-membre-b': { firstName: 'dominique ' },
  },
  categories,
  chargeIds: [],
  settingsIds: [],
  memberSettingsIds: [],
};

function reprise(raw: unknown = example): Reprise {
  const parsed = parseReprise(raw);
  if ('errors' in parsed) throw new Error(parsed.errors.join('\n'));
  return parsed.reprise;
}

function errorsOf(changes: Record<string, unknown>): string[] {
  const parsed = parseReprise({ ...example, ...changes });
  return 'errors' in parsed ? parsed.errors : [];
}

const exampleCharges = example.charges as Record<string, unknown>[];
const withCharge = (charge: Record<string, unknown>) => ({
  charges: [{ ...exampleCharges[0], ...charge }],
});

describe('lecture du fichier de reprise', () => {
  it('lit le fichier d’exemple : montants et taux au format français', () => {
    const r = reprise();
    expect(r.from).toBe('2026-12');
    expect(r.household).toEqual({ householdTaxRate: 0.048, loanPayment: 1400, commonSavings: 200 });
    expect(r.members.Camille).toEqual({
      individualTaxRate: 0.06,
      mealVoucherValue: 0,
      mealVoucherEmployerShare: 0,
    });
    expect(r.charges).toHaveLength(6);
    expect(r.charges[1]).toMatchObject({
      label: 'Taxe foncière',
      amount: 1440,
      periodicity: 'yearly',
      payer: 'compte joint',
      from: '2026-12',
      bankPattern: 'IMPOTS FONCIER',
    });
    expect(r.charges[3]?.to).toBe('2027-11');
  });

  it('refuse un fichier d’un autre format', () => {
    expect(parseReprise([])).toEqual({ errors: [expect.stringContaining('non reconnu')] });
    expect(parseReprise({ ...example, version: 2 })).toHaveProperty('errors');
  });

  it('liste toutes les erreurs d’un coup', () => {
    const errors = errorsOf({
      aPartirDe: '2026-13',
      foyer: { tauxFoyer: '148 %', mensualiteEmprunt: -1, epargneCommune: 'beaucoup' },
      membres: { Camille: { tauxIndividualise: 0.06 } },
      categories: 'Logement',
      charges: [{ montant: 10, periodicite: 'hebdo', chargeDe: 'Alex', payeeDepuis: 'Alex' }],
    });
    expect(errors).toEqual([
      'aPartirDe : mois AAAA-MM attendu',
      'foyer.tauxFoyer : taux attendu, par exemple « 4,8 % » ou 0.048',
      'foyer.mensualiteEmprunt : montant positif attendu',
      'foyer.epargneCommune : montant positif attendu',
      'membres : deux prénoms attendus',
      'categories : liste attendue',
      'charges[0].libelle : texte attendu',
      'Charge « 0 », categorie : texte attendu',
      'Charge « 0 » : périodicité mensuelle, annuelle ou ponctuelle',
      'Charge « 0 » : chargeDe doit valoir « commun », « Camille »',
      'Charge « 0 » : payeeDepuis vaut « compte joint », ou un prénom pour une charge commune',
    ]);
  });

  it('vérifie chaque charge', () => {
    expect(errorsOf(withCharge({ categorie: 'Vacances' }))).toEqual([
      'Charge « Courses » : catégorie « Vacances » absente de la liste categories',
    ]);
    expect(errorsOf(withCharge({ chargeDe: 'Camille', payeeDepuis: 'Dominique' }))).toEqual([
      'Charge « Courses » : payeeDepuis vaut « compte joint », ou un prénom pour une charge commune',
    ]);
    expect(errorsOf(withCharge({ premierMois: '2027-02', dernierMois: '2027-01' }))).toEqual([
      'Charge « Courses » : dernierMois avant premierMois',
    ]);
    expect(
      errorsOf(withCharge({ premierMois: 'mars', montant: '12 €', motifBancaire: ' ' })),
    ).toEqual(['Charge « Courses », premierMois : mois AAAA-MM attendu']);
    expect(errorsOf(withCharge({ montant: true }))).toEqual([
      'Charge « Courses », montant : montant positif attendu',
    ]);
    expect(errorsOf({ charges: [null] })).toContain('charges[0].libelle : texte attendu');
    expect(
      errorsOf({ foyer: null, membres: { Camille: null, Dominique: {} }, charges: {} }),
    ).toEqual(
      expect.arrayContaining([
        'foyer : objet attendu',
        'membres.Camille : objet attendu',
        'membres.Dominique.tauxIndividualise : taux attendu, par exemple « 4,8 % » ou 0.048',
        'charges : liste attendue',
      ]),
    );
    expect(errorsOf({ membres: [] })).toContain('membres : objet attendu');
  });
});

describe('écritures de la reprise', () => {
  const plan = planReprise(reprise(), target);
  const byCollection = (name: string) => plan.writes.filter((w) => w.collection === name);

  it('apparie les membres par prénom et écrit les paramètres datés', () => {
    expect(byCollection(COLLECTIONS.householdSettings)).toEqual([
      {
        collection: 'settings',
        id: '2026-12',
        data: { from: '2026-12', householdTaxRate: 0.048, loanPayment: 1400, commonSavings: 200 },
      },
    ]);
    expect(byCollection(COLLECTIONS.memberSettings).map((w) => w.id)).toEqual([
      'uid-membre-a_2026-12',
      'uid-membre-b_2026-12',
    ]);
  });

  it('reprend les catégories existantes et crée les autres à la suite', () => {
    expect(byCollection(COLLECTIONS.categories)).toEqual([
      {
        collection: 'categories',
        id: 'reprise-loisirs',
        data: { name: 'Loisirs', order: 5, archived: false },
      },
    ]);
  });

  it('écrit les charges avec des identifiants stables', () => {
    const charges = byCollection(COLLECTIONS.charges).map((w) => chargeFromDoc(w.id, w.data));
    expect(charges.map((c) => c.id)).toEqual([
      'reprise-commun-courses',
      'reprise-commun-taxe-fonciere',
      'reprise-commun-mutuelle-famille',
      'reprise-commun-credit-electromenager',
      'reprise-m1-transport',
      'reprise-m2-sport',
    ]);
    expect(charges[2]).toMatchObject({ owner: 'common', payer: { memberId: 'uid-membre-b' } });
    expect(charges[3]?.versions).toEqual([{ from: '2026-12', to: '2027-11', amount: 100 }]);
    expect(charges[5]).toMatchObject({
      categoryId: 'reprise-loisirs',
      owner: { memberId: 'uid-membre-b' },
      payer: 'joint',
    });
    expect(planReprise(reprise(), target)).toEqual(plan);
  });

  it('récapitule les totaux du premier mois : ceux du cas de référence', () => {
    expect(plan.warnings).toEqual([]);
    expect(plan.summary).toEqual(
      [
        'Charges reprises : 6, catégories créées : 1',
        'Charges communes en 2026-12 : 1 500,00 €',
        '  dont payées directement par Camille : 0,00 €',
        '  dont payées directement par Dominique : 40,00 €',
        'Charges perso de Camille : 200,00 €',
        'Charges perso de Dominique : 100,00 €',
        'Emprunt : 1 400,00 €, épargne commune : 200,00 €',
      ].map((line) => line.replace(/ (?=€)/g, '\u00a0').replace(/(\d) (\d)/g, '$1\u202f$2')),
    );
  });

  it('signale ce qu’elle remplace ou ce qui existe déjà', () => {
    const archived = categories.map((c) => (c.name === 'Crédits' ? { ...c, archived: true } : c));
    const again = planReprise(reprise(), {
      ...target,
      categories: [
        ...archived,
        { id: 'reprise-loisirs', name: 'Loisirs', order: 5, archived: false },
      ],
      chargeIds: ['reprise-commun-courses', 'saisie-a-la-main'],
      settingsIds: ['2026-12'],
      memberSettingsIds: ['uid-membre-a_2026-12'],
    });
    expect(again.warnings).toEqual([
      'La catégorie « Crédits » est archivée',
      'Remplace les paramètres du foyer déjà saisis à partir de 2026-12',
      'Remplace les paramètres de Camille déjà saisis à partir de 2026-12',
      "Le foyer a déjà 1 charge(s) saisie(s) dans l'appli : elles s'ajoutent à la reprise",
    ]);
    expect(again.writes.filter((w) => w.collection === 'categories')).toEqual([]);
  });

  it('refuse un foyer incomplet, un prénom inconnu ou deux charges homonymes', () => {
    expect(() => planReprise(reprise(), { ...target, members: ['uid-membre-a'] })).toThrow(
      'deux membres',
    );
    expect(() =>
      planReprise(reprise(), { ...target, profiles: { 'uid-membre-a': { firstName: 'Camille' } } }),
    ).toThrow('Prénom « Dominique » introuvable dans le foyer (membres : Camille, ?)');
    const twice = {
      ...example,
      charges: [exampleCharges[0], { ...exampleCharges[0], montant: 1 }],
    };
    expect(() => planReprise(reprise(twice), target)).toThrow('Deux charges « Courses »');
  });
});

describe('outils', () => {
  it('compare sans casse ni accents, et fabrique des identifiants lisibles', () => {
    expect(normalize('  Banque & Santé ')).toBe('banque & sante');
    expect(slug('Banque & santé')).toBe('banque-sante');
    expect(slug('« Crédit » 2')).toBe('credit-2');
  });
});
