import {
  assembleMonth,
  chargeFromDoc,
  computeMonth,
  householdSettingsFromDoc,
  houseLedger,
  housePaymentFromDoc,
  incomeFromDoc,
  memberSettingsFromDoc,
  type MonthKey,
} from '@budget/core';
import { DEMO_PARTNER, planDemo } from './demo-data.ts';

const ME = 'uid-membre-a';

function budget(month: MonthKey) {
  const plan = planDemo(ME, [{ id: 'cat-0', name: 'Logement', order: 0, archived: false }]);
  const of = (collection: string) => plan.writes.filter((w) => w.collection === collection);
  const assembly = assembleMonth({
    month,
    memberIds: [ME, DEMO_PARTNER.id],
    householdSettings: of('settings').map((w) => householdSettingsFromDoc(w.data)),
    memberSettings: of('memberSettings').map((w) => memberSettingsFromDoc(w.data)),
    charges: of('charges').map((w) => chargeFromDoc(w.id, w.data)),
    incomes: of('incomes').map((w) => incomeFromDoc(w.data)),
  });
  if (assembly.status !== 'ready') throw new Error(`${month} incomplet`);
  return { plan, assembly, result: computeMonth(assembly.input) };
}

describe('données de démonstration', () => {
  it('donnent des budgets calculables, sans équilibre impossible', () => {
    for (const month of ['2026-07', '2026-12', '2027-01'] as const) {
      const { result } = budget(month);
      expect(result.remainingToLive).toBeGreaterThan(0);
      expect(result.alerts.filter((a) => a.kind === 'equilibreImpossible')).toEqual([]);
    }
  });

  it('montrent des cas variés : salaires estimés et nouvelle charge en janvier', () => {
    const { assembly } = budget('2027-01');
    expect(assembly.incomes.map((s) => s.kind)).toEqual(['estimated', 'estimated']);
    expect(assembly.events.map((e) => e.charge.label)).toContain('Cantine');
  });

  it('remplissent la maison sans trou entre les mensualités saisies et calculées', () => {
    const { plan } = budget('2026-12');
    const of = (collection: string) => plan.writes.filter((w) => w.collection === collection);
    const ledger = houseLedger(
      {
        memberIds: [ME, DEMO_PARTNER.id],
        householdSettings: of('settings').map((w) => householdSettingsFromDoc(w.data)),
        memberSettings: of('memberSettings').map((w) => memberSettingsFromDoc(w.data)),
        charges: of('charges').map((w) => chargeFromDoc(w.id, w.data)),
        incomes: of('incomes').map((w) => incomeFromDoc(w.data)),
        housePayments: of('housePayments').map((w) => housePaymentFromDoc(w.id, w.data)),
      },
      '2026-12',
    );
    expect(ledger.uncomputed).toEqual([]);
    const loans = ledger.entries.filter((e) => e.kind === 'loan').map((e) => e.month);
    expect(new Set(loans).size).toBe(12);
    expect(ledger.balance).toBeGreaterThan(0);
  });

  it('réutilisent les catégories existantes et ajoutent le conjoint fictif', () => {
    const { plan } = budget('2026-12');
    const categories = plan.writes.filter((w) => w.collection === 'categories');
    expect(categories.map((w) => w.data.name)).not.toContain('Logement');
    expect(plan.household.members).toEqual([ME, DEMO_PARTNER.id]);
    expect(new Set(plan.writes.map((w) => `${w.collection}/${w.id}`)).size).toBe(
      plan.writes.length,
    );
  });
});
