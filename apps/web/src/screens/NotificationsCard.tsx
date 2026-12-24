import { useEffect, useState } from 'react';
import { useHousehold } from '../app/HouseholdContext';
import { useRepository } from '../app/RepositoryContext';
import ui from '../app/ui.module.css';
import { browserPush, PushDenied, type PushStatus } from '../pwa/push';

/** Notifications des rappels sur ce téléphone (docs/01-specification.md §5.8). */
export function NotificationsCard({ uid }: { uid: string }) {
  const { household } = useHousehold();
  const repository = useRepository();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    browserPush
      .status()
      .then((s) => {
        if (active) setStatus(s);
      })
      .catch(() => {
        if (active) setStatus('unsupported');
      });
    return () => {
      active = false;
    };
  }, []);

  if (status === null || status === 'unavailable') return null;

  async function enable() {
    setBusy(true);
    setMessage(null);
    try {
      const subscription = await browserPush.enable();
      try {
        await repository.savePushSubscription(household.id, uid, subscription);
      } catch (error) {
        await browserPush.disable().catch(() => null);
        throw error;
      }
      setStatus('on');
    } catch (error) {
      if (error instanceof PushDenied) setStatus('denied');
      else setMessage('Activation impossible : elle demande une connexion au réseau.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage(null);
    try {
      const endpoint = await browserPush.disable();
      setStatus('off');
      if (endpoint) await repository.deletePushSubscription(household.id, endpoint);
    } catch {
      setMessage('Désactivation incomplète : réessayez avec une connexion au réseau.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={ui.card} aria-labelledby="notifications">
      <h2 id="notifications" className={ui.label}>
        Notifications
      </h2>
      {status === 'unsupported' && (
        <p className={ui.sub}>
          Ce navigateur ne reçoit pas de notifications. Sur iPhone, ajoutez d’abord l’appli à
          l’écran d’accueil (Partager, puis « Sur l’écran d’accueil ») et ouvrez-la depuis son
          icône.
        </p>
      )}
      {status === 'denied' && (
        <p className={ui.sub}>
          Les notifications sont bloquées pour BudgetManager : autorisez-les dans les réglages du
          téléphone ou du navigateur, puis revenez ici.
        </p>
      )}
      {status === 'off' && (
        <>
          <p className={ui.sub}>
            Recevez les rappels sur ce téléphone : opérations à classer, mois à clôturer, salaire à
            saisir, virement attendu, budget dépassé, autorisation bancaire. Aucun montant
            n’apparaît dans les notifications.
          </p>
          <button
            type="button"
            className={ui.primary}
            disabled={busy}
            onClick={() => void enable()}
          >
            Activer sur ce téléphone
          </button>
        </>
      )}
      {status === 'on' && (
        <>
          <p className={ui.sub}>
            Activées sur ce téléphone. Les rappels arrivent après chaque synchronisation du compte
            joint, une seule fois chacun.
          </p>
          <button
            type="button"
            className={ui.secondary}
            disabled={busy}
            onClick={() => void disable()}
          >
            Désactiver sur ce téléphone
          </button>
        </>
      )}
      {message && (
        <p role="status" className={ui.sub}>
          {message}
        </p>
      )}
    </section>
  );
}
