/**
 * Reprise initiale d'un foyer (spec §5.2) : lecture du fichier de reprise et
 * calcul des écritures, sans accès à la base. Voir reprise.ts pour l'usage et
 * reprise.exemple.json pour le format.
 *
 * Les identifiants sont déterministes (préfixe « reprise- ») : relancer la
 * reprise remplace ses propres documents au lieu de les dupliquer.
 */
import {
  categoryToDoc,
  chargeAmountAt,
  chargeToDoc,
  COLLECTIONS,
  docIds,
  formatEuro,
  householdSettingsToDoc,
  isMonthKey,
  memberSettingsToDoc,
  parseAmount,
  parsePercent,
  roundCents,
  type Category,
  type Charge,
  type ChargeOwner,
  type ChargePayer,
  type DocData,
  type MonthKey,
  type Periodicity,
} from '@budget/core';

// ——— Fichier de reprise ———

export interface RepriseCharge {
  readonly label: string;
  /** Montant mensuel ; annuel pour une charge annuelle, comme dans l'appli. */
  readonly amount: number;
  readonly periodicity: Periodicity;
  readonly category: string;
  /** « commun » ou le prénom d'un membre. */
  readonly owner: string;
  /** « compte joint » ou le prénom de celui qui paie directement une charge commune. */
  readonly payer: string;
  readonly from: MonthKey;
  readonly to?: MonthKey;
  readonly bankPattern?: string;
}

export interface Reprise {
  readonly from: MonthKey;
  readonly household: {
    readonly householdTaxRate: number;
    readonly loanPayment: number;
    readonly commonSavings: number;
  };
  readonly members: Readonly<
    Record<
      string,
      {
        readonly individualTaxRate: number;
        readonly mealVoucherValue: number;
        readonly mealVoucherEmployerShare: number;
      }
    >
  >;
  readonly categories: readonly string[];
  readonly charges: readonly RepriseCharge[];
}

export const COMMON = 'commun';
export const JOINT = 'compte joint';

const PERIODICITIES: Readonly<Record<string, Periodicity>> = {
  mensuelle: 'monthly',
  annuelle: 'yearly',
  ponctuelle: 'once',
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lit et vérifie un fichier de reprise. Toutes les erreurs sont listées d'un coup. */
export function parseReprise(raw: unknown): { reprise: Reprise } | { errors: string[] } {
  const errors: string[] = [];
  const fail = <T>(message: string, fallback: T): T => {
    errors.push(message);
    return fallback;
  };

  if (!isObj(raw) || raw.format !== 'budgetmanager-reprise' || raw.version !== 1) {
    return {
      errors: ['Fichier non reconnu : format « budgetmanager-reprise », version 1 attendus'],
    };
  }

  const month = (value: unknown, where: string): MonthKey =>
    typeof value === 'string' && isMonthKey(value)
      ? value
      : fail(`${where} : mois AAAA-MM attendu`, '2000-01');
  const amount = (value: unknown, where: string): number => {
    const parsed =
      typeof value === 'number' ? value : typeof value === 'string' ? parseAmount(value) : null;
    return parsed !== null && Number.isFinite(parsed) && parsed >= 0
      ? roundCents(parsed)
      : fail(`${where} : montant positif attendu`, 0);
  };
  const rate = (value: unknown, where: string): number => {
    const parsed =
      typeof value === 'number' ? value : typeof value === 'string' ? parsePercent(value) : null;
    return parsed !== null && parsed >= 0 && parsed < 1
      ? parsed
      : fail(`${where} : taux attendu, par exemple « 4,8 % » ou 0.048`, 0);
  };
  /** Valeur facultative : absente, la valeur par défaut ; d'un autre type, invalide. */
  const option = (value: unknown, fallback: string): string =>
    value === undefined ? fallback : typeof value === 'string' ? value : '';
  const text = (value: unknown, where: string): string =>
    typeof value === 'string' && value.trim() !== ''
      ? value.trim()
      : fail(`${where} : texte attendu`, '');

  const from = month(raw.aPartirDe, 'aPartirDe');

  const foyer = isObj(raw.foyer) ? raw.foyer : fail<Obj>('foyer : objet attendu', {});
  const household = {
    householdTaxRate: rate(foyer.tauxFoyer, 'foyer.tauxFoyer'),
    loanPayment: amount(foyer.mensualiteEmprunt, 'foyer.mensualiteEmprunt'),
    commonSavings: amount(foyer.epargneCommune, 'foyer.epargneCommune'),
  };

  const membres = isObj(raw.membres) ? raw.membres : fail<Obj>('membres : objet attendu', {});
  if (Object.keys(membres).length !== 2) errors.push('membres : deux prénoms attendus');
  const members: Record<string, Reprise['members'][string]> = {};
  for (const [name, value] of Object.entries(membres)) {
    const m = isObj(value) ? value : fail<Obj>(`membres.${name} : objet attendu`, {});
    members[name] = {
      individualTaxRate: rate(m.tauxIndividualise, `membres.${name}.tauxIndividualise`),
      mealVoucherValue: amount(m.valeurTicketResto ?? 0, `membres.${name}.valeurTicketResto`),
      mealVoucherEmployerShare: rate(m.partEmployeur ?? 0, `membres.${name}.partEmployeur`),
    };
  }

  const categories = Array.isArray(raw.categories)
    ? raw.categories.map((c, i) => text(c, `categories[${String(i)}]`))
    : fail<string[]>('categories : liste attendue', []);

  const known = new Set(categories.map(normalize));
  const owners = new Set([COMMON, ...Object.keys(members)]);
  const charges = Array.isArray(raw.charges)
    ? raw.charges.map((value, i): RepriseCharge => {
        const c = isObj(value) ? value : {};
        const label = text(c.libelle, `charges[${String(i)}].libelle`);
        const where = `Charge « ${label || String(i)} »`;
        const periodicity = PERIODICITIES[option(c.periodicite, 'mensuelle')];
        const owner = option(c.chargeDe, '');
        const payer = option(c.payeeDepuis, JOINT);
        const category = text(c.categorie, `${where}, categorie`);
        if (!periodicity) errors.push(`${where} : périodicité mensuelle, annuelle ou ponctuelle`);
        if (!owners.has(owner)) {
          errors.push(`${where} : chargeDe doit valoir « ${[...owners].join(' », « ')} »`);
        }
        if (payer !== JOINT && (owner !== COMMON || !(payer in members))) {
          errors.push(
            `${where} : payeeDepuis vaut « ${JOINT} », ou un prénom pour une charge commune`,
          );
        }
        if (category && !known.has(normalize(category))) {
          errors.push(`${where} : catégorie « ${category} » absente de la liste categories`);
        }
        const start =
          c.premierMois === undefined ? from : month(c.premierMois, `${where}, premierMois`);
        const charge: RepriseCharge = {
          label,
          amount: amount(c.montant, `${where}, montant`),
          periodicity: periodicity ?? 'monthly',
          category,
          owner,
          payer,
          from: start,
        };
        const end =
          c.dernierMois === undefined ? undefined : month(c.dernierMois, `${where}, dernierMois`);
        if (end !== undefined && end < start)
          errors.push(`${where} : dernierMois avant premierMois`);
        const pattern = typeof c.motifBancaire === 'string' ? c.motifBancaire.trim() : '';
        return {
          ...charge,
          ...(end === undefined ? {} : { to: end }),
          ...(pattern === '' ? {} : { bankPattern: pattern }),
        };
      })
    : fail<RepriseCharge[]>('charges : liste attendue', []);

  return errors.length > 0
    ? { errors }
    : { reprise: { from, household, members, categories, charges } };
}

// ——— Calcul des écritures ———

/** État actuel du foyer cible, lu dans la base. */
export interface TargetHousehold {
  readonly members: readonly string[];
  readonly profiles: Readonly<Record<string, { readonly firstName?: string }>>;
  readonly categories: readonly Category[];
  readonly chargeIds: readonly string[];
  readonly settingsIds: readonly string[];
  readonly memberSettingsIds: readonly string[];
}

export interface Write {
  readonly collection: string;
  readonly id: string;
  readonly data: DocData;
}

export interface ReprisePlan {
  readonly writes: readonly Write[];
  readonly warnings: readonly string[];
  /** Récapitulatif à vérifier avant d'écrire : totaux mensuels au premier mois. */
  readonly summary: readonly string[];
}

/** Clé de comparaison : sans casse, accents ni espaces superflus. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();
}

export function slug(text: string): string {
  return normalize(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function planReprise(reprise: Reprise, target: TargetHousehold): ReprisePlan {
  const warnings: string[] = [];

  // Membres : appariés par prénom, tel qu'affiché dans l'appli.
  if (target.members.length !== 2) {
    throw new Error(
      'Le foyer doit compter ses deux membres : invitez le conjoint avant la reprise',
    );
  }
  const uidOf = new Map<string, string>();
  for (const name of Object.keys(reprise.members)) {
    const uid = target.members.find(
      (m) => normalize(target.profiles[m]?.firstName ?? '') === normalize(name),
    );
    if (!uid) {
      const names = target.members.map((m) => target.profiles[m]?.firstName ?? '?').join(', ');
      throw new Error(`Prénom « ${name} » introuvable dans le foyer (membres : ${names})`);
    }
    uidOf.set(name, uid);
  }
  const memberKey = (name: string) =>
    `m${String(target.members.indexOf(uidOf.get(name) ?? '') + 1)}`;

  // Catégories : celles du foyer sont reprises par leur nom, les autres créées à la suite.
  const categoryIds = new Map<string, string>();
  for (const c of target.categories) categoryIds.set(normalize(c.name), c.id);
  let order = Math.max(-1, ...target.categories.map((c) => c.order));
  const writes: Write[] = [];
  for (const name of reprise.categories) {
    const existing = target.categories.find((c) => normalize(c.name) === normalize(name));
    if (existing?.archived) warnings.push(`La catégorie « ${existing.name} » est archivée`);
    if (existing || categoryIds.has(normalize(name))) continue;
    order += 1;
    const category: Category = { id: `reprise-${slug(name)}`, name, order, archived: false };
    categoryIds.set(normalize(name), category.id);
    writes.push({
      collection: COLLECTIONS.categories,
      id: category.id,
      data: categoryToDoc(category),
    });
  }

  // Paramètres datés du premier mois.
  const settings = { from: reprise.from, ...reprise.household };
  if (target.settingsIds.includes(docIds.householdSettings(settings))) {
    warnings.push(`Remplace les paramètres du foyer déjà saisis à partir de ${reprise.from}`);
  }
  writes.push({
    collection: COLLECTIONS.householdSettings,
    id: docIds.householdSettings(settings),
    data: householdSettingsToDoc(settings),
  });
  for (const [name, values] of Object.entries(reprise.members)) {
    const member = { from: reprise.from, memberId: uidOf.get(name) ?? '', ...values };
    if (target.memberSettingsIds.includes(docIds.memberSettings(member))) {
      warnings.push(`Remplace les paramètres de ${name} déjà saisis à partir de ${reprise.from}`);
    }
    writes.push({
      collection: COLLECTIONS.memberSettings,
      id: docIds.memberSettings(member),
      data: memberSettingsToDoc(member),
    });
  }

  // Charges.
  const charges: Charge[] = [];
  for (const c of reprise.charges) {
    const owner: ChargeOwner =
      c.owner === COMMON ? 'common' : { memberId: uidOf.get(c.owner) ?? '' };
    const payer: ChargePayer = c.payer === JOINT ? 'joint' : { memberId: uidOf.get(c.payer) ?? '' };
    const id = `reprise-${c.owner === COMMON ? COMMON : memberKey(c.owner)}-${slug(c.label)}`;
    if (charges.some((other) => other.id === id)) {
      throw new Error(`Deux charges « ${c.label} » pour ${c.owner} : renommez l'une d'elles`);
    }
    const charge: Charge = {
      id,
      label: c.label,
      categoryId: categoryIds.get(normalize(c.category)) ?? '',
      periodicity: c.periodicity,
      owner,
      payer,
      versions: [{ from: c.from, amount: c.amount, ...(c.to === undefined ? {} : { to: c.to }) }],
      ...(c.bankPattern === undefined ? {} : { bankPattern: c.bankPattern }),
    };
    charges.push(charge);
    writes.push({ collection: COLLECTIONS.charges, id, data: chargeToDoc(charge) });
  }

  const manual = target.chargeIds.filter((id) => !id.startsWith('reprise-')).length;
  if (manual > 0) {
    warnings.push(
      `Le foyer a déjà ${String(manual)} charge(s) saisie(s) dans l'appli : elles s'ajoutent à la reprise`,
    );
  }

  // Récapitulatif, au premier mois de la reprise.
  const total = (keep: (c: Charge) => boolean) =>
    formatEuro(
      roundCents(charges.filter(keep).reduce((sum, c) => sum + chargeAmountAt(c, reprise.from), 0)),
    );
  const names = Object.keys(reprise.members);
  const isMember = (who: ChargeOwner | ChargePayer, name: string) =>
    typeof who === 'object' && who.memberId === uidOf.get(name);
  const summary = [
    `Charges reprises : ${String(charges.length)}, catégories créées : ${String(writes.filter((w) => w.collection === COLLECTIONS.categories).length)}`,
    `Charges communes en ${reprise.from} : ${total((c) => c.owner === 'common')}`,
    ...names.map(
      (name) =>
        `  dont payées directement par ${name} : ${total((c) => c.owner === 'common' && isMember(c.payer, name))}`,
    ),
    ...names.map((name) => `Charges perso de ${name} : ${total((c) => isMember(c.owner, name))}`),
    `Emprunt : ${formatEuro(reprise.household.loanPayment)}, épargne commune : ${formatEuro(reprise.household.commonSavings)}`,
  ];

  return { writes, warnings, summary };
}
