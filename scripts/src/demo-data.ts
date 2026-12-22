/**
 * Données fictives de démonstration, pour essayer l'appli en recette : un
 * conjoint fictif, six mois de paramètres, de charges et de salaires. Aucun
 * chiffre ne vient d'un vrai budget.
 */
import {
  categoryToDoc,
  chargeToDoc,
  COLLECTIONS,
  docIds,
  householdSettingsToDoc,
  incomeToDoc,
  memberSettingsToDoc,
  type Category,
  type Charge,
  type ChargeVersion,
  type DocData,
  type Income,
  type MonthKey,
  type Periodicity,
} from '@budget/core';

/** Conjoint fictif : un identifiant qui ne correspond à aucun compte. */
export const DEMO_PARTNER = { id: 'demo-conjoint', firstName: 'Dominique' } as const;

export interface DemoWrite {
  readonly collection: string;
  readonly id: string;
  readonly data: DocData;
}

export interface DemoPlan {
  /** Champs du foyer à mettre à jour (le conjoint fictif rejoint le foyer). */
  readonly household: DocData;
  readonly writes: readonly DemoWrite[];
}

const SALARY_MONTHS: readonly MonthKey[] = [
  '2026-06',
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
];

export function planDemo(memberId: string, existing: readonly Category[]): DemoPlan {
  const partnerId = DEMO_PARTNER.id;
  const writes: DemoWrite[] = [];

  // Catégories : celles du foyer sont réutilisées par nom, les autres créées.
  const byName = new Map(existing.map((c) => [c.name, c.id]));
  let order = Math.max(-1, ...existing.map((c) => c.order)) + 1;
  const category = (name: string): string => {
    const known = byName.get(name);
    if (known) return known;
    const created: Category = { id: `demo-${slug(name)}`, name, order: order++, archived: false };
    byName.set(name, created.id);
    writes.push({
      collection: COLLECTIONS.categories,
      id: created.id,
      data: categoryToDoc(created),
    });
    return created.id;
  };

  for (const settings of [
    { from: '2026-06', householdTaxRate: 0.05, loanPayment: 1200, commonSavings: 150 },
    { from: '2026-10', householdTaxRate: 0.05, loanPayment: 1200, commonSavings: 250 },
  ] as const) {
    writes.push({
      collection: COLLECTIONS.householdSettings,
      id: docIds.householdSettings(settings),
      data: householdSettingsToDoc(settings),
    });
  }
  for (const settings of [
    {
      from: '2026-06',
      memberId,
      individualTaxRate: 0.07,
      mealVoucherValue: 0,
      mealVoucherEmployerShare: 0,
    },
    {
      from: '2026-06',
      memberId: partnerId,
      individualTaxRate: 0.025,
      mealVoucherValue: 9,
      mealVoucherEmployerShare: 0.5,
    },
  ] as const) {
    writes.push({
      collection: COLLECTIONS.memberSettings,
      id: docIds.memberSettings(settings),
      data: memberSettingsToDoc(settings),
    });
  }

  const charge = (
    label: string,
    categoryName: string,
    versions: ChargeVersion[],
    extra: { periodicity?: Periodicity; owner?: string; payer?: string } = {},
  ): Charge => ({
    id: `demo-${slug(label)}`,
    label,
    categoryId: category(categoryName),
    periodicity: extra.periodicity ?? 'monthly',
    owner: extra.owner ? { memberId: extra.owner } : 'common',
    payer: extra.payer ? { memberId: extra.payer } : 'joint',
    versions,
  });
  const charges: Charge[] = [
    charge('Courses', 'Vie courante', [
      { from: '2026-06', to: '2026-09', amount: 900 },
      { from: '2026-10', amount: 950 },
    ]),
    charge('Électricité', 'Logement', [{ from: '2026-06', amount: 1800 }], {
      periodicity: 'yearly',
    }),
    charge('Assurance habitation', 'Logement', [{ from: '2026-06', amount: 35 }]),
    charge('Box internet', 'Logement', [{ from: '2026-06', amount: 30 }]),
    charge('Mutuelle famille', 'Banque & santé', [{ from: '2026-06', amount: 55 }], {
      payer: partnerId,
    }),
    charge('Crèche', 'Enfant', [{ from: '2026-09', amount: 400 }]),
    charge('Cantine', 'Enfant', [{ from: '2027-01', amount: 80 }]),
    charge('Crédit voiture', 'Crédits', [{ from: '2026-06', to: '2027-03', amount: 180 }]),
    charge('Cadeaux de Noël', 'Loisirs', [{ from: '2026-12', amount: 300 }], {
      periodicity: 'once',
    }),
    charge('Forfait téléphone', 'Vie courante', [{ from: '2026-06', amount: 20 }], {
      owner: memberId,
    }),
    charge('Salle de sport', 'Loisirs', [{ from: '2026-06', amount: 35 }], { owner: partnerId }),
  ];
  for (const c of charges) {
    writes.push({ collection: COLLECTIONS.charges, id: c.id, data: chargeToDoc(c) });
  }

  // Salaires jusqu'en novembre : le budget de janvier montre des salaires estimés.
  for (const [i, month] of SALARY_MONTHS.entries()) {
    const bonus = month === '2026-11' ? 500 : 0;
    const incomes: Income[] = [
      {
        memberId,
        month,
        salary: 2600 + bonus,
        taxableIncome: 2750 + bonus,
        mealVoucherCount: 0,
      },
      {
        memberId: partnerId,
        month,
        salary: 2100,
        taxableIncome: 2230,
        mealVoucherCount: 18 + (i % 3),
        mealVoucherCardBalance: 20 + 5 * i,
      },
    ];
    for (const income of incomes) {
      writes.push({
        collection: COLLECTIONS.incomes,
        id: docIds.income(income),
        data: incomeToDoc(income),
      });
    }
  }

  return {
    household: {
      members: [memberId, partnerId],
      [`profiles.${partnerId}`]: { firstName: DEMO_PARTNER.firstName },
    },
    writes,
  };
}

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
