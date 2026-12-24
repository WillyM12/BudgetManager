import { formatEuro, MAX_SPLIT_PARTS, parseAmount, roundCents, type Charge } from '@budget/core';
import { useState } from 'react';
import { useHousehold } from '../app/HouseholdContext';
import { useRepository } from '../app/RepositoryContext';
import ui from '../app/ui.module.css';
import styles from './Operations.module.css';

/** Part en cours de saisie : destination « category:id », « charge:id » ou « ignore », montant saisi. */
export interface PartDraft {
  readonly key: number;
  readonly destination: string;
  readonly amount: string;
}

/** Répartition d'une opération entre plusieurs catégories ou charges. */
export function SplitEditor({
  total,
  parts,
  onChange,
  newKey,
  charges,
}: {
  /** Montant de l'opération, positif. */
  total: number;
  parts: readonly PartDraft[];
  onChange: (parts: PartDraft[]) => void;
  newKey: () => number;
  /** Charges proposées (celles du compte joint ce mois-ci). */
  charges: readonly Charge[];
}) {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const categories = data.categories
    .filter((c) => !c.archived)
    .toSorted((a, b) => a.order - b.order);

  const assigned = parts.reduce((sum, p) => sum + (parseAmount(p.amount) ?? 0), 0);
  const rest = roundCents(total - assigned);

  const update = (key: number, change: Partial<PartDraft>) => {
    onChange(parts.map((p) => (p.key === key ? { ...p, ...change } : p)));
  };

  function createCategory() {
    const name = newCategory?.trim();
    if (!name) return;
    const id = repository.newId();
    const order = Math.max(-1, ...data.categories.map((c) => c.order)) + 1;
    repository
      .saveCategory(household.id, { id, name, order, archived: false })
      .catch(console.error);
    // La nouvelle catégorie va à la première part sans destination.
    const empty = parts.find((p) => p.destination === '');
    if (empty) update(empty.key, { destination: `category:${id}` });
    setNewCategory(null);
  }

  return (
    <div className={ui.stack}>
      {parts.map((part, index) => (
        <div key={part.key} className={styles.part}>
          <label className={ui.field}>
            Part {index + 1}
            <select
              value={part.destination}
              onChange={(e) => {
                update(part.key, { destination: e.target.value });
              }}
            >
              <option value="">Choisir…</option>
              <optgroup label="Catégories">
                {categories.map((c) => (
                  <option key={c.id} value={`category:${c.id}`}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
              {charges.length > 0 && (
                <optgroup label="Charges">
                  {charges.map((c) => (
                    <option key={c.id} value={`charge:${c.id}`}>
                      {c.label}
                    </option>
                  ))}
                </optgroup>
              )}
              <option value="ignore">Ignorer (ne compte pas)</option>
            </select>
          </label>
          <label className={ui.field}>
            Montant (€)
            <input
              inputMode="decimal"
              value={part.amount}
              onChange={(e) => {
                update(part.key, { amount: e.target.value });
              }}
            />
          </label>
          {parts.length > 2 && (
            <button
              type="button"
              className={ui.dismiss}
              aria-label={`Retirer la part ${String(index + 1)}`}
              onClick={() => {
                onChange(parts.filter((p) => p.key !== part.key));
              }}
            >
              ×
            </button>
          )}
        </div>
      ))}

      <p className={rest === 0 ? ui.sub : ui.warning} role="status">
        {rest === 0
          ? 'Tout le montant est réparti.'
          : rest > 0
            ? `Reste à répartir : ${formatEuro(rest)}`
            : `Réparti en trop : ${formatEuro(-rest)}`}
      </p>

      <div className={ui.inline}>
        {parts.length < MAX_SPLIT_PARTS && (
          <button
            type="button"
            className={ui.dashed}
            onClick={() => {
              onChange([
                ...parts,
                {
                  key: newKey(),
                  destination: '',
                  amount: rest > 0 ? String(rest).replace('.', ',') : '',
                },
              ]);
            }}
          >
            + Ajouter une part
          </button>
        )}
        <button
          type="button"
          className={ui.dashed}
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
              placeholder="ex. Autre"
            />
          </label>
          <button type="button" className={ui.secondary} onClick={createCategory}>
            Créer
          </button>
        </div>
      )}
      <p className={ui.sub}>
        Une catégorie sans budget prévu, comme « Autre », apparaît quand même dans le bilan.
      </p>
    </div>
  );
}
