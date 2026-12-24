import { addMonths, formatEuro, formatMonth, mealVouchersUsed, type MonthKey } from '@budget/core';
import { useState, type SyntheticEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { monthEndText, useClosing } from '../app/closing';
import { useHousehold } from '../app/HouseholdContext';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { useRouter } from '../app/router';
import ui from '../app/ui.module.css';

const longDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/**
 * Clôture du mois (spec §5.4) : solde du compte joint, cartes de tickets
 * restaurant, puis chiffres figés. Un mois clôturé peut être rouvert.
 */
export function ClosingCard({ month, toClassify }: { month: MonthKey; toClassify: number }) {
  const state = useClosing(month);
  if (state.closing) return <ClosedCard month={month} />;
  if (!state.closable) {
    return (
      <p className={ui.sub}>
        La clôture du mois sera possible à partir du 1er {formatMonth(addMonths(month, 1))}.
      </p>
    );
  }
  return <CloseForm month={month} toClassify={toClassify} />;
}

function CloseForm({ month, toClassify }: { month: MonthKey; toClassify: number }) {
  const repository = useRepository();
  const { state } = useAuth();
  const uid = state.status === 'signedIn' ? state.user.uid : null;
  const { household, data } = useHousehold();
  const { setMonth } = useMonth();
  const { navigate } = useRouter();
  const { cards, jointBalance, defaultCategoryId, build } = useClosing(month);
  const [categoryId, setCategoryId] = useState(defaultCategoryId ?? '');
  const end = monthEndText(month);
  const categories = data.categories
    .filter((c) => !c.archived)
    .toSorted((a, b) => a.order - b.order);
  const used = cards.reduce((sum, { card }) => sum + (card ? mealVouchersUsed(card) : 0), 0);
  // Un solde manquant ou incohérent se corrige dans Revenus avant de clôturer.
  const blocked = cards.some(({ card }) => !card || mealVouchersUsed(card) < 0);

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (blocked || !uid) return;
    const closing = build({
      categoryId: cards.length > 0 ? categoryId || null : null,
      closedBy: uid,
    });
    repository.closeMonth(household.id, closing).catch(console.error);
  }

  return (
    <section className={ui.card} aria-labelledby="cloture">
      <h2 id="cloture" className={ui.label}>
        Clôturer {formatMonth(month)}
      </h2>
      <p className={ui.sub} style={{ margin: 0 }}>
        Le bilan, les virements, la mensualité et le solde du compte joint seront figés. Vous
        pourrez rouvrir le mois pour corriger.
      </p>
      <div className={ui.row}>
        <span>Solde du compte joint au {end}</span>
        <span className={ui.amount}>
          {jointBalance === null ? 'indisponible' : formatEuro(jointBalance)}
        </span>
      </div>
      {toClassify > 0 && (
        <p className={ui.error} style={{ margin: 0 }}>
          {toClassify > 1
            ? `${String(toClassify)} opérations sont encore à classer : elles resteront hors bilan.`
            : '1 opération est encore à classer : elle restera hors bilan.'}
        </p>
      )}
      <form className={ui.stack} onSubmit={handleSubmit} noValidate aria-label="Clôture du mois">
        {cards.map(({ member, card }) => (
          <div key={member.id} className={ui.stack} style={{ gap: 4 }}>
            <div className={ui.row}>
              <span>Tickets restaurant de {member.name}</span>
              {card && <span className={ui.amount}>{formatEuro(mealVouchersUsed(card))}</span>}
            </div>
            {card ? (
              <p className={mealVouchersUsed(card) < 0 ? ui.error : ui.sub} style={{ margin: 0 }}>
                {mealVouchersUsed(card) < 0
                  ? 'Le solde de fin de mois dépasse les TR disponibles : vérifiez les revenus. '
                  : ''}
                Solde au début du mois {formatEuro(card.startBalance)} + reçus{' '}
                {formatEuro(card.received)} − solde au {end} {formatEuro(card.endBalance)}
              </p>
            ) : (
              <p className={ui.error} style={{ margin: 0 }}>
                Le solde de sa carte au {end} n’est pas encore saisi avec ses revenus.
              </p>
            )}
            {(!card || mealVouchersUsed(card) < 0) && (
              <button
                type="button"
                className={ui.secondary}
                onClick={() => {
                  // Les revenus de ce mois servent au budget du mois suivant.
                  setMonth(addMonths(month, 1));
                  navigate('/revenus');
                }}
              >
                Saisir les revenus de {formatMonth(month)}
              </button>
            )}
          </div>
        ))}
        {cards.length > 0 && (
          <>
            <label className={ui.field}>
              Courses payées en tickets restaurant
              <select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                }}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className={ui.row}>
              <span>Tickets restaurant dépensés</span>
              <span className={ui.amount}>{formatEuro(used)}</span>
            </div>
          </>
        )}
        <button type="submit" className={ui.primary} disabled={blocked}>
          Clôturer le mois
        </button>
      </form>
    </section>
  );
}

function ClosedCard({ month }: { month: MonthKey }) {
  const repository = useRepository();
  const { household, members } = useHousehold();
  const { closing } = useClosing(month);
  const [confirming, setConfirming] = useState(false);
  if (!closing) return null;
  const who = members.find((m) => m.id === closing.closedBy)?.name;
  const cards = Object.entries(closing.mealVoucherCards);

  return (
    <section className={ui.card} aria-labelledby="cloture">
      <h2 id="cloture" className={ui.label}>
        Mois clôturé
      </h2>
      <p className={ui.sub} style={{ margin: 0 }}>
        Clôturé le {longDate.format(new Date(closing.closedAt))}
        {who ? ` par ${who}` : ''} : les chiffres de ce bilan sont figés.
      </p>
      <div className={ui.row}>
        <span>Solde du compte joint au {monthEndText(month)}</span>
        <span className={ui.amount}>
          {closing.jointBalance === null ? 'non connu' : formatEuro(closing.jointBalance)}
        </span>
      </div>
      {cards.map(([uid, card]) => (
        <p key={uid} className={ui.sub} style={{ margin: 0 }}>
          Tickets restaurant de {members.find((m) => m.id === uid)?.name ?? 'membre parti'} :{' '}
          {formatEuro(mealVouchersUsed(card))} dépensés, {formatEuro(card.endBalance)} reportés
        </p>
      ))}
      {confirming ? (
        <div className={ui.inline}>
          <button
            type="button"
            className={ui.primary}
            onClick={() => {
              repository.reopenMonth(household.id, month).catch(console.error);
              setConfirming(false);
            }}
          >
            Confirmer la réouverture
          </button>
          <button
            type="button"
            className={ui.secondary}
            onClick={() => {
              setConfirming(false);
            }}
          >
            Annuler
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={ui.secondary}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Rouvrir le mois
        </button>
      )}
    </section>
  );
}
