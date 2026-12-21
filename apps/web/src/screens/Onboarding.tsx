import { useEffect, useState, type SyntheticEvent } from 'react';
import { useRepository } from '../app/RepositoryContext';
import { useRouter } from '../app/router';
import ui from '../app/ui.module.css';
import type { Invitation } from '../data/model';
import styles from './Screens.module.css';

/** Premier lancement : créer le foyer, ou le rejoindre avec un lien d'invitation. */
export function Onboarding({ uid, defaultName }: { uid: string; defaultName: string }) {
  const { params } = useRouter();
  const code = params.get('invitation');
  return code ? (
    <JoinHousehold uid={uid} code={code} defaultName={defaultName} />
  ) : (
    <CreateHousehold uid={uid} defaultName={defaultName} />
  );
}

function CreateHousehold({ uid, defaultName }: { uid: string; defaultName: string }) {
  const repository = useRepository();
  const [firstName, setFirstName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (!firstName.trim()) {
      setError('Indiquez votre prénom.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await repository.createHousehold(uid, firstName.trim());
    } catch {
      setError('La création du foyer a échoué. Vérifiez la connexion et réessayez.');
      setBusy(false);
    }
  }

  return (
    <main className={styles.centered}>
      <h1 className={styles.title}>Bienvenue</h1>
      <p className={styles.lead}>
        Créez votre foyer, puis invitez votre conjoint : vous partagerez les mêmes données.
      </p>
      <form
        className={`${ui.card} ${styles.form}`}
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
      >
        <label className={ui.field}>
          Votre prénom
          <input
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
            }}
            autoComplete="given-name"
            aria-invalid={error ? true : undefined}
          />
        </label>
        {error && (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        )}
        <button type="submit" className={ui.primary} disabled={busy}>
          Créer notre foyer
        </button>
      </form>
      <p className={ui.sub}>
        Votre conjoint a déjà créé le foyer ? Ouvrez le lien d’invitation reçu.
      </p>
    </main>
  );
}

type InvitationState =
  { status: 'loading' } | { status: 'invalid' } | { status: 'ready'; invitation: Invitation };

function JoinHousehold({
  uid,
  code,
  defaultName,
}: {
  uid: string;
  code: string;
  defaultName: string;
}) {
  const repository = useRepository();
  const { navigate } = useRouter();
  const [state, setState] = useState<InvitationState>({ status: 'loading' });
  const [firstName, setFirstName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    repository.getInvitation(code).then(
      (invitation) => {
        if (!active) return;
        const valid = invitation && invitation.expiresAt.getTime() > Date.now();
        setState(valid ? { status: 'ready', invitation } : { status: 'invalid' });
      },
      () => {
        if (active) setState({ status: 'invalid' });
      },
    );
    return () => {
      active = false;
    };
  }, [repository, code]);

  async function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (state.status !== 'ready') return;
    if (!firstName.trim()) {
      setError('Indiquez votre prénom.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await repository.joinHousehold(state.invitation, uid, firstName.trim());
      navigate('/', { replace: true });
    } catch {
      setError('Impossible de rejoindre ce foyer : l’invitation a peut-être déjà servi.');
      setBusy(false);
    }
  }

  if (state.status === 'loading') {
    return (
      <main className={styles.centered}>
        <p aria-busy="true">Vérification de l’invitation…</p>
      </main>
    );
  }

  if (state.status === 'invalid') {
    return (
      <main className={styles.centered}>
        <h1 className={styles.title}>Invitation invalide</h1>
        <p className={styles.lead}>
          Ce lien a expiré ou a déjà servi. Demandez un nouveau lien depuis Réglages.
        </p>
        <button
          type="button"
          className={ui.secondary}
          onClick={() => {
            navigate('/', { replace: true });
          }}
        >
          Créer un nouveau foyer à la place
        </button>
      </main>
    );
  }

  return (
    <main className={styles.centered}>
      <h1 className={styles.title}>Rejoindre le foyer</h1>
      <p className={styles.lead}>
        {state.invitation.inviterName} vous invite à partager le budget du foyer.
      </p>
      <form
        className={`${ui.card} ${styles.form}`}
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
      >
        <label className={ui.field}>
          Votre prénom
          <input
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
            }}
            autoComplete="given-name"
            aria-invalid={error ? true : undefined}
          />
        </label>
        {error && (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        )}
        <button type="submit" className={ui.primary} disabled={busy}>
          Rejoindre le foyer
        </button>
      </form>
    </main>
  );
}
