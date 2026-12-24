import {
  addMonths,
  formatEuro,
  formatMonth,
  history,
  type MonthClosing,
  type MonthVerdict,
} from '@budget/core';
import { monthEndText } from '../app/closing';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useRouter } from '../app/router';
import styles from '../app/Review.module.css';
import ui from '../app/ui.module.css';
import { Hero } from '../app/Visuals';

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const plural = (n: number, word: string) => `${String(n)} ${word}${n > 1 ? 's' : ''}`;

/**
 * Historique des mois clôturés : pour chacun, « OK » ou « Dépassé » d'après
 * son bilan figé, puis les virements et le solde du compte joint.
 */
export function HistoryScreen() {
  const { data } = useHousehold();
  const { currentMonth, setMonth } = useMonth();
  const { navigate } = useRouter();
  const result = history(data.months);
  const byMonth = new Map(data.months.map((c) => [c.month, c]));
  const open = (month: MonthVerdict['month']) => {
    setMonth(month);
    navigate('/bilan');
  };

  return (
    <Layout title="Historique" kicker="Mois clôturés" back="/bilan">
      {result.months.length === 0 ? (
        <section className={ui.card} aria-labelledby="vide">
          <h2 id="vide" className={ui.label}>
            Aucun mois clôturé
          </h2>
          <p className={ui.sub} style={{ margin: 0 }}>
            Un mois apparaît ici une fois clôturé depuis son bilan, à partir du 1er du mois suivant.
          </p>
          <button
            type="button"
            className={ui.secondary}
            onClick={() => {
              open(addMonths(currentMonth, -1));
            }}
          >
            Bilan de {formatMonth(addMonths(currentMonth, -1))}
          </button>
        </section>
      ) : (
        <>
          <Hero
            label="Mois dans le budget"
            value={`${String(result.ok)} sur ${String(result.months.length)}`}
            labelledBy="resume"
          >
            <span>
              {result.over === 0
                ? 'Aucun mois dépassé'
                : `${plural(result.over, 'mois')} dépassé${result.over > 1 ? 's' : ''}`}
              {' · '}
              {result.margin >= 0
                ? `${formatEuro(result.margin)} sous le prévu au total`
                : `${formatEuro(-result.margin)} au-delà du prévu au total`}
            </span>
          </Hero>
          {result.months.map((verdict) => {
            const closing = byMonth.get(verdict.month);
            return closing ? (
              <MonthCard
                key={verdict.month}
                verdict={verdict}
                closing={closing}
                onOpen={() => {
                  open(verdict.month);
                }}
              />
            ) : null;
          })}
        </>
      )}
    </Layout>
  );
}

function MonthCard({
  verdict,
  closing,
  onOpen,
}: {
  verdict: MonthVerdict;
  closing: MonthClosing;
  onOpen: () => void;
}) {
  const { members } = useHousehold();
  const id = `mois-${verdict.month}`;
  const over = verdict.status === 'over';
  const scale = Math.max(verdict.planned, verdict.spent);
  const fill = scale > 0 ? Math.max(verdict.spent, 0) / scale : 0;
  const name = (uid: string) => members.find((m) => m.id === uid)?.name ?? 'Membre parti';

  return (
    <section className={`${ui.card} ${over ? styles.over : ''}`} aria-labelledby={id}>
      <div className={styles.head}>
        <h2 id={id} style={{ margin: 0, fontSize: 18 }}>
          {capitalize(formatMonth(verdict.month))}
        </h2>
        <span className={styles.badge}>{over ? 'Dépassé' : 'OK'}</span>
      </div>
      <div>
        <div className={styles.head}>
          <span>Dépensé</span>
          <span className={styles.figures}>
            {formatEuro(verdict.spent)} <span>/ {formatEuro(verdict.planned)}</span>
          </span>
        </div>
        <div className={styles.track} aria-hidden="true">
          <div className={styles.fill} style={{ width: `${String(fill * 100)}%` }} />
          {over && (
            <div
              className={styles.mark}
              style={{ left: `${String((verdict.planned / scale) * 100)}%` }}
            />
          )}
        </div>
        <p className={styles.status} style={{ margin: 0 }}>
          {over
            ? `Dépassé de ${formatEuro(-verdict.margin)}`
            : `${formatEuro(verdict.margin)} sous le prévu`}
          {verdict.overCount > 0 && ` · ${plural(verdict.overCount, 'catégorie')} au-delà`}
        </p>
        {verdict.mealVouchers > 0 && (
          <p className={ui.sub} style={{ margin: 0 }}>
            dont {formatEuro(verdict.mealVouchers)} en tickets restaurant
          </p>
        )}
      </div>
      {Object.entries(closing.transfers).map(([uid, t]) => (
        <div key={uid} className={ui.row}>
          <span>Virement de {name(uid)}</span>
          <span className={styles.figures}>
            {formatEuro(t.received)} <span>/ {formatEuro(t.expected)}</span>
          </span>
        </div>
      ))}
      <div className={ui.row}>
        <span>Compte joint au {monthEndText(verdict.month)}</span>
        <span className={styles.figures}>
          {closing.jointBalance === null ? 'non connu' : formatEuro(closing.jointBalance)}
        </span>
      </div>
      <button type="button" className={ui.secondary} onClick={onOpen}>
        Voir le bilan de {formatMonth(verdict.month)}
      </button>
    </section>
  );
}
