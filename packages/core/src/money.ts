/**
 * Montants en euros. Les calculs internes restent en nombres flottants ;
 * l'arrondi au centime se fait uniquement à l'affichage ou au figement d'un mois.
 */

/**
 * Arrondit au centime, demi-centime vers le haut (arrondi commercial).
 * Les flottants représentent mal les demi-centimes (1,005 vaut en réalité
 * 1,00499999…) : on élimine d'abord le bruit au-delà du millionième de centime.
 */
export function roundCents(amount: number): number {
  const sign = amount < 0 ? -1 : 1;
  const centsValue = Number((Math.abs(amount) * 100).toFixed(6));
  return (sign * Math.round(centsValue)) / 100;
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

/** « 1 980,46 € » ; avec `rounded`, « 1 980 € ». */
export function formatEuro(amount: number, options: { rounded?: boolean } = {}): string {
  return options.rounded
    ? euroRoundFormatter.format(Math.round(amount))
    : euroFormatter.format(roundCents(amount));
}
