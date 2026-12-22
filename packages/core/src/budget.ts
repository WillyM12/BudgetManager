/**
 * Calcul des virements d'un mois (docs/01-specification.md §4.2).
 *
 * Fonction pure : aucune dépendance à la base ni à l'interface. Les montants
 * restent en nombres flottants ; l'arrondi au centime se fait à l'affichage
 * ou au figement du mois.
 */
import type { TaxMode } from './model.ts';
import { mapPair, type Pair } from './pair.ts';

/** Données d'un conjoint pour le mois budgétaire M (§4.1). */
export interface MemberMonthInput {
  /** Identifiant du membre (uid), repris tel quel dans le résultat. */
  readonly id: string;
  /** Salaire versé `S_p`, après retenues. */
  readonly salary: number;
  /**
   * Base de l'impôt prélevé à la source `I_p` (fiche de paie), pour la compensation
   * d'impôt. En général le net imposable ; plus élevée pendant un congé indemnisé,
   * les indemnités journalières étant aussi imposées.
   */
  readonly taxableIncome: number;
  /** Nombre de tickets restaurant reçus `n_p` (0 sans TR). */
  readonly mealVoucherCount: number;
  /** Valeur faciale d'un TR `v_p` (0 sans TR). */
  readonly mealVoucherValue: number;
  /** Taux individualisé du prélèvement à la source `τ_p` (0,06 pour 6 %). */
  readonly individualTaxRate: number;
  /** Charges perso `P_p`. */
  readonly personalCharges: number;
  /** Charges communes payées directement par ce conjoint `D_p`. */
  readonly directPayments: number;
}

export interface HouseholdMonthInput {
  /** Taux du prélèvement à la source du foyer `τ_f`. */
  readonly householdTaxRate: number;
  /**
   * Taux appliqué sur les fiches de paie. Taux individualisés : chacun paie déjà
   * son propre impôt, il n'y a pas de compensation. Absent : taux du foyer.
   */
  readonly taxMode?: TaxMode;
  /** Charges communes `C`, paiements directs compris. */
  readonly commonCharges: number;
  /** Mensualité de l'emprunt `E`. */
  readonly loanPayment: number;
  /** Épargne commune `É`. */
  readonly commonSavings: number;
}

export interface MonthInput {
  readonly members: Pair<MemberMonthInput>;
  readonly household: HouseholdMonthInput;
}

export interface MemberMonthResult {
  readonly id: string;
  /** Valeur des TR reçus `n_p × v_p`. */
  readonly mealVouchers: number;
  /** Revenu du mois `Rev_p`. */
  readonly income: number;
  /** Disponible `Dispo_p`. */
  readonly available: number;
  /** Prorata `π_p`, entre 0 et 1. */
  readonly share: number;
  /** Charges communes au prorata `π_p × C`. */
  readonly commonChargesShare: number;
  /** Épargne au prorata `π_p × É`. */
  readonly savingsShare: number;
  /** Compensation d'impôt : positive pour celui qui verse, négative pour l'autre. */
  readonly taxCompensation: number;
  /** Part d'emprunt `L_p`, variable d'ajustement. */
  readonly loanShare: number;
  /** Part d'emprunt rapportée à la mensualité (`L_p / E`), `null` sans emprunt. */
  readonly loanShareRatio: number | null;
  /** Charges perso `P_p`. */
  readonly personalCharges: number;
  /** Paiements directs `D_p`. */
  readonly directPayments: number;
  /** Contribution totale aux charges communes `K_p`. */
  readonly contribution: number;
  /** Virement vers le compte joint `V_p`. */
  readonly transfer: number;
  /** Reste à vivre, identique pour les deux. */
  readonly remainingToLive: number;
}

/** Créance acquise dans le mois au titre de l'emprunt (§4.2, étape 9). */
export interface MonthDebt {
  /** Celui qui a payé plus de la moitié de la mensualité. */
  readonly creditorId: string;
  readonly debtorId: string;
  readonly amount: number;
}

export type MonthAlert =
  /** `L_p` négatif ou supérieur à E (§4.4) : aucun plafond n'est appliqué. */
  | { readonly kind: 'equilibreImpossible'; readonly memberId: string }
  /** Revenus nuls : le prorata est fixé à 50/50. */
  | { readonly kind: 'revenusNuls' }
  /** Les deux taux individualisés sont du même côté du taux du foyer. */
  | { readonly kind: 'tauxIncoherents' };

export interface MonthResult {
  readonly members: Pair<MemberMonthResult>;
  /** Total commun `T = C + E + É`. */
  readonly commonTotal: number;
  readonly remainingToLive: number;
  /** `null` quand chacun paie exactement la moitié de l'emprunt. */
  readonly debt: MonthDebt | null;
  readonly alerts: readonly MonthAlert[];
}

/** En deçà, un écart est considéré comme nul (moins d'un millième de centime). */
const EPSILON = 1e-7;

export function computeMonth(input: MonthInput): MonthResult {
  const { householdTaxRate, commonCharges, loanPayment, commonSavings } = input.household;
  const alerts: MonthAlert[] = [];

  const base = mapPair(input.members, (member) => {
    const mealVouchers = member.mealVoucherCount * member.mealVoucherValue;
    const income = member.salary + mealVouchers;
    return { member, mealVouchers, income, available: income + member.directPayments };
  });
  const [a, b] = base;

  const totalIncome = a.income + b.income;
  const share: Pair<number> =
    Math.abs(totalIncome) < EPSILON ? [0.5, 0.5] : [a.income / totalIncome, b.income / totalIncome];
  if (Math.abs(totalIncome) < EPSILON) alerts.push({ kind: 'revenusNuls' });

  const commonTotal = commonCharges + loanPayment + commonSavings;
  const remainingToLive =
    (a.available +
      b.available -
      a.member.personalCharges -
      b.member.personalCharges -
      commonTotal) /
    2;

  const compensation =
    input.household.taxMode === 'individual'
      ? { amounts: [0, 0] as Pair<number>, inconsistent: false }
      : taxCompensation(a.member, b.member, householdTaxRate);
  if (compensation.inconsistent) alerts.push({ kind: 'tauxIncoherents' });

  const results = mapPair(base, ({ member, mealVouchers, income, available }, i) => {
    const contribution = available - member.personalCharges - remainingToLive;
    const commonChargesShare = share[i] * commonCharges;
    const savingsShare = share[i] * commonSavings;
    const comp = compensation.amounts[i];
    const loanShare = contribution - commonChargesShare - savingsShare - comp;

    if (loanShare < -EPSILON || loanShare > loanPayment + EPSILON) {
      alerts.push({ kind: 'equilibreImpossible', memberId: member.id });
    }

    return {
      id: member.id,
      mealVouchers,
      income,
      available,
      share: share[i],
      commonChargesShare,
      savingsShare,
      taxCompensation: comp,
      loanShare,
      loanShareRatio: loanPayment > 0 ? loanShare / loanPayment : null,
      personalCharges: member.personalCharges,
      directPayments: member.directPayments,
      contribution,
      transfer: contribution - member.directPayments - mealVouchers,
      remainingToLive,
    } satisfies MemberMonthResult;
  });

  return {
    members: results,
    commonTotal,
    remainingToLive,
    debt: monthDebt(results, loanPayment),
    alerts,
  };
}

/**
 * Le conjoint dont le taux individualisé dépasse celui du foyer verse
 * `X = I_p × (τ_p − τ_f)` à l'autre. Définitive et hors dette.
 */
function taxCompensation(
  a: MemberMonthInput,
  b: MemberMonthInput,
  householdRate: number,
): { amounts: Pair<number>; inconsistent: boolean } {
  const gapA = a.individualTaxRate - householdRate;
  const gapB = b.individualTaxRate - householdRate;
  // Le taux du foyer est une moyenne pondérée des deux taux individualisés :
  // l'un est au-dessus, l'autre en dessous. Sinon, on retient le plus grand écart.
  const inconsistent = (gapA > EPSILON && gapB > EPSILON) || (gapA < -EPSILON && gapB < -EPSILON);
  if (gapA <= EPSILON && gapB <= EPSILON) return { amounts: [0, 0], inconsistent };

  const payerIsA = gapA >= gapB;
  const amount = payerIsA ? a.taxableIncome * gapA : b.taxableIncome * gapB;
  return { amounts: payerIsA ? [amount, -amount] : [-amount, amount], inconsistent };
}

function monthDebt([a, b]: Pair<MemberMonthResult>, loanPayment: number): MonthDebt | null {
  const excess = a.loanShare - loanPayment / 2;
  if (Math.abs(excess) < EPSILON) return null;
  return excess > 0
    ? { creditorId: a.id, debtorId: b.id, amount: excess }
    : { creditorId: b.id, debtorId: a.id, amount: -excess };
}
