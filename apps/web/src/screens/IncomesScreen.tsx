import {
  addMonths,
  formatEuro,
  formatMonth,
  formatPercent,
  mealVoucherUsage,
  parseAmount,
  salaryMonthOfBudget,
  toInputValue,
  valueAt,
  type Income,
  type MonthKey,
} from '@budget/core';
import { useId, useState, type SyntheticEvent } from 'react';
import { useMonthBudget } from '../app/budget';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import type { MemberView } from '../app/members';
import { useMonth } from '../app/MonthContext';
import { TextField } from '../app/TextField';
import { useRepository } from '../app/RepositoryContext';
import ui from '../app/ui.module.css';
import { Avatar, IconBadge, MemberSplit } from '../app/Visuals';
import visuals from '../app/Visuals.module.css';

export function IncomesScreen() {
  const { month } = useMonth();
  const { members, data } = useHousehold();
  const budget = useMonthBudget(month);
  const salaryMonth = salaryMonthOfBudget(month);
  // Taux individualisés : pas de compensation d'impôt, la base ne sert à rien.
  const needsTaxBase = valueAt(data.householdSettings, month)?.taxMode !== 'individual';

  // Badge « plus haut revenu », recalculé chaque mois (spec §2).
  const highest =
    budget.status === 'ready'
      ? [...budget.result.members].sort((a, b) => b.income - a.income)[0]?.id
      : undefined;

  const taxHintId = useId();

  return (
    <Layout title="Revenus" kicker="Saisie du mois" withMonth>
      <section className={ui.card} aria-labelledby="revenus-foyer">
        <div className={ui.row}>
          <h2 id="revenus-foyer" className={ui.label}>
            Revenus du foyer
          </h2>
          {budget.status === 'ready' && (
            <span className={`${ui.sub} ${ui.amount}`}>
              {formatEuro(budget.result.members.reduce((sum, m) => sum + m.income, 0))}
            </span>
          )}
        </div>
        {budget.status === 'ready' && (
          <MemberSplit members={members} values={budget.result.members.map((m) => m.income)} />
        )}
        <p className={ui.sub}>
          Le salaire versé en {formatMonth(salaryMonth)} finance le budget de {formatMonth(month)}.
          Les charges communes et l’épargne se partagent au prorata de ces revenus.
        </p>
        {!needsTaxBase && (
          <p className={ui.sub}>
            En taux individualisés, chacun paie son propre impôt : la base de l’impôt n’est pas
            demandée.
          </p>
        )}
      </section>
      {needsTaxBase && (
        <div className={ui.alert} style={{ alignItems: 'flex-start' }}>
          <IconBadge
            name="info"
            color="var(--color-accent)"
            background="var(--color-accent-tint)"
          />
          <p id={taxHintId} className={ui.sub}>
            Base de l’impôt : sur la fiche de paie, ligne « Impôt sur le revenu prélevé à la source
            », colonne Base. En général le net imposable, sauf pendant un congé indemnisé
            (maternité, paternité, maladie).
          </p>
        </div>
      )}
      {members.map((member) => (
        <IncomeForm
          key={`${member.id}-${salaryMonth}`}
          member={member}
          budgetMonth={month}
          salaryMonth={salaryMonth}
          highest={highest === member.id}
          taxHintId={needsTaxBase ? taxHintId : null}
        />
      ))}
    </Layout>
  );
}

function IncomeForm({
  member,
  budgetMonth,
  salaryMonth,
  highest,
  taxHintId,
}: {
  member: MemberView;
  budgetMonth: MonthKey;
  salaryMonth: MonthKey;
  highest: boolean;
  /** Absent en taux individualisés : la base de l'impôt n'est pas demandée. */
  taxHintId: string | null;
}) {
  const repository = useRepository();
  const { household, data } = useHousehold();
  const settings = valueAt(
    data.memberSettings.filter((s) => s.memberId === member.id),
    budgetMonth,
  );
  const voucherValue = settings?.mealVoucherValue ?? 0;
  const find = (m: MonthKey) => data.incomes.find((i) => i.memberId === member.id && i.month === m);
  const entered = find(salaryMonth);
  const previous = find(addMonths(salaryMonth, -1));

  const initial = (value: number | undefined) => (value === undefined ? '' : toInputValue(value));
  const [salary, setSalary] = useState(initial(entered?.salary));
  const [taxable, setTaxable] = useState(initial(entered?.taxableIncome));
  const [count, setCount] = useState(
    entered?.mealVoucherCount ? String(entered.mealVoucherCount) : '',
  );
  const [balance, setBalance] = useState(initial(entered?.mealVoucherCardBalance));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  const countValue = count.trim() === '' ? 0 : Number(count);
  const received = (Number.isInteger(countValue) ? countValue : 0) * voucherValue;
  const salaryValue = parseAmount(salary) ?? 0;
  const balanceValue = balance.trim() === '' ? null : parseAmount(balance);
  const usage =
    balanceValue === null
      ? null
      : mealVoucherUsage(previous?.mealVoucherCardBalance ?? 0, received, balanceValue);

  function handleSubmit(event: SyntheticEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    const salaryParsed = parseAmount(salary);
    // Sans base demandée, la valeur déjà enregistrée est gardée telle quelle.
    const taxableParsed = taxHintId === null ? (entered?.taxableIncome ?? 0) : parseAmount(taxable);
    if (salaryParsed === null || salaryParsed < 0) next.salary = 'Montant invalide.';
    if (taxableParsed === null || taxableParsed < 0) next.taxable = 'Montant invalide.';
    if (!Number.isInteger(countValue) || countValue < 0) next.count = 'Nombre entier attendu.';
    if (balance.trim() !== '' && (balanceValue === null || balanceValue < 0)) {
      next.balance = 'Montant invalide.';
    }
    setErrors(next);
    setSaved(false);
    if (Object.keys(next).length > 0 || salaryParsed === null || taxableParsed === null) return;

    const income: Income = {
      memberId: member.id,
      month: salaryMonth,
      salary: salaryParsed,
      taxableIncome: taxableParsed,
      mealVoucherCount: voucherValue > 0 ? countValue : 0,
      ...(voucherValue > 0 && balanceValue !== null
        ? { mealVoucherCardBalance: balanceValue }
        : {}),
    };
    // Écriture non attendue : hors ligne, Firestore la synchronise plus tard.
    repository.saveIncome(household.id, income).catch((error: unknown) => {
      console.error(error);
    });
    setSaved(true);
  }

  const field = (
    name: string,
    label: string,
    value: string,
    set: (v: string) => void,
    inputMode: 'decimal' | 'numeric' = 'decimal',
    describedBy?: string,
  ) => (
    <TextField
      label={label}
      describedBy={describedBy}
      value={value}
      inputMode={inputMode}
      onChange={(v) => {
        set(v);
        setSaved(false);
      }}
      error={errors[name]}
    />
  );

  return (
    <form
      className={ui.card}
      onSubmit={handleSubmit}
      noValidate
      aria-label={`Revenus de ${member.name}`}
    >
      <div className={ui.row}>
        <span className={visuals.memberRow}>
          <Avatar member={member} size={32} />
          <h2 style={{ margin: 0, fontSize: 18 }}>{member.name}</h2>
        </span>
        {highest && <span className={ui.badge}>Plus haut revenu</span>}
      </div>
      {!entered && (
        <p className={`${ui.sub} ${ui.warning}`}>
          Pas encore saisi pour {formatMonth(salaryMonth)}.
        </p>
      )}
      <div className={ui.inline}>
        {field('salary', 'Salaire versé (€)', salary, setSalary)}
        {taxHintId !== null &&
          field(
            'taxable',
            'Base de l’impôt prélevé (€)',
            taxable,
            setTaxable,
            'decimal',
            taxHintId,
          )}
      </div>

      {voucherValue > 0 && (
        <>
          <div className={ui.inline}>
            {field('count', 'Tickets resto reçus (nombre)', count, setCount, 'numeric')}
            {field('balance', 'Solde de la carte en fin de mois (€)', balance, setBalance)}
          </div>
          <div
            className={ui.stack}
            style={{ background: 'var(--color-bg)', borderRadius: 10, padding: 12, gap: 4 }}
          >
            <div className={ui.row}>
              <span>
                Tickets : {countValue || 0} × {formatEuro(voucherValue)}
              </span>
              <span className={ui.amount}>{formatEuro(received)}</span>
            </div>
            {settings && settings.mealVoucherEmployerShare > 0 && (
              <>
                <div className={`${ui.row} ${ui.sub}`}>
                  <span>
                    dont part employeur ({formatPercent(settings.mealVoucherEmployerShare)})
                  </span>
                  <span className={ui.amount}>
                    {formatEuro(received * settings.mealVoucherEmployerShare)}
                  </span>
                </div>
                <div className={`${ui.row} ${ui.sub}`}>
                  <span>dont votre part, déjà retenue sur le salaire versé</span>
                  <span className={ui.amount}>
                    {formatEuro(received * (1 - settings.mealVoucherEmployerShare))}
                  </span>
                </div>
              </>
            )}
            <div className={ui.row} style={{ fontWeight: 700 }}>
              <span>Revenu du mois</span>
              <span className={ui.amount}>{formatEuro(salaryValue + received)}</span>
            </div>
            <div className={ui.row}>
              <span>Tickets utilisés pour le commun</span>
              <span className={ui.amount}>
                {usage ? formatEuro(usage.used) : 'à la fin du mois'}
              </span>
            </div>
            {usage?.inconsistent && (
              <p className={`${ui.sub} ${ui.warning}`}>
                Le solde saisi dépasse ce qui était disponible : vérifiez la saisie.
              </p>
            )}
          </div>
          <p className={ui.sub}>
            Tickets utilisés = solde du mois précédent + reçus − solde de fin de mois. Ce qui reste
            est reporté.
          </p>
        </>
      )}

      <button type="submit" className={ui.primary}>
        Enregistrer
      </button>
      {saved && (
        <p role="status" className={ui.sub} style={{ color: 'var(--color-accent-strong)' }}>
          Revenus de {member.name} enregistrés.
        </p>
      )}
    </form>
  );
}
