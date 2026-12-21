import styles from './Screens.module.css';

/** Version installée : utile pour signaler un problème (docs/02-architecture.md §8.5). */
export function AppVersion() {
  const label = import.meta.env.VITE_ENV_LABEL;
  return (
    <p className={styles.version}>
      Version {__APP_VERSION__} ({__APP_COMMIT__}){label ? ` · ${label}` : ''}
    </p>
  );
}
