/**
 * Briques visuelles partagées : avatar d'un membre, barre de répartition entre
 * les deux membres, icônes. Purement décoratives : les chiffres sont toujours
 * écrits à côté (légende, texte), elles sont donc masquées aux lecteurs d'écran.
 */
import { formatPercent } from '@budget/core';
import type { ReactNode } from 'react';
import type { MemberView } from './members';
import styles from './Visuals.module.css';

export function Avatar({ member, size = 36 }: { member: MemberView; size?: number }) {
  return (
    <span
      className={styles.avatar}
      style={{
        width: size,
        height: size,
        background: member.tint,
        color: member.color,
        fontSize: size * 0.42,
      }}
      aria-hidden="true"
    >
      {member.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const percent = (share: number) => formatPercent(Math.round(share * 1000) / 1000);

/**
 * Part de chacun des deux membres dans un total, aux couleurs des membres.
 * `half` ajoute le repère des 50 %. La légende donne les pourcentages.
 */
export function MemberSplit({
  members,
  values,
  half = false,
  legend = true,
}: {
  members: readonly MemberView[];
  values: readonly number[];
  half?: boolean;
  legend?: boolean;
}) {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  if (total <= 0) return null;
  return (
    <div className={`${styles.splitWrap}`} aria-hidden={legend ? undefined : 'true'}>
      <div className={styles.barWrap} aria-hidden="true">
        <div className={styles.split} aria-hidden="true">
          {members.map((m, i) => (
            <span
              key={m.id}
              style={{ flexGrow: Math.max(0, values[i] ?? 0), background: m.color }}
            />
          ))}
        </div>
        {half && <span className={styles.marker} />}
      </div>
      {legend && (
        <p className={styles.legend} style={{ margin: '8px 0 0' }}>
          {members.map((m, i) => (
            <span key={m.id}>
              <span className={styles.swatch} style={{ background: m.color }} aria-hidden="true" />
              {m.name} {percent(Math.max(0, values[i] ?? 0) / total)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

const ICONS = {
  alert:
    'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  calendar:
    'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  coins:
    'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  hammer: 'M15 12l-8.5 8.5a2.1 2.1 0 0 1-3-3L12 9M17.6 15 22 10.6M20 12.6 11.4 4l2-2 8.6 8.6',
  info: 'M12 16v-4M12 8h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Icône dans une pastille colorée. */
export function IconBadge({
  name,
  color,
  background,
}: {
  name: IconName;
  color: string;
  background: string;
}) {
  return (
    <span className={styles.iconBadge} style={{ color, background }} aria-hidden="true">
      <Icon name={name} />
    </span>
  );
}

/** Carte du chiffre clé d'un écran. */
export function Hero({
  label,
  value,
  children,
  labelledBy,
}: {
  label: string;
  value: string;
  children?: ReactNode;
  labelledBy: string;
}) {
  return (
    <section className={styles.hero} aria-labelledby={labelledBy}>
      <h2 id={labelledBy} className={styles.heroLabel}>
        {label}
      </h2>
      <p className={styles.heroValue}>{value}</p>
      {children && <div className={styles.heroSub}>{children}</div>}
    </section>
  );
}
