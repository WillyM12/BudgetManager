import { Layout } from '../app/Layout';
import { useHousehold } from '../app/HouseholdContext';
import { useMonth } from '../app/MonthContext';
import { useReminders } from '../app/reminders';
import { useRepository } from '../app/RepositoryContext';
import { useRouter } from '../app/router';
import ui from '../app/ui.module.css';
import { IconBadge } from '../app/Visuals';
import styles from './Reminders.module.css';

/** Ce qui attend une action : opérations à classer, mois à clôturer, saisies… */
export function RemindersScreen() {
  const all = useReminders();
  const { household } = useHousehold();
  const repository = useRepository();
  const { setMonth, currentMonth } = useMonth();
  const { navigate } = useRouter();
  const list = all.filter((r) => !r.dismissed);
  const hidden = all.filter((r) => r.dismissed).map((r) => r.key);

  // Masqués pour les deux membres ; écriture non attendue : hors ligne, Firestore la synchronise plus tard.
  const setDismissed = (keys: readonly string[], dismissed: boolean) => {
    repository.setAlertsDismissed(household.id, keys, dismissed).catch((error: unknown) => {
      console.error(error);
    });
  };

  return (
    <Layout title="Rappels" kicker="À faire" back="/">
      {list.length === 0 ? (
        <section className={ui.card} aria-labelledby="rien">
          <h2 id="rien" className={ui.label}>
            Tout est à jour
          </h2>
          <p className={ui.sub}>Aucune action n’attend pour l’instant.</p>
        </section>
      ) : (
        <ul className={styles.list} aria-label="Rappels">
          {list.map((r) => (
            <li key={r.key} className={styles.entry}>
              <button
                type="button"
                className={styles.item}
                onClick={() => {
                  setMonth(r.month ?? currentMonth);
                  navigate(r.to);
                }}
              >
                <IconBadge
                  name="alert"
                  color="var(--color-pink-ink)"
                  background="var(--color-pink-tint)"
                />
                <span className={styles.text}>
                  <span className={styles.title}>{r.title}</span>
                  <span className={ui.sub}>{r.detail}</span>
                </span>
              </button>
              <button
                type="button"
                className={ui.dismiss}
                aria-label={`Masquer « ${r.title} »`}
                onClick={() => {
                  setDismissed([r.key], true);
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {hidden.length > 0 && (
        <p className={ui.sub}>
          {hidden.length === 1 ? '1 rappel masqué' : `${String(hidden.length)} rappels masqués`}
          {' · '}
          <button
            type="button"
            className={ui.link}
            onClick={() => {
              setDismissed(hidden, false);
            }}
          >
            Réafficher
          </button>
        </p>
      )}
    </Layout>
  );
}
