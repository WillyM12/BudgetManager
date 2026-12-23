import { formatEuro, formatMonth, formatPercent, type MemberMonthResult } from '@budget/core';
import { useMonthBudget } from '../app/budget';
import { useHousehold } from '../app/HouseholdContext';
import { Layout } from '../app/Layout';
import { useMonth } from '../app/MonthContext';
import ui from '../app/ui.module.css';
import { MemberSplit } from '../app/Visuals';

type Row = {
  label: string;
  value: (r: MemberMonthResult) => string;
  total?: boolean;
};

const signed = (amount: number) => (amount > 0 ? `+${formatEuro(amount)}` : formatEuro(amount));

const ROWS: Row[] = [
  { label: 'Revenu du mois', value: (r) => formatEuro(r.income) },
  { label: 'Prorata', value: (r) => formatPercent(r.share) },
  { label: 'Charges au prorata', value: (r) => formatEuro(r.commonChargesShare) },
  { label: 'Épargne au prorata', value: (r) => formatEuro(r.savingsShare) },
  { label: 'Compensation d’impôt', value: (r) => signed(r.taxCompensation) },
  { label: 'Part d’emprunt', value: (r) => formatEuro(r.loanShare) },
  {
    label: 'en % de la mensualité',
    value: (r) => (r.loanShareRatio === null ? '—' : formatPercent(r.loanShareRatio)),
  },
  { label: 'Contribution', value: (r) => formatEuro(r.contribution), total: true },
  {
    label: 'Déjà payé (directs)',
    value: (r) => (r.directPayments ? `−${formatEuro(r.directPayments)}` : '—'),
  },
  {
    label: 'Tickets resto',
    value: (r) => (r.mealVouchers ? `−${formatEuro(r.mealVouchers)}` : '—'),
  },
  { label: 'Virement', value: (r) => formatEuro(r.transfer), total: true },
  { label: 'Charges perso', value: (r) => formatEuro(r.personalCharges) },
  { label: 'Reste à vivre', value: (r) => formatEuro(r.remainingToLive), total: true },
];

export function DetailScreen() {
  const { month } = useMonth();
  const budget = useMonthBudget(month);
  const { members } = useHousehold();

  return (
    <Layout title="Détail du calcul" kicker="Répartition" back="/" withMonth>
      <section className={ui.card} aria-labelledby="regles">
        <h2 id="regles" className={ui.label}>
          Règles du foyer
        </h2>
        <ol className={ui.steps}>
          <li>
            Les charges communes et l’épargne sont réparties au prorata des revenus du mois (salaire
            versé et tickets resto).
          </li>
          <li>
            Celui dont le taux individualisé dépasse le taux du foyer verse l’écart à l’autre. Cette
            compensation est définitive, hors dette.
          </li>
          <li>
            La part d’emprunt s’ajuste pour que le reste à vivre soit le même pour vous deux, après
            charges perso.
          </li>
          <li>
            Les paiements directs (charges communes payées par l’un de vous) et les tickets resto
            réduisent le virement.
          </li>
          <li>
            Ce que chacun paie de l’emprunt au-delà de 50 % s’ajoute à la reconnaissance de dette.
          </li>
        </ol>
      </section>

      {budget.status !== 'ready' ? (
        <section className={ui.card}>
          <p>Le calcul de ce mois n’est pas encore possible : complétez d’abord les réglages.</p>
        </section>
      ) : (
        <>
          <section className={ui.card} aria-labelledby="decomposition">
            <h2 id="decomposition" className={ui.label}>
              Virements décomposés
            </h2>
            <p className={ui.sub}>Prorata des revenus du mois</p>
            <MemberSplit members={members} values={budget.result.members.map((m) => m.income)} />
            <div style={{ overflowX: 'auto' }}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="visually-hidden">Grandeur</span>
                    </th>
                    {members.map((m) => (
                      <th key={m.id} scope="col" style={{ color: m.color }}>
                        {m.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((row) => (
                    <tr key={row.label} className={row.total ? ui.total : undefined}>
                      <th scope="row">{row.label}</th>
                      {budget.result.members.map((r) => (
                        <td key={r.id}>{row.value(r)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className={ui.card} aria-labelledby="commun">
            <h2 id="commun" className={ui.label}>
              Total commun
            </h2>
            {[
              ['Charges communes', budget.assembly.input.household.commonCharges],
              ['Mensualité de l’emprunt', budget.assembly.input.household.loanPayment],
              ['Épargne commune', budget.assembly.input.household.commonSavings],
            ].map(([label, amount]) => (
              <div key={label} className={ui.row}>
                <span>{label}</span>
                <span className={ui.amount}>{formatEuro(Number(amount))}</span>
              </div>
            ))}
            <p className={ui.sub} style={{ margin: 0 }}>
              {budget.assembly.loanSource.kind === 'bank'
                ? `Mensualité : les prélèvements du prêt de ${formatMonth(budget.assembly.loanSource.month)}.`
                : 'Mensualité : celle des paramètres du foyer.'}
            </p>
            <div className={ui.row} style={{ fontWeight: 700 }}>
              <span>Total</span>
              <span className={ui.amount}>{formatEuro(budget.result.commonTotal)}</span>
            </div>
          </section>

          <section className={ui.card} aria-labelledby="dette">
            <h2 id="dette" className={ui.label}>
              Dette du mois
            </h2>
            <p>{debtSentence(budget.result, members)}</p>
          </section>
        </>
      )}
    </Layout>
  );
}

function debtSentence(
  result: {
    debt: { creditorId: string; debtorId: string; amount: number } | null;
    members: readonly MemberMonthResult[];
  },
  members: readonly { id: string; name: string }[],
): string {
  if (!result.debt)
    return 'Chacun paie exactement la moitié de l’emprunt : pas de dette ce mois-ci.';
  const { creditorId, debtorId, amount } = result.debt;
  const name = (id: string) => members.find((m) => m.id === id)?.name ?? '';
  const ratio = result.members.find((r) => r.id === creditorId)?.loanShareRatio;
  const share = ratio == null ? '' : ` (${formatPercent(ratio)} de l’emprunt)`;
  return `${name(creditorId)} paie plus de la moitié de l’emprunt${share} : ${name(debtorId)} lui doit ${formatEuro(amount)} de plus.`;
}
