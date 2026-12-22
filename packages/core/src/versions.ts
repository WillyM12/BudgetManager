/**
 * Valeurs datées et versions des charges (docs/01-specification.md §5.2).
 * Une modification ne réécrit jamais un mois passé : elle ferme la version
 * en cours et en ouvre une nouvelle.
 *
 * Les clés AAAA-MM se comparent dans l'ordre alphabétique.
 */
import type { Charge, ChargeVersion, Dated } from './model.ts';
import { addMonths, type MonthKey } from './month.ts';

/** Version en vigueur au mois donné : la plus récente qui a commencé. */
export function valueAt<T>(versions: readonly Dated<T>[], month: MonthKey): Dated<T> | undefined {
  let current: Dated<T> | undefined;
  for (const version of versions) {
    if (version.from <= month && (!current || version.from >= current.from)) current = version;
  }
  return current;
}

/** Version d'une charge active au mois donné. */
export function chargeVersionAt(charge: Charge, month: MonthKey): ChargeVersion | undefined {
  return charge.versions.find((version) =>
    charge.periodicity === 'once'
      ? version.from === month
      : version.from <= month && (version.to === undefined || month <= version.to),
  );
}

/**
 * Montant mensualisé d'une charge au mois donné : montant entier si elle est
 * active dans le mois (pas de prorata au jour), montant annuel divisé par 12.
 */
export function chargeAmountAt(charge: Charge, month: MonthKey): number {
  const version = chargeVersionAt(charge, month);
  if (!version) return 0;
  return charge.periodicity === 'yearly' ? version.amount / 12 : version.amount;
}

/** Premier et dernier mois d'une charge ; `last` absent si elle n'a pas de fin. */
export function chargeSpan(charge: Charge): { first: MonthKey; last?: MonthKey } | undefined {
  const first = charge.versions[0];
  const lastVersion = charge.versions.at(-1);
  if (!first || !lastVersion) return undefined;
  const last = charge.periodicity === 'once' ? lastVersion.from : lastVersion.to;
  return last === undefined ? { first: first.from } : { first: first.from, last };
}

/**
 * Nouveau montant à partir du mois `from`, jusqu'à la fin prévue de la charge.
 * Les mois antérieurs gardent leur montant ; les versions qui commençaient à
 * partir de `from` sont remplacées.
 */
export function changeChargeAmount(charge: Charge, from: MonthKey, amount: number): Charge {
  if (charge.periodicity === 'once') return { ...charge, versions: [{ from, amount }] };
  const end = chargeSpan(charge)?.last;
  const kept = charge.versions
    .filter((version) => version.from < from)
    .map((version) => closeAt(version, addMonths(from, -1)));
  const next: ChargeVersion =
    end !== undefined && end >= from ? { from, to: end, amount } : { from, amount };
  return { ...charge, versions: [...kept, next] };
}

/**
 * Coupe une charge récurrente au mois `from`, pour changer à partir de ce mois
 * ce qui ne se versionne pas (qui la porte, qui la paie, sa périodicité) :
 * `before` garde les mois précédents tels quels, `after` (identifiant `newId`)
 * reprend les montants à partir de `from`. Si la charge commence au plus tôt en
 * `from`, il n'y a rien à garder : `before` est absent et `after` la remplace.
 */
export function splitCharge(
  charge: Charge,
  from: MonthKey,
  newId: string,
): { before?: Charge; after: Charge } {
  const span = chargeSpan(charge);
  if (charge.periodicity === 'once' || !span || span.first >= from) return { after: charge };
  if (span.last !== undefined && span.last < from) {
    throw new Error('La charge est terminée avant ce mois.');
  }
  const versions = charge.versions
    .filter((version) => version.to === undefined || version.to >= from)
    .map((version) => (version.from < from ? { ...version, from } : version));
  return {
    before: endCharge(charge, addMonths(from, -1)),
    after: { ...charge, id: newId, versions },
  };
}

/** Termine une charge : `last` est le dernier mois payé. */
export function endCharge(charge: Charge, last: MonthKey): Charge {
  const versions = charge.versions
    .filter((version) => version.from <= last)
    .map((version) => closeAt(version, last));
  return { ...charge, versions };
}

/** Ferme une version au plus tard au mois `last`. */
function closeAt(version: ChargeVersion, last: MonthKey): ChargeVersion {
  if (version.to !== undefined && version.to <= last) return version;
  return { from: version.from, to: last, amount: version.amount };
}

/** Fixe le motif de reconnaissance bancaire ; vide, il est retiré. */
export function withBankPattern(charge: Charge, pattern: string): Charge {
  const { id, label, categoryId, periodicity, owner, payer, versions } = charge;
  const base: Charge = { id, label, categoryId, periodicity, owner, payer, versions };
  const trimmed = pattern.trim();
  return trimmed ? { ...base, bankPattern: trimmed } : base;
}
