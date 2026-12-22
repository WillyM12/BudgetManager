import { formatEuro, formatMonth, formatPercent, roundCents, type MonthKey } from '@budget/core';
import { useState } from 'react';
import { useMonthBudget } from './budget';
import { useHousehold } from './HouseholdContext';
import { Link } from './router';
import { repartition, type PartKey } from './repartition';
import styles from './Repartition.module.css';
import ui from './ui.module.css';

const color = (key: PartKey) => `var(--part-${key})`;
const percent = (share: number) => formatPercent(Math.round(share * 1000) / 1000);

/**
 * Où vont les revenus du foyer ce mois-ci : une barre segmentée (part de chaque
 * poste) avec sa légende chiffrée, puis les charges communes par catégorie.
 * La légende et la liste portent les montants : la barre n'est qu'un repère
 * visuel, masqué aux lecteurs d'écran.
 */
export function RepartitionCard({ month }: { month: MonthKey }) {
  const { data } = useHousehold();
  const budget = useMonthBudget(month);
  const [hovered, setHovered] = useState<PartKey | null>(null);

  if (budget.status !== 'ready') return null;
  const view = repartition(budget, data.categories);

  if (view.status === 'unavailable') {
    return (
      <section className={ui.card} aria-labelledby="repartition-titre">
        <h2 id="repartition-titre" className={ui.label}>
          Où vont vos revenus
        </h2>
        <p className={ui.sub} style={{ margin: 0 }}>
          {view.reason === 'missingIncome' ? (
            <>
              La répartition s’affiche une fois les revenus de {formatMonth(month)} saisis.{' '}
              <Link to="/revenus">Saisir les revenus</Link>
            </>
          ) : (
            'Les charges dépassent les revenus du mois : il n’y a pas de reste à vivre à répartir.'
          )}
        </p>
      </section>
    );
  }

  const dim = (key: PartKey) => (hovered !== null && hovered !== key ? styles.dimmed : '');
  const largest = Math.max(...view.categories.map((c) => c.amount));

  return (
    <section className={`${ui.card} ${styles.root}`} aria-labelledby="repartition-titre">
      <div className={ui.row}>
        <h2 id="repartition-titre" className={ui.label}>
          Où vont vos revenus
        </h2>
        <span className={`${ui.sub} ${ui.amount}`}>{formatEuro(view.total)}</span>
      </div>

      <div className={styles.bar} aria-hidden="true">
        {view.parts.map((part) => (
          <div
            key={part.key}
            className={`${styles.segment} ${dim(part.key)}`}
            style={{ flexGrow: part.amount, background: color(part.key) }}
            title={`${part.label} : ${formatEuro(part.amount)} (${percent(part.share)})`}
            onMouseEnter={() => {
              setHovered(part.key);
            }}
            onMouseLeave={() => {
              setHovered(null);
            }}
          />
        ))}
      </div>

      <ul className={styles.legend} aria-label="Répartition des revenus du mois">
        {view.parts.map((part) => (
          <li
            key={part.key}
            className={`${styles.legendItem} ${dim(part.key)}`}
            onMouseEnter={() => {
              setHovered(part.key);
            }}
            onMouseLeave={() => {
              setHovered(null);
            }}
          >
            <span className={styles.swatch} style={{ background: color(part.key) }} />
            <span style={part.key === 'remaining' ? { fontWeight: 700 } : undefined}>
              {part.label}
            </span>
            <span className={ui.amount} style={{ fontWeight: 600 }}>
              {formatEuro(roundCents(part.amount))}
            </span>
            <span className={styles.share}>{percent(part.share)}</span>
          </li>
        ))}
      </ul>

      {view.categories.length > 0 && (
        <>
          <h3 className={ui.label} style={{ marginTop: 8 }}>
            Charges communes par catégorie
          </h3>
          <ul className={styles.categories} aria-label="Charges communes par catégorie">
            {view.categories.map((category) => (
              <li key={category.id} className={styles.category}>
                <span className={ui.row}>
                  <span>{category.name}</span>
                  <span>
                    <span className={ui.amount} style={{ fontWeight: 600 }}>
                      {formatEuro(roundCents(category.amount))}
                    </span>{' '}
                    <span className={styles.share}>{percent(category.share)}</span>
                  </span>
                </span>
                <span className={styles.track} aria-hidden="true">
                  <span
                    className={styles.fill}
                    style={{
                      display: 'block',
                      width: `${String((category.amount / largest) * 100)}%`,
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
