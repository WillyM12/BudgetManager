import { expect, test, type Page } from '@playwright/test';

// Parcours complet sur les émulateurs Firebase (auth et Firestore), avec deux
// comptes fictifs, jusqu'aux virements du cas de référence (spec §4.3).

/**
 * Connexion par la fenêtre Google simulée de l'émulateur d'authentification :
 * un compte neuf, aux informations générées. Le prénom est saisi dans l'appli.
 */
async function signIn(page: Page) {
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Se connecter avec Google' }).click();
  const popup = await popupPromise;
  // Les gestionnaires de la fenêtre ne sont branchés qu'une fois la page chargée.
  await popup.waitForLoadState('load');
  await popup.getByRole('button', { name: 'Add new account' }).click();
  await popup.getByRole('button', { name: 'Auto-generate user information' }).click();
  await popup.getByRole('button', { name: 'Sign in with Google.com' }).click();
}

// Base Firestore de l'émulateur, avec les droits d'administration (« owner »).
const DB = 'http://127.0.0.1:8080/v1/projects/demo-budgetmanager/databases/(default)/documents';
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

/**
 * Simule la synchronisation bancaire : un prélèvement du prêt le mois
 * précédent, dans le foyer reconnu à son libellé de prêt (unique par test).
 */
async function addLoanDebit(pattern: string, amount: number) {
  // L'enregistrement des libellés part en tâche de fond : on attend qu'il arrive.
  let household: { name: string } | undefined;
  await expect
    .poll(async () => {
      const response = await fetch(`${DB}/households?pageSize=300`, { headers: OWNER });
      const { documents } = (await response.json()) as {
        documents: {
          name: string;
          fields: { loanPatterns?: { arrayValue: { values?: { stringValue: string }[] } } };
        }[];
      };
      household = documents.find((d) =>
        d.fields.loanPatterns?.arrayValue.values?.some((v) => v.stringValue === pattern),
      );
      return household !== undefined;
    })
    .toBe(true);
  if (!household) throw new Error('foyer introuvable');
  const now = new Date();
  const previous = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 5));
  await fetch(
    `${DB}${household.name.slice(household.name.indexOf('/households'))}/transactions/pret`,
    {
      method: 'PATCH',
      headers: OWNER,
      body: JSON.stringify({
        fields: {
          date: { stringValue: previous.toISOString().slice(0, 10) },
          label: { stringValue: `${pattern} ECHEANCE` },
          amount: { doubleValue: -amount },
          currency: { stringValue: 'EUR' },
        },
      }),
    },
  );
}

const nav = (page: Page, label: string) =>
  page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: label });

async function fill(page: Page, form: string, values: Record<string, string>) {
  const scope = page.getByRole('form', { name: form });
  for (const [label, value] of Object.entries(values)) {
    await scope.getByLabel(label, { exact: true }).fill(value);
  }
  await scope.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(scope.getByRole('status')).toBeVisible();
}

async function addCharge(
  page: Page,
  charge: { label: string; amount: string; owner?: string; payer?: string; category: string },
) {
  await nav(page, 'Charges').click();
  await page.getByRole('link', { name: '+ Ajouter une charge' }).click();
  await page.getByLabel('Libellé').fill(charge.label);
  await page.getByLabel('Montant (€)').fill(charge.amount);
  if (charge.owner) {
    await page
      .getByRole('radiogroup', { name: 'Charge de' })
      .getByRole('radio', { name: charge.owner })
      .click();
  }
  if (charge.payer) {
    await page
      .getByRole('radiogroup', { name: 'Payée depuis' })
      .getByRole('radio', { name: charge.payer })
      .click();
  }
  await page.getByRole('radio', { name: charge.category }).click();
  await page.getByRole('button', { name: 'Enregistrer la charge' }).click();
  await expect(page.getByRole('heading', { name: 'Charges', exact: true })).toBeVisible();
}

test('deux conjoints mettent en route le foyer et obtiennent leurs virements', async ({
  page,
  browser,
}) => {
  test.slow();

  // 1. Camille crée le foyer.
  await page.goto('/');
  await signIn(page);
  await page.getByLabel('Votre prénom').fill('Camille');
  await page.getByRole('button', { name: 'Créer notre foyer' }).click();
  await expect(page.getByRole('heading', { name: 'Budget du mois' })).toBeVisible();

  // 2. Camille invite Dominique.
  await page.getByRole('link', { name: 'Inviter mon conjoint' }).click();
  await page.getByRole('button', { name: 'Créer un lien d’invitation' }).click();
  const link = await page.getByLabel('Lien d’invitation').inputValue();
  expect(link).toMatch(/\?invitation=\w{20}$/);

  // 3. Dominique ouvre le lien, se connecte et rejoint le foyer.
  const other = await browser.newContext();
  const partner = await other.newPage();
  await partner.goto(link);
  await signIn(partner);
  await expect(
    partner.getByText('Camille vous invite à partager le budget du foyer.'),
  ).toBeVisible();
  await partner.getByLabel('Votre prénom').fill('Dominique');
  await partner.getByRole('button', { name: 'Rejoindre le foyer' }).click();
  await expect(partner.getByRole('heading', { name: 'Budget du mois' })).toBeVisible();

  // 4. Réglages du cas de référence, saisis par Camille (Dominique apparaît en temps réel).
  await nav(page, 'Réglages').click();
  await expect(page.getByRole('form', { name: 'Paramètres de Dominique' })).toBeVisible();
  await fill(page, 'Paramètres du foyer', {
    'Taux du foyer (%)': '4,8',
    'Épargne commune (€)': '200',
  });
  // La mensualité vient des prélèvements du prêt du mois précédent.
  const loanPattern = `ECH PRET ${String(Date.now())}${String(Math.random()).slice(2, 8)}`;
  await page.getByLabel(/Libellés des prélèvements du prêt/).fill(loanPattern);
  await page
    .getByRole('form', { name: 'Prêt immobilier' })
    .getByRole('button', { name: 'Enregistrer' })
    .click();
  await expect(page.getByText('Libellés du prêt enregistrés.')).toBeVisible();
  await addLoanDebit(loanPattern, 1400);
  await fill(page, 'Paramètres de Camille', { 'Taux individualisé (%)': '6' });
  await fill(page, 'Paramètres de Dominique', { 'Taux individualisé (%)': '3' });

  // 5. Revenus du mois précédent.
  await nav(page, 'Revenus').click();
  await fill(page, 'Revenus de Camille', {
    'Salaire versé (€)': '3000',
    'Base de l’impôt prélevé (€)': '2800',
  });
  await fill(page, 'Revenus de Dominique', {
    'Salaire versé (€)': '2000',
    'Base de l’impôt prélevé (€)': '2200',
  });

  // 6. Charges : C = 1 500 dont 40 payés par Dominique, perso 200 et 100.
  await addCharge(page, { label: 'Courses', amount: '1460', category: 'Vie courante' });
  await addCharge(page, {
    label: 'Mutuelle famille',
    amount: '40',
    payer: 'Dominique',
    category: 'Banque & santé',
  });
  await addCharge(page, {
    label: 'Transport',
    amount: '200',
    owner: 'Camille',
    category: 'Vie courante',
  });
  await addCharge(page, {
    label: 'Sport',
    amount: '100',
    owner: 'Dominique',
    category: 'Vie courante',
  });

  // 7. Les virements du cas de référence, chez les deux conjoints (temps réel).
  for (const p of [page, partner]) {
    await nav(p, 'Accueil').click();
    const virements = p.getByRole('region', { name: 'Virements vers le compte joint' });
    await expect(virements).toContainText(/1\s980,00\s€/);
    await expect(virements).toContainText(/1\s080,00\s€/);
    await expect(p.getByRole('region', { name: 'Reste à vivre' })).toContainText(/820,00\s€/);
  }

  await partner.getByRole('link', { name: 'Voir le détail du calcul' }).click();
  await expect(partner.getByText(/Dominique lui doit 226,40\s€ de plus/)).toBeVisible();
  await other.close();
});
