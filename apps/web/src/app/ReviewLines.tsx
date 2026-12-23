import { formatEuro, type ReviewLine } from '@budget/core';
import styles from './Review.module.css';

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

/** Lignes du bilan : dépensé face au prévu, par catégorie. */
export function ReviewLines({ lines }: { lines: readonly ReviewLine[] }) {
  return (
    <ul className={styles.lines}>
      {lines.map((line) => (
        <Line key={line.category?.id ?? 'supprimee'} line={line} />
      ))}
    </ul>
  );
}
