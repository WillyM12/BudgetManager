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

export function IncomesScreen() {
  const { month } = useMonth();
  const { members } = useHousehold();
  const budget = useMonthBudget(month);
  const salaryMonth = salaryMonthOfBudget(month);

  // Badge « plus haut revenu », recalculé chaque mois (spec §2).
  const highest =
    budget.status === 'ready'
      ? [...budget.result.members].sort((a, b) => b.income - a.income)[0]?.id
      : undefined;

  return (
    <Layout title="Revenus" kicker="Saisie du mois" withMonth>
      <p className={ui.sub}>
        Le salaire versé en {formatMonth(salaryMonth)} finance le budget de {formatMonth(month)}.
      </p>
      {members.map((member) => (
        <IncomeForm
          key={`${member.id}-${salaryMonth}`}
          member={member}
          budgetMonth={month}
          salaryMonth={salaryMonth}
          highest={highest === member.id}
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
}: {
  member: MemberView;
  budgetMonth: MonthKey;
  salaryMonth: MonthKey;
  highest: boolean;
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
  const taxHintId = useId();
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
    const taxableParsed = parseAmount(taxable);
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
        <h2 style={{ margin: 0, fontSize: 18, color: member.color }}>{member.name}</h2>
        {highest && <span className={ui.badge}>Plus haut revenu</span>}
      </div>
      {!entered && (
        <p className={`${ui.sub} ${ui.warning}`}>
          Pas encore saisi pour {formatMonth(salaryMonth)}.
        </p>
      )}
      <div className={ui.inline}>
        {field('salary', 'Salaire versé (€)', salary, setSalary)}
        {field('taxable', 'Base de l’impôt prélevé (€)', taxable, setTaxable, 'decimal', taxHintId)}
      </div>
      <p id={taxHintId} className={ui.sub} style={{ margin: 0 }}>
        Base de l’impôt : sur la fiche de paie, ligne « Impôt sur le revenu prélevé à la source »,
        colonne Base. En général le net imposable, sauf pendant un congé indemnisé (maternité,
        paternité, maladie).
      </p>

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
              <div className={`${ui.row} ${ui.sub}`}>
                <span>
                  dont part employeur ({formatPercent(settings.mealVoucherEmployerShare)})
                </span>
                <span className={ui.amount}>
                  {formatEuro(received * settings.mealVoucherEmployerShare)}
                </span>
              </div>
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
