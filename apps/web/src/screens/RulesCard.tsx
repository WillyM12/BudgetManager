import { classificationsOfRule, ruleCounts, type Direction } from '@budget/core';
import { useMemo } from 'react';
import { useTargetLabel, useClassified } from '../app/classification';
import { useHousehold } from '../app/HouseholdContext';
import { useRepository } from '../app/RepositoryContext';
import ui from '../app/ui.module.css';

/** Règles anciennes limitées à un sens ; les nouvelles s'appliquent aux deux. */
const DIRECTION: Record<Direction, string> = {
  debit: 'débits seulement · ',
  credit: 'crédits seulement · ',
  any: '',
};

/** Règles de classement du foyer, avec le nombre d'opérations classées (spec §5.5). */
export function RulesCard() {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const { rules } = useClassified();
  const label = useTargetLabel();
  const counts = useMemo(() => ruleCounts(data.transactions, rules), [data.transactions, rules]);
  const list = data.rules.toSorted((a, b) => a.pattern.localeCompare(b.pattern, 'fr'));

  return (
    <section className={ui.card} aria-labelledby="regles">
      <h2 id="regles" className={ui.label}>
        Règles de classement
      </h2>
      {list.length === 0 ? (
        <p className={ui.sub}>
          Aucune règle pour l’instant : elles se créent en classant une opération.
        </p>
      ) : (
        <ul className={ui.stack} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {list.map((rule) => {
            const count = counts.get(rule.id) ?? 0;
            return (
              <li key={rule.id} className={ui.row}>
                <span>
                  « {rule.pattern} » → {label(rule.target)}
                  <br />
                  <span className={ui.sub}>
                    {DIRECTION[rule.direction]}
                    {count} opération{count > 1 ? 's' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  className={ui.dismiss}
                  aria-label={`Supprimer la règle « ${rule.pattern} »`}
                  onClick={() => {
                    // Les opérations déjà classées par la règle gardent leur classement.
                    const keep = classificationsOfRule(data.transactions, rules, rule.id);
                    repository.deleteRule(household.id, rule.id, keep).catch(console.error);
                  }}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className={ui.sub}>
        Le motif bancaire d’une charge sert aussi de règle : il se modifie dans la charge.
      </p>
    </section>
  );
}
