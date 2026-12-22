import { formatEuro, formatMonth, type MonthKey } from '@budget/core';
import { useState } from 'react';

export interface DebtPoint {
  readonly month: MonthKey;
  /** Solde cumulé à la fin du mois, en valeur absolue côté créancier. */
  readonly balance: number;
}

const WIDTH = 320;
const HEIGHT = 120;
const PAD = { top: 12, right: 8, bottom: 20, left: 8 };

/**
 * Évolution de la dette, mois par mois : une aire en escalier, l'axe des
 * mois en bas. Le survol (ou le toucher) affiche le solde du mois. Le texte
 * qui accompagne la courbe donne les chiffres : elle est décorative.
 */
export function DebtChart({ points }: { points: readonly DebtPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 2) return null;

  const max = Math.max(...points.map((p) => p.balance), 1);
  const min = Math.min(0, ...points.map((p) => p.balance));
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (i / (points.length - 1)) * innerW;
  const y = (v: number) => PAD.top + ((max - v) / (max - min)) * innerH;

  // Escalier : le solde reste constant jusqu'au paiement suivant.
  let line = `M${String(x(0))},${String(y(first.balance))}`;
  points.slice(1).forEach((p, i) => {
    line += ` H${String(x(i + 1))} V${String(y(p.balance))}`;
  });
  const area = `${line} V${String(y(min))} H${String(x(0))} Z`;
  const shown = active === null ? null : points[active];

  return (
    <div style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        width="100%"
        role="img"
        aria-label={`Dette de ${formatEuro(first.balance)} en ${formatMonth(first.month)} à ${formatEuro(last.balance)} en ${formatMonth(last.month)}`}
        onMouseLeave={() => {
          setActive(null);
        }}
      >
        <defs>
          <linearGradient id="dette-aire" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line
          x1={PAD.left}
          x2={WIDTH - PAD.right}
          y1={y(0)}
          y2={y(0)}
          stroke="var(--color-border)"
          strokeWidth="1"
        />
        <path d={area} fill="url(#dette-aire)" />
        <path d={line} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
        {shown && active !== null && (
          <>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={y(min)}
              stroke="var(--color-muted)"
              strokeDasharray="3 3"
            />
            <circle
              cx={x(active)}
              cy={y(shown.balance)}
              r="4"
              fill="var(--color-accent)"
              stroke="#fff"
              strokeWidth="2"
            />
          </>
        )}
        <circle cx={x(points.length - 1)} cy={y(last.balance)} r="3.5" fill="var(--color-accent)" />
        <text
          x={x(points.length - 1) - 6}
          y={y(last.balance) - 6}
          fontSize="11"
          fontWeight="700"
          fill="var(--color-ink)"
          textAnchor="end"
        >
          {formatEuro(last.balance)}
        </text>
        <text x={PAD.left} y={HEIGHT - 4} fontSize="10" fill="var(--color-muted)">
          {formatMonth(first.month)}
        </text>
        <text
          x={WIDTH - PAD.right}
          y={HEIGHT - 4}
          fontSize="10"
          fill="var(--color-muted)"
          textAnchor="end"
        >
          {formatMonth(last.month)}
        </text>
        {/* Zones de survol, plus larges que les marques. */}
        {points.map((p, i) => (
          <rect
            key={p.month}
            x={x(i) - innerW / (points.length - 1) / 2}
            y={0}
            width={innerW / (points.length - 1)}
            height={HEIGHT}
            fill="transparent"
            onMouseEnter={() => {
              setActive(i);
            }}
            onTouchStart={() => {
              setActive(i);
            }}
          />
        ))}
      </svg>
      {shown && (
        <p
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            margin: 0,
            padding: '4px 8px',
            borderRadius: 8,
            background: 'var(--color-ink)',
            color: '#fff',
            fontSize: 12,
            pointerEvents: 'none',
          }}
          aria-hidden="true"
        >
          {formatMonth(shown.month)} : {formatEuro(shown.balance)}
        </p>
      )}
    </div>
  );
}
