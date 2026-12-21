import { useAuth } from '../auth/AuthContext';
import { AppVersion } from './AppVersion';
import styles from './Screens.module.css';

/** Accueil provisoire du lot 0.1 : le budget arrive au lot 0.2. */
export function Home({ name }: { name: string }) {
  const { signOut } = useAuth();
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Bonjour {name}</h1>
        <button type="button" className={styles.ghost} onClick={() => void signOut()}>
          Se déconnecter
        </button>
      </header>
      <section className={styles.card}>
        <p className={styles.label}>Bientôt ici</p>
        <p>Le calcul des virements du mois, le suivi des dépenses et la maison.</p>
      </section>
      <AppVersion />
    </main>
  );
}
