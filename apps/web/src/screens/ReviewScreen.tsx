import { formatEuro, formatMonth, ignoredOperations, lineOperations } from '@budget/core';
import { useClassified } from '../app/classification';
import { useMonthBudget } from '../app/budget';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useMonthReview } from '../app/review';
import { Link } from '../app/router';
import ui from '../app/ui.module.css';
import { Hero } from '../app/Visuals';
import styles from '../app/Review.module.css';
import { dayText } from '../app/dates';
import { ReviewLines } from '../app/ReviewLines';
import { ClosingCard } from './ClosingCard';

const plural = (n: number, word: string) => `${String(n)} ${word}${n > 1 ? 's' : ''}`;

export function ReviewScreen() {
  const { month } = useMonth();
  const { data } = useHousehold();
  const review = useMonthReview(month);
  const { items } = useClassified();
  const ignored = ignoredOperations(items, month);
  const operations = lineOperations({
    month,
    categories: data.categories,
    charges: data.charges,
    items,
  });
  const budget = useMonthBudget(month);
  const loanFromBank =
    budget.status === 'ready' && budget.assembly.loanSource.kind === 'bank'
      ? budget.assembly.loanSource.month
      : undefined;

  return (
    <Layout title="Bilan du mois" kicker="Compte joint" back="/" withMonth>
      <Hero label="Dépensé ce mois" value={formatEuro(review.spent)} labelledBy="depense">
        {review.mealVouchers > 0 && (
          <span style={{ display: 'block' }}>
            dont {formatEuro(review.mealVouchers)} en tickets restaurant
          </span>
        )}
        <span>Prévu : {formatEuro(review.planned)}</span>
        <span>
          {' · '}
          {review.overCount === 0
            ? 'tout est dans le budget'
            : `${plural(review.overCount, 'catégorie')} au-delà`}
        </span>
      </Hero>

      <ClosingCard month={month} toClassify={review.toClassify.count} />
      <Link to="/historique" className={ui.link}>
        Historique des mois clôturés
      </Link>

      <section className={ui.card} aria-labelledby="categories">
        <h2 id="categories" className={ui.label}>
          Par catégorie
        </h2>
        {review.lines.length === 0 ? (
          <p className={ui.sub}>Ni budget prévu ni dépense ce mois-ci.</p>
        ) : (
          <ReviewLines lines={review.lines} operations={operations} />
        )}
      </section>

      {review.loan && (
        <section
          className={`${ui.card} ${review.loan.status === 'over' ? styles.over : ''}`}
          aria-labelledby="pret"
        >
          <div className={styles.head}>
            <h2 id="pret" className={ui.label} style={{ margin: 0 }}>
              Prêt immobilier
            </h2>
            <span className={styles.figures}>
              {formatEuro(review.loan.paid)} <span>/ {formatEuro(review.loan.planned)}</span>
            </span>
          </div>
          <div className={styles.foot}>
            <p className={styles.status} style={{ margin: 0 }}>
              {review.loan.paid === 0
                ? 'Pas encore prélevé'
                : review.loan.status === 'over'
                  ? `Prélevé ${formatEuro(review.loan.paid - review.loan.planned)} de plus que prévu`
                  : review.loan.paid < review.loan.planned
                    ? `Reste ${formatEuro(review.loan.planned - review.loan.paid)} à prélever`
                    : 'Mensualité prélevée'}
            </p>
            <span className={styles.badge}>{review.loan.status === 'over' ? 'Dépassé' : 'OK'}</span>
          </div>
          {loanFromBank && (
            <p className={ui.sub} style={{ margin: 0 }}>
              Mensualité prévue : les prélèvements de {formatMonth(loanFromBank)}.
            </p>
          )}
        </section>
      )}

      {review.yearly.length > 0 && (
        <section className={ui.card} aria-labelledby="annuelles">
          <h2 id="annuelles" className={ui.label}>
            Charges annuelles prélevées
          </h2>
          <p className={ui.sub}>Lissées dans le budget, elles sont prélevées en une fois.</p>
          <ul className={styles.lines}>
            {review.yearly.map((y) => (
              <li key={y.charge.id} className={styles.aside}>
                <span className={styles.name}>{y.charge.label}</span>
                <span className={styles.figures}>
                  {formatEuro(y.spent)} <span>/ {formatEuro(y.yearly)} par an</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(review.toClassify.count > 0 || review.ignored > 0) && (
        <section className={ui.card} aria-labelledby="hors-bilan">
          <h2 id="hors-bilan" className={ui.label}>
            Hors bilan
          </h2>
          <ul className={styles.lines}>
            {review.toClassify.count > 0 && (
              <li className={styles.aside}>
                <Link to="/operations?filtre=a-classer" className={ui.link}>
                  {plural(review.toClassify.count, 'opération')} à classer
                </Link>
                <span className={styles.figures}>{formatEuro(review.toClassify.spent)}</span>
              </li>
            )}
            {review.ignored > 0 && (
              <li>
                <details>
                  <summary className={styles.aside}>
                    <span>
                      Ignoré (mouvements internes…)
                      {ignored.length > 0 && ` · ${plural(ignored.length, 'opération')}`}
                    </span>
                    <span className={styles.figures}>{formatEuro(review.ignored)}</span>
                  </summary>
                  <ul className={styles.ignored}>
                    {ignored.map(({ transaction, amount }) => (
                      <li key={transaction.id} className={styles.aside}>
                        <Link to={`/operations/${transaction.id}`} className={ui.link}>
                          {dayText(transaction.date)} · {transaction.label}
                        </Link>
                        <span className={styles.figures}>{formatEuro(amount)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            )}
          </ul>
        </section>
      )}
      {data.transactions.length === 0 && (
        <p className={ui.sub}>Reliez le compte joint dans les Réglages pour suivre les dépenses.</p>
      )}
    </Layout>
  );
}
