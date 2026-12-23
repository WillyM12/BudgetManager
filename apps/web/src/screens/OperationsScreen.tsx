import { formatEuro } from '@budget/core';
import { useMemo, useState } from 'react';
import {
  countedAmount,
  useTargetLabel,
  useClassified,
  type ClassifiedTransaction,
} from '../app/classification';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { groupByDay } from '../app/operations';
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

/** Filtre « À classer », dans l'adresse pour survivre au retour depuis le classement. */
const FILTER = 'a-classer';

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
  const onlyToClassify = params.get('filtre') === FILTER;

  const monthItems = useMemo(() => groupByDay(items, month), [items, month]);
  const all = monthItems.flatMap(([, list]) => list);
  const amounts = all.map(countedAmount);
  const income = amounts.filter((a) => a > 0).reduce((sum, a) => sum + a, 0);
  const spent = amounts.filter((a) => a < 0).reduce((sum, a) => sum - a, 0);
  const toClassify = all.filter((i) => i.classification.status === 'unclassified').length;
  const days = onlyToClassify
    ? monthItems
        .map(([day, list]): [string, ClassifiedTransaction[]] => [
          day,
          list.filter((i) => i.classification.status === 'unclassified'),
        ])
        .filter(([, list]) => list.length > 0)
    : monthItems;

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
    <Layout title="Opérations" kicker="Compte joint" withMonth>
      <Hero label="Dépenses du mois" value={formatEuro(spent)} labelledBy="depenses">
        <span>Entrées : {formatEuro(income)}</span>
        <span>
          {' · '}
          {all.length} opération{all.length > 1 ? 's' : ''}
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

      <div className={ui.segmented} role="group" aria-label="Filtre">
        <button
          type="button"
          className={ui.segment}
          aria-pressed={!onlyToClassify}
          onClick={() => {
            navigate('/operations', { replace: true });
          }}
        >
          Toutes
        </button>
        <button
          type="button"
          className={ui.segment}
          aria-pressed={onlyToClassify}
          onClick={() => {
            navigate(`/operations?filtre=${FILTER}`, { replace: true });
          }}
        >
          À classer ({toClassify})
        </button>
      </div>

      {days.length === 0 ? (
        <section className={ui.card}>
          <p className={ui.sub}>
            {onlyToClassify ? 'Tout est classé ce mois-ci.' : 'Aucune opération ce mois-ci.'}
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
                  <Link to={`/operations/${t.id}`} className={styles.item}>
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
