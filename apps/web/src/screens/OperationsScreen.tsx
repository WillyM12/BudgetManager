import { formatEuro } from '@budget/core';
import { useMemo, useState } from 'react';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { groupByDay } from '../app/operations';
import { Link } from '../app/router';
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

export function OperationsScreen() {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const { month } = useMonth();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const connection = data.bankConnections[0];

  const days = useMemo(() => groupByDay(data.transactions, month), [data.transactions, month]);
  const all = days.flatMap(([, list]) => list);
  const income = all.filter((t) => t.amount > 0).reduce((sum, t) => sum + t.amount, 0);
  const spent = all.filter((t) => t.amount < 0).reduce((sum, t) => sum - t.amount, 0);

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
          {' '}
          · {all.length} opération{all.length > 1 ? 's' : ''}
        </span>
      </Hero>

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

      {days.length === 0 ? (
        <section className={ui.card}>
          <p className={ui.sub}>Aucune opération ce mois-ci.</p>
        </section>
      ) : (
        days.map(([date, list]) => (
          <section key={date} className={ui.card} aria-labelledby={`jour-${date}`}>
            <h2 id={`jour-${date}`} className={ui.label}>
              {dayTitle.format(new Date(`${date}T00:00:00Z`))}
            </h2>
            <ul className={styles.list}>
              {list.map((t) => (
                <li key={t.id} className={styles.item}>
                  <span className={styles.text}>{t.label || 'Opération sans libellé'}</span>
                  <span className={t.amount > 0 ? styles.credit : styles.debit}>
                    {signed(t.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </Layout>
  );
}
