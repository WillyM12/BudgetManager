import { formatEuro, ignoredOperations, type MonthKey } from '@budget/core';
import { useClassified } from './classification';
import { dayText } from './dates';
import { Link } from './router';
import ui from './ui.module.css';
import styles from './Review.module.css';

const plural = (n: number, word: string) => `${String(n)} ${word}${n > 1 ? 's' : ''}`;

/** Opérations ignorées du mois, dépliables, chacune menant à son classement. */
export function IgnoredOperations({ month, total }: { month: MonthKey; total: number }) {
  const { items } = useClassified();
  const ignored = ignoredOperations(items, month);
  return (
    <details>
      <summary className={styles.aside}>
        <span>
          Ignoré (mouvements internes…)
          {ignored.length > 0 && ` · ${plural(ignored.length, 'opération')}`}
        </span>
        <span className={styles.figures}>{formatEuro(total)}</span>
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
  );
}
