import { formatMonth } from '@budget/core';
import type { ReactNode } from 'react';
import { useHousehold } from './HouseholdContext';
import styles from './Layout.module.css';
import { useMonth } from './MonthContext';
import { useAppBadge, useReminders } from './reminders';
import { Link, useRouter } from './router';
import ui from './ui.module.css';
import { WriteErrorNotice } from './WriteErrorNotice';

const TABS = [
  { to: '/', label: 'Accueil', icon: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
  {
    to: '/operations',
    label: 'Opérations',
    icon: 'M3 7h18M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 11h18M7 15h3',
  },
  { to: '/charges', label: 'Charges', icon: 'M4 6h16M4 12h16M4 18h10' },
  {
    to: '/revenus',
    label: 'Revenus',
    icon: 'M12 3v18M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H6',
  },
  {
    to: '/historique',
    label: 'Historique',
    icon: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  },
  {
    to: '/maison',
    label: 'Maison',
    icon: 'M2.6 17.4A2 2 0 0 0 2 18.8V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.2a2 2 0 0 0 1.4-.6l.8-.8a6.5 6.5 0 1 0-4-4zM16.5 7.5h.01',
  },
  {
    to: '/reglages',
    label: 'Réglages',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  },
] as const;

function activeTab(path: string): string {
  const match = TABS.filter((t) => t.to !== '/').find((t) => path.startsWith(t.to));
  return match?.to ?? '/';
}

export function Layout({
  title,
  kicker,
  back,
  withMonth = false,
  children,
}: {
  title: string;
  kicker?: string;
  /** Adresse du bouton retour, pour un écran secondaire. */
  back?: string;
  withMonth?: boolean;
  children: ReactNode;
}) {
  const { members } = useHousehold();
  const { path } = useRouter();
  const current = activeTab(path);
  const count = useReminders().filter((r) => !r.dismissed).length;
  useAppBadge(count);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.heading}>
          {back && (
            <Link to={back} className={ui.iconButton} aria-label="Retour">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </Link>
          )}
          <div>
            {kicker && <span className={styles.kicker}>{kicker}</span>}
            <h1 className={styles.title}>{title}</h1>
          </div>
        </div>
        <div className={styles.tools}>
          <Link
            to="/rappels"
            className={styles.bell}
            aria-label={count > 0 ? `Rappels : ${String(count)} en attente` : 'Rappels'}
            aria-current={path === '/rappels' ? 'page' : undefined}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {count > 0 && (
              <span className={styles.bellCount} aria-hidden="true">
                {count > 9 ? '9+' : count}
              </span>
            )}
          </Link>
          <div className={styles.avatars} aria-hidden="true">
            {members.map((m) => (
              <span
                key={m.id}
                className={styles.avatar}
                style={{ background: m.tint, color: m.color }}
              >
                {m.name.charAt(0).toUpperCase()}
              </span>
            ))}
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <WriteErrorNotice />
        {withMonth && <MonthSwitcher />}
        {children}
      </main>

      <nav className={styles.nav} aria-label="Navigation principale">
        {TABS.map((tab) => (
          <Link
            key={tab.to}
            to={tab.to}
            className={styles.navLink}
            aria-current={current === tab.to ? 'page' : undefined}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={tab.icon} />
            </svg>
            <span className={styles.navLabel}>{tab.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

function MonthSwitcher() {
  const { month, currentMonth, shift, setMonth } = useMonth();
  return (
    <div>
      <div className={styles.months}>
        <button
          type="button"
          className={ui.iconButton}
          aria-label="Mois précédent"
          onClick={() => {
            shift(-1);
          }}
        >
          ‹
        </button>
        <p className={styles.monthName} aria-live="polite">
          Budget de {formatMonth(month)}
        </p>
        <button
          type="button"
          className={ui.iconButton}
          aria-label="Mois suivant"
          onClick={() => {
            shift(1);
          }}
        >
          ›
        </button>
      </div>
      {month !== currentMonth && (
        <button
          type="button"
          className={styles.today}
          onClick={() => {
            setMonth(currentMonth);
          }}
        >
          Revenir au mois en cours
        </button>
      )}
    </div>
  );
}
