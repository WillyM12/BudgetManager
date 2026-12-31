import {
  addMonths,
  formatEuro,
  formatMonth,
  memberTransfers,
  type MemberTransfers,
} from '@budget/core';
import { monthAlerts, visibleAlerts, type AlertView } from '../app/alerts';
import { useMonthBudget, type MonthBudget } from '../app/budget';
import { useClassified } from '../app/classification';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import type { MemberView } from '../app/members';
import { useMonth } from '../app/MonthContext';
import { useLineOperations, useLineParts, useMonthReview } from '../app/review';
import { IgnoredOperations } from '../app/IgnoredOperations';
import { ReviewLines } from '../app/ReviewLines';
import { useRepository } from '../app/RepositoryContext';
import { Link, useRouter } from '../app/router';
import { IconBadge } from '../app/Visuals';
import ui from '../app/ui.module.css';
import styles from './Home.module.css';

export function HomeScreen() {
  const { month } = useMonth();
  const budget = useMonthBudget(month);
  const { members } = useHousehold();

  return (
    <Layout title="Budget du mois" kicker="Accueil" withMonth>
      <CloseReminder />
      {budget.status === 'ready' ? (
        <ReadyHome budget={budget} members={members} />
      ) : (
        <SetupCard budget={budget} members={members} />
      )}
    </Layout>
  );
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Rappel de clôture du mois écoulé, tant qu'il a des opérations et n'est pas clôturé. */
function CloseReminder() {
  const { month, currentMonth, setMonth } = useMonth();
  const { data } = useHousehold();
  const { navigate } = useRouter();
  const previous = addMonths(currentMonth, -1);
  if (
    month !== currentMonth ||
    data.months.some((m) => m.month === previous) ||
    !data.transactions.some((t) => t.date.startsWith(`${previous}-`))
  )
    return null;
  return (
    <section className={styles.reminder} aria-labelledby="a-cloturer">
      <h2 id="a-cloturer">{capitalized(formatMonth(previous))} n’est pas encore clôturé</h2>
      <p>Figez son bilan, le solde du compte joint et les tickets restaurant dépensés.</p>
      <button
        type="button"
        className={styles.reminderButton}
        onClick={() => {
          setMonth(previous);
          navigate('/bilan');
        }}
      >
        Clôturer {formatMonth(previous)}
      </button>
    </section>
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
  const { data } = useHousehold();
  const { items } = useClassified();
  const alerts = monthAlerts(budget, members, month);
  const results = budget.result.members;
  // Rapprochement avec le compte joint, dès qu'il est relié.
  const received =
    data.transactions.length > 0
      ? memberTransfers(
          month,
          results.map((r) => ({ memberId: r.id, amount: r.transfer })),
          items,
        )
      : [];

  const total = results.reduce((sum, r) => sum + r.transfer, 0);
  const fills = ['#fff', 'var(--color-pink)'];

  return (
    <>
      <section className={styles.transfers} aria-labelledby="virements">
        <div>
          <h2 id="virements" className={styles.heroLabel}>
            Virements vers le compte joint
          </h2>
          <p className={styles.heroValue}>{formatEuro(total)}</p>
        </div>
        {total > 0 && (
          <div className={styles.split} aria-hidden="true">
            {results.map((r, i) => (
              <span
                key={r.id}
                style={{ flexGrow: Math.max(0, r.transfer), background: fills[i] }}
              />
            ))}
          </div>
        )}
        <ul className={styles.members}>
          {results.map((r, i) => {
            const member = members[i];
            const deductions = [
              r.directPayments ? `Paiements directs −${formatEuro(r.directPayments)}` : '',
              r.mealVouchers ? `Tickets resto −${formatEuro(r.mealVouchers)}` : '',
            ].filter(Boolean);
            return (
              <li key={r.id} className={styles.member}>
                <span className={styles.dot} style={{ background: fills[i] }} aria-hidden="true" />
                <span className={styles.memberName}>{member?.name}</span>
                <span className={styles.memberAmount}>{formatEuro(r.transfer)}</span>
                {deductions.length > 0 && (
                  <p className={styles.memberNote}>{deductions.join(' · ')}</p>
                )}
                <TransferLine transfers={received[i]} />
              </li>
            );
          })}
        </ul>
        <Link to="/detail" className={styles.heroLink}>
          Voir le détail du calcul
        </Link>
      </section>

      <section className={styles.remaining} aria-labelledby="reste">
        <h2 id="reste" className={ui.label}>
          Reste à vivre
        </h2>
        <p className={styles.remainingValue}>{formatEuro(budget.result.remainingToLive)}</p>
        <p>Pour chacun de vous deux, après charges perso</p>
      </section>

      <ReviewCard />
      <ToClassifyCard />
      <AlertsCard alerts={alerts} />
    </>
  );
}

const shortDay = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** Où en est le virement d'un membre pour le mois (spec §5.4, rapprochement). */
function TransferLine({ transfers }: { transfers: MemberTransfers | undefined }) {
  if (!transfers) return null;
  const last = transfers.dates.at(-1);
  const on = last ? ` le ${shortDay.format(new Date(`${last}T00:00:00Z`))}` : '';
  const extra = transfers.received - transfers.expected;
  const { text, color } =
    transfers.status === 'missing'
      ? { text: 'Pas encore reçu', color: '#dce6d8' }
      : transfers.status === 'partial'
        ? {
            text: `Reçu ${formatEuro(transfers.received)}${on}, il manque ${formatEuro(-extra)}`,
            color: 'var(--color-pink)',
          }
        : {
            text: `✓ Reçu${on}${extra >= 0.005 ? `, ${formatEuro(extra)} en plus` : ''}`,
            color: '#fff',
          };
  return (
    <p className={styles.memberNote} style={{ color, fontWeight: 600 }}>
      {text}
    </p>
  );
}

/** Résumé du bilan du mois : dépensé face au prévu (spec §5.4). */
function ReviewCard() {
  const { month } = useMonth();
  const { data } = useHousehold();
  const review = useMonthReview(month);
  const operations = useLineOperations(month);
  const parts = useLineParts(month);
  if (data.transactions.length === 0) return null;
  return (
    <section className={ui.card} aria-labelledby="bilan">
      <h2 id="bilan" className={ui.label}>
        Bilan du mois
      </h2>
      <div className={styles.summary}>
        {review.planned > 0 && <SpentRing share={review.spent / review.planned} />}
        <div>
          <p className={styles.spent}>{formatEuro(review.spent)}</p>
          <span className={ui.sub}>dépensés sur {formatEuro(review.planned)} prévus</span>
        </div>
      </div>
      <p className={review.overCount > 0 ? ui.warning : ui.sub} style={{ margin: 0 }}>
        {review.overCount === 0
          ? 'Toutes les catégories sont dans le budget.'
          : `${String(review.overCount)} catégorie${review.overCount > 1 ? 's' : ''} au-delà du budget.`}
      </p>
      {review.lines.length > 0 && (
        <ReviewLines lines={review.lines} operations={operations} parts={parts} />
      )}
      {review.ignored > 0 && <IgnoredOperations month={month} total={review.ignored} />}
      <Link to="/bilan" className={ui.secondary}>
        Voir le bilan complet
      </Link>
    </section>
  );
}

/** Anneau : part du budget prévu déjà dépensée ; rose au-delà de 100 %. */
function SpentRing({ share }: { share: number }) {
  const percent = Math.round(Math.max(0, share) * 100);
  const drawn = Math.min(1, Math.max(0, share));
  return (
    <svg
      className={styles.ring}
      width="96"
      height="96"
      viewBox="0 0 110 110"
      role="img"
      aria-label={`${String(percent)} % du budget dépensé`}
    >
      <circle
        cx="55"
        cy="55"
        r="48"
        fill="none"
        strokeWidth="12"
        style={{ stroke: 'var(--color-accent-tint)' }}
      />
      <circle
        className={styles.ringValue}
        cx="55"
        cy="55"
        r="48"
        fill="none"
        strokeWidth="12"
        style={{ stroke: share > 1 ? 'var(--color-status-over-fill)' : 'var(--color-sage)' }}
        strokeLinecap="round"
        strokeDashoffset={302 * (1 - drawn)}
        transform="rotate(-90 55 55)"
      />
      <text
        x="55"
        y="62"
        textAnchor="middle"
        fontSize="22"
        fontWeight="700"
        style={{ fontFamily: 'var(--font-display)', fill: 'var(--color-ink)' }}
      >
        {percent} %
      </text>
    </svg>
  );
}

/** Opérations du mois que les règles ne reconnaissent pas (spec §5.1). */
function ToClassifyCard() {
  const { month } = useMonth();
  const { items } = useClassified();
  const count = items.filter(
    (i) => i.classification.status === 'unclassified' && i.transaction.date.startsWith(`${month}-`),
  ).length;
  if (count === 0) return null;
  return (
    <section className={ui.card} aria-labelledby="a-classer">
      <div className={ui.row}>
        <h2 id="a-classer" style={{ margin: 0, fontSize: 16 }}>
          {count} opération{count > 1 ? 's' : ''} à classer
        </h2>
        <Link to="/operations?filtre=a-classer" className={ui.link}>
          Classer
        </Link>
      </div>
    </section>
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
              <IconBadge
                name={a.key === undefined ? 'alert' : 'calendar'}
                color="var(--color-warning)"
                background="var(--color-warning-tint)"
              />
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
