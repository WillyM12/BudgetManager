import type { Category, Charge, MonthKey } from '@budget/core';
import { useId, useState } from 'react';
import { STATUS_FILTERS, type OperationFilters, type StatusFilter } from '../app/operations';
import ui from '../app/ui.module.css';
import styles from './Operations.module.css';

const shortDate = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dateText = (date: string) => shortDate.format(new Date(`${date}T00:00:00Z`));

/** Premier et dernier jour d'un mois, pour passer du mois affiché à des dates. */
function monthBounds(month: MonthKey): { from: string; to: string } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Filtres sans une clé (pour l'effacer), compatible exactOptionalPropertyTypes. */
function without(filters: OperationFilters, key: keyof OperationFilters): OperationFilters {
  return Object.fromEntries(
    Object.entries(filters).filter(([k]) => k !== key),
  ) as unknown as OperationFilters;
}

/** Libellé d'une période choisie : « 1 déc. → 31 déc. », « Depuis le 1 déc. », « Jusqu’au… ». */
function periodText({ from, to }: { from?: string; to?: string }): string {
  if (from && to) return `${dateText(from)} → ${dateText(to)}`;
  // Sans aucune date, l'adresse revient au mois affiché : l'une des deux est là.
  return from ? `Depuis le ${dateText(from)}` : `Jusqu’au ${dateText(to ?? '')}`;
}

/**
 * Recherche, statut en pastilles, et filtres secondaires repliés ; les
 * filtres actifs restent visibles en étiquettes, chacune effaçable.
 */
export function OperationFiltersBar({
  filters,
  month,
  toClassify,
  categories,
  charges,
  onChange,
}: {
  filters: OperationFilters;
  month: MonthKey;
  toClassify: number;
  categories: readonly Category[];
  charges: readonly Charge[];
  onChange: (next: OperationFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const set = <K extends keyof OperationFilters>(
    key: K,
    value: OperationFilters[K] | undefined,
  ) => {
    onChange(value === undefined ? without(filters, key) : { ...filters, [key]: value });
  };
  const byMonth = 'month' in filters.period;
  const dates = byMonth ? {} : (filters.period as { from?: string; to?: string });
  const targetName =
    filters.target?.kind === 'category'
      ? categories.find((c) => c.id === filters.target?.id)?.name
      : charges.find((c) => c.id === filters.target?.id)?.label;

  const active: { key: keyof OperationFilters; text: string }[] = [
    ...(filters.direction
      ? [{ key: 'direction' as const, text: filters.direction === 'debit' ? 'Débits' : 'Crédits' }]
      : []),
    ...(filters.target ? [{ key: 'target' as const, text: targetName ?? 'Poste supprimé' }] : []),
    ...(byMonth ? [] : [{ key: 'period' as const, text: periodText(dates) }]),
  ];

  const statuses: [StatusFilter | undefined, string][] = [
    [undefined, 'Toutes'],
    ['a-classer', `À classer (${String(toClassify)})`],
    ...Object.entries(STATUS_FILTERS)
      .filter(([value]) => value !== 'a-classer')
      .map(([value, text]): [StatusFilter, string] => [value as StatusFilter, text]),
  ];

  return (
    <section className={`${ui.card} ${styles.filterCard}`} aria-label="Recherche et filtres">
      <div className={styles.search}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.searchIcon}>
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="m20 20-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          type="search"
          aria-label="Rechercher dans les libellés"
          placeholder="Rechercher un libellé…"
          value={filters.query ?? ''}
          onChange={(e) => {
            set('query', e.target.value.trim() === '' ? undefined : e.target.value);
          }}
        />
        {filters.query && (
          <button
            type="button"
            className={styles.clear}
            aria-label="Effacer la recherche"
            onClick={() => {
              set('query', undefined);
            }}
          >
            ×
          </button>
        )}
      </div>

      <div className={styles.statusRow} role="group" aria-label="Statut">
        {statuses.map(([value, text]) => (
          <button
            key={text}
            type="button"
            className={styles.statusChip}
            aria-pressed={filters.status === value}
            onClick={() => {
              set('status', value);
            }}
          >
            {text}
          </button>
        ))}
      </div>

      <button
        type="button"
        className={styles.more}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <span>
          Plus de filtres
          {active.length > 0 && <span className={styles.badge}>{active.length}</span>}
        </span>
        <span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div id={panelId} className={ui.stack}>
          <div className={ui.segmented} role="group" aria-label="Sens">
            {(
              [
                [undefined, 'Tous'],
                ['debit', 'Débits'],
                ['credit', 'Crédits'],
              ] as const
            ).map(([value, text]) => (
              <button
                key={text}
                type="button"
                className={ui.segment}
                aria-pressed={filters.direction === value}
                onClick={() => {
                  set('direction', value);
                }}
              >
                {text}
              </button>
            ))}
          </div>
          <label className={ui.field}>
            Catégorie ou charge
            <select
              value={filters.target ? `${filters.target.kind}:${filters.target.id}` : ''}
              onChange={(e) => {
                const [kind, ...id] = e.target.value.split(':');
                set(
                  'target',
                  kind === 'category' || kind === 'charge' ? { kind, id: id.join(':') } : undefined,
                );
              }}
            >
              <option value="">Toutes</option>
              <optgroup label="Catégories">
                {categories.map((c) => (
                  <option key={c.id} value={`category:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
              {charges.length > 0 && (
                <optgroup label="Charges">
                  {charges.map((c) => (
                    <option key={c.id} value={`charge:${c.id}`}>
                      {c.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <div className={ui.segmented} role="group" aria-label="Période">
            <button
              type="button"
              className={ui.segment}
              aria-pressed={byMonth}
              onClick={() => {
                set('period', { month });
              }}
            >
              Mois affiché
            </button>
            <button
              type="button"
              className={ui.segment}
              aria-pressed={!byMonth}
              onClick={() => {
                if (byMonth) set('period', monthBounds(month));
              }}
            >
              Dates choisies
            </button>
          </div>
          {!byMonth && (
            <div className={ui.inline}>
              <label className={ui.field}>
                Du
                <input
                  type="date"
                  value={dates.from ?? ''}
                  onChange={(e) => {
                    set('period', {
                      ...(e.target.value ? { from: e.target.value } : {}),
                      ...(dates.to ? { to: dates.to } : {}),
                    });
                  }}
                />
              </label>
              <label className={ui.field}>
                Au
                <input
                  type="date"
                  value={dates.to ?? ''}
                  onChange={(e) => {
                    set('period', {
                      ...(dates.from ? { from: dates.from } : {}),
                      ...(e.target.value ? { to: e.target.value } : {}),
                    });
                  }}
                />
              </label>
            </div>
          )}
        </div>
      )}

      {(active.length > 0 || filters.status || filters.query) && (
        <div className={styles.active}>
          {active.map(({ key, text }) => (
            <button
              key={key}
              type="button"
              className={styles.activeChip}
              aria-label={`Retirer le filtre ${text}`}
              onClick={() => {
                set(key, key === 'period' ? { month } : undefined);
              }}
            >
              {text} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button
            type="button"
            className={ui.link}
            onClick={() => {
              onChange({ period: { month } });
            }}
          >
            Tout effacer
          </button>
        </div>
      )}
    </section>
  );
}
