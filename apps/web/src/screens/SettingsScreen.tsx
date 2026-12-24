import {
  formatEuro,
  formatMonth,
  formatPercent,
  isMonthKey,
  parseAmount,
  parsePercent,
  toInputValue,
  valueAt,
  type Category,
  type TaxMode,
} from '@budget/core';
import { useState, type SyntheticEvent, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { Choice } from '../app/Choice';
import { useMonthBudget } from '../app/budget';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import type { MemberView } from '../app/members';
import { useMonth } from '../app/MonthContext';
import { useRepository } from '../app/RepositoryContext';
import { TextField } from '../app/TextField';
import ui from '../app/ui.module.css';
import type { Invitation } from '../data/model';
import { AppVersion } from './AppVersion';
import { BankCard } from './BankCard';
import { NotificationsCard } from './NotificationsCard';
import { RulesCard } from './RulesCard';

const percentInput = (fraction: number | undefined) =>
  fraction === undefined ? '' : toInputValue(fraction * 100);
const amountInput = (amount: number | undefined) =>
  amount === undefined ? '' : toInputValue(amount);

export function SettingsScreen({ uid }: { uid: string }) {
  const { household, members } = useHousehold();
  const { signOut } = useAuth();
  const me = members.find((m) => m.id === uid);

  return (
    <Layout title="Réglages" kicker="Foyer">
      {household.members.length < 2 && <InvitationCard uid={uid} inviterName={me?.name ?? ''} />}
      <BankCard />
      <NotificationsCard uid={uid} />
      <HouseholdSettingsForm />
      <LoanPatternsForm />
      {members.map((m) => (
        <MemberSettingsForm key={m.id} member={m} />
      ))}
      <CategoriesCard />
      <RulesCard />
      {me && <ProfileForm uid={uid} member={me} />}
      <section className={ui.card} aria-labelledby="application">
        <h2 id="application" className={ui.label}>
          Application
        </h2>
        <AppVersion />
        <button type="button" className={ui.secondary} onClick={() => void signOut()}>
          Se déconnecter
        </button>
      </section>
    </Layout>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className={ui.card} aria-labelledby={id}>
      <h2 id={id} className={ui.label}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function InvitationCard({ uid, inviterName }: { uid: string; inviterName: string }) {
  const repository = useRepository();
  const { household } = useHousehold();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const link = invitation ? `${window.location.origin}/?invitation=${invitation.code}` : '';

  async function create() {
    setMessage(null);
    try {
      setInvitation(await repository.createInvitation(household.id, uid, inviterName));
    } catch {
      setMessage('Création impossible : l’invitation demande une connexion au réseau.');
    }
  }

  async function share() {
    const text = 'Rejoins notre foyer sur BudgetManager';
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'BudgetManager', text, url: link });
      } else {
        await navigator.clipboard.writeText(link);
        setMessage('Lien copié.');
      }
    } catch {
      // Partage annulé par l'utilisateur.
    }
  }

  return (
    <Section id="invitation" title="Inviter votre conjoint">
      <p>
        Envoyez-lui un lien d’invitation. Après connexion avec son compte Google, vous partagerez
        les mêmes données.
      </p>
      {invitation ? (
        <>
          <label className={ui.field}>
            Lien d’invitation
            <input
              readOnly
              value={link}
              onFocus={(e) => {
                e.target.select();
              }}
            />
          </label>
          <p className={ui.sub}>
            Valable jusqu’au {invitation.expiresAt.toLocaleDateString('fr-FR')}, pour une seule
            personne.
          </p>
          <button type="button" className={ui.primary} onClick={() => void share()}>
            Partager le lien
          </button>
        </>
      ) : (
        <button type="button" className={ui.primary} onClick={() => void create()}>
          Créer un lien d’invitation
        </button>
      )}
      {message && (
        <p role="status" className={ui.sub}>
          {message}
        </p>
      )}
    </Section>
  );
}

/** Champ décimal ou mois, avec message d'erreur. */
function Field({
  label,
  value,
  onChange,
  error,
  type = 'text',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  type?: 'text' | 'month';
}) {
  return (
    <TextField
      label={label}
      type={type}
      value={value}
      onChange={onChange}
      error={error}
      inputMode={type === 'text' ? 'decimal' : undefined}
    />
  );
}

function Saved({ show, text }: { show: boolean; text: string }) {
  return show ? (
    <p role="status" className={ui.sub} style={{ color: 'var(--color-accent-strong)' }}>
      {text}
    </p>
  ) : null;
}

/** Libellés des prélèvements du prêt immobilier : ils fixent la mensualité du mois suivant. */
function LoanPatternsForm() {
  const repository = useRepository();
  const { household } = useHousehold();
  const [text, setText] = useState(household.loanPatterns.join('\n'));
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const patterns = text
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    repository.saveLoanPatterns(household.id, patterns).catch(console.error);
    setSaved(true);
  }

  return (
    <Section id="pret" title="Prêt immobilier">
      <form className={ui.stack} onSubmit={handleSubmit} aria-label="Prêt immobilier">
        <label className={ui.field}>
          Libellés des prélèvements du prêt, un par ligne
          <textarea
            value={text}
            rows={3}
            onChange={(e) => {
              setText(e.target.value);
              setSaved(false);
            }}
            autoCapitalize="characters"
            aria-describedby="pret-aide"
          />
        </label>
        <p id="pret-aide" className={ui.sub}>
          Un débit du compte joint dont le libellé contient l’une de ces lignes est un prélèvement
          du prêt. Ceux d’un mois donnent la mensualité du budget suivant, à la place de celle des
          paramètres du foyer.
        </p>
        <button type="submit" className={ui.secondary}>
          Enregistrer
        </button>
        <Saved show={saved} text="Libellés du prêt enregistrés." />
      </form>
    </Section>
  );
}

function HouseholdSettingsForm() {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const { currentMonth } = useMonth();
  const versions = [...data.householdSettings].sort((a, b) => (a.from < b.from ? 1 : -1));
  const now = valueAt(data.householdSettings, currentMonth) ?? versions.at(-1);

  const [taxMode, setTaxMode] = useState<TaxMode>(now?.taxMode ?? 'household');
  const [rate, setRate] = useState(percentInput(now?.householdTaxRate));
  // Mensualité en lecture seule : celle que retient le calcul du mois en cours.
  const budget = useMonthBudget(currentMonth);
  const loanSource = budget.status === 'ready' ? budget.assembly.loanSource : undefined;
  const loanPayment =
    budget.status === 'ready'
      ? budget.assembly.input.household.loanPayment
      : (now?.loanPayment ?? 0);
  const [savings, setSavings] = useState(amountInput(now?.commonSavings));
  const [from, setFrom] = useState<string>(currentMonth);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const values = {
      // Taux individualisés : le taux du foyer ne sert pas, on garde le précédent.
      rate: taxMode === 'individual' && rate.trim() === '' ? 0 : parsePercent(rate),
      savings: parseAmount(savings),
    };
    const next: Record<string, string> = {};
    if (values.rate === null || values.rate < 0 || values.rate > 1)
      next.rate = 'Taux en % attendu.';
    if (values.savings === null || values.savings < 0) next.savings = 'Montant attendu.';
    if (!isMonthKey(from)) next.from = 'Mois attendu.';
    setErrors(next);
    setSaved(false);
    if (Object.keys(next).length > 0 || !isMonthKey(from)) return;
    repository
      .saveHouseholdSettings(household.id, {
        from,
        householdTaxRate: values.rate ?? 0,
        ...(taxMode === 'individual' ? { taxMode } : {}),
        // Plus saisie : la valeur enregistrée sert aux mois sans prélèvement connu.
        loanPayment: now?.loanPayment ?? 0,
        commonSavings: values.savings ?? 0,
      })
      .catch(console.error);
    setSaved(true);
  }

  return (
    <Section id="foyer" title="Paramètres du foyer">
      <form
        className={ui.stack}
        onSubmit={handleSubmit}
        noValidate
        aria-label="Paramètres du foyer"
      >
        <Choice
          legend="Taux sur les fiches de paie"
          options={[
            { value: 'household', label: 'Taux du foyer' },
            { value: 'individual', label: 'Taux individualisés' },
          ]}
          value={taxMode}
          onChange={setTaxMode}
          hint={
            taxMode === 'household'
              ? 'Les deux fiches de paie appliquent le taux du foyer (taux personnalisé) : celui dont le taux individualisé est plus élevé compense l’autre.'
              : 'Chaque fiche de paie applique le taux individualisé de son titulaire : chacun paie déjà son propre impôt, sans compensation.'
          }
        />
        <div className={ui.inline}>
          {taxMode === 'household' && (
            <Field label="Taux du foyer (%)" value={rate} onChange={setRate} error={errors.rate} />
          )}
          <TextField
            label="Mensualité d’emprunt"
            value={formatEuro(loanPayment)}
            onChange={() => undefined}
            readOnly
            describedBy="mensualite-aide"
          />
        </div>
        <p id="mensualite-aide" className={ui.sub} style={{ margin: 0 }}>
          {loanSource?.kind === 'bank'
            ? `Calculée d’après les prélèvements du prêt de ${formatMonth(loanSource.month)}.`
            : household.loanPatterns.length > 0
              ? 'Aucun prélèvement du prêt le mois précédent : dernière mensualité connue.'
              : 'Saisissez les libellés du prêt (Prêt immobilier) : la mensualité suivra ses prélèvements.'}
        </p>
        <div className={ui.inline}>
          <Field
            label="Épargne commune (€)"
            value={savings}
            onChange={setSavings}
            error={errors.savings}
          />
          <Field
            label="Valables à partir de"
            type="month"
            value={from}
            onChange={setFrom}
            error={errors.from}
          />
        </div>
        <button type="submit" className={ui.primary}>
          Enregistrer
        </button>
        <Saved show={saved} text="Paramètres du foyer enregistrés." />
      </form>
      {versions.length > 0 && (
        <details>
          <summary className={ui.sub} style={{ cursor: 'pointer', minHeight: 32 }}>
            Historique ({versions.length})
          </summary>
          {versions.map((v) => (
            <p key={v.from} className={ui.sub}>
              Depuis {formatMonth(v.from)} :{' '}
              {v.taxMode === 'individual'
                ? 'taux individualisés'
                : `taux du foyer ${formatPercent(v.householdTaxRate)}`}
              , épargne {formatEuro(v.commonSavings)}
            </p>
          ))}
        </details>
      )}
    </Section>
  );
}

function MemberSettingsForm({ member }: { member: MemberView }) {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const { currentMonth } = useMonth();
  const mine = data.memberSettings.filter((s) => s.memberId === member.id);
  const versions = [...mine].sort((a, b) => (a.from < b.from ? 1 : -1));
  const now = valueAt(mine, currentMonth) ?? versions.at(-1);

  const [rate, setRate] = useState(percentInput(now?.individualTaxRate));
  const [voucher, setVoucher] = useState(amountInput(now?.mealVoucherValue ?? 0));
  const [employer, setEmployer] = useState(percentInput(now?.mealVoucherEmployerShare ?? 0));
  const [from, setFrom] = useState<string>(currentMonth);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const values = {
      rate: parsePercent(rate),
      voucher: voucher.trim() === '' ? 0 : parseAmount(voucher),
      employer: employer.trim() === '' ? 0 : parsePercent(employer),
    };
    const next: Record<string, string> = {};
    if (values.rate === null || values.rate < 0 || values.rate > 1)
      next.rate = 'Taux en % attendu.';
    if (values.voucher === null || values.voucher < 0) next.voucher = 'Montant attendu.';
    if (values.employer === null || values.employer < 0 || values.employer > 1) {
      next.employer = 'Pourcentage attendu.';
    }
    if (!isMonthKey(from)) next.from = 'Mois attendu.';
    setErrors(next);
    setSaved(false);
    if (Object.keys(next).length > 0 || !isMonthKey(from)) return;
    repository
      .saveMemberSettings(household.id, {
        from,
        memberId: member.id,
        individualTaxRate: values.rate ?? 0,
        mealVoucherValue: values.voucher ?? 0,
        mealVoucherEmployerShare: values.employer ?? 0,
      })
      .catch(console.error);
    setSaved(true);
  }

  return (
    <Section id={`membre-${member.id}`} title={`Paramètres de ${member.name}`}>
      <form
        className={ui.stack}
        onSubmit={handleSubmit}
        noValidate
        aria-label={`Paramètres de ${member.name}`}
      >
        <Field label="Taux individualisé (%)" value={rate} onChange={setRate} error={errors.rate} />
        <div className={ui.inline}>
          <Field
            label="Valeur d’un ticket resto (€)"
            value={voucher}
            onChange={setVoucher}
            error={errors.voucher}
          />
          <Field
            label="Part employeur (%)"
            value={employer}
            onChange={setEmployer}
            error={errors.employer}
          />
        </div>
        <p className={ui.sub}>
          Sans tickets resto, laissez 0 : les champs disparaissent des revenus.
        </p>
        <Field
          label="Valables à partir de"
          type="month"
          value={from}
          onChange={setFrom}
          error={errors.from}
        />
        <button type="submit" className={ui.primary}>
          Enregistrer
        </button>
        <Saved show={saved} text={`Paramètres de ${member.name} enregistrés.`} />
      </form>
      {versions.length > 0 && (
        <details>
          <summary className={ui.sub} style={{ cursor: 'pointer', minHeight: 32 }}>
            Historique ({versions.length})
          </summary>
          {versions.map((v) => (
            <p key={v.from} className={ui.sub}>
              Depuis {formatMonth(v.from)} : taux {formatPercent(v.individualTaxRate)}
              {v.mealVoucherValue > 0
                ? `, ticket ${formatEuro(v.mealVoucherValue)}`
                : ', sans tickets'}
            </p>
          ))}
        </details>
      )}
    </Section>
  );
}

function CategoriesCard() {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const categories = [...data.categories].sort((a, b) => a.order - b.order);
  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);
  const [name, setName] = useState('');

  const save = (category: Category) => {
    repository.saveCategory(household.id, category).catch(console.error);
  };

  /** Échange la position de deux catégories voisines. */
  function move(index: number, delta: -1 | 1) {
    const a = active[index];
    const b = active[index + delta];
    if (!a || !b) return;
    save({ ...a, order: b.order });
    save({ ...b, order: a.order });
  }

  function add(event: SyntheticEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    const order = Math.max(-1, ...categories.map((c) => c.order)) + 1;
    save({ id: repository.newId(), name: name.trim(), order, archived: false });
    setName('');
  }

  return (
    <Section id="categories" title="Catégories">
      <ul className={ui.stack} style={{ listStyle: 'none', margin: 0, padding: 0, gap: 8 }}>
        {active.map((c, i) => (
          <li key={c.id} className={ui.inline} style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
            <label className={ui.field}>
              <span className="visually-hidden">Nom de la catégorie {c.name}</span>
              <input
                defaultValue={c.name}
                onBlur={(e) => {
                  const value = e.target.value.trim();
                  if (value && value !== c.name) save({ ...c, name: value });
                }}
              />
            </label>
            <button
              type="button"
              className={ui.iconButton}
              aria-label={`Monter ${c.name}`}
              disabled={i === 0}
              onClick={() => {
                move(i, -1);
              }}
            >
              ↑
            </button>
            <button
              type="button"
              className={ui.iconButton}
              aria-label={`Descendre ${c.name}`}
              disabled={i === active.length - 1}
              onClick={() => {
                move(i, 1);
              }}
            >
              ↓
            </button>
            <button
              type="button"
              className={ui.iconButton}
              aria-label={`Archiver ${c.name}`}
              onClick={() => {
                save({ ...c, archived: true });
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <form className={ui.inline} onSubmit={add} aria-label="Ajouter une catégorie">
        <label className={ui.field}>
          Nouvelle catégorie
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            placeholder="ex. Animaux"
          />
        </label>
        <button type="submit" className={ui.secondary}>
          Ajouter
        </button>
      </form>
      {archived.length > 0 && (
        <details>
          <summary className={ui.sub} style={{ cursor: 'pointer', minHeight: 32 }}>
            Archivées ({archived.length})
          </summary>
          {archived.map((c) => (
            <div key={c.id} className={ui.row} style={{ alignItems: 'center' }}>
              <span>{c.name}</span>
              <button
                type="button"
                className={ui.secondary}
                onClick={() => {
                  save({ ...c, archived: false });
                }}
              >
                Rétablir
              </button>
            </div>
          ))}
        </details>
      )}
      <p className={ui.sub}>
        Une catégorie archivée n’est plus proposée ; ses charges restent comptées.
      </p>
    </Section>
  );
}

function ProfileForm({ uid, member }: { uid: string; member: MemberView }) {
  const repository = useRepository();
  const { household } = useHousehold();
  const profile = household.profiles[uid];
  const [firstName, setFirstName] = useState(member.name);
  const [transferPattern, setTransferPattern] = useState(
    profile?.transferPattern ?? profile?.firstName ?? '',
  );
  const [saved, setSaved] = useState(false);

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (!firstName.trim()) return;
    repository
      .updateProfile(household.id, uid, {
        firstName: firstName.trim(),
        transferPattern: transferPattern.trim(),
      })
      .catch(console.error);
    setSaved(true);
  }

  return (
    <Section id="profil" title="Mon profil">
      <form className={ui.stack} onSubmit={handleSubmit} aria-label="Mon profil">
        <label className={ui.field}>
          Prénom affiché
          <input
            value={firstName}
            onChange={(e) => {
              setFirstName(e.target.value);
              setSaved(false);
            }}
            autoComplete="given-name"
          />
        </label>
        <label className={ui.field}>
          Mot dans le libellé de mon virement
          <input
            value={transferPattern}
            onChange={(e) => {
              setTransferPattern(e.target.value);
              setSaved(false);
            }}
            autoCapitalize="characters"
            aria-describedby="virement-aide"
          />
        </label>
        <p id="virement-aide" className={ui.sub}>
          Un crédit du compte joint dont le libellé contient ce texte est compté comme votre
          virement du mois. Votre nom suffit ; le motif de votre virement mensuel (« NOM BUDGET »,
          par exemple) écarte les virements ponctuels, qui restent alors à classer. Vide : pas de
          reconnaissance.
        </p>
        <button type="submit" className={ui.secondary}>
          Enregistrer
        </button>
        <Saved show={saved} text="Profil enregistré." />
      </form>
    </Section>
  );
}
