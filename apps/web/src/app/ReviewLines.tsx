import {
  formatEuro,
  REVIEW_WARNING_RATIO,
  type LineOperation,
  type ReviewLine,
  type ReviewPart,
  type ReviewStatus,
} from '@budget/core';
import { dayText } from './dates';
import { Link } from './router';
import ui from './ui.module.css';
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

/** Opérations, chacune menant à son classement ; `via` : sa charge, quand rien ne les regroupe. */
function OperationList({
  operations,
  via = false,
}: {
  operations: readonly LineOperation[];
  via?: boolean;
}) {
  return (
    <ul className={styles.operations}>
      {operations.map(({ transaction, amount, charge }, i) => (
        <li key={`${transaction.id}-${String(i)}`} className={styles.aside}>
          <Link to={`/operations/${transaction.id}`} className={ui.link}>
            {dayText(transaction.date)} · {transaction.label}
            {via && charge && <span className={styles.via}> · {charge.label}</span>}
          </Link>
          <span className={styles.figures}>{formatEuro(amount)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Statut d'une charge : comme une catégorie, sans jauge quand rien n'est prévu. */
function partClass(planned: number, spent: number): string {
  if (planned <= 0) return '';
  if (spent > planned) return styles.partOver ?? '';
  return spent >= planned * REVIEW_WARNING_RATIO ? (styles.partCaution ?? '') : '';
}

/** Une charge (ou « Autre ») : dépensé face au prévu, sa jauge, puis ses opérations. */
function Part({
  label,
  planned,
  spent,
  operations,
}: {
  label: string;
  planned: number;
  spent: number;
  operations: readonly LineOperation[];
}) {
  const scale = Math.max(planned, spent);
  const fill = scale > 0 ? Math.max(spent, 0) / scale : 0;
  return (
    <li className={`${styles.part} ${partClass(planned, spent)}`}>
      <div className={styles.aside}>
        <span className={styles.partName}>{label}</span>
        <span className={styles.figures}>
          {formatEuro(spent)}
          {planned > 0 && <span> / {formatEuro(planned)}</span>}
        </span>
      </div>
      {planned > 0 && (
        <div className={styles.partTrack} aria-hidden="true">
          <div className={styles.partFill} style={{ width: `${String(fill * 100)}%` }} />
          {spent > planned && (
            <div
              className={styles.partMark}
              style={{ left: `${String((planned / scale) * 100)}%` }}
            />
          )}
        </div>
      )}
      {operations.length > 0 && <OperationList operations={operations} />}
    </li>
  );
}

/**
 * Opérations d'une ligne, dépliables. Dans une catégorie qui a des charges,
 * elles se rangent par charge, puis « Autre » (classées dans la catégorie
 * seule), chaque groupe sous sa jauge.
 */
function Operations({
  name,
  operations,
  parts,
  mealVouchers,
}: {
  name: string;
  operations: readonly LineOperation[];
  parts: readonly ReviewPart[];
  mealVouchers: number | undefined;
}) {
  const grouped = parts.some((p) => p.charge !== null);
  const count = operations.length;
  if (!grouped && count === 0) return null;
  return (
    <details className={styles.details}>
      <summary>
        {count === 0 ? 'Détail par charge' : `${String(count)} opération${count > 1 ? 's' : ''}`}
        <span className={styles.srOnly}> de {name}</span>
      </summary>
      {grouped ? (
        <ul className={styles.parts} aria-label={`Détail de ${name}`}>
          {parts.map(({ charge, planned, spent }) => (
            <Part
              key={charge?.id ?? 'autre'}
              label={charge?.label ?? 'Autre'}
              planned={planned}
              spent={spent}
              operations={operations.filter((o) => (o.charge?.id ?? null) === (charge?.id ?? null))}
            />
          ))}
          {mealVouchers ? (
            <Part label="Tickets restaurant" planned={0} spent={mealVouchers} operations={[]} />
          ) : null}
        </ul>
      ) : (
        <OperationList operations={operations} via />
      )}
    </details>
  );
}

function Line({
  line,
  operations,
  parts,
}: {
  line: ReviewLine;
  operations?: readonly LineOperation[] | undefined;
  parts?: readonly ReviewPart[] | undefined;
}) {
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
      <Operations
        name={name}
        operations={operations ?? []}
        parts={parts ?? []}
        mealVouchers={line.mealVouchers}
      />
    </li>
  );
}

/** Lignes du bilan : dépensé face au prévu, par catégorie. */
export function ReviewLines({
  lines,
  operations,
  parts,
}: {
  lines: readonly ReviewLine[];
  /** Opérations par catégorie (`lineOperations`) : chaque ligne se déplie. */
  operations?: ReadonlyMap<string, readonly LineOperation[]>;
  /** Détail par charge (`lineParts`), sous chaque ligne. */
  parts?: ReadonlyMap<string, readonly ReviewPart[]>;
}) {
  return (
    <ul className={styles.lines}>
      {lines.map((line) => (
        <Line
          key={line.category?.id ?? 'supprimee'}
          line={line}
          operations={operations?.get(line.category?.id ?? '')}
          parts={parts?.get(line.category?.id ?? '')}
        />
      ))}
    </ul>
  );
}
