import { formatEuro, type MonthKey } from '@budget/core';
import { useMemo, useState } from 'react';
import { useTargetLabel, useClassified } from '../app/classification';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import {
  activeFilterCount,
  filteredAmount,
  filterOperations,
  filtersFromParams,
  filtersToSearch,
  groupByDay,
  STATUS_FILTERS,
  type OperationFilters,
  type StatusFilter,
} from '../app/operations';
import { Link, useRouter } from '../app/router';
import ui from '../app/ui.module.css';
import { Hero } from '../app/Visuals';
import styles from './Operations.module.css';

const dayTitle = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const moment = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

/** Montant signé, avec « + » pour un crédit. */
const signed = (amount: number) => (amount > 0 ? `+${formatEuro(amount)}` : formatEuro(amount));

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

export function OperationsScreen() {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const { month } = useMonth();
  const { params, navigate } = useRouter();
  const { items } = useClassified();
  const label = useTargetLabel();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const connection = data.bankConnections[0];

  // Les filtres vivent dans l'adresse : ils survivent au retour depuis le classement.
  const filters = filtersFromParams(params, month);
  const search = filtersToSearch(filters);
  const byMonth = 'month' in filters.period;
  const apply = (next: OperationFilters) => {
    navigate(`/operations${filtersToSearch(next)}`, { replace: true });
  };
  const set = <K extends keyof OperationFilters>(
    key: K,
    value: OperationFilters[K] | undefined,
  ) => {
    apply(value === undefined ? without(filters, key) : { ...filters, [key]: value });
  };

  const shown = useMemo(
    () => filterOperations(items, filters, data.charges),
    // `filters` est relu de l'adresse à chaque rendu : on dépend de sa forme écrite.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, search, month, data.charges],
  );
  const days = groupByDay(shown);
  const amounts = shown.map((i) => filteredAmount(i, filters.target, data.charges));
  const income = amounts.filter((a) => a > 0).reduce((sum, a) => sum + a, 0);
  const spent = amounts.filter((a) => a < 0).reduce((sum, a) => sum - a, 0);
  const toClassify = filterOperations(
    items,
    { period: filters.period, status: 'a-classer' },
    data.charges,
  ).length;
  const filtered = activeFilterCount(filters) > 0 || filters.query !== undefined;
  const categories = data.categories
    .filter((c) => !c.archived)
    .toSorted((a, b) => a.order - b.order);
  const charges = data.charges.toSorted((a, b) => a.label.localeCompare(b.label, 'fr'));

  async function refresh() {
    if (!repository.bank) return;
    setRefreshing(true);
    setError('');
    try {
      await repository.bank.refresh(household.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Service bancaire indisponible');
    } finally {
      setRefreshing(false);
    }
  }

  if (!connection && data.transactions.length === 0) {
    return (
      <Layout title="Opérations" kicker="Compte joint">
        <section className={ui.card}>
          <p>Le compte joint n’est pas encore relié à l’appli.</p>
          <Link to="/reglages" className={ui.primary}>
            Relier le compte joint
          </Link>
        </section>
      </Layout>
    );
  }

  return (
    <Layout title="Opérations" kicker="Compte joint" withMonth={byMonth}>
      <Hero
        label={
          filtered ? 'Dépenses filtrées' : byMonth ? 'Dépenses du mois' : 'Dépenses de la période'
        }
        value={formatEuro(spent)}
        labelledBy="depenses"
      >
        <span>Entrées : {formatEuro(income)}</span>
        <span>
          {' · '}
          {shown.length} opération{shown.length > 1 ? 's' : ''}
        </span>
      </Hero>
      <Link to="/bilan" className={ui.secondary}>
        Voir le bilan par catégorie
      </Link>

      <div className={styles.sync}>
        <p className={ui.sub}>
          {connection?.lastSyncAt
            ? `Synchronisé le ${moment.format(new Date(connection.lastSyncAt))}`
            : 'Pas encore synchronisé'}
          {connection && connection.status !== 'active' && (
            <>
              {' · '}
              <Link to="/reglages" className={ui.link}>
                {connection.status === 'expired' ? 'Autorisation à renouveler' : 'Erreur'}
              </Link>
            </>
          )}
        </p>
        {repository.bank && connection?.status === 'active' && (
          <button
            type="button"
            className={ui.secondary}
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            {refreshing ? 'Actualisation…' : 'Actualiser'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      <div className={ui.segmented} role="group" aria-label="Filtre rapide">
        <button
          type="button"
          className={ui.segment}
          aria-pressed={filters.status === undefined}
          onClick={() => {
            set('status', undefined);
          }}
        >
          Toutes
        </button>
        <button
          type="button"
          className={ui.segment}
          aria-pressed={filters.status === 'a-classer'}
          onClick={() => {
            set('status', 'a-classer');
          }}
        >
          À classer ({toClassify})
        </button>
      </div>

      <section className={ui.card} aria-label="Recherche et filtres">
        <label className={ui.field}>
          Rechercher dans les libellés
          <input
            type="search"
            value={filters.query ?? ''}
            placeholder="Ex. : boulangerie"
            onChange={(e) => {
              set('query', e.target.value.trim() === '' ? undefined : e.target.value);
            }}
          />
        </label>
        <details className={styles.filters} open={activeFilterCount(filters) > 0 || undefined}>
          <summary className={ui.link}>
            Filtres
            {activeFilterCount(filters) > 0 && ` (${String(activeFilterCount(filters))})`}
          </summary>
          <div className={ui.stack}>
            <div className={ui.inline}>
              <label className={ui.field}>
                Statut
                <select
                  value={filters.status ?? ''}
                  onChange={(e) => {
                    set('status', (e.target.value || undefined) as StatusFilter | undefined);
                  }}
                >
                  <option value="">Tous</option>
                  {Object.entries(STATUS_FILTERS).map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
              <label className={ui.field}>
                Sens
                <select
                  value={filters.direction ?? ''}
                  onChange={(e) => {
                    const value = e.target.value;
                    set('direction', value === 'debit' || value === 'credit' ? value : undefined);
                  }}
                >
                  <option value="">Débits et crédits</option>
                  <option value="debit">Débits</option>
                  <option value="credit">Crédits</option>
                </select>
              </label>
            </div>
            <label className={ui.field}>
              Catégorie ou charge
              <select
                value={filters.target ? `${filters.target.kind}:${filters.target.id}` : ''}
                onChange={(e) => {
                  const [kind, ...id] = e.target.value.split(':');
                  set(
                    'target',
                    kind === 'category' || kind === 'charge'
                      ? { kind, id: id.join(':') }
                      : undefined,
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
            <label className={ui.field}>
              Période
              <select
                value={byMonth ? 'mois' : 'dates'}
                onChange={(e) => {
                  set('period', e.target.value === 'mois' ? { month } : monthBounds(month));
                }}
              >
                <option value="mois">Mois affiché</option>
                <option value="dates">Dates choisies</option>
              </select>
            </label>
            {!('month' in filters.period) && (
              <div className={ui.inline}>
                <label className={ui.field}>
                  Du
                  <input
                    type="date"
                    value={filters.period.from ?? ''}
                    onChange={(e) => {
                      const { to } = filters.period as { to?: string };
                      set('period', {
                        ...(e.target.value ? { from: e.target.value } : {}),
                        ...(to ? { to } : {}),
                      });
                    }}
                  />
                </label>
                <label className={ui.field}>
                  Au
                  <input
                    type="date"
                    value={filters.period.to ?? ''}
                    onChange={(e) => {
                      const { from } = filters.period as { from?: string };
                      set('period', {
                        ...(from ? { from } : {}),
                        ...(e.target.value ? { to: e.target.value } : {}),
                      });
                    }}
                  />
                </label>
              </div>
            )}
            {(activeFilterCount(filters) > 0 || filters.query) && (
              <button
                type="button"
                className={ui.secondary}
                onClick={() => {
                  apply({ period: { month } });
                }}
              >
                Effacer les filtres
              </button>
            )}
          </div>
        </details>
      </section>

      {days.length === 0 ? (
        <section className={ui.card}>
          <p className={ui.sub}>
            {filters.status === 'a-classer' &&
            !filters.direction &&
            !filters.target &&
            !filters.query
              ? byMonth
                ? 'Tout est classé ce mois-ci.'
                : 'Tout est classé sur la période.'
              : filtered
                ? 'Aucune opération ne correspond aux filtres.'
                : 'Aucune opération ce mois-ci.'}
          </p>
        </section>
      ) : (
        days.map(([date, list]) => (
          <section key={date} className={ui.card} aria-labelledby={`jour-${date}`}>
            <h2 id={`jour-${date}`} className={ui.label}>
              {dayTitle.format(new Date(`${date}T00:00:00Z`))}
            </h2>
            <ul className={styles.list}>
              {list.map(({ transaction: t, classification: c }) => (
                <li key={t.id}>
                  <Link to={`/operations/${t.id}${search}`} className={styles.item}>
                    <span className={styles.text}>
                      <span>{t.label || 'Opération sans libellé'}</span>
                      {c.status === 'unclassified' ? (
                        <span className={`${styles.tag} ${styles.todo}`}>À classer</span>
                      ) : (
                        <span
                          className={`${styles.tag} ${c.target.kind === 'ignore' ? styles.ignored : ''}`}
                        >
                          {label(c.target, t.date)}
                        </span>
                      )}
                    </span>
                    <span
                      className={`${t.amount > 0 ? styles.credit : styles.debit} ${
                        c.status !== 'unclassified' && c.target.kind === 'ignore'
                          ? styles.muted
                          : ''
                      }`}
                    >
                      {signed(t.amount)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Layout>
  );
}
