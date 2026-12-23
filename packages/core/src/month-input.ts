/**
 * Assemble les données d'entrée d'un mois budgétaire (docs/01-specification.md
 * §4.1) à partir des données saisies : paramètres datés, charges, revenus.
 */
import type { MemberMonthInput, MonthInput } from './budget.ts';
import type { Charge, Dated, HouseholdSettings, Income, MemberSettings } from './model.ts';
import { addMonths, salaryMonthOfBudget, type MonthKey } from './month.ts';
import { mapPair, type Pair } from './pair.ts';
import { chargeAmountAt, chargeSpan, valueAt } from './versions.ts';

export interface MonthData {
  /** Mois budgétaire M. */
  readonly month: MonthKey;
  /** Les deux membres du foyer, dans l'ordre d'affichage. */
  readonly memberIds: Pair<string>;
  readonly householdSettings: readonly Dated<HouseholdSettings>[];
  readonly memberSettings: readonly Dated<MemberSettings>[];
  readonly charges: readonly Charge[];
  readonly incomes: readonly Income[];
  /**
   * Prélèvements du prêt immobilier par mois, d'après le compte joint : ceux
   * de M−1 fixent la mensualité de M, à la place de celle des paramètres.
   */
  readonly loanDebits?: ReadonlyMap<MonthKey, number>;
}

/** Origine de la mensualité : les paramètres du foyer, ou les prélèvements d'un mois. */
export type LoanSource =
  { readonly kind: 'settings' } | { readonly kind: 'bank'; readonly month: MonthKey };

/**
 * Origine du revenu d'un membre : saisi pour le mois, repris du dernier mois
 * saisi (estimation, §4.4), ou absent.
 */
export type IncomeSource =
  | { readonly kind: 'entered'; readonly income: Income }
  | { readonly kind: 'estimated'; readonly income: Income }
  | { readonly kind: 'missing' };

/** Charge active dans le mois, avec son montant mensualisé. */
export interface ActiveCharge {
  readonly charge: Charge;
  readonly monthlyAmount: number;
}

/** Charge qui démarre ou se termine dans le mois (alerte de l'accueil). */
export interface ChargeEvent {
  readonly kind: 'starts' | 'ends';
  readonly charge: Charge;
}

export type MonthAssembly =
  | {
      readonly status: 'ready';
      readonly input: MonthInput;
      /** Revenus pris en compte, dans l'ordre de `memberIds`. */
      readonly incomes: Pair<IncomeSource>;
      readonly charges: readonly ActiveCharge[];
      readonly events: readonly ChargeEvent[];
      readonly loanSource: LoanSource;
    }
  | {
      /** Paramètres absents pour ce mois : le calcul est impossible. */
      readonly status: 'incomplete';
      readonly missingSettings: readonly ('household' | { readonly memberId: string })[];
    };

export function assembleMonth(data: MonthData): MonthAssembly {
  const { month, memberIds } = data;
  const household = valueAt(data.householdSettings, month);
  const settings = mapPair(memberIds, (memberId) =>
    valueAt(
      data.memberSettings.filter((s) => s.memberId === memberId),
      month,
    ),
  );

  const [settingsA, settingsB] = settings;
  if (!household || !settingsA || !settingsB) {
    const missingSettings: ('household' | { memberId: string })[] = household ? [] : ['household'];
    memberIds.forEach((memberId, i) => {
      if (!settings[i]) missingSettings.push({ memberId });
    });
    return { status: 'incomplete', missingSettings };
  }
  const memberParams: Pair<MemberSettings> = [settingsA, settingsB];

  const charges = data.charges
    .map((charge) => ({ charge, monthlyAmount: chargeAmountAt(charge, month) }))
    .filter(({ monthlyAmount }) => monthlyAmount !== 0);

  const sum = (predicate: (charge: Charge) => boolean) =>
    charges
      .filter(({ charge }) => predicate(charge))
      .reduce((total, { monthlyAmount }) => total + monthlyAmount, 0);

  const incomes = mapPair(memberIds, (memberId) =>
    incomeFor(data.incomes, memberId, salaryMonthOfBudget(month)),
  );

  const previous = addMonths(month, -1);
  const debited = data.loanDebits?.get(previous);
  const loanSource: LoanSource =
    debited === undefined ? { kind: 'settings' } : { kind: 'bank', month: previous };

  const members = mapPair(memberIds, (memberId, i): MemberMonthInput => {
    const source = incomes[i];
    const income = source.kind === 'missing' ? undefined : source.income;
    return {
      id: memberId,
      salary: income?.salary ?? 0,
      taxableIncome: income?.taxableIncome ?? 0,
      mealVoucherCount: income?.mealVoucherCount ?? 0,
      mealVoucherValue: memberParams[i].mealVoucherValue,
      individualTaxRate: memberParams[i].individualTaxRate,
      personalCharges: sum((c) => isOwnedBy(c, memberId)),
      directPayments: sum((c) => c.owner === 'common' && isPaidBy(c, memberId)),
    };
  });

  return {
    status: 'ready',
    input: {
      members,
      household: {
        householdTaxRate: household.householdTaxRate,
        ...(household.taxMode ? { taxMode: household.taxMode } : {}),
        loanPayment: debited ?? household.loanPayment,
        commonSavings: household.commonSavings,
        commonCharges: sum((c) => c.owner === 'common'),
      },
    },
    incomes,
    charges,
    events: chargeEvents(data.charges, month),
    loanSource,
  };
}

function isOwnedBy(charge: Charge, memberId: string): boolean {
  return charge.owner !== 'common' && charge.owner.memberId === memberId;
}

function isPaidBy(charge: Charge, memberId: string): boolean {
  return charge.payer !== 'joint' && charge.payer.memberId === memberId;
}

/** Revenu du mois de versement, ou à défaut le dernier saisi avant (estimation). */
function incomeFor(incomes: readonly Income[], memberId: string, month: MonthKey): IncomeSource {
  let latest: Income | undefined;
  for (const income of incomes) {
    if (income.memberId !== memberId || income.month > month) continue;
    if (income.month === month) return { kind: 'entered', income };
    if (!latest || income.month > latest.month) latest = income;
  }
  return latest ? { kind: 'estimated', income: latest } : { kind: 'missing' };
}

/** Charges récurrentes qui démarrent ou se terminent dans le mois. */
function chargeEvents(charges: readonly Charge[], month: MonthKey): ChargeEvent[] {
  const events: ChargeEvent[] = [];
  for (const charge of charges) {
    if (charge.periodicity === 'once') continue;
    const span = chargeSpan(charge);
    if (span?.first === month) events.push({ kind: 'starts', charge });
    if (span?.last === month) events.push({ kind: 'ends', charge });
  }
  return events;
}
