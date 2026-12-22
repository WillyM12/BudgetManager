import {
  formatMonth,
  mapPair,
  type IncomeSource,
  type MonthAlert,
  type MonthKey,
} from '@budget/core';
import type { MonthBudget } from './budget';
import type { MemberView } from './members';

export interface AlertView {
  readonly title: string;
  readonly detail: string;
  /**
   * Clé des alertes que l'on peut masquer (début ou fin d'une charge), propre au
   * mois : masquer « Nouvelle charge » n'empêche pas « Dernier mois » plus tard.
   */
  readonly key?: string;
}

/** Retire les alertes masquées. */
export function visibleAlerts(
  alerts: readonly AlertView[],
  dismissed: readonly string[],
): AlertView[] {
  return alerts.filter((alert) => alert.key === undefined || !dismissed.includes(alert.key));
}

/** Alertes de l'accueil (spec §5.1) : saisies manquantes, charges, calcul. */
export function monthAlerts(
  budget: Extract<MonthBudget, { status: 'ready' }>,
  members: readonly MemberView[],
  month: MonthKey,
): AlertView[] {
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? 'Un membre';
  const alerts: AlertView[] = [];

  mapPair(budget.assembly.incomes, (source: IncomeSource, index) => {
    const who = name(budget.assembly.input.members[index].id);
    if (source.kind === 'missing') {
      alerts.push({
        title: `Salaire de ${who} à saisir`,
        detail: 'Aucun revenu saisi : le calcul compte zéro.',
      });
    } else if (source.kind === 'estimated') {
      alerts.push({
        title: `Salaire de ${who} estimé`,
        detail: `Repris du salaire de ${formatMonth(source.income.month)}, en attendant la fiche de paie.`,
      });
    }
  });

  for (const event of budget.assembly.events) {
    alerts.push(
      event.kind === 'starts'
        ? {
            title: `Nouvelle charge : ${event.charge.label}`,
            detail: `Commence en ${formatMonth(month)}.`,
            key: `starts:${event.charge.id}:${month}`,
          }
        : {
            title: `Dernier mois : ${event.charge.label}`,
            detail: 'La charge s’arrête après ce mois.',
            key: `ends:${event.charge.id}:${month}`,
          },
    );
  }

  for (const alert of budget.result.alerts) alerts.push(calculationAlert(alert, name));
  return alerts;
}

function calculationAlert(alert: MonthAlert, name: (id: string) => string): AlertView {
  switch (alert.kind) {
    case 'equilibreImpossible':
      return {
        title: 'Équilibre impossible par l’emprunt seul',
        detail: `La part d’emprunt de ${name(alert.memberId)} sort des limites de la mensualité : vérifiez les saisies.`,
      };
    case 'tauxIncoherents':
      return {
        title: 'Taux d’imposition incohérents',
        detail: 'Les deux taux individualisés sont du même côté du taux du foyer.',
      };
    case 'revenusNuls':
      return {
        title: 'Aucun revenu ce mois-ci',
        detail: 'Le partage est fixé à 50/50 en attendant les saisies.',
      };
  }
}
