import {
  addMonths,
  classify,
  formatMonth,
  transferMonth,
  effectiveRules,
  formatEuro,
  matches,
  normalize,
  suggestPattern,
  suggestTarget,
  isValidSplit,
  jointChargesAt,
  parseAmount,
  toInputValue,
  type ClassTarget,
  type ManualTarget,
  type MonthKey,
  type Split,
  type Transfer,
  type Rule,
} from '@budget/core';
import { useMemo, useState, type SyntheticEvent } from 'react';
import { Choice } from '../app/Choice';
import { useClassified, useTargetLabel } from '../app/classification';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useRepository } from '../app/RepositoryContext';
import { Link, useRouter } from '../app/router';
import { TextField } from '../app/TextField';
import ui from '../app/ui.module.css';
import { SplitEditor, type PartDraft } from './SplitEditor';

type Kind = ManualTarget['kind'];

const LABELS: Record<Kind, string> = {
  category: 'Catégorie',
  charge: 'Charge',
  split: 'Répartir',
  transfer: 'Virement',
  loan: 'Prêt',
  ignore: 'Ignorer',
};

/** Un débit se répartit, un crédit peut être le virement d'un membre (4 choix tiennent sur un téléphone). */
function kindsFor(amount: number, current: Kind): { value: Kind; label: string }[] {
  const special: Kind = amount > 0 ? 'transfer' : 'split';
  const kinds: Kind[] = ['category', 'charge', special, 'ignore'];
  if (
    current !== special &&
    (current === 'split' || current === 'transfer' || current === 'loan')
  ) {
    kinds.splice(3, 0, current);
  }
  return kinds.map((value) => ({ value, label: LABELS[value] }));
}

const HINTS: Partial<Record<Kind, string>> = {
  split: 'Pour un ticket qui mêle plusieurs catégories : chaque part compte dans la sienne.',
  transfer: 'Le virement d’un membre finance le budget : il reste hors bilan.',
  loan: 'Prélèvement du prêt immobilier : il a sa ligne dans le bilan et fixe la mensualité du mois suivant.',
  ignore: 'Pour un mouvement interne : il ne compte ni en dépense ni en entrée.',
};

/** Parts de départ : la répartition existante, ou la destination actuelle pour tout le montant. */
function initialParts(initial: ManualTarget | undefined, total: number): PartDraft[] {
  if (initial?.kind === 'split') {
    return initial.parts.map((p, key) => ({
      key,
      destination: p.target.kind === 'ignore' ? 'ignore' : `${p.target.kind}:${p.target.id}`,
      amount: toInputValue(p.amount),
    }));
  }
  const first =
    initial && (initial.kind === 'category' || initial.kind === 'charge')
      ? `${initial.kind}:${initial.id}`
      : '';
  return [
    { key: 0, destination: first, amount: toInputValue(total) },
    { key: 1, destination: '', amount: '' },
  ];
}

const day = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeZone: 'UTC' });

/** Classement d'une opération, avec création de règle (spec §5.4). */
export function ClassifyScreen({ transactionId }: { transactionId: string }) {
  const repository = useRepository();
  const { household, data, members } = useHousehold();
  const { params, navigate } = useRouter();
  const { items } = useClassified();
  const label = useTargetLabel();
  const item = items.find((i) => i.transaction.id === transactionId);
  // Retour à la liste avec ses filtres (voir filtersToSearch).
  const back = `/operations${params.size > 0 ? `?${params.toString()}` : ''}`;

  const categories = data.categories
    .filter((c) => !c.archived)
    .toSorted((a, b) => a.order - b.order);
  const initial: ManualTarget | undefined = item
    ? item.classification.status === 'unclassified'
      ? suggestTarget(item.transaction, data.transactions)
      : item.classification.target
    : undefined;
  // Charges du compte joint en cours ce mois-ci, plus celle déjà choisie.
  const current = new Set(
    initial?.kind === 'charge'
      ? [initial.id]
      : initial?.kind === 'split'
        ? initial.parts.flatMap((p) => (p.target.kind === 'charge' ? [p.target.id] : []))
        : [],
  );
  const charges = [
    ...jointChargesAt(
      data.charges,
      (item?.transaction.date ?? '2000-01-01').slice(0, 7) as MonthKey,
    ),
    ...data.charges.filter((c) => current.has(c.id)),
  ].filter((c, i, all) => all.findIndex((o) => o.id === c.id) === i);
  const [kind, setKind] = useState<Kind>(initial?.kind ?? 'category');
  const [targetId, setTargetId] = useState(
    initial && (initial.kind === 'category' || initial.kind === 'charge') ? initial.id : '',
  );
  const date = item?.transaction.date ?? '2000-01-01';
  const [memberId, setMemberId] = useState(initial?.kind === 'transfer' ? initial.memberId : '');
  // Mois de budget d'un virement : la règle du 20, sauf choix contraire.
  const autoMonth = transferMonth(date, { kind: 'transfer', memberId: '' });
  const [budgetMonth, setBudgetMonth] = useState(
    initial?.kind === 'transfer' ? transferMonth(date, initial) : autoMonth,
  );
  const total = Math.abs(item?.transaction.amount ?? 0);
  const [parts, setParts] = useState(() => initialParts(initial, total));
  const [nextKey, setNextKey] = useState(parts.length);
  const [makeRule, setMakeRule] = useState(false);
  const [pattern, setPattern] = useState(() => suggestPattern(item?.transaction.label ?? ''));
  const [error, setError] = useState('');

  const draft: Rule = useMemo(
    () => ({
      id: 'brouillon',
      pattern,
      // Le signe du montant suffit : un remboursement va dans la même catégorie que l'achat.
      direction: 'any',
      target:
        kind === 'ignore' || kind === 'split' || kind === 'transfer' || kind === 'loan'
          ? { kind: 'ignore' as const }
          : { kind, id: targetId },
    }),
    [pattern, kind, targetId],
  );
  const matching = useMemo(
    () => (normalize(pattern) ? data.transactions.filter((t) => matches(draft, t)).length : 0),
    [data.transactions, draft, pattern],
  );

  if (!item) {
    return (
      <Layout title="Opération" back={back}>
        <section className={ui.card}>
          <p>Cette opération n’existe plus.</p>
          <Link to={back} className={ui.secondary}>
            Retour aux opérations
          </Link>
        </section>
      </Layout>
    );
  }

  const { transaction, classification } = item;
  const target = draft.target;

  function submitSplit() {
    if (parts.some((p) => p.destination === '')) {
      setError('Choisissez une destination pour chaque part.');
      return;
    }
    const split: Split = {
      kind: 'split',
      parts: parts.map((p) => {
        const [partKind, id = ''] = p.destination.split(':');
        const target: ClassTarget =
          partKind === 'ignore'
            ? { kind: 'ignore' }
            : { kind: partKind === 'charge' ? 'charge' : 'category', id };
        return { target, amount: parseAmount(p.amount) ?? 0 };
      }),
    };
    if (!isValidSplit(split, transaction.amount)) {
      setError(`Les parts, toutes positives, doivent faire ${formatEuro(total)} au total.`);
      return;
    }
    repository.classifyTransaction(household.id, transaction.id, split).catch(console.error);
    navigate(back);
  }

  function submitTransfer() {
    if (!memberId) {
      setError('Choisissez qui a fait ce virement.');
      return;
    }
    const transfer: Transfer =
      budgetMonth === autoMonth
        ? { kind: 'transfer', memberId }
        : { kind: 'transfer', memberId, month: budgetMonth };
    // Déjà reconnu ainsi par le mot du membre : pas besoin de classement manuel.
    const byRule =
      classification.status === 'rule' &&
      classification.target.kind === 'transfer' &&
      classification.target.memberId === memberId &&
      transfer.month === undefined;
    if (!byRule || transaction.manual) {
      repository
        .classifyTransaction(household.id, transaction.id, byRule ? null : transfer)
        .catch(console.error);
    }
    navigate(back);
  }

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (kind === 'split') {
      submitSplit();
      return;
    }
    if (kind === 'transfer') {
      submitTransfer();
      return;
    }
    if (kind === 'loan') {
      // Reconnu par les libellés du prêt (Réglages) : rien à enregistrer.
      if (classification.status !== 'rule' || transaction.manual) {
        repository
          .classifyTransaction(household.id, transaction.id, { kind: 'loan' })
          .catch(console.error);
      }
      navigate(back);
      return;
    }
    if (target.kind !== 'ignore' && !target.id) {
      setError(kind === 'charge' ? 'Choisissez une charge.' : 'Choisissez une catégorie.');
      return;
    }
    if (makeRule && !normalize(pattern)) {
      setError('Indiquez le texte que le libellé doit contenir.');
      return;
    }
    const hid = household.id;
    let manual: ClassTarget | null = kind === 'ignore' ? { kind: 'ignore' } : target;
    if (makeRule) {
      const rule: Rule = { ...draft, id: repository.newId(), pattern: pattern.trim() };
      repository.saveRule(hid, rule).catch(console.error);
      // La règle suffit si c'est elle qui classe cette opération ; sinon, classement manuel.
      const result = classify(
        {
          id: transaction.id,
          date: transaction.date,
          label: transaction.label,
          amount: transaction.amount,
          currency: transaction.currency,
        },
        effectiveRules([...data.rules, rule], data.charges),
      );
      if (result.status === 'rule' && result.ruleId === rule.id) manual = null;
    }
    if (manual !== null || transaction.manual) {
      repository.classifyTransaction(hid, transaction.id, manual).catch(console.error);
    }
    navigate(back);
  }

  function unclassify() {
    repository.classifyTransaction(household.id, transaction.id, null).catch(console.error);
    navigate(back);
  }

  const ruleName =
    classification.status === 'rule'
      ? (data.rules.find((r) => r.id === classification.ruleId)?.pattern ??
        data.charges.find((c) => `charge:${c.id}` === classification.ruleId)?.bankPattern)
      : undefined;

  return (
    <Layout title="Classer l’opération" back={back}>
      <section className={ui.card} aria-labelledby="operation">
        <h2 id="operation" className={ui.label}>
          {day.format(new Date(`${transaction.date}T00:00:00Z`))}
        </h2>
        <p style={{ margin: 0, overflowWrap: 'anywhere' }}>
          {transaction.label || 'Opération sans libellé'}
        </p>
        <p className={ui.big} style={{ margin: 0 }}>
          {transaction.amount > 0 ? '+' : ''}
          {formatEuro(transaction.amount)}
        </p>
        <p className={ui.sub}>
          {classification.status === 'unclassified'
            ? 'À classer.'
            : classification.status === 'manual'
              ? `Classée à la main : ${label(classification.target, transaction.date)}.`
              : classification.target.kind === 'transfer' || classification.target.kind === 'loan'
                ? `Reconnue à son libellé : ${label(classification.target, transaction.date)}.`
                : `Classée par la règle « ${ruleName ?? ''} » : ${label(classification.target, transaction.date)}.`}
        </p>
      </section>

      <form className={ui.card} onSubmit={handleSubmit} aria-labelledby="classement" noValidate>
        <h2 id="classement" className={ui.label}>
          Classement
        </h2>
        <Choice
          legend="Destination"
          options={kindsFor(transaction.amount, kind)}
          value={kind}
          onChange={(value) => {
            setKind(value);
            setTargetId('');
            setError('');
          }}
          {...(HINTS[kind] ? { hint: HINTS[kind] } : {})}
        />
        {kind === 'split' && (
          <SplitEditor
            charges={charges}
            total={total}
            parts={parts}
            onChange={(next) => {
              setParts(next);
              setError('');
            }}
            newKey={() => {
              setNextKey((k) => k + 1);
              return nextKey;
            }}
          />
        )}
        {kind === 'transfer' && (
          <>
            <Choice
              legend="Virement de"
              options={members.map((m) => ({ value: m.id, label: m.name }))}
              value={memberId}
              onChange={(value) => {
                setMemberId(value);
                setError('');
              }}
            />
            <Choice
              legend="Pour le budget de"
              options={[-1, 0, 1].map((delta) => {
                const month = addMonths(date.slice(0, 7), delta);
                return { value: month, label: formatMonth(month) };
              })}
              value={budgetMonth}
              onChange={setBudgetMonth}
              hint="Un virement fait à partir du 20 compte pour le budget du mois suivant."
            />
          </>
        )}
        {(kind === 'category' || kind === 'charge') && (
          <div className={ui.fieldset}>
            <span
              id="cible"
              className={ui.label}
              style={{ textTransform: 'none', letterSpacing: 0, fontSize: 13 }}
            >
              {kind === 'category' ? 'Catégorie' : 'Charge'}
            </span>
            <div className={ui.chips} role="radiogroup" aria-labelledby="cible">
              {(kind === 'category'
                ? categories.map((c) => ({ id: c.id, label: c.name }))
                : charges.map((c) => ({ id: c.id, label: c.label }))
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={option.id === targetId}
                  className={ui.chip}
                  onClick={() => {
                    setTargetId(option.id);
                    setError('');
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {kind !== 'split' && kind !== 'transfer' && kind !== 'loan' && (
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={makeRule}
              onChange={(e) => {
                setMakeRule(e.target.checked);
              }}
            />
            Créer une règle pour les opérations semblables
          </label>
        )}
        {makeRule && kind !== 'split' && kind !== 'transfer' && kind !== 'loan' && (
          <>
            <TextField
              label="Le libellé contient"
              value={pattern}
              onChange={setPattern}
              autoCapitalize="characters"
            />
            <p className={ui.sub}>
              {matching} opération{matching > 1 ? 's' : ''} correspond{matching > 1 ? 'ent' : ''} à
              cette règle, passées comme futures.
            </p>
          </>
        )}

        {error && (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        )}
        <button type="submit" className={ui.primary}>
          Classer
        </button>
        {classification.status === 'manual' && (
          <button type="button" className={ui.secondary} onClick={unclassify}>
            Retirer le classement manuel
          </button>
        )}
      </form>
    </Layout>
  );
}
