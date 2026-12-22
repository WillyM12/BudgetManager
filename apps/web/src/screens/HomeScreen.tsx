import { formatEuro } from '@budget/core';
import { monthAlerts, visibleAlerts, type AlertView } from '../app/alerts';
import { useMonthBudget, type MonthBudget } from '../app/budget';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import type { MemberView } from '../app/members';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { Link } from '../app/router';
import ui from '../app/ui.module.css';

export function HomeScreen() {
  const { month } = useMonth();
  const budget = useMonthBudget(month);
  const { members } = useHousehold();

  return (
    <Layout title="Budget du mois" kicker="Accueil" withMonth>
      {budget.status === 'ready' ? (
        <ReadyHome budget={budget} members={members} />
      ) : (
        <SetupCard budget={budget} members={members} />
      )}
    </Layout>
  );
}

function ReadyHome({
  budget,
  members,
}: {
  budget: Extract<MonthBudget, { status: 'ready' }>;
  members: MemberView[];
}) {
  const { month } = useMonth();
  const alerts = monthAlerts(budget, members, month);
  const results = budget.result.members;

  return (
    <>
      <section className={ui.card} aria-labelledby="virements">
        <h2 id="virements" className={ui.label}>
          Virements vers le compte joint
        </h2>
        {results.map((r, i) => {
          const member = members[i];
          const deductions = [
            r.directPayments ? `Paiements directs −${formatEuro(r.directPayments)}` : '',
            r.mealVouchers ? `Tickets resto −${formatEuro(r.mealVouchers)}` : '',
          ].filter(Boolean);
          return (
            <div key={r.id}>
              <div className={ui.row}>
                <span style={{ fontWeight: 600, color: member?.color }}>{member?.name}</span>
                <span className={`${ui.big} ${ui.amount}`}>{formatEuro(r.transfer)}</span>
              </div>
              {deductions.length > 0 && <p className={ui.sub}>{deductions.join(' · ')}</p>}
            </div>
          );
        })}
        <Link to="/detail" className={ui.secondary}>
          Voir le détail du calcul
        </Link>
      </section>

      <section className={ui.card} aria-labelledby="reste">
        <h2 id="reste" className={ui.label}>
          Reste à vivre
        </h2>
        <div className={ui.tiles}>
          {members.map((m) => (
            <div key={m.id} className={ui.tile} style={{ background: m.tint }}>
              <span className={ui.sub}>{m.name}</span>
              <span className={ui.amount} style={{ fontSize: 22, fontWeight: 700, color: m.color }}>
                {formatEuro(budget.result.remainingToLive)}
              </span>
            </div>
          ))}
        </div>
        <p className={ui.sub} style={{ color: 'var(--color-accent-strong)', fontWeight: 600 }}>
          Identique pour vous deux, après charges perso
        </p>
      </section>

      <AlertsCard alerts={alerts} />
    </>
  );
}

/** « À surveiller » : alertes du mois ; celles des charges peuvent être masquées. */
function AlertsCard({ alerts }: { alerts: readonly AlertView[] }) {
  const { household } = useHousehold();
  const repository = useRepository();
  const visible = visibleAlerts(alerts, household.dismissedAlerts);
  const dismissible = visible.flatMap((a) => (a.key === undefined ? [] : [a.key]));
  const hidden = alerts.flatMap((a) =>
    a.key !== undefined && household.dismissedAlerts.includes(a.key) ? [a.key] : [],
  );
  // Écriture non attendue : hors ligne, Firestore la synchronise plus tard.
  const setDismissed = (keys: readonly string[], dismissed: boolean) => {
    repository.setAlertsDismissed(household.id, keys, dismissed).catch((error: unknown) => {
      console.error(error);
    });
  };

  return (
    <section className={ui.card} aria-labelledby="alertes">
      <div className={ui.row}>
        <h2 id="alertes" className={ui.label}>
          À surveiller
        </h2>
        {dismissible.length > 1 && (
          <button
            type="button"
            className={ui.link}
            onClick={() => {
              setDismissed(dismissible, true);
            }}
          >
            Tout masquer
          </button>
        )}
      </div>
      {visible.length === 0 ? (
        <p className={ui.sub}>Rien à signaler pour ce mois.</p>
      ) : (
        <ul className={ui.stack} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {visible.map((a) => (
            <li key={a.key ?? a.title} className={ui.alert}>
              <span className={ui.dot} aria-hidden="true" />
              <div style={{ flex: 1 }}>
                <p style={{ fontWeight: 600 }}>{a.title}</p>
                <p className={ui.sub}>{a.detail}</p>
              </div>
              {a.key !== undefined && (
                <button
                  type="button"
                  className={ui.dismiss}
                  aria-label={`Masquer « ${a.title} »`}
                  onClick={() => {
                    if (a.key !== undefined) setDismissed([a.key], true);
                  }}
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {hidden.length > 0 && (
        <p className={ui.sub} style={{ margin: 0 }}>
          {hidden.length === 1 ? '1 alerte masquée' : `${String(hidden.length)} alertes masquées`}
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
    </section>
  );
}

/** Ce qu'il manque pour calculer les virements. */
function SetupCard({
  budget,
  members,
}: {
  budget: Exclude<MonthBudget, { status: 'ready' }>;
  members: MemberView[];
}) {
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'un membre';
  return (
    <section className={ui.card} aria-labelledby="mise-en-route">
      <h2 id="mise-en-route" className={ui.label}>
        Mise en route
      </h2>
      {budget.status === 'waitingPartner' ? (
        <>
          <p>Invitez votre conjoint pour calculer les virements du foyer.</p>
          <Link to="/reglages" className={ui.primary}>
            Inviter mon conjoint
          </Link>
        </>
      ) : (
        <>
          <p>Pour calculer les virements de ce mois, il manque :</p>
          <ul className={ui.steps}>
            {budget.assembly.missingSettings.map((missing) => (
              <li key={missing === 'household' ? 'foyer' : missing.memberId}>
                {missing === 'household'
                  ? 'les paramètres du foyer (taux, emprunt, épargne)'
                  : `les paramètres de ${name(missing.memberId)} (taux individualisé, tickets resto)`}
              </li>
            ))}
          </ul>
          <Link to="/reglages" className={ui.primary}>
            Compléter les réglages
          </Link>
        </>
      )}
    </section>
  );
}
