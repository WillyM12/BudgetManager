import {
  formatEuro,
  formatMonth,
  houseLedger,
  isMonthKey,
  parseAmount,
  paymentTotal,
  toInputValue,
  type HouseEntry,
  type HouseLedger,
  type HousePayment,
  type HousePaymentKind,
} from '@budget/core';
import { useMemo, useState, type SyntheticEvent } from 'react';
import { Choice } from '../app/Choice';
import { useLoanDebits } from '../app/budget';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import type { MemberView } from '../app/members';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { Link, useRouter } from '../app/router';
import { TextField } from '../app/TextField';
import ui from '../app/ui.module.css';
import { DebtChart, type DebtPoint } from '../app/DebtChart';
import { Hero, IconBadge, MemberSplit, type IconName } from '../app/Visuals';
import visuals from '../app/Visuals.module.css';

const KIND_LABELS: Record<HousePaymentKind, string> = {
  downPayment: 'Apport',
  loan: 'Mensualités',
  works: 'Travaux',
};

const KIND_STYLE: Record<HousePaymentKind, { name: IconName; color: string; background: string }> =
  {
    downPayment: {
      name: 'coins',
      color: 'var(--color-pink-ink)',
      background: 'var(--color-pink-tint)',
    },
    loan: {
      name: 'calendar',
      color: 'var(--color-accent)',
      background: 'var(--color-accent-tint)',
    },
    works: {
      name: 'hammer',
      color: 'var(--color-status-caution)',
      background: 'var(--color-status-caution-tint)',
    },
  };

const KIND_SINGULAR: Record<HousePaymentKind, string> = {
  downPayment: 'Apport',
  loan: 'Mensualité',
  works: 'Travaux',
};

/** En deçà d'un centime, il n'y a pas de dette. */
const CENT = 0.005;

/** Paiements maison et reconnaissance de dette du foyer, jusqu'au mois en cours. */
function useLedger(): HouseLedger | null {
  const { household, data } = useHousehold();
  const { currentMonth } = useMonth();
  const loanDebits = useLoanDebits();
  return useMemo(() => {
    const [a, b] = household.members;
    if (!a || !b) return null;
    return houseLedger({ memberIds: [a, b], ...data, loanDebits }, currentMonth);
  }, [household.members, data, currentMonth, loanDebits]);
}

/** « Dominique doit cette somme à Camille » selon le signe du solde. */
function debtSentence(balance: number, [a, b]: MemberView[]): string {
  if (!a || !b || Math.abs(balance) < CENT) return 'Personne ne doit rien à l’autre.';
  const [creditor, debtor] = balance > 0 ? [a, b] : [b, a];
  return `${debtor.name} doit cette somme à ${creditor.name}`;
}

export function HouseScreen() {
  const ledger = useLedger();
  const { members } = useHousehold();
  const { navigate } = useRouter();

  if (!ledger) {
    return (
      <Layout title="Maison" kicker="Reconnaissance de dette">
        <p className={ui.card}>La maison se suit à deux : invitez d’abord votre conjoint.</p>
      </Layout>
    );
  }

  const pair: [string, string] = [members[0]?.id ?? '', members[1]?.id ?? ''];
  const paid = pair.map((id) => ledger.entries.reduce((sum, e) => sum + (e.amounts[id] ?? 0), 0));
  // Solde cumulé mois après mois, compté du côté de celui à qui l'on doit aujourd'hui.
  const sign = ledger.balance < 0 ? -1 : 1;
  const points: DebtPoint[] = [];
  let running = 0;
  for (const entry of [...ledger.entries].reverse()) {
    running += (entry.amounts[pair[0]] ?? 0) - paymentTotal(entry, pair) / 2;
    const point = { month: entry.month, balance: sign * running };
    if (points.at(-1)?.month === entry.month) points[points.length - 1] = point;
    else points.push(point);
  }

  const years = new Map<string, HouseEntry[]>();
  for (const entry of ledger.entries) {
    const year = entry.month.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), entry]);
  }

  return (
    <Layout title="Maison" kicker="Reconnaissance de dette">
      <Hero
        label="Solde"
        labelledBy="solde"
        value={formatEuro(Math.abs(ledger.balance) < CENT ? 0 : Math.abs(ledger.balance))}
      >
        {debtSentence(ledger.balance, members)}
      </Hero>

      {paid.some((v) => v > 0) && (
        <section className={ui.card} aria-labelledby="paye">
          <h2 id="paye" className={ui.label}>
            Qui a payé quoi
          </h2>
          <MemberSplit members={members} values={paid} half />
          <p className={ui.sub}>
            {members.map((m, i) => `${m.name} ${formatEuro(paid[i] ?? 0)}`).join(' · ')}. Le repère
            marque la moitié : la maison est à vous deux, à parts égales.
          </p>
          <ul className={ui.stack} style={{ listStyle: 'none', margin: 0, padding: 0, gap: 10 }}>
            {(['downPayment', 'loan', 'works'] as const).map((kind) => (
              <li key={kind} className={visuals.memberRow}>
                <IconBadge {...KIND_STYLE[kind]} />
                <span style={{ flex: 1 }}>{KIND_LABELS[kind]}</span>
                <span className={ui.amount}>{shareNote(ledger.balanceByKind[kind], members)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {points.length > 1 && (
        <section className={ui.card} aria-labelledby="evolution">
          <h2 id="evolution" className={ui.label}>
            Évolution de la dette
          </h2>
          <DebtChart points={points} />
        </section>
      )}

      {ledger.uncomputed.length > 0 && (
        <p className={ui.card} role="note">
          Mensualité non calculée, faute de paramètres :{' '}
          {ledger.uncomputed.map((m) => formatMonth(m)).join(', ')}. Saisissez-la à la main si
          besoin.
        </p>
      )}

      <Link to="/maison/nouveau" className={ui.dashed}>
        + Ajouter un paiement
      </Link>

      {[...years].map(([year, entries]) => (
        <section key={year} className={ui.card} style={{ gap: 4 }} aria-label={year}>
          <h2 className={ui.label}>{year}</h2>
          {entries.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className={ui.listItem}
              onClick={() => {
                navigate(
                  entry.source === 'auto'
                    ? `/maison/mensualite-${entry.month}`
                    : `/maison/${entry.id}`,
                );
              }}
            >
              <span className={visuals.memberRow} style={{ width: '100%' }}>
                <IconBadge {...KIND_STYLE[entry.kind]} />
                <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                  <span className={ui.row}>
                    <span>
                      {entry.label} · {formatMonth(entry.month)}
                    </span>
                    <span className={ui.amount} style={{ fontWeight: 600 }}>
                      {formatEuro(paymentTotal(entry, pair))}
                    </span>
                  </span>
                  <span className={ui.sub}>
                    {members
                      .map((m) => `${m.name} ${formatEuro(entry.amounts[m.id] ?? 0)}`)
                      .join(' · ')}
                    {entry.source === 'auto' ? ' · calculée' : ''}
                  </span>
                </span>
              </span>
            </button>
          ))}
        </section>
      ))}

      <p className={ui.sub}>
        En France, une reconnaissance de dette sur le logement familial peut être contestée : elle
        peut relever de la contribution aux charges du mariage. L’application tient les comptes,
        elle n’en tranche pas la validité.
      </p>
    </Layout>
  );
}

/** « +120,00 € pour Camille » : en faveur de qui joue ce type de paiement. */
function shareNote(balance: number, [a, b]: MemberView[]): string {
  if (!a || !b || Math.abs(balance) < CENT) return '—';
  return `${formatEuro(Math.abs(balance))} pour ${(balance > 0 ? a : b).name}`;
}

/**
 * Saisie d'un paiement maison. `paymentId` : un paiement saisi, ou
 * `mensualite-AAAA-MM` pour corriger la mensualité calculée d'un mois.
 */
export function HousePaymentScreen({ paymentId }: { paymentId: string | null }) {
  const ledger = useLedger();
  const correcting = paymentId?.startsWith('mensualite-') ? paymentId.slice(11) : null;
  const entry = ledger?.entries.find((e) =>
    correcting ? e.source === 'auto' && e.month === correcting : e.id === paymentId,
  );

  if (paymentId && !entry) {
    return (
      <Layout title="Paiement introuvable" back="/maison">
        <p className={ui.card}>Ce paiement n’existe plus.</p>
      </Layout>
    );
  }
  return <HousePaymentForm key={paymentId ?? 'nouveau'} entry={entry} />;
}

function HousePaymentForm({ entry }: { entry: HouseEntry | undefined }) {
  const repository = useRepository();
  const { household, members } = useHousehold();
  const { currentMonth } = useMonth();
  const { navigate } = useRouter();
  const editing = entry?.source === 'manual';

  const [kind, setKind] = useState<HousePaymentKind>(entry?.kind ?? 'works');
  const [label, setLabel] = useState(entry?.label ?? '');
  const [month, setMonth] = useState<string>(entry?.month ?? currentMonth);
  const [amounts, setAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      members.map((m) => [m.id, entry ? toInputValue(entry.amounts[m.id] ?? 0) : '']),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const parsed: Record<string, number> = {};
    for (const m of members) {
      const text = amounts[m.id]?.trim() ?? '';
      const value = text === '' ? 0 : parseAmount(text);
      if (value === null || value < 0) next[m.id] = 'Montant attendu.';
      else parsed[m.id] = value;
    }
    if (!label.trim()) next.label = 'Indiquez un libellé.';
    if (!isMonthKey(month)) next.month = 'Mois attendu.';
    if (Object.keys(next).length === 0 && Object.values(parsed).every((v) => v === 0)) {
      next[members[0]?.id ?? 'label'] = 'Indiquez au moins un montant.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || !isMonthKey(month)) return;

    const payment: HousePayment = {
      id: editing ? entry.id : repository.newId(),
      kind,
      month: month,
      label: label.trim(),
      amounts: parsed,
    };
    repository.saveHousePayment(household.id, payment).catch(console.error);
    navigate('/maison');
  }

  function handleDelete() {
    if (!editing) return;
    const revert = entry.kind === 'loan' ? ' La mensualité calculée reprendra sa place.' : '';
    if (!window.confirm(`Supprimer « ${entry.label} » ?${revert}`)) return;
    repository.deleteHousePayment(household.id, entry.id).catch(console.error);
    navigate('/maison');
  }

  const title = editing
    ? entry.label
    : entry
      ? `Corriger la mensualité de ${formatMonth(entry.month)}`
      : 'Nouveau paiement';

  return (
    <Layout title={title} kicker="Maison" back="/maison">
      <form className={ui.stack} onSubmit={handleSubmit} noValidate aria-label="Paiement maison">
        <div className={ui.card} style={{ gap: 16 }}>
          {entry?.source === 'auto' && (
            <p className={ui.sub} style={{ margin: 0 }}>
              Montants issus du calcul du mois. Corrigez-les si la mensualité a été différente
              (remboursement anticipé, échéance modifiée) : la saisie remplacera le calcul.
            </p>
          )}
          <Choice
            legend="Type"
            options={(['downPayment', 'loan', 'works'] as const).map((k) => ({
              value: k,
              label: KIND_SINGULAR[k],
            }))}
            value={kind}
            onChange={setKind}
            hint={
              kind === 'loan'
                ? 'Une mensualité saisie remplace celle calculée pour ce mois.'
                : 'Payé depuis le compte joint : indiquez la moitié pour chacun.'
            }
          />
          <div className={ui.inline}>
            <TextField
              label="Libellé"
              value={label}
              onChange={setLabel}
              placeholder="ex. Toiture"
              error={errors.label}
            />
            <TextField
              label="Mois"
              type="month"
              value={month}
              onChange={setMonth}
              error={errors.month}
            />
          </div>
          <div className={ui.inline}>
            {members.map((m) => (
              <TextField
                key={m.id}
                label={`Payé par ${m.name} (€)`}
                value={amounts[m.id] ?? ''}
                onChange={(value) => {
                  setAmounts({ ...amounts, [m.id]: value });
                }}
                inputMode="decimal"
                error={errors[m.id]}
              />
            ))}
          </div>
        </div>
        <button type="submit" className={ui.primary}>
          Enregistrer le paiement
        </button>
        {editing && (
          <button type="button" className={ui.danger} onClick={handleDelete}>
            Supprimer le paiement
          </button>
        )}
      </form>
    </Layout>
  );
}
