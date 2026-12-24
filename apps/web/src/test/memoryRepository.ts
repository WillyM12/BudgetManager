/**
 * Dépôt en mémoire pour les tests d'écrans : même contrat que Firestore,
 * notifications synchrones à chaque écriture.
 */
import type {
  ManualTarget,
  Rule,
  HousePayment,
  Category,
  Charge,
  Dated,
  HouseholdSettings,
  Income,
  MemberSettings,
  MonthClosing,
  MonthKey,
} from '@budget/core';
import {
  EMPTY_DATA,
  INITIAL_CATEGORIES,
  type Household,
  type BankApi,
  type HouseholdData,
  type Invitation,
  type MemberProfile,
  type PushSubscriptionData,
  type Repository,
} from '../data/model';

export class MemoryRepository implements Repository {
  households = new Map<string, Household>();
  data = new Map<string, HouseholdData>();
  invitations = new Map<string, Invitation>();
  private householdListeners = new Set<() => void>();
  private dataListeners = new Set<() => void>();
  private counter = 0;
  bank: BankApi | null = null;

  newId(): string {
    this.counter += 1;
    return `id-${String(this.counter)}`;
  }

  watchHousehold(uid: string, onChange: (household: Household | null) => void) {
    const emit = () => {
      onChange([...this.households.values()].find((h) => h.members.includes(uid)) ?? null);
    };
    emit();
    this.householdListeners.add(emit);
    return () => {
      this.householdListeners.delete(emit);
    };
  }

  watchData(hid: string, onChange: (data: HouseholdData) => void) {
    const emit = () => {
      onChange(this.data.get(hid) ?? EMPTY_DATA);
    };
    emit();
    this.dataListeners.add(emit);
    return () => {
      this.dataListeners.delete(emit);
    };
  }

  private notify() {
    this.householdListeners.forEach((emit) => {
      emit();
    });
    this.dataListeners.forEach((emit) => {
      emit();
    });
  }

  private update(hid: string, change: (data: HouseholdData) => HouseholdData) {
    this.data.set(hid, change(this.data.get(hid) ?? EMPTY_DATA));
    this.notify();
    return Promise.resolve();
  }

  createHousehold(uid: string, firstName: string) {
    const id = this.newId();
    this.households.set(id, {
      id,
      members: [uid],
      profiles: { [uid]: { firstName } },
      dismissedAlerts: [],
      loanPatterns: [],
    });
    const categories: Category[] = INITIAL_CATEGORIES.map((name, order) => ({
      id: `cat-${String(order)}`,
      name,
      order,
      archived: false,
    }));
    this.data.set(id, { ...EMPTY_DATA, categories });
    this.notify();
    return Promise.resolve(id);
  }

  /** Abonnements aux notifications, par adresse d'envoi. */
  pushSubscriptions = new Map<string, PushSubscriptionData & { hid: string; uid: string }>();

  savePushSubscription(hid: string, uid: string, subscription: PushSubscriptionData) {
    this.pushSubscriptions.set(subscription.endpoint, { ...subscription, hid, uid });
    return Promise.resolve();
  }

  deletePushSubscription(_hid: string, endpoint: string) {
    this.pushSubscriptions.delete(endpoint);
    return Promise.resolve();
  }

  setAlertsDismissed(hid: string, keys: readonly string[], dismissed: boolean) {
    const household = this.households.get(hid);
    if (household) {
      const others = household.dismissedAlerts.filter((k) => !keys.includes(k));
      this.households.set(hid, {
        ...household,
        dismissedAlerts: dismissed ? [...others, ...keys] : others,
      });
    }
    this.notify();
    return Promise.resolve();
  }

  saveLoanPatterns(hid: string, patterns: readonly string[]) {
    const household = this.households.get(hid);
    if (household) {
      this.households.set(hid, { ...household, loanPatterns: [...patterns] });
    }
    this.notify();
    return Promise.resolve();
  }

  updateProfile(hid: string, uid: string, profile: MemberProfile) {
    const household = this.households.get(hid);
    if (household) {
      this.households.set(hid, {
        ...household,
        profiles: { ...household.profiles, [uid]: profile },
      });
    }
    this.notify();
    return Promise.resolve();
  }

  createInvitation(hid: string, uid: string, inviterName: string) {
    const invitation: Invitation = {
      code: `code-${this.newId()}`,
      hid,
      createdBy: uid,
      inviterName,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    };
    this.invitations.set(invitation.code, invitation);
    return Promise.resolve(invitation);
  }

  getInvitation(code: string) {
    return Promise.resolve(this.invitations.get(code) ?? null);
  }

  joinHousehold(invitation: Invitation, uid: string, firstName: string) {
    const household = this.households.get(invitation.hid);
    if (!household || household.members.length !== 1 || !this.invitations.has(invitation.code)) {
      return Promise.reject(new Error('refusé'));
    }
    this.households.set(household.id, {
      ...household,
      members: [invitation.createdBy, uid],
      profiles: { ...household.profiles, [uid]: { firstName } },
    });
    this.invitations.delete(invitation.code);
    this.notify();
    return Promise.resolve();
  }

  saveHouseholdSettings(hid: string, settings: Dated<HouseholdSettings>) {
    return this.update(hid, (d) => ({
      ...d,
      householdSettings: [...d.householdSettings.filter((s) => s.from !== settings.from), settings],
    }));
  }

  saveMemberSettings(hid: string, settings: Dated<MemberSettings>) {
    return this.update(hid, (d) => ({
      ...d,
      memberSettings: [
        ...d.memberSettings.filter(
          (s) => !(s.from === settings.from && s.memberId === settings.memberId),
        ),
        settings,
      ],
    }));
  }

  saveIncome(hid: string, income: Income) {
    return this.update(hid, (d) => ({
      ...d,
      incomes: [
        ...d.incomes.filter((i) => !(i.month === income.month && i.memberId === income.memberId)),
        income,
      ],
    }));
  }

  saveCategory(hid: string, category: Category) {
    return this.update(hid, (d) => ({
      ...d,
      categories: [...d.categories.filter((c) => c.id !== category.id), category],
    }));
  }

  saveCharge(hid: string, charge: Charge) {
    return this.update(hid, (d) => ({
      ...d,
      charges: [...d.charges.filter((c) => c.id !== charge.id), charge],
    }));
  }

  deleteCharge(hid: string, chargeId: string) {
    return this.update(hid, (d) => ({ ...d, charges: d.charges.filter((c) => c.id !== chargeId) }));
  }

  saveHousePayment(hid: string, payment: HousePayment) {
    return this.update(hid, (d) => ({
      ...d,
      housePayments: [...d.housePayments.filter((p) => p.id !== payment.id), payment],
    }));
  }

  deleteHousePayment(hid: string, paymentId: string) {
    return this.update(hid, (d) => ({
      ...d,
      housePayments: d.housePayments.filter((p) => p.id !== paymentId),
    }));
  }

  saveRule(hid: string, rule: Rule) {
    return this.update(hid, (d) => ({
      ...d,
      rules: [...d.rules.filter((r) => r.id !== rule.id), rule],
    }));
  }

  deleteRule(
    hid: string,
    ruleId: string,
    keep: readonly { readonly transactionId: string; readonly target: ManualTarget }[],
  ) {
    const kept = new Map(keep.map((k) => [k.transactionId, k.target]));
    return this.update(hid, (d) => ({
      ...d,
      rules: d.rules.filter((r) => r.id !== ruleId),
      transactions: d.transactions.map((t) => {
        const target = kept.get(t.id);
        return target ? { ...t, manual: target } : t;
      }),
    }));
  }

  closeMonth(hid: string, closing: MonthClosing) {
    return this.update(hid, (d) => ({
      ...d,
      months: [...d.months.filter((m) => m.month !== closing.month), closing],
    }));
  }

  reopenMonth(hid: string, month: MonthKey) {
    return this.update(hid, (d) => ({ ...d, months: d.months.filter((m) => m.month !== month) }));
  }

  classifyTransaction(hid: string, transactionId: string, target: ManualTarget | null) {
    return this.update(hid, (d) => ({
      ...d,
      transactions: d.transactions.map((t) => {
        if (t.id !== transactionId) return t;
        if (target) return { ...t, manual: target };
        return Object.fromEntries(
          Object.entries(t).filter(([key]) => key !== 'manual'),
        ) as unknown as typeof t;
      }),
    }));
  }
}

export const UID_A = 'uid-membre-a';
export const UID_B = 'uid-membre-b';
export const HID = 'foyer-test';

/**
 * Foyer du cas de référence fictif (docs/01-specification.md §4.3) : virements
 * attendus 1 980,00 € et 1 080,00 €, reste à vivre 820,00 € en décembre 2026.
 */
export function referenceHousehold(): MemoryRepository {
  const repository = new MemoryRepository();
  repository.households.set(HID, {
    id: HID,
    members: [UID_A, UID_B],
    profiles: { [UID_A]: { firstName: 'Camille' }, [UID_B]: { firstName: 'Dominique' } },
    dismissedAlerts: [],
    loanPatterns: [],
  });
  const common = (
    id: string,
    label: string,
    amount: number,
    extra: Partial<Charge> = {},
  ): Charge => ({
    id,
    label,
    categoryId: 'cat-1',
    periodicity: 'monthly',
    owner: 'common',
    payer: 'joint',
    versions: [{ from: '2026-01', amount }],
    ...extra,
  });
  repository.data.set(HID, {
    householdSettings: [
      { from: '2026-01', householdTaxRate: 0.048, loanPayment: 1400, commonSavings: 200 },
    ],
    memberSettings: [
      {
        from: '2026-01',
        memberId: UID_A,
        individualTaxRate: 0.06,
        mealVoucherValue: 0,
        mealVoucherEmployerShare: 0,
      },
      {
        from: '2026-01',
        memberId: UID_B,
        individualTaxRate: 0.03,
        mealVoucherValue: 0,
        mealVoucherEmployerShare: 0,
      },
    ],
    categories: INITIAL_CATEGORIES.map((name, order) => ({
      id: `cat-${String(order)}`,
      name,
      order,
      archived: false,
    })),
    charges: [
      common('courses', 'Courses', 1100),
      common('energie', 'Énergie', 4320, { periodicity: 'yearly', categoryId: 'cat-0' }),
      common('mutuelle', 'Mutuelle famille', 40, {
        payer: { memberId: UID_B },
        categoryId: 'cat-3',
      }),
      common('transport', 'Transport', 200, { owner: { memberId: UID_A } }),
      common('sport', 'Sport', 100, { owner: { memberId: UID_B } }),
    ],
    incomes: [
      { memberId: UID_A, month: '2026-11', salary: 3000, taxableIncome: 2800, mealVoucherCount: 0 },
      { memberId: UID_B, month: '2026-11', salary: 2000, taxableIncome: 2200, mealVoucherCount: 0 },
    ],
    housePayments: [],
    transactions: [],
    bankConnections: [],
    rules: [],
    months: [],
  });
  return repository;
}
