import { formatEuro, type ReviewLine } from '@budget/core';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useMonthReview } from '../app/review';
import { Link } from '../app/router';
import ui from '../app/ui.module.css';
import { Hero } from '../app/Visuals';
import styles from './Review.module.css';

const plural = (n: number, word: string) => `${String(n)} ${word}${n > 1 ? 's' : ''}`;

function statusText(line: ReviewLine): string {
  if (line.status === 'unplanned') return 'Sans budget prévu';
  if (line.status === 'over') return `Dépassé de ${formatEuro(line.spent - line.planned)}`;
  if (line.spent < 0) return `Remboursé : ${formatEuro(-line.spent)}`;
  return `Reste ${formatEuro(line.planned - line.spent)}`;
}

function Line({ line }: { line: ReviewLine }) {
  const name = line.category?.name ?? 'Catégorie supprimée';
  const scale = Math.max(line.planned, line.spent);
  const fill = scale > 0 ? Math.max(line.spent, 0) / scale : 0;
  const over = line.status !== 'ok';
  return (
    <li className={over ? styles.over : undefined}>
      <div className={styles.head}>
        <span className={styles.name}>{name}</span>
        <span className={styles.figures}>
          {formatEuro(line.spent)} <span>/ {formatEuro(line.planned)}</span>
        </span>
      </div>
      <div className={styles.track} aria-hidden="true">
        <div className={styles.fill} style={{ width: `${String(fill * 100)}%` }} />
        {line.status === 'over' && (
          <div
            className={styles.mark}
            style={{ left: `${String((line.planned / scale) * 100)}%` }}
          />
        )}
      </div>
      <p className={styles.status} style={{ margin: 0 }}>
        {statusText(line)}
      </p>
    </li>
  );
}

export function ReviewScreen() {
  const { month } = useMonth();
  const { data } = useHousehold();
  const review = useMonthReview(month);

  return (
    <Layout title="Bilan du mois" kicker="Compte joint" back="/" withMonth>
      <Hero label="Dépensé ce mois" value={formatEuro(review.spent)} labelledBy="depense">
        <span>Prévu : {formatEuro(review.planned)}</span>
        <span>
          {' · '}
          {review.overCount === 0
            ? 'tout est dans le budget'
            : `${plural(review.overCount, 'catégorie')} au-delà`}
        </span>
      </Hero>

      <section className={ui.card} aria-labelledby="categories">
        <h2 id="categories" className={ui.label}>
          Par catégorie
        </h2>
        {review.lines.length === 0 ? (
          <p className={ui.sub}>Ni budget prévu ni dépense ce mois-ci.</p>
        ) : (
          <ul className={styles.lines}>
            {review.lines.map((line) => (
              <Line key={line.category?.id ?? 'supprimee'} line={line} />
            ))}
          </ul>
        )}
      </section>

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
              <li className={styles.aside}>
                <span>Ignoré (mouvements internes…)</span>
                <span className={styles.figures}>{formatEuro(review.ignored)}</span>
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
