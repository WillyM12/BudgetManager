/** Couple de valeurs, une par membre du foyer, dans l'ordre d'affichage. */
export type Pair<T> = readonly [T, T];

/** Applique `fn` à chaque élément d'un couple ; l'index est typé 0 | 1. */
export function mapPair<T, U>(values: Pair<T>, fn: (value: T, index: 0 | 1) => U): Pair<U> {
  return [fn(values[0], 0), fn(values[1], 1)];
}
