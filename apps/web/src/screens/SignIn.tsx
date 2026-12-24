import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import styles from './Screens.module.css';

export function SignIn() {
  const { signIn } = useAuth();
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn() {
    setError(null);
    try {
      await signIn();
    } catch {
      setError('La connexion a échoué. Réessayez.');
    }
  }

  return (
    <main className={styles.centered}>
      <img className={styles.logo} src="/favicon.svg" alt="" width="96" height="96" />
      <h1 className={styles.title}>BudgetManager</h1>
      <p className={styles.lead}>Le budget du foyer, partagé entre vous deux.</p>
      <button type="button" className={styles.primary} onClick={() => void handleSignIn()}>
        Se connecter avec Google
      </button>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </main>
  );
}
