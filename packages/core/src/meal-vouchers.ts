/**
 * Tickets restaurant (docs/01-specification.md §5.3) : facultatifs et
 * indépendants du fournisseur. En fin de mois, chacun saisit le solde de sa
 * carte ; on en déduit les TR dépensés, comptés comme courses payées
 * directement. Le solde restant est reporté.
 */
export interface MealVoucherUsage {
  /** Valeur des TR dépensés dans le mois. */
  readonly used: number;
  /** Solde reporté sur le mois suivant. */
  readonly carriedOver: number;
  /** Le solde saisi dépasse ce qui était disponible : saisie à vérifier. */
  readonly inconsistent: boolean;
}

export function mealVoucherUsage(
  previousBalance: number,
  received: number,
  endBalance: number,
): MealVoucherUsage {
  const used = previousBalance + received - endBalance;
  return { used, carriedOver: endBalance, inconsistent: used < 0 || endBalance < 0 };
}
