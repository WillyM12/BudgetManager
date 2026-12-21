import {
  changeChargeAmount,
  chargeSpan,
  endCharge,
  formatEuro,
  formatMonth,
  isMonthKey,
  parseAmount,
  toInputValue,
  type Charge,
  type ChargeVersion,
  type MonthKey,
  type Periodicity,
  withBankPattern,
} from '@budget/core';
import { useState, type SyntheticEvent } from 'react';
import { Choice } from '../app/Choice';
import { TextField } from '../app/TextField';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { useRouter } from '../app/router';
import ui from '../app/ui.module.css';

const PERIODICITY_HINTS: Record<Periodicity, string> = {
  monthly: 'Comptée chaque mois entre les deux dates.',
  yearly: 'Montant annuel, lissé sur 12 mois dans le budget.',
  once: 'Comptée uniquement le mois choisi.',
};

export function ChargeFormScreen({ chargeId }: { chargeId: string | null }) {
  const { data } = useHousehold();
  const charge = chargeId ? data.charges.find((c) => c.id === chargeId) : undefined;

  if (chargeId && !charge) {
    return (
      <Layout title="Charge introuvable" back="/charges">
        <p className={ui.card}>Cette charge n’existe plus.</p>
      </Layout>
    );
  }
  return <ChargeForm key={chargeId ?? 'nouvelle'} charge={charge} />;
}

function ChargeForm({ charge }: { charge: Charge | undefined }) {
  const repository = useRepository();
  const { household, data, members } = useHousehold();
  const { month } = useMonth();
  const { navigate } = useRouter();
  const editing = charge !== undefined;
  const span = charge ? chargeSpan(charge) : undefined;
  const current = charge?.versions.at(-1);

  const [label, setLabel] = useState(charge?.label ?? '');
  const [periodicity, setPeriodicity] = useState<Periodicity>(charge?.periodicity ?? 'monthly');
  const [owner, setOwner] = useState(
    !charge || charge.owner === 'common' ? 'common' : charge.owner.memberId,
  );
  const [payer, setPayer] = useState(
    !charge || charge.payer === 'joint' ? 'joint' : charge.payer.memberId,
  );
  const categories = data.categories.filter((c) => !c.archived).sort((a, b) => a.order - b.order);
  const [categoryId, setCategoryId] = useState(charge?.categoryId ?? categories[0]?.id ?? '');
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [bankPattern, setBankPattern] = useState(charge?.bankPattern ?? '');
  // Création : montant et période. Modification : nouveau montant à partir d'un mois.
  const [amount, setAmount] = useState(
    charge?.periodicity === 'once' && current ? toInputValue(current.amount) : '',
  );
  const [from, setFrom] = useState<string>(
    charge?.periodicity === 'once' && current ? current.from : month,
  );
  const [last, setLast] = useState<string>(
    span?.last && charge?.periodicity !== 'once' ? span.last : '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const memberOptions = members.map((m) => ({ value: m.id, label: m.name }));

  function createCategory() {
    const name = newCategory?.trim();
    if (!name) return;
    const id = repository.newId();
    const order = Math.max(-1, ...data.categories.map((c) => c.order)) + 1;
    repository
      .saveCategory(household.id, { id, name, order, archived: false })
      .catch(console.error);
    setCategoryId(id);
    setNewCategory(null);
  }

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const parsedAmount = amount.trim() === '' ? null : parseAmount(amount);
    const amountRequired = !editing || periodicity === 'once';

    if (!label.trim()) next.label = 'Indiquez un libellé.';
    if (amountRequired && (parsedAmount === null || parsedAmount <= 0)) {
      next.amount = 'Montant positif attendu.';
    } else if (amount.trim() !== '' && (parsedAmount === null || parsedAmount <= 0)) {
      next.amount = 'Montant positif attendu.';
    }
    if (!isMonthKey(from)) next.from = 'Mois attendu.';
    if (last !== '' && (!isMonthKey(last) || (isMonthKey(from) && !editing && last < from))) {
      next.last = 'Le dernier mois doit suivre le premier.';
    }
    if (editing && last !== '' && span && last < span.first) {
      next.last = 'Le dernier mois doit suivre le premier.';
    }
    if (editing && parsedAmount !== null && last !== '' && periodicity !== 'once' && last < from) {
      next.last = 'Le nouveau montant commencerait après le dernier mois.';
    }
    if (!categoryId) next.category = 'Choisissez une catégorie.';
    setErrors(next);
    if (Object.keys(next).length > 0 || !isMonthKey(from)) return;

    const base = {
      label: label.trim(),
      categoryId,
      owner: owner === 'common' ? ('common' as const) : { memberId: owner },
      payer: owner !== 'common' || payer === 'joint' ? ('joint' as const) : { memberId: payer },
    };

    let result: Charge;
    if (!charge) {
      const version: ChargeVersion =
        last !== '' && periodicity !== 'once' && isMonthKey(last)
          ? { from, to: last, amount: parsedAmount ?? 0 }
          : { from, amount: parsedAmount ?? 0 };
      result = { id: repository.newId(), periodicity, versions: [version], ...base };
    } else if (charge.periodicity === 'once') {
      result = {
        id: charge.id,
        periodicity: 'once',
        versions: [{ from, amount: parsedAmount ?? 0 }],
        ...base,
      };
    } else {
      result = { ...charge, ...base };
      if (parsedAmount !== null) result = changeChargeAmount(result, from, parsedAmount);
      result = applyLastMonth(result, last === '' ? null : (last as MonthKey));
    }

    repository.saveCharge(household.id, withBankPattern(result, bankPattern)).catch(console.error);
    navigate('/charges');
  }

  function handleDelete() {
    if (!charge) return;
    if (
      !window.confirm(
        `Supprimer « ${charge.label} » de tous les mois ? Pour l’arrêter, indiquez plutôt son dernier mois.`,
      )
    )
      return;
    repository.deleteCharge(household.id, charge.id).catch(console.error);
    navigate('/charges');
  }

  return (
    <Layout title={editing ? charge.label : 'Nouvelle charge'} kicker="Charges" back="/charges">
      <form className={ui.stack} onSubmit={handleSubmit} noValidate aria-label="Charge">
        <div className={ui.card} style={{ gap: 16 }}>
          <TextField
            label="Libellé"
            value={label}
            onChange={setLabel}
            placeholder="ex. Assurance habitation"
            error={errors.label}
          />

          {editing ? (
            <p className={ui.sub}>
              {
                {
                  monthly: 'Charge mensuelle',
                  yearly: 'Charge annuelle lissée sur 12 mois',
                  once: 'Charge ponctuelle',
                }[charge.periodicity]
              }
            </p>
          ) : (
            <Choice
              legend="Périodicité"
              options={[
                { value: 'monthly', label: 'Mensuelle' },
                { value: 'yearly', label: 'Annuelle' },
                { value: 'once', label: 'Ponctuelle' },
              ]}
              value={periodicity}
              onChange={setPeriodicity}
              hint={PERIODICITY_HINTS[periodicity]}
            />
          )}

          {editing && charge.periodicity !== 'once' && (
            <div className={ui.stack} style={{ gap: 4 }}>
              <span className={ui.label}>Montants</span>
              {charge.versions.map((v) => (
                <div key={v.from} className={ui.row}>
                  <span className={ui.sub}>
                    {v.to
                      ? `De ${formatMonth(v.from)} à ${formatMonth(v.to)}`
                      : `Depuis ${formatMonth(v.from)}`}
                  </span>
                  <span className={ui.amount}>
                    {formatEuro(v.amount)}
                    {charge.periodicity === 'yearly' ? '/an' : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className={ui.inline}>
            <TextField
              label={
                editing && charge.periodicity !== 'once'
                  ? 'Nouveau montant (€, facultatif)'
                  : periodicity === 'yearly'
                    ? 'Montant annuel (€)'
                    : 'Montant (€)'
              }
              value={amount}
              onChange={setAmount}
              inputMode="decimal"
              error={errors.amount}
            />
            <TextField
              label={periodicity === 'once' ? 'Mois' : editing ? 'À partir de' : 'Premier mois'}
              type="month"
              value={from}
              onChange={setFrom}
              error={errors.from}
            />
          </div>
          {editing && charge.periodicity !== 'once' && (
            <p className={ui.sub}>Les mois précédents gardent leur montant.</p>
          )}

          {periodicity !== 'once' && (
            <TextField
              label="Dernier mois (facultatif)"
              type="month"
              value={last}
              onChange={setLast}
              error={errors.last}
            />
          )}

          <Choice
            legend="Charge de"
            options={[{ value: 'common', label: 'Commun' }, ...memberOptions]}
            value={owner}
            onChange={setOwner}
          />
          {owner === 'common' && (
            <Choice
              legend="Payée depuis"
              options={[{ value: 'joint', label: 'Compte joint' }, ...memberOptions]}
              value={payer}
              onChange={setPayer}
              hint="Payée directement par l’un de vous (comme une mutuelle prélevée sur le salaire) : son virement est réduit d’autant."
            />
          )}

          <div className={ui.fieldset}>
            <span
              className={ui.label}
              style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13 }}
              id="categorie"
            >
              Catégorie
            </span>
            <div className={ui.chips} role="radiogroup" aria-labelledby="categorie">
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={c.id === categoryId}
                  className={ui.chip}
                  onClick={() => {
                    setCategoryId(c.id);
                  }}
                >
                  {c.name}
                </button>
              ))}
              <button
                type="button"
                className={ui.chip}
                style={{ borderStyle: 'dashed' }}
                onClick={() => {
                  setNewCategory(newCategory === null ? '' : null);
                }}
              >
                + Nouvelle catégorie
              </button>
            </div>
            {newCategory !== null && (
              <div className={ui.inline}>
                <label className={ui.field}>
                  Nom de la catégorie
                  <input
                    value={newCategory}
                    onChange={(e) => {
                      setNewCategory(e.target.value);
                    }}
                    placeholder="ex. Animaux"
                  />
                </label>
                <button type="button" className={ui.primary} onClick={createCategory}>
                  Créer
                </button>
              </div>
            )}
            {errors.category && <span className={ui.error}>{errors.category}</span>}
          </div>

          <label className={ui.field}>
            Reconnaître sur le relevé (facultatif)
            <input
              value={bankPattern}
              onChange={(e) => {
                setBankPattern(e.target.value);
              }}
              placeholder="ex. PRLV ASSURANCE"
            />
          </label>
        </div>

        <button type="submit" className={ui.primary}>
          Enregistrer la charge
        </button>
        {editing && (
          <button type="button" className={ui.danger} onClick={handleDelete}>
            Supprimer la charge
          </button>
        )}
      </form>
    </Layout>
  );
}

/** Fixe, déplace ou retire le dernier mois d'une charge récurrente. */
function applyLastMonth(charge: Charge, last: MonthKey | null): Charge {
  if (last !== null) return endCharge(charge, last);
  const versions = charge.versions.map((v, i) =>
    i === charge.versions.length - 1 ? { from: v.from, amount: v.amount } : v,
  );
  return { ...charge, versions };
}
