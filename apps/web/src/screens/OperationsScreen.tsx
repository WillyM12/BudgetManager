import { formatEuro, jointChargesAt } from '@budget/core';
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
  type OperationFilters,
} from '../app/operations';
import { Link, useRouter } from '../app/router';
import ui from '../app/ui.module.css';
import { Hero } from '../app/Visuals';
import styles from './Operations.module.css';
import { OperationFiltersBar } from './OperationFiltersBar';

const dayTitle = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const moment = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

/** Montant signé, avec « + » pour un crédit. */
const signed = (amount: number) => (amount > 0 ? `+${formatEuro(amount)}` : formatEuro(amount));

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
  // Charges du compte joint en cours, plus celle du filtre actif.
  const charges = [
    ...jointChargesAt(data.charges, month),
    ...data.charges.filter((c) => filters.target?.kind === 'charge' && filters.target.id === c.id),
  ].filter((c, i, all) => all.findIndex((o) => o.id === c.id) === i);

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

      <OperationFiltersBar
        filters={filters}
        month={month}
        toClassify={toClassify}
        categories={categories}
        charges={charges}
        onChange={apply}
      />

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
