/**
 * Données du foyer telles que l'appli les manipule (docs/02-architecture.md §4).
 * Les types métier viennent de @budget/core ; ce fichier ajoute le foyer.
 */
import type {
  ManualTarget,
  Rule,
  BankConnection,
  BankTransaction,
  Category,
  Charge,
  Dated,
  HouseholdSettings,
  HousePayment,
  Income,
  MemberSettings,
  MonthClosing,
  MonthKey,
} from '@budget/core';

export interface MemberProfile {
  readonly firstName: string;
  /**
   * Mot qui identifie le membre dans le libellé de son virement vers le compte
   * joint. Absent : son prénom. Vide : pas de reconnaissance.
   */
  readonly transferPattern?: string;
}

export interface Household {
  readonly id: string;
  /** Un ou deux uid, dans l'ordre d'arrivée : il fixe l'ordre d'affichage. */
  readonly members: readonly string[];
  readonly profiles: Readonly<Record<string, MemberProfile>>;
  /** Alertes de l'accueil masquées par l'un des membres (voir alerts.ts). */
  readonly dismissedAlerts: readonly string[];
  /** Textes qui reconnaissent les prélèvements du prêt immobilier sur le compte joint. */
  readonly loanPatterns: readonly string[];
}

/** Abonnement Web Push d'un téléphone (PushSubscription.toJSON()). */
export interface PushSubscriptionData {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export interface HouseholdData {
  readonly householdSettings: readonly Dated<HouseholdSettings>[];
  readonly memberSettings: readonly Dated<MemberSettings>[];
  readonly categories: readonly Category[];
  readonly charges: readonly Charge[];
  readonly incomes: readonly Income[];
  readonly housePayments: readonly HousePayment[];
  /** Opérations du compte joint, écrites par la synchronisation bancaire. */
  readonly transactions: readonly BankTransaction[];
  /** Connexion au compte joint : au plus une. */
  readonly bankConnections: readonly BankConnection[];
  /** Règles de classement des opérations. */
  readonly rules: readonly Rule[];
  /** Mois clôturés, chiffres figés (core/closing.ts). */
  readonly months: readonly MonthClosing[];
}

export const EMPTY_DATA: HouseholdData = {
  householdSettings: [],
  memberSettings: [],
  categories: [],
  charges: [],
  incomes: [],
  housePayments: [],
  transactions: [],
  bankConnections: [],
  rules: [],
  months: [],
};

/** Service de synchronisation bancaire (workers/bank-sync). */
export interface BankApi {
  /** Adresse de la banque où autoriser l'accès au compte joint. */
  connect(hid: string): Promise<string>;
  /** Synchronisation immédiate (« Actualiser »). */
  refresh(hid: string): Promise<void>;
}

export interface Invitation {
  readonly code: string;
  readonly hid: string;
  /** Le créateur du foyer, seul membre à ce stade. */
  readonly createdBy: string;
  readonly inviterName: string;
  readonly expiresAt: Date;
}

/** Catégories proposées à la création du foyer (spec §5.2). */
export const INITIAL_CATEGORIES = [
  'Logement',
  'Vie courante',
  'Enfant',
  'Banque & santé',
  'Crédits',
] as const;

/** Accès aux données. L'appli n'attend pas les écritures : Firestore les synchronise
 * au retour du réseau (hors ligne, spec §7). */
export interface Repository {
  /** Foyer de l'utilisateur, `null` s'il n'en a pas. */
  watchHousehold(uid: string, onChange: (household: Household | null) => void): () => void;
  /** Données du foyer ; premier appel une fois toutes les collections chargées. */
  watchData(hid: string, onChange: (data: HouseholdData) => void): () => void;

  createHousehold(uid: string, firstName: string): Promise<string>;
  updateProfile(hid: string, uid: string, profile: MemberProfile): Promise<void>;
  /** Masque (ou réaffiche) des alertes de l'accueil, pour les deux membres. */
  setAlertsDismissed(hid: string, keys: readonly string[], dismissed: boolean): Promise<void>;
  /** Enregistre l'abonnement aux notifications de ce téléphone, au nom du membre. */
  savePushSubscription(hid: string, uid: string, subscription: PushSubscriptionData): Promise<void>;
  /** Retire l'abonnement d'un téléphone (identifié par son adresse d'envoi). */
  deletePushSubscription(hid: string, endpoint: string): Promise<void>;
  /** Libellés des prélèvements du prêt immobilier (voir Household.loanPatterns). */
  saveLoanPatterns(hid: string, patterns: readonly string[]): Promise<void>;
  createInvitation(hid: string, uid: string, inviterName: string): Promise<Invitation>;
  getInvitation(code: string): Promise<Invitation | null>;
  joinHousehold(invitation: Invitation, uid: string, firstName: string): Promise<void>;

  saveHouseholdSettings(hid: string, settings: Dated<HouseholdSettings>): Promise<void>;
  saveMemberSettings(hid: string, settings: Dated<MemberSettings>): Promise<void>;
  saveIncome(hid: string, income: Income): Promise<void>;
  saveCategory(hid: string, category: Category): Promise<void>;
  saveCharge(hid: string, charge: Charge): Promise<void>;
  deleteCharge(hid: string, chargeId: string): Promise<void>;
  saveHousePayment(hid: string, payment: HousePayment): Promise<void>;
  deleteHousePayment(hid: string, paymentId: string): Promise<void>;
  saveRule(hid: string, rule: Rule): Promise<void>;
  /**
   * Supprime une règle ; les opérations qu'elle classait (`keep`) gardent ce
   * classement, écrit comme classement manuel.
   */
  deleteRule(
    hid: string,
    ruleId: string,
    keep: readonly { readonly transactionId: string; readonly target: ManualTarget }[],
  ): Promise<void>;
  /** Classement manuel d'une opération ; `null` le retire (les règles s'appliquent). */
  /** Clôture un mois : ses chiffres sont figés. */
  closeMonth(hid: string, closing: MonthClosing): Promise<void>;
  /** Rouvre un mois clôturé : son calcul redevient vivant. */
  reopenMonth(hid: string, month: MonthKey): Promise<void>;
  classifyTransaction(
    hid: string,
    transactionId: string,
    target: ManualTarget | null,
  ): Promise<void>;
  /** Identifiant d'un nouveau document (généré hors ligne). */
  newId(): string;
  /** Synchronisation bancaire ; absente dans un environnement sans service (prévisualisation). */
  readonly bank: BankApi | null;
}
