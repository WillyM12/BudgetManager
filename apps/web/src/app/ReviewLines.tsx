import { formatEuro, type ReviewLine, type ReviewStatus } from '@budget/core';
import styles from './Review.module.css';

function statusText(line: ReviewLine): string {
  if (line.status === 'unplanned') return 'À prévoir dans les charges';
  if (line.status === 'over') return `Dépassé de ${formatEuro(line.spent - line.planned)}`;
  if (line.spent < 0) return `Remboursé : ${formatEuro(-line.spent)}`;
  return `Reste ${formatEuro(line.planned - line.spent)}`;
}

const BADGE: Record<ReviewStatus, { text: string; className: string | undefined }> = {
  ok: { text: 'OK', className: undefined },
  warning: { text: 'Attention', className: styles.caution },
  over: { text: 'Dépassé', className: styles.over },
  unplanned: { text: 'Sans budget', className: styles.over },
};

function Line({ line }: { line: ReviewLine }) {
  const name = line.category?.name ?? 'Catégorie supprimée';
  const scale = Math.max(line.planned, line.spent);
  const fill = scale > 0 ? Math.max(line.spent, 0) / scale : 0;
  return (
    <li className={BADGE[line.status].className}>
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
      <div className={styles.foot}>
        <p className={styles.status} style={{ margin: 0 }}>
          {statusText(line)}
          {line.mealVouchers ? (
            <span className={styles.vouchers}>
              dont {formatEuro(line.mealVouchers)} en tickets restaurant
            </span>
          ) : null}
        </p>
        <span className={styles.badge}>{BADGE[line.status].text}</span>
      </div>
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
