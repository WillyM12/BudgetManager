import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useReminders } from '../app/reminders';
import { useRouter } from '../app/router';
import ui from '../app/ui.module.css';
import { IconBadge } from '../app/Visuals';
import styles from './Reminders.module.css';

/** Ce qui attend une action : opérations à classer, mois à clôturer, saisies… */
export function RemindersScreen() {
  const list = useReminders();
  const { setMonth, currentMonth } = useMonth();
  const { navigate } = useRouter();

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
            <li key={r.key}>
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
                <span className={styles.chevron} aria-hidden="true">
                  ›
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Layout>
  );
}
