/**
 * Format des documents d'un foyer dans Firestore (docs/02-architecture.md §4),
 * partagé par l'appli, le script de reprise et les migrations.
 * En base, rattachement et payeur sont des chaînes : « common », « joint » ou un uid.
 */
import type {
  Category,
  Charge,
  ChargeVersion,
  Dated,
  HouseholdSettings,
  Income,
  MemberSettings,
  Periodicity,
} from './model.ts';
import { HOUSE_PAYMENT_KINDS, type HousePayment, type HousePaymentKind } from './house.ts';
import { isMonthKey, type MonthKey } from './month.ts';

export type DocData = Record<string, unknown>;

const PERIODICITIES: readonly Periodicity[] = ['monthly', 'yearly', 'once'];

function str(data: DocData, key: string): string {
  const value = data[key];
  if (typeof value !== 'string') throw new Error(`Champ « ${key} » manquant`);
  return value;
}

function num(data: DocData, key: string): number {
  const value = data[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Champ numérique « ${key} » manquant`);
  }
  return value;
}

function month(data: DocData, key: string): MonthKey {
  const value = str(data, key);
  if (!isMonthKey(value)) throw new Error(`Mois invalide dans « ${key} » : ${value}`);
  return value;
}

export function householdSettingsFromDoc(data: DocData): Dated<HouseholdSettings> {
  const settings: Dated<HouseholdSettings> = {
    from: month(data, 'from'),
    householdTaxRate: num(data, 'householdTaxRate'),
    loanPayment: num(data, 'loanPayment'),
    commonSavings: num(data, 'commonSavings'),
  };
  // Champ ajouté après coup : absent dans les anciens documents (taux du foyer).
  return data.taxMode === 'individual' ? { ...settings, taxMode: 'individual' } : settings;
}

export function memberSettingsFromDoc(data: DocData): Dated<MemberSettings> {
  return {
    from: month(data, 'from'),
    memberId: str(data, 'memberId'),
    individualTaxRate: num(data, 'individualTaxRate'),
    mealVoucherValue: num(data, 'mealVoucherValue'),
    mealVoucherEmployerShare: num(data, 'mealVoucherEmployerShare'),
  };
}

export function incomeFromDoc(data: DocData): Income {
  const balance = data.mealVoucherCardBalance;
  const income: Income = {
    memberId: str(data, 'memberId'),
    month: month(data, 'month'),
    salary: num(data, 'salary'),
    taxableIncome: num(data, 'taxableIncome'),
    mealVoucherCount: num(data, 'mealVoucherCount'),
  };
  return typeof balance === 'number' ? { ...income, mealVoucherCardBalance: balance } : income;
}

export function categoryFromDoc(id: string, data: DocData): Category {
  return {
    id,
    name: str(data, 'name'),
    order: num(data, 'order'),
    archived: data.archived === true,
  };
}

export function chargeFromDoc(id: string, data: DocData): Charge {
  const periodicity = str(data, 'periodicity') as Periodicity;
  if (!PERIODICITIES.includes(periodicity))
    throw new Error(`Périodicité inconnue : ${periodicity}`);
  const owner = str(data, 'owner');
  const payer = str(data, 'payer');
  const versions = (Array.isArray(data.versions) ? (data.versions as DocData[]) : []).map(
    (v): ChargeVersion => {
      const version = { from: month(v, 'from'), amount: num(v, 'amount') };
      return typeof v.to === 'string' ? { ...version, to: month(v, 'to') } : version;
    },
  );
  const charge: Charge = {
    id,
    label: str(data, 'label'),
    categoryId: str(data, 'categoryId'),
    periodicity,
    owner: owner === 'common' ? 'common' : { memberId: owner },
    payer: payer === 'joint' ? 'joint' : { memberId: payer },
    versions,
  };
  return typeof data.bankPattern === 'string' && data.bankPattern !== ''
    ? { ...charge, bankPattern: data.bankPattern }
    : charge;
}

export function chargeToDoc(charge: Charge): DocData {
  return {
    label: charge.label,
    categoryId: charge.categoryId,
    periodicity: charge.periodicity,
    owner: charge.owner === 'common' ? 'common' : charge.owner.memberId,
    // Le payeur n'a de sens que pour une charge commune.
    payer: charge.owner !== 'common' || charge.payer === 'joint' ? 'joint' : charge.payer.memberId,
    versions: charge.versions.map((v) =>
      v.to === undefined
        ? { from: v.from, amount: v.amount }
        : { from: v.from, to: v.to, amount: v.amount },
    ),
    bankPattern: charge.bankPattern ?? null,
  };
}

export function householdSettingsToDoc(settings: Dated<HouseholdSettings>): DocData {
  return {
    from: settings.from,
    householdTaxRate: settings.householdTaxRate,
    ...(settings.taxMode === 'individual' ? { taxMode: 'individual' } : {}),
    loanPayment: settings.loanPayment,
    commonSavings: settings.commonSavings,
  };
}

export function memberSettingsToDoc(settings: Dated<MemberSettings>): DocData {
  return {
    from: settings.from,
    memberId: settings.memberId,
    individualTaxRate: settings.individualTaxRate,
    mealVoucherValue: settings.mealVoucherValue,
    mealVoucherEmployerShare: settings.mealVoucherEmployerShare,
  };
}

export function incomeToDoc(income: Income): DocData {
  return { ...income };
}

export function housePaymentFromDoc(id: string, data: DocData): HousePayment {
  const kind = str(data, 'kind') as HousePaymentKind;
  if (!HOUSE_PAYMENT_KINDS.includes(kind)) throw new Error(`Type de paiement inconnu : ${kind}`);
  const raw = typeof data.amounts === 'object' && data.amounts !== null ? data.amounts : {};
  const amounts: Record<string, number> = {};
  for (const [member, amount] of Object.entries(raw as DocData)) {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) {
      throw new Error(`Montant invalide pour ${member}`);
    }
    amounts[member] = amount;
  }
  return { id, kind, month: month(data, 'month'), label: str(data, 'label'), amounts };
}

export function housePaymentToDoc(payment: HousePayment): DocData {
  return {
    kind: payment.kind,
    month: payment.month,
    label: payment.label,
    amounts: { ...payment.amounts },
  };
}

export function categoryToDoc(category: Category): DocData {
  return { name: category.name, order: category.order, archived: category.archived };
}

/** Sous-collections d'un foyer : households/{hid}/{collection}. */
export const COLLECTIONS = {
  householdSettings: 'settings',
  memberSettings: 'memberSettings',
  incomes: 'incomes',
  categories: 'categories',
  charges: 'charges',
  housePayments: 'housePayments',
  transactions: 'transactions',
  bankConnections: 'bankConnections',
  rules: 'rules',
  /** Mois clôturés (closing.ts), identifiés par AAAA-MM. */
  months: 'months',
} as const;

/**
 * Abonnements aux notifications des téléphones du foyer, à part : chacun ne
 * lit que les siens ; la reprise des données ne les concerne pas.
 */
export const PUSH_SUBSCRIPTIONS = 'pushSubscriptions';

/** Identifiants des documents datés ou mensuels. */
export const docIds = {
  householdSettings: (s: Dated<HouseholdSettings>) => s.from,
  memberSettings: (s: Dated<MemberSettings>) => `${s.memberId}_${s.from}`,
  income: (i: Income) => `${i.month}_${i.memberId}`,
};

/** Lit une liste de documents en ignorant (et signalant) ceux qui sont invalides. */
export function readAll<T>(
  docs: readonly { id: string; data: DocData }[],
  read: (id: string, data: DocData) => T,
  onInvalid: (id: string, error: unknown) => void,
): T[] {
  const result: T[] = [];
  for (const { id, data } of docs) {
    try {
      result.push(read(id, data));
    } catch (error) {
      onInvalid(id, error);
    }
  }
  return result;
}
