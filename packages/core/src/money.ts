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

/**
 * Lit un montant saisi au format français : « 2 345,67 », « 2345.67 », « 1 500 € ».
 * Renvoie `null` si la saisie n'est pas un nombre.
 */
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Lit un pourcentage saisi (« 4,8 » ou « 4,8 % ») et le renvoie en fraction (0,048). */
export function parsePercent(input: string): number | null {
  const value = parseAmount(input.replace('%', ''));
  return value === null ? null : Number((value / 100).toFixed(10));
}

const percentFormatter = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

/** « 4,8 % » pour 0,048. */
export function formatPercent(fraction: number): string {
  return `${percentFormatter.format(Number((fraction * 100).toFixed(10)))} %`;
}

/** Valeur d'un champ de saisie : « 2345,67 », sans séparateur de milliers. */
export function toInputValue(amount: number): string {
  return String(roundCents(amount)).replace('.', ',');
}
