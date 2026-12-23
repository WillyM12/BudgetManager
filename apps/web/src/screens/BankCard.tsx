import { CONSENT_WARNING_DAYS, consentDaysLeft } from '@budget/core';
import { useState } from 'react';
import { useHousehold } from '../app/HouseholdContext';
import { useRepository } from '../app/RepositoryContext';
import { useRouter } from '../app/router';
import ui from '../app/ui.module.css';

/** Retour de la banque, transmis par le service dans l'adresse (?banque=…). */
const RESULTS: Record<string, { text: string; ok: boolean }> = {
  ok: { text: 'Compte joint relié. Les opérations arrivent dans quelques instants.', ok: true },
  refus: { text: 'L’autorisation a été refusée à la banque.', ok: false },
  invalide: { text: 'Cette demande n’est plus valable. Recommencez.', ok: false },
  expire: { text: 'La demande a expiré. Recommencez.', ok: false },
  'aucun-compte': { text: 'Aucun compte n’a été autorisé à la banque.', ok: false },
  'autre-compte': {
    text: 'Le compte joint ne fait pas partie des comptes autorisés à la banque : recommencez en le cochant.',
    ok: false,
  },
  erreur: { text: 'La banque n’a pas pu être reliée. Réessayez plus tard.', ok: false },
};

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });
const moment = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

export function BankCard() {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const { params } = useRouter();
  const [busy, setBusy] = useState<'connect' | 'refresh' | null>(null);
  const [error, setError] = useState('');
  const connection = data.bankConnections[0];
  const bank = repository.bank;
  const result = RESULTS[params.get('banque') ?? ''];

  async function run(kind: 'connect' | 'refresh') {
    if (!bank) return;
    setBusy(kind);
    setError('');
    try {
      if (kind === 'connect') window.location.assign(await bank.connect(household.id));
      else await bank.refresh(household.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Service bancaire indisponible');
    } finally {
      setBusy(null);
    }
  }

  const daysLeft = connection ? consentDaysLeft(connection, new Date()) : 0;
  const expired = connection?.status === 'expired' || (connection !== undefined && daysLeft < 0);

  return (
    <section className={ui.card} aria-labelledby="banque">
      <h2 id="banque" className={ui.label}>
        Compte joint
      </h2>
      {result && (
        <p role="status" className={result.ok ? ui.sub : ui.warning}>
          {result.text}
        </p>
      )}

      {connection ? (
        <>
          <div className={ui.row}>
            <span>{connection.accountName}</span>
            <span className={ui.sub}>{connection.ibanMasked}</span>
          </div>
          {expired ? (
            <p className={ui.warning}>
              L’autorisation de la banque a pris fin : reliez à nouveau le compte.
            </p>
          ) : (
            <p className={daysLeft <= CONSENT_WARNING_DAYS ? ui.warning : ui.sub}>
              Autorisation valable jusqu’au {day.format(new Date(connection.validUntil))}
              {daysLeft <= CONSENT_WARNING_DAYS &&
                ` : plus que ${String(daysLeft)} jour${daysLeft > 1 ? 's' : ''}, pensez à la renouveler`}
              .
            </p>
          )}
          {connection.status === 'error' && connection.lastError && (
            <p className={ui.warning}>{connection.lastError}</p>
          )}
          <p className={ui.sub}>
            {connection.lastSyncAt
              ? `Dernière synchronisation : ${moment.format(new Date(connection.lastSyncAt))}`
              : 'Première synchronisation en cours.'}
          </p>
        </>
      ) : (
        <p className={ui.sub}>
          Reliez le compte joint pour retrouver ses opérations dans l’appli. L’accès est en lecture
          seule, et la banque le limite à 180 jours renouvelables.
        </p>
      )}

      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      {bank ? (
        <div className={ui.inline}>
          {connection && !expired && (
            <button
              type="button"
              className={ui.secondary}
              disabled={busy !== null}
              onClick={() => void run('refresh')}
            >
              {busy === 'refresh' ? 'Actualisation…' : 'Actualiser'}
            </button>
          )}
          <button
            type="button"
            className={connection && !expired ? ui.secondary : ui.primary}
            disabled={busy !== null}
            onClick={() => void run('connect')}
          >
            {busy === 'connect'
              ? 'Ouverture de la banque…'
              : !connection
                ? 'Relier le compte joint'
                : expired
                  ? 'Relier à nouveau'
                  : 'Renouveler l’autorisation'}
          </button>
        </div>
      ) : (
        <p className={ui.sub}>Synchronisation bancaire indisponible dans cet environnement.</p>
      )}
    </section>
  );
}
