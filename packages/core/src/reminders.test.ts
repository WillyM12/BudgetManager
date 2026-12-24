import type { BankTransaction } from './bank.ts';
import type { Charge } from './model.ts';
import {
  reminderKey,
  reminders,
  reminderText,
  type Reminder,
  type ReminderData,
} from './reminders.ts';

const A = 'uid-membre-a';
const B = 'uid-membre-b';

const tx = (
  id: string,
  date: string,
  label: string,
  amount: number,
  manual?: BankTransaction['manual'],
): BankTransaction => ({
  id,
  date,
  label,
  amount,
  currency: 'EUR',
  ...(manual ? { manual } : {}),
});

const courses: Charge = {
  id: 'courses',
  label: 'Courses',
  categoryId: 'cat-1',
  periodicity: 'monthly',
  owner: 'common',
  payer: 'joint',
  versions: [{ from: '2026-01', amount: 100 }],
};

function household(overrides: Partial<ReminderData> = {}): ReminderData {
  return {
    memberIds: [A, B],
    transferPatterns: [
      { memberId: A, pattern: 'CAMILLE' },
      { memberId: B, pattern: 'DOMINIQUE' },
    ],
    loanPatterns: [],
    rules: [],
    categories: [{ id: 'cat-1', name: 'Vie courante', order: 0, archived: false }],
    charges: [courses],
    householdSettings: [
      { from: '2026-01', householdTaxRate: 0.05, loanPayment: 0, commonSavings: 0 },
    ],
    memberSettings: [A, B].map((memberId) => ({
      from: '2026-01' as const,
      memberId,
      individualTaxRate: 0.05,
      mealVoucherValue: 0,
      mealVoucherEmployerShare: 0,
    })),
    incomes: [A, B].map((memberId) => ({
      memberId,
      month: '2026-11' as const,
      salary: 2000,
      taxableIncome: 2100,
      mealVoucherCount: 0,
    })),
    transactions: [],
    months: [],
    bankConnections: [],
    ...overrides,
  };
}

const kinds = (data: ReminderData, today: string) => reminders(data, today).map((r) => r.kind);

describe('rappels du foyer', () => {
  it('ne rappelle rien quand tout est à jour', () => {
    expect(reminders(household(), '2026-12-03')).toEqual([]);
  });

  it('compte les opérations à classer', () => {
    const data = household({
      transactions: [
        tx('a', '2026-12-02', 'CB PHARMACIE', -12),
        tx('b', '2026-12-02', 'CB BOULANGERIE', -3, { kind: 'category', id: 'cat-1' }),
      ],
      months: [{ month: '2026-11' }],
    });
    expect(reminders(data, '2026-12-03')).toEqual([
      { kind: 'toClassify', count: 1, latestId: 'a' },
    ]);
  });

  it('rappelle de clôturer le mois écoulé qui a des opérations', () => {
    const november = [tx('a', '2026-11-12', 'CB X', -5, { kind: 'ignore' })];
    expect(reminders(household({ transactions: november }), '2026-12-03')).toEqual([
      { kind: 'closeMonth', month: '2026-11' },
    ]);
    expect(
      kinds(household({ transactions: november, months: [{ month: '2026-11' }] }), '2026-12-03'),
    ).toEqual([]);
  });

  it('rappelle le salaire à saisir de chacun, une fois le foyer paramétré', () => {
    const data = household({ incomes: [] });
    expect(reminders(data, '2026-12-03')).toEqual([
      { kind: 'salaryMissing', memberId: A, month: '2026-12' },
      { kind: 'salaryMissing', memberId: B, month: '2026-12' },
    ]);
    // Sans conjoint, ou sans paramètres, pas de calcul : rien à rappeler.
    expect(kinds(household({ incomes: [], memberIds: [A] }), '2026-12-03')).toEqual([]);
    expect(kinds(household({ incomes: [], householdSettings: [] }), '2026-12-03')).toEqual([]);
  });

  describe('virements attendus', () => {
    const transfers = (camille: number) =>
      household({
        months: [{ month: '2026-11' }],
        transactions: [
          tx('c', '2026-12-01', 'VIR CAMILLE', camille),
          tx('d', '2026-12-01', 'VIR DOMINIQUE', 5000),
        ],
      });

    it('rappelle un virement absent ou incomplet, du 5 au jour de bascule', () => {
      const result = reminders(transfers(10), '2026-12-05');
      expect(result.map((r) => r.kind)).toEqual(['transferMissing']);
      const [first] = result;
      expect(first?.kind === 'transferMissing' && first.memberId === A && first.missing > 0).toBe(
        true,
      );
    });

    it('se tait avant le 5, après le jour de bascule, ou sans compte relié', () => {
      expect(kinds(transfers(10), '2026-12-04')).toEqual([]);
      expect(kinds(transfers(10), '2026-12-21')).toEqual([]);
      expect(kinds(household({ months: [{ month: '2026-11' }] }), '2026-12-10')).toEqual([]);
    });

    it('ne rappelle ni un virement reçu, ni un virement nul', () => {
      expect(kinds(transfers(5000), '2026-12-10')).toEqual([]);
      // Sans charge commune ni épargne, aucun virement n'est attendu.
      const nothing = household({
        charges: [],
        months: [{ month: '2026-11' }],
        transactions: [tx('x', '2026-12-01', 'CB X', -1, { kind: 'ignore' })],
      });
      expect(kinds(nothing, '2026-12-10')).toEqual([]);
    });
  });

  it('signale les catégories dépassées du mois', () => {
    const data = household({
      months: [{ month: '2026-11' }],
      transactions: [tx('a', '2026-12-02', 'CB HYPER', -150, { kind: 'category', id: 'cat-1' })],
    });
    expect(reminders(data, '2026-12-03')).toEqual([
      { kind: 'categoryOver', month: '2026-12', count: 1 },
    ]);
  });

  it('rappelle l’autorisation bancaire qui expire ou a expiré', () => {
    const connection = (status: 'active' | 'expired', validUntil: string) =>
      household({ bankConnections: [{ status, validUntil }] });
    expect(kinds(connection('active', '2027-06-01T00:00:00Z'), '2026-12-03')).toEqual([]);
    expect(reminders(connection('active', '2026-12-08T00:00:00Z'), '2026-12-03')).toEqual([
      { kind: 'bankConsent', expired: false, validUntil: '2026-12-08T00:00:00Z' },
    ]);
    expect(reminders(connection('active', '2026-12-01T00:00:00Z'), '2026-12-03')).toEqual([
      { kind: 'bankConsent', expired: true, validUntil: '2026-12-01T00:00:00Z' },
    ]);
    expect(reminders(connection('expired', '2027-06-01T00:00:00Z'), '2026-12-03')).toEqual([
      { kind: 'bankConsent', expired: true, validUntil: '2027-06-01T00:00:00Z' },
    ]);
  });
});

describe('texte des rappels', () => {
  const name = (id: string) => (id === A ? 'Camille' : 'Dominique');
  const text = (r: Reminder) => {
    const { title, detail } = reminderText(r, name);
    return `${title} — ${detail}`.replace(/\s/g, ' ');
  };

  it('dit chaque rappel en une phrase', () => {
    expect(
      [
        { kind: 'toClassify', count: 1, latestId: 'a' },
        { kind: 'toClassify', count: 3, latestId: 'a' },
        { kind: 'closeMonth', month: '2026-11' },
        { kind: 'salaryMissing', memberId: A, month: '2026-12' },
        { kind: 'transferMissing', memberId: B, month: '2026-12', missing: 120.5 },
        { kind: 'categoryOver', month: '2026-12', count: 2 },
        { kind: 'bankConsent', expired: true, validUntil: '2026-12-01T00:00:00Z' },
        { kind: 'bankConsent', expired: false, validUntil: '2026-12-08T00:00:00Z' },
      ].map((r) => text(r as Reminder)),
    ).toEqual([
      '1 opération à classer — Le compte joint a des opérations que les règles ne reconnaissent pas.',
      '3 opérations à classer — Le compte joint a des opérations que les règles ne reconnaissent pas.',
      'Novembre 2026 à clôturer — Figez son bilan, le solde du compte joint et les tickets restaurant.',
      'Salaire de Camille à saisir — Sans lui, le budget de décembre 2026 compte un revenu nul.',
      'Virement de Dominique attendu — Il manque 120,50 € sur le compte joint pour décembre 2026.',
      '2 catégories au-delà du budget — Dépenses de décembre 2026 plus élevées que prévu.',
      'Autorisation bancaire expirée — Reconnectez le compte joint pour reprendre la synchronisation.',
      'Autorisation bancaire bientôt expirée — Elle prend fin le 8 décembre : renouvelez-la dans les réglages.',
    ]);
  });
});

describe('clé d’un rappel masqué', () => {
  it('change avec ce qui motive le rappel', () => {
    const data = household({
      transactions: [
        tx('a', '2026-12-01', 'CB X', -1),
        tx('c', '2026-12-02', 'CB Y', -1),
        tx('b', '2026-12-02', 'CB Z', -1),
      ],
      months: [{ month: '2026-11' }],
    });
    expect(reminders(data, '2026-12-03').map(reminderKey)).toEqual(['rappel:toClassify:c']);
    expect(
      (
        [
          { kind: 'closeMonth', month: '2026-11' },
          { kind: 'salaryMissing', memberId: A, month: '2026-12' },
          { kind: 'transferMissing', memberId: B, month: '2026-12', missing: 3 },
          { kind: 'categoryOver', month: '2026-12', count: 2 },
          { kind: 'bankConsent', expired: false, validUntil: '2026-12-08T00:00:00Z' },
        ] as Reminder[]
      ).map(reminderKey),
    ).toEqual([
      'rappel:closeMonth:2026-11',
      `rappel:salaryMissing:${A}:2026-12`,
      `rappel:transferMissing:${B}:2026-12`,
      'rappel:categoryOver:2026-12:2',
      'rappel:bankConsent:false:2026-12-08T00:00:00Z',
    ]);
  });
});
