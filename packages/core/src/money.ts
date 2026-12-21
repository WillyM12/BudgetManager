/**
 * Montants en euros. Les calculs internes restent en nombres flottants ;
 * l'arrondi au centime se fait uniquement à l'affichage ou au figement d'un mois.
 */

/** Arrondit au centime, demi-centime vers le haut (arrondi commercial). */
export function roundCents(amount: number): number {
  const sign = amount < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(amount) * 100 + Number.EPSILON)) / 100;
}

const euroFormatter = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const euroRoundFormatter = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

/** « 1 911,45 € » ; avec `rounded`, « 1 911 € ». */
export function formatEuro(amount: number, options: { rounded?: boolean } = {}): string {
  return options.rounded
    ? euroRoundFormatter.format(Math.round(amount))
    : euroFormatter.format(roundCents(amount));
}
