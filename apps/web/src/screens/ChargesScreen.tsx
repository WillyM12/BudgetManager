import {
  chargeAmountAt,
  chargeSpan,
  chargeVersionAt,
  formatEuro,
  formatMonth,
  type Charge,
  type MonthKey,
} from '@budget/core';
import { useState } from 'react';
import { Choice } from '../app/Choice';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import type { MemberView } from '../app/members';
import { useMonth } from '../app/MonthContext';
import { RepartitionCard } from '../app/RepartitionCard';
import { Link, useRouter } from '../app/router';
import ui from '../app/ui.module.css';

/** « common » ou l'uid d'un membre. */
type Segment = string;

function belongsTo(charge: Charge, segment: Segment): boolean {
  return charge.owner === 'common' ? segment === 'common' : charge.owner.memberId === segment;
}

export function chargeNote(
  charge: Charge,
  month: MonthKey,
  members: readonly MemberView[],
): string {
  const notes: string[] = [];
  const version = chargeVersionAt(charge, month);
  if (charge.periodicity === 'yearly' && version)
    notes.push(`${formatEuro(version.amount)}/an lissés`);
  if (charge.periodicity === 'once') notes.push('Ponctuelle');
  if (charge.owner === 'common' && charge.payer !== 'joint') {
    const payerId = charge.payer.memberId;
    const payer = members.find((m) => m.id === payerId);
    notes.push(`Payée directement par ${payer?.name ?? 'un membre'}`);
  }
  const last = chargeSpan(charge)?.last;
  if (charge.periodicity !== 'once' && last) notes.push(`Jusqu’à ${formatMonth(last)}`);
  return notes.join(' · ');
}

export function ChargesScreen() {
  const { data, members } = useHousehold();
  const { month } = useMonth();
  const { navigate } = useRouter();
  const [segment, setSegment] = useState<Segment>('common');

  const mine = data.charges.filter((c) => belongsTo(c, segment));
  const active = mine
    .map((charge) => ({ charge, amount: chargeAmountAt(charge, month) }))
    .filter((c) => c.amount !== 0);
  const inactive = mine.filter((c) => chargeAmountAt(c, month) === 0);
  const total = active.reduce((sum, c) => sum + c.amount, 0);

  const categories = [...data.categories].sort((a, b) => a.order - b.order);
  const groups = [
    ...categories.map((cat) => ({ id: cat.id, name: cat.name })),
    { id: '', name: 'Sans catégorie' },
  ]
    .map((cat) => ({
      ...cat,
      items: active
        .filter((c) =>
          cat.id === ''
            ? !categories.some((k) => k.id === c.charge.categoryId)
            : c.charge.categoryId === cat.id,
        )
        .sort((a, b) => a.charge.label.localeCompare(b.charge.label, 'fr')),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <Layout title="Charges" kicker="Budget mensuel" withMonth>
      <Choice
        legend="Charges de"
        options={[
          { value: 'common', label: 'Commun' },
          ...members.map((m) => ({ value: m.id, label: m.name })),
        ]}
        value={segment}
        onChange={setSegment}
      />

      {segment === 'common' && <RepartitionCard month={month} />}

      <div
        className={`${ui.card} ${ui.row}`}
        style={{ flexDirection: 'row', alignItems: 'center' }}
      >
        <span className={ui.sub}>Total du mois</span>
        <span className={ui.amount} style={{ fontSize: 22, fontWeight: 700 }}>
          {formatEuro(total)}
        </span>
      </div>

      {groups.map((group) => (
        <section
          key={group.id || 'sans'}
          className={ui.card}
          style={{ gap: 4 }}
          aria-label={group.name}
        >
          <div className={ui.row}>
            <h2 className={ui.label}>{group.name}</h2>
            <span className={`${ui.sub} ${ui.amount}`}>
              {formatEuro(group.items.reduce((s, c) => s + c.amount, 0))}
            </span>
          </div>
          {group.items.map(({ charge, amount }) => (
            <button
              key={charge.id}
              type="button"
              className={ui.listItem}
              onClick={() => {
                navigate(`/charges/${charge.id}`);
              }}
            >
              <span className={ui.row} style={{ width: '100%' }}>
                <span>{charge.label}</span>
                <span className={ui.amount} style={{ fontWeight: 600 }}>
                  {formatEuro(amount)}
                </span>
              </span>
              {chargeNote(charge, month, members) && (
                <span className={ui.sub}>{chargeNote(charge, month, members)}</span>
              )}
            </button>
          ))}
        </section>
      ))}

      {active.length === 0 && (
        <p className={ui.sub} style={{ textAlign: 'center' }}>
          Aucune charge active ce mois-ci.
        </p>
      )}

      <Link to="/charges/nouvelle" className={ui.dashed}>
        + Ajouter une charge
      </Link>

      {inactive.length > 0 && (
        <details className={ui.card}>
          <summary style={{ cursor: 'pointer', fontWeight: 600, minHeight: 32 }}>
            Hors de ce mois ({inactive.length})
          </summary>
          {inactive.map((charge) => {
            const span = chargeSpan(charge);
            return (
              <button
                key={charge.id}
                type="button"
                className={ui.listItem}
                onClick={() => {
                  navigate(`/charges/${charge.id}`);
                }}
              >
                <span>{charge.label}</span>
                <span className={ui.sub}>
                  {span
                    ? span.last
                      ? `De ${formatMonth(span.first)} à ${formatMonth(span.last)}`
                      : `À partir de ${formatMonth(span.first)}`
                    : 'Sans montant'}
                </span>
              </button>
            );
          })}
        </details>
      )}
    </Layout>
  );
}
