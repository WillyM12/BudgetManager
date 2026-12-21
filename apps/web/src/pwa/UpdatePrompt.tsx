import { useRegisterSW } from 'virtual:pwa-register/react';
import styles from './UpdatePrompt.module.css';

/**
 * Bandeau « Nouvelle version disponible ». Le rechargement ne se fait que sur
 * action de l'utilisateur, jamais pendant une saisie (docs/02-architecture.md §8.5).
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Vérifie toutes les heures si une nouvelle version est publiée.
      if (registration) setInterval(() => void registration.update(), 60 * 60 * 1000);
    },
  });

  if (!needRefresh) return null;

  return (
    <div role="status" className={styles.banner}>
      <span>Nouvelle version disponible</span>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.later}
          onClick={() => {
            setNeedRefresh(false);
          }}
        >
          Plus tard
        </button>
        <button
          type="button"
          className={styles.update}
          onClick={() => void updateServiceWorker(true)}
        >
          Mettre à jour
        </button>
      </div>
    </div>
  );
}
