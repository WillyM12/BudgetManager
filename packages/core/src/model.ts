/**
 * Modèle métier (docs/01-specification.md §6), indépendant de la base.
 */
import type { MonthKey } from './month.ts';

/** Valeur valable à partir d'un mois, jusqu'à la version suivante. */
export type Dated<T> = T & { readonly from: MonthKey };

/**
 * Taux appliqué sur les fiches de paie : celui du foyer pour les deux
 * (« taux personnalisé », par défaut), ou le taux individualisé de chacun.
 */
export type TaxMode = 'household' | 'individual';

/** Paramètres du foyer, datés. */
export interface HouseholdSettings {
  /** Taux du prélèvement à la source du foyer (0,048 pour 4,8 %). */
  readonly householdTaxRate: number;
  /** Absent : taux du foyer. */
  readonly taxMode?: TaxMode;
  /** Mensualité de l'emprunt. */
  readonly loanPayment: number;
  /** Épargne commune mensuelle. */
  readonly commonSavings: number;
}

/** Paramètres d'un membre, datés. */
export interface MemberSettings {
  readonly memberId: string;
  /** Taux individualisé du prélèvement à la source. */
  readonly individualTaxRate: number;
  /** Valeur faciale d'un TR ; 0 sans TR. */
  readonly mealVoucherValue: number;
  /** Part employeur d'un TR, pour contrôler la fiche de paie (affichage seul). */
  readonly mealVoucherEmployerShare: number;
}

/**
 * Revenu saisi pour un membre et un mois de versement. Le salaire versé
 * en M−1 finance le budget de M.
 */
export interface Income {
  readonly memberId: string;
  /** Mois de versement du salaire. */
  readonly month: MonthKey;
  readonly salary: number;
  readonly taxableIncome: number;
  readonly mealVoucherCount: number;
  /** Solde de la carte TR en fin de mois, s'il a été saisi. */
  readonly mealVoucherCardBalance?: number;
}

export interface Category {
  readonly id: string;
  readonly name: string;
  readonly order: number;
  readonly archived: boolean;
}

/** Mensuelle, annuelle lissée sur 12 mois, ou ponctuelle (un seul mois). */
export type Periodicity = 'monthly' | 'yearly' | 'once';

/** Rattachement : commun, ou charge perso d'un membre (son uid). */
export type ChargeOwner = 'common' | { readonly memberId: string };

/** Payeur d'une charge commune : compte joint, ou paiement direct d'un membre. */
export type ChargePayer = 'joint' | { readonly memberId: string };

export interface ChargeVersion {
  readonly from: MonthKey;
  /** Dernier mois inclus ; absent tant que la version est en cours. */
  readonly to?: MonthKey;
  /** Montant par période : par mois, par an, ou montant unique. */
  readonly amount: number;
}

export interface Charge {
  readonly id: string;
  readonly label: string;
  readonly categoryId: string;
  readonly periodicity: Periodicity;
  readonly owner: ChargeOwner;
  /** Ignoré pour une charge perso. */
  readonly payer: ChargePayer;
  /** Triées par mois de début, sans chevauchement. */
  readonly versions: readonly ChargeVersion[];
  /** Motif de reconnaissance bancaire. */
  readonly bankPattern?: string;
}
