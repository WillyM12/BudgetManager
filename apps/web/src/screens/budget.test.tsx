import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HID, MemoryRepository, referenceHousehold, UID_A, UID_B } from '../test/memoryRepository';
import { renderApp } from '../test/renderApp';

const camille = { uid: UID_A, displayName: 'Camille Durand' };

/** Texte d'un élément, espaces insécables ramenées à des espaces simples. */
const text = (element: HTMLElement) => element.textContent.replace(/\s/g, ' ');

/** Montant au format français, espaces insécables compris. */
const euro = (text: string) => new RegExp(text.replace(/ /g, '\\s'));

beforeEach(() => {
  // Décembre 2026 : budget financé par les salaires de novembre.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-15T12:00:00'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('accueil', () => {
  it('masque les alertes de charges, pour les deux membres, et les réaffiche', async () => {
    const repository = referenceHousehold();
    const data = repository.data.get(HID);
    const starting = (id: string, label: string) => ({
      id,
      label,
      categoryId: 'cat-1',
      periodicity: 'monthly' as const,
      owner: 'common' as const,
      payer: 'joint' as const,
      versions: [{ from: '2026-12' as const, amount: 0 }],
    });
    if (data) {
      repository.data.set(HID, {
        ...data,
        charges: [...data.charges, starting('box', 'Box'), starting('eau', 'Eau')],
      });
    }
    renderApp({ repository, user: camille });

    const carte = screen.getByRole('region', { name: 'À surveiller' });
    expect(within(carte).getByText('Nouvelle charge : Box')).toBeVisible();
    await userEvent.click(
      within(carte).getByRole('button', { name: 'Masquer « Nouvelle charge : Box »' }),
    );
    expect(within(carte).queryByText('Nouvelle charge : Box')).toBeNull();
    expect(within(carte).getByText(/1 alerte masquée/)).toBeVisible();
    expect(repository.households.get(HID)?.dismissedAlerts).toEqual(['starts:box:2026-12']);
    // Une seule alerte masquable restante : pas de « Tout masquer ».
    expect(within(carte).queryByRole('button', { name: 'Tout masquer' })).toBeNull();

    await userEvent.click(within(carte).getByRole('button', { name: 'Réafficher' }));
    expect(within(carte).getByText('Nouvelle charge : Box')).toBeVisible();
    await userEvent.click(within(carte).getByRole('button', { name: 'Tout masquer' }));
    expect(within(carte).getByText('Rien à signaler pour ce mois.')).toBeVisible();
    expect(within(carte).getByText(/2 alertes masquées/)).toBeVisible();
  });

  it('affiche les virements et le reste à vivre du cas de référence', () => {
    renderApp({ repository: referenceHousehold(), user: camille });

    const virements = screen.getByRole('region', { name: 'Virements vers le compte joint' });
    expect(within(virements).getByText(euro('1 980,00 €'))).toBeVisible();
    expect(within(virements).getByText(euro('1 080,00 €'))).toBeVisible();
    expect(within(virements).getByText(euro('Paiements directs −40,00 €'))).toBeVisible();

    const reste = screen.getByRole('region', { name: 'Reste à vivre' });
    expect(within(reste).getByText(euro('820,00 €'))).toBeVisible();
    expect(within(reste).getByText('Pour chacun de vous deux, après charges perso')).toBeVisible();
    expect(screen.getByText('Rien à signaler pour ce mois.')).toBeVisible();
  });

  it('change de mois et signale les salaires estimés', async () => {
    renderApp({ repository: referenceHousehold(), user: camille });
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));

    expect(screen.getByText('Budget de janvier 2027')).toBeVisible();
    expect(screen.getByText('Salaire de Camille estimé')).toBeVisible();
    expect(screen.getByText('Salaire de Dominique estimé')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Revenir au mois en cours' }));
    expect(screen.getByText('Budget de décembre 2026')).toBeVisible();
  });

  it('signale les salaires manquants et les alertes du calcul', async () => {
    const repository = referenceHousehold();
    await repository.saveCharge(HID, {
      id: 'travaux',
      label: 'Gros travaux',
      categoryId: 'cat-0',
      periodicity: 'monthly',
      owner: { memberId: UID_A },
      payer: 'joint',
      versions: [{ from: '2026-10', to: '2026-10', amount: 9000 }],
    });
    renderApp({ repository, user: camille });
    await userEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));

    expect(screen.getByText('Salaire de Camille à saisir')).toBeVisible();
    expect(screen.getByText('Aucun revenu ce mois-ci')).toBeVisible();
    expect(screen.getByText('Dernier mois : Gros travaux')).toBeVisible();
    expect(screen.getByText('Nouvelle charge : Gros travaux')).toBeVisible();
    expect(screen.getAllByText('Équilibre impossible par l’emprunt seul').length).toBeGreaterThan(
      0,
    );
  });

  it('guide la mise en route tant que les réglages manquent', async () => {
    const repository = new MemoryRepository();
    const hid = await repository.createHousehold(UID_A, 'Camille');
    const invitation = await repository.createInvitation(hid, UID_A, 'Camille');
    await repository.joinHousehold(invitation, UID_B, 'Dominique');
    renderApp({ repository, user: camille });

    expect(screen.getByText(/les paramètres du foyer/)).toBeVisible();
    expect(screen.getByText(/les paramètres de Dominique/)).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Compléter les réglages' }));
    expect(screen.getByRole('heading', { name: 'Réglages' })).toBeVisible();
  });
});

describe('détail du calcul', () => {
  it('décompose les virements et constate la dette du mois', async () => {
    renderApp({ repository: referenceHousehold(), user: camille });
    await userEvent.click(screen.getByRole('link', { name: 'Voir le détail du calcul' }));

    const table = screen.getByRole('table');
    const row = (label: string) =>
      within(table).getByRole('rowheader', { name: label }).closest('tr') as HTMLElement;
    expect(row('Prorata')).toHaveTextContent(/60\s%.*40\s%/);
    expect(row('Compensation d’impôt')).toHaveTextContent(euro('\\+33,60 €.*-33,60 €'));
    expect(row('Part d’emprunt')).toHaveTextContent(euro('926,40 €.*473,60 €'));
    expect(row('en % de la mensualité')).toHaveTextContent(euro('66,17 %.*33,83 %'));
    expect(row('Virement')).toHaveTextContent(euro('1 980,00 €.*1 080,00 €'));
    expect(row('Reste à vivre')).toHaveTextContent(euro('820,00 €.*820,00 €'));
    expect(screen.getByText(euro('Dominique lui doit 226,40 € de plus'))).toBeVisible();
    expect(screen.getByText(euro('3 100,00 €'))).toBeVisible();

    await userEvent.click(screen.getByRole('link', { name: 'Retour' }));
    expect(screen.getByRole('heading', { name: 'Budget du mois' })).toBeVisible();
  });

  it('indique quand le calcul n’est pas possible', async () => {
    const repository = new MemoryRepository();
    await repository.createHousehold(UID_A, 'Camille');
    renderApp({ repository, path: '/detail', user: camille });
    expect(screen.getByText(/pas encore possible/)).toBeVisible();
  });
});

describe('revenus', () => {
  it('saisit le salaire de décembre pour le budget de janvier', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/revenus',
      user: camille,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));

    expect(
      screen.getByText(/Le salaire versé en décembre 2026 finance le budget de janvier 2027/),
    ).toBeVisible();
    const form = screen.getByRole('form', { name: 'Revenus de Camille' });
    expect(within(form).getByText(/Pas encore saisi/)).toBeVisible();

    await userEvent.type(within(form).getByLabelText('Salaire versé (€)'), '3 100,50');
    const base = within(form).getByLabelText('Base de l’impôt prélevé (€)');
    expect(base).toHaveAccessibleDescription(/colonne Base/);
    await userEvent.type(base, '2900');
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }));

    expect(within(form).getByRole('status')).toHaveTextContent('Revenus de Camille enregistrés');
    expect(repository.data.get(HID)?.incomes).toContainEqual({
      memberId: UID_A,
      month: '2026-12',
      salary: 3100.5,
      taxableIncome: 2900,
      mealVoucherCount: 0,
    });
  });

  it('ne demande pas la base de l’impôt en taux individualisés, et garde celle déjà saisie', async () => {
    const repository = referenceHousehold();
    const data = repository.data.get(HID);
    if (data) {
      repository.data.set(HID, {
        ...data,
        householdSettings: [
          ...data.householdSettings,
          {
            from: '2026-12',
            householdTaxRate: 0.048,
            loanPayment: 1400,
            commonSavings: 200,
            taxMode: 'individual',
          },
        ],
      });
    }
    renderApp({ repository, path: '/revenus', user: camille });

    expect(screen.getByText(/la base de l’impôt n’est pas demandée/)).toBeVisible();
    expect(screen.queryByText(/colonne Base/)).toBeNull();
    const form = screen.getByRole('form', { name: 'Revenus de Camille' });
    expect(within(form).queryByLabelText('Base de l’impôt prélevé (€)')).toBeNull();

    const salary = within(form).getByLabelText('Salaire versé (€)');
    await userEvent.clear(salary);
    await userEvent.type(salary, '3200');
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.data.get(HID)?.incomes).toContainEqual({
      memberId: UID_A,
      month: '2026-11',
      salary: 3200,
      taxableIncome: 2800,
      mealVoucherCount: 0,
    });

    // Un mois sans saisie : base à 0, sans effet sur le calcul.
    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    const next = screen.getByRole('form', { name: 'Revenus de Camille' });
    await userEvent.type(within(next).getByLabelText('Salaire versé (€)'), '3100');
    await userEvent.click(within(next).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.data.get(HID)?.incomes).toContainEqual({
      memberId: UID_A,
      month: '2026-12',
      salary: 3100,
      taxableIncome: 0,
      mealVoucherCount: 0,
    });
  });

  it('refuse une saisie invalide', async () => {
    renderApp({ repository: referenceHousehold(), path: '/revenus', user: camille });
    const form = screen.getByRole('form', { name: 'Revenus de Dominique' });
    const salary = within(form).getByLabelText('Salaire versé (€)');
    await userEvent.clear(salary);
    await userEvent.type(salary, 'beaucoup');
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }));
    expect(salary).toHaveAttribute('aria-invalid', 'true');
    expect(within(form).getByText('Montant invalide.')).toBeVisible();
  });

  it('affiche le badge du plus haut revenu', () => {
    renderApp({ repository: referenceHousehold(), path: '/revenus', user: camille });
    const form = screen.getByRole('form', { name: 'Revenus de Camille' });
    expect(within(form).getByText('Plus haut revenu')).toBeVisible();
  });

  it('gère les tickets resto et le solde de la carte', async () => {
    const repository = referenceHousehold();
    await repository.saveMemberSettings(HID, {
      from: '2026-12',
      memberId: UID_A,
      individualTaxRate: 0.06,
      mealVoucherValue: 10,
      mealVoucherEmployerShare: 0.6,
    });
    await repository.saveIncome(HID, {
      memberId: UID_A,
      month: '2026-10',
      salary: 3000,
      taxableIncome: 2800,
      mealVoucherCount: 0,
      mealVoucherCardBalance: 35,
    });
    renderApp({ repository, path: '/revenus', user: camille });

    const form = screen.getByRole('form', { name: 'Revenus de Camille' });
    await userEvent.type(within(form).getByLabelText('Tickets resto reçus (nombre)'), '18');
    expect(within(form).getByText(euro('108,00 €'))).toBeVisible(); // part employeur 60 %
    expect(within(form).getByText(euro('3 180,00 €'))).toBeVisible(); // revenu du mois
    await userEvent.type(within(form).getByLabelText('Solde de la carte en fin de mois (€)'), '42');
    expect(within(form).getByText(euro('173,00 €'))).toBeVisible(); // 35 + 180 − 42

    await userEvent.clear(within(form).getByLabelText('Solde de la carte en fin de mois (€)'));
    await userEvent.type(
      within(form).getByLabelText('Solde de la carte en fin de mois (€)'),
      '500',
    );
    expect(within(form).getByText(/vérifiez la saisie/)).toBeVisible();
    await userEvent.clear(within(form).getByLabelText('Solde de la carte en fin de mois (€)'));
    await userEvent.type(within(form).getByLabelText('Solde de la carte en fin de mois (€)'), '42');
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }));

    expect(repository.data.get(HID)?.incomes).toContainEqual(
      expect.objectContaining({
        month: '2026-11',
        mealVoucherCount: 18,
        mealVoucherCardBalance: 42,
      }),
    );
    // Le virement de Camille baisse de la valeur des tickets.
    await userEvent.click(screen.getByRole('link', { name: 'Accueil' }));
    expect(screen.getByText(euro('Tickets resto −180,00 €'))).toBeVisible();
  });

  it('refuse un nombre de tickets non entier', async () => {
    const repository = referenceHousehold();
    await repository.saveMemberSettings(HID, {
      from: '2026-12',
      memberId: UID_A,
      individualTaxRate: 0.06,
      mealVoucherValue: 10,
      mealVoucherEmployerShare: 0,
    });
    renderApp({ repository, path: '/revenus', user: camille });
    const form = screen.getByRole('form', { name: 'Revenus de Camille' });
    await userEvent.type(within(form).getByLabelText('Tickets resto reçus (nombre)'), '2,5');
    await userEvent.type(within(form).getByLabelText('Solde de la carte en fin de mois (€)'), 'x');
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }));
    expect(within(form).getByText('Nombre entier attendu.')).toBeVisible();
    expect(within(form).getAllByText('Montant invalide.')).toHaveLength(1);
  });
});

describe('charges', () => {
  it('montre où vont les revenus du mois, puis les charges communes par catégorie', async () => {
    renderApp({ repository: referenceHousehold(), path: '/charges', user: camille });

    const carte = screen.getByRole('region', { name: 'Où vont vos revenus' });
    // Disponible : 3 000 + 2 000 + 40 de mutuelle prélevée sur le salaire.
    expect(within(carte).getByText(euro('5 040,00 €'))).toBeVisible();
    const parts = within(
      within(carte).getByRole('list', { name: 'Répartition des revenus du mois' }),
    ).getAllByRole('listitem');
    expect(parts.map(text)).toEqual([
      'Charges communes1 500,00 €29,8 %',
      'Emprunt1 400,00 €27,8 %',
      'Épargne commune200,00 €4 %',
      'Charges perso300,00 €6 %',
      'Reste à vivre1 640,00 €32,5 %',
    ]);
    const categories = within(
      within(carte).getByRole('list', { name: 'Charges communes par catégorie' }),
    ).getAllByRole('listitem');
    expect(categories.map(text)).toEqual([
      'Vie courante1 100,00 € 73,3 %',
      'Logement360,00 € 24 %',
      'Banque & santé40,00 € 2,7 %',
    ]);

    // Vue d'un membre : pas de répartition du foyer.
    const segments = screen.getByRole('radiogroup', { name: 'Charges de' });
    await userEvent.click(within(segments).getByRole('radio', { name: 'Camille' }));
    expect(screen.queryByRole('region', { name: 'Où vont vos revenus' })).toBeNull();
  });

  it('ne répartit rien quand les charges dépassent les revenus', () => {
    const repository = referenceHousehold();
    const data = repository.data.get(HID);
    if (data) {
      repository.data.set(HID, {
        ...data,
        householdSettings: [
          { from: '2026-01', householdTaxRate: 0.048, loanPayment: 9000, commonSavings: 200 },
        ],
      });
    }
    renderApp({ repository, path: '/charges', user: camille });

    const carte = screen.getByRole('region', { name: 'Où vont vos revenus' });
    expect(within(carte).getByText(/dépassent les revenus du mois/)).toBeVisible();
  });

  it('invite à saisir les revenus quand ils manquent', () => {
    const repository = referenceHousehold();
    const data = repository.data.get(HID);
    if (data) repository.data.set(HID, { ...data, incomes: [] });
    renderApp({ repository, path: '/charges', user: camille });

    const carte = screen.getByRole('region', { name: 'Où vont vos revenus' });
    expect(within(carte).getByText(/une fois les revenus de décembre 2026 saisis/)).toBeVisible();
    expect(within(carte).getByRole('link', { name: 'Saisir les revenus' })).toBeVisible();
  });

  it('liste les charges du mois par catégorie, avec leurs notes', async () => {
    renderApp({ repository: referenceHousehold(), path: '/charges', user: camille });

    const totalRow = screen.getByText('Total du mois').parentElement as HTMLElement;
    expect(within(totalRow).getByText(euro('1 500,00 €'))).toBeVisible();
    const logement = screen.getByRole('region', { name: 'Logement' });
    expect(within(logement).getByText(euro('4 320,00 €/an lissés'))).toBeVisible();
    const banque = screen.getByRole('region', { name: 'Banque & santé' });
    expect(within(banque).getByText('Payée directement par Dominique')).toBeVisible();

    const segments = screen.getByRole('radiogroup', { name: 'Charges de' });
    await userEvent.click(within(segments).getByRole('radio', { name: 'Dominique' }));
    expect(screen.getByText('Sport')).toBeVisible();
    expect(screen.queryByText('Courses')).toBeNull();
  });

  it('ajoute une charge commune payée par un membre', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/charges',
      user: camille,
    });
    await userEvent.click(screen.getByRole('link', { name: '+ Ajouter une charge' }));

    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    expect(screen.getByText('Indiquez un libellé.')).toBeVisible();
    expect(screen.getByText('Montant positif attendu.')).toBeVisible();

    await userEvent.type(screen.getByLabelText('Libellé'), 'Assurance habitation');
    await userEvent.click(screen.getByRole('radio', { name: 'Annuelle' }));
    await userEvent.type(screen.getByLabelText('Montant annuel (€)'), '360');
    const payer = screen.getByRole('radiogroup', { name: 'Payée depuis' });
    await userEvent.click(within(payer).getByRole('radio', { name: 'Camille' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Logement' }));
    await userEvent.type(
      screen.getByLabelText('Reconnaître sur le relevé (facultatif)'),
      ' PRLV ASSUR ',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));

    expect(screen.getByRole('heading', { name: 'Charges' })).toBeVisible();
    const saved = repository.data.get(HID)?.charges.find((c) => c.label === 'Assurance habitation');
    expect(saved).toMatchObject({
      periodicity: 'yearly',
      owner: 'common',
      payer: { memberId: UID_A },
      categoryId: 'cat-0',
      bankPattern: 'PRLV ASSUR',
      versions: [{ from: '2026-12', amount: 360 }],
    });
    expect(screen.getByText('Assurance habitation')).toBeVisible();
  });

  it('crée une catégorie depuis le formulaire', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/charges/nouvelle',
      user: camille,
    });
    await userEvent.click(screen.getByRole('button', { name: '+ Nouvelle catégorie' }));
    await userEvent.type(screen.getByLabelText('Nom de la catégorie'), 'Animaux');
    await userEvent.click(screen.getByRole('button', { name: 'Créer' }));
    expect(screen.getByRole('radio', { name: 'Animaux' })).toHaveAttribute('aria-checked', 'true');
    expect(repository.data.get(HID)?.categories.map((c) => c.name)).toContain('Animaux');
  });

  it('change un montant à partir d’un mois sans toucher aux mois passés', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/charges',
      user: camille,
    });
    await userEvent.click(screen.getByRole('button', { name: /Courses/ }));

    expect(screen.getByRole('heading', { name: 'Courses' })).toBeVisible();
    await userEvent.type(screen.getByLabelText('Nouveau montant (€, facultatif)'), '1200');
    const from = screen.getByLabelText('À partir de');
    await userEvent.clear(from);
    await userEvent.type(from, '2027-01');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));

    expect(repository.data.get(HID)?.charges.find((c) => c.id === 'courses')?.versions).toEqual([
      { from: '2026-01', to: '2026-12', amount: 1100 },
      { from: '2027-01', amount: 1200 },
    ]);
  });

  it('change qui porte et qui paie une charge à partir d’un mois, sans toucher au passé', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/charges/mutuelle',
      user: camille,
    });
    // La mutuelle familiale, payée par Dominique, devient celle de Camille seul.
    await userEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Charge de' })).getByRole('radio', {
        name: 'Camille',
      }),
    );
    await userEvent.type(screen.getByLabelText('Nouveau montant (€, facultatif)'), '25');
    const from = screen.getByLabelText('À partir de');
    await userEvent.clear(from);
    await userEvent.type(from, '2027-03');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));

    const charges = repository.data.get(HID)?.charges.filter((c) => c.label === 'Mutuelle famille');
    expect(charges).toEqual([
      expect.objectContaining({
        id: 'mutuelle',
        owner: 'common',
        payer: { memberId: UID_B },
        versions: [{ from: '2026-01', to: '2027-02', amount: 40 }],
      }),
      expect.objectContaining({
        owner: { memberId: UID_A },
        payer: 'joint',
        versions: [{ from: '2027-03', amount: 25 }],
      }),
    ]);
  });

  it('passe une charge annuelle en mensuelle, avec son nouveau montant', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/charges/energie',
      user: camille,
    });
    const from = screen.getByLabelText('À partir de');
    await userEvent.clear(from);
    await userEvent.type(from, '2026-01');
    await userEvent.click(screen.getByRole('radio', { name: 'Mensuelle' }));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    expect(screen.getByText('Indiquez le montant mensuel à partir de ce mois.')).toBeVisible();

    await userEvent.type(screen.getByLabelText('Nouveau montant mensuel (€)'), '350');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    // Depuis son premier mois : la charge est modifiée sur place.
    expect(repository.data.get(HID)?.charges.find((c) => c.label === 'Énergie')).toEqual(
      expect.objectContaining({
        id: 'energie',
        periodicity: 'monthly',
        versions: [{ from: '2026-01', amount: 350 }],
      }),
    );
  });

  it('termine une charge puis la rouvre', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/charges/courses',
      user: camille,
    });
    await userEvent.type(screen.getByLabelText('Dernier mois (facultatif)'), '2027-03');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    const versions = () =>
      repository.data.get(HID)?.charges.find((c) => c.id === 'courses')?.versions;
    expect(versions()).toEqual([{ from: '2026-01', to: '2027-03', amount: 1100 }]);
    expect(screen.getByText('Jusqu’à mars 2027')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: /Courses/ }));
    expect(screen.getByText('De janvier 2026 à mars 2027')).toBeVisible();
    await userEvent.clear(screen.getByLabelText('Dernier mois (facultatif)'));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    expect(versions()).toEqual([{ from: '2026-01', amount: 1100 }]);
  });

  it('refuse un dernier mois avant le début de la charge', async () => {
    renderApp({ repository: referenceHousehold(), path: '/charges/courses', user: camille });
    await userEvent.type(screen.getByLabelText('Dernier mois (facultatif)'), '2025-03');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    expect(screen.getByText('Le dernier mois doit suivre le premier.')).toBeVisible();
  });

  it('modifie une charge ponctuelle et la supprime après confirmation', async () => {
    const repository = referenceHousehold();
    await repository.saveCharge(HID, {
      id: 'cadeau',
      label: 'Cadeau',
      categoryId: 'cat-1',
      periodicity: 'once',
      owner: 'common',
      payer: 'joint',
      versions: [{ from: '2026-12', amount: 80 }],
    });
    renderApp({ repository, path: '/charges/cadeau', user: camille });

    expect(screen.getByText('Charge ponctuelle')).toBeVisible();
    const amount = screen.getByLabelText('Montant (€)');
    await userEvent.clear(amount);
    await userEvent.type(amount, '95');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer la charge' }));
    expect(repository.data.get(HID)?.charges.find((c) => c.id === 'cadeau')?.versions).toEqual([
      { from: '2026-12', amount: 95 },
    ]);

    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    await userEvent.click(screen.getByRole('button', { name: /Cadeau/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la charge' }));
    expect(repository.data.get(HID)?.charges.some((c) => c.id === 'cadeau')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer la charge' }));
    expect(repository.data.get(HID)?.charges.some((c) => c.id === 'cadeau')).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('liste les charges hors du mois', async () => {
    const repository = referenceHousehold();
    await repository.saveCharge(HID, {
      id: 'nounou',
      label: 'Assistante maternelle',
      categoryId: 'cat-2',
      periodicity: 'monthly',
      owner: 'common',
      payer: 'joint',
      versions: [{ from: '2027-02', amount: 600 }],
    });
    renderApp({ repository, path: '/charges', user: camille });
    await userEvent.click(screen.getByText('Hors de ce mois (1)'));
    expect(screen.getByText('À partir de février 2027')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /Assistante maternelle/ }));
    expect(screen.getByRole('heading', { name: 'Assistante maternelle' })).toBeVisible();
  });

  it('signale une charge introuvable', () => {
    renderApp({ repository: referenceHousehold(), path: '/charges/inconnue', user: camille });
    expect(screen.getByText('Cette charge n’existe plus.')).toBeVisible();
  });
});

describe('réglages', () => {
  it('enregistre les paramètres datés du foyer et d’un membre', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/reglages',
      user: camille,
    });

    const foyer = screen.getByRole('form', { name: 'Paramètres du foyer' });
    expect(within(foyer).getByLabelText('Taux du foyer (%)')).toHaveValue('4,8');
    // La mensualité ne se saisit pas : elle est gardée telle quelle.
    const loan = within(foyer).getByLabelText('Mensualité d’emprunt');
    expect(loan).toHaveAttribute('readonly');
    expect((loan as HTMLInputElement).value).toMatch(euro('1 400,00 €'));
    expect(loan).toHaveAccessibleDescription(/Saisissez les libellés du prêt/);
    const savings = within(foyer).getByLabelText('Épargne commune (€)');
    await userEvent.clear(savings);
    await userEvent.type(savings, '250');
    await userEvent.click(within(foyer).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.data.get(HID)?.householdSettings).toContainEqual({
      from: '2026-12',
      householdTaxRate: 0.048,
      loanPayment: 1400,
      commonSavings: 250,
    });

    const membre = screen.getByRole('form', { name: 'Paramètres de Dominique' });
    const rate = within(membre).getByLabelText('Taux individualisé (%)');
    await userEvent.clear(rate);
    await userEvent.type(rate, '3,5');
    await userEvent.click(within(membre).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.data.get(HID)?.memberSettings).toContainEqual(
      expect.objectContaining({ from: '2026-12', memberId: UID_B, individualTaxRate: 0.035 }),
    );
    expect(within(membre).getByRole('status')).toHaveTextContent(
      'Paramètres de Dominique enregistrés',
    );
  });

  it('passe aux taux individualisés : plus de compensation d’impôt', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/reglages',
      user: camille,
    });
    const foyer = screen.getByRole('form', { name: 'Paramètres du foyer' });
    await userEvent.click(within(foyer).getByRole('radio', { name: 'Taux individualisés' }));
    expect(within(foyer).queryByLabelText('Taux du foyer (%)')).toBeNull();
    await userEvent.click(within(foyer).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.data.get(HID)?.householdSettings).toContainEqual({
      from: '2026-12',
      householdTaxRate: 0.048,
      taxMode: 'individual',
      loanPayment: 1400,
      commonSavings: 200,
    });
    expect(screen.getByText(/Depuis décembre 2026 : taux individualisés/)).toBeInTheDocument();

    // Les virements ne bougent pas ; la compensation de 33,60 € (2 800 × 1,2 %) disparaît
    // et la part d'emprunt de Camille remonte d'autant (926,40 + 33,60).
    await userEvent.click(screen.getAllByRole('link', { name: 'Accueil' })[0] as HTMLElement);
    await userEvent.click(screen.getByRole('link', { name: 'Voir le détail du calcul' }));
    const table = screen.getByRole('table');
    const row = (label: string) =>
      within(table).getByRole('rowheader', { name: label }).closest('tr') as HTMLElement;
    expect(row('Compensation d’impôt')).toHaveTextContent(/0,00\s€.*0,00\s€/);
    expect(row('Part d’emprunt')).toHaveTextContent(euro('960,00 €.*440,00 €'));
    expect(row('Virement')).toHaveTextContent(euro('1 980,00 €.*1 080,00 €'));
  });

  it('refuse des paramètres invalides', async () => {
    renderApp({ repository: referenceHousehold(), path: '/reglages', user: camille });
    const foyer = screen.getByRole('form', { name: 'Paramètres du foyer' });
    await userEvent.clear(within(foyer).getByLabelText('Taux du foyer (%)'));
    await userEvent.clear(within(foyer).getByLabelText('Valables à partir de'));
    await userEvent.click(within(foyer).getByRole('button', { name: 'Enregistrer' }));
    expect(within(foyer).getByText('Taux en % attendu.')).toBeVisible();
    expect(within(foyer).getByText('Mois attendu.')).toBeVisible();

    const membre = screen.getByRole('form', { name: 'Paramètres de Camille' });
    const employer = within(membre).getByLabelText('Part employeur (%)');
    await userEvent.clear(employer);
    await userEvent.type(employer, '150');
    await userEvent.click(within(membre).getByRole('button', { name: 'Enregistrer' }));
    expect(within(membre).getByText('Pourcentage attendu.')).toBeVisible();
  });

  it('gère les catégories : ajout, renommage, ordre et archivage', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/reglages',
      user: camille,
    });
    const categories = () =>
      [...(repository.data.get(HID)?.categories ?? [])].sort((a, b) => a.order - b.order);

    await userEvent.type(screen.getByLabelText('Nouvelle catégorie'), 'Animaux');
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(categories().at(-1)?.name).toBe('Animaux');

    const name = screen.getByLabelText('Nom de la catégorie Enfant');
    await userEvent.clear(name);
    await userEvent.type(name, 'Enfants');
    await userEvent.tab();
    expect(categories().find((c) => c.id === 'cat-2')?.name).toBe('Enfants');

    await userEvent.click(screen.getByRole('button', { name: 'Monter Vie courante' }));
    expect(
      categories()
        .map((c) => c.name)
        .slice(0, 2),
    ).toEqual(['Vie courante', 'Logement']);

    await userEvent.click(screen.getByRole('button', { name: 'Archiver Crédits' }));
    expect(categories().find((c) => c.name === 'Crédits')?.archived).toBe(true);
    await userEvent.click(screen.getByText('Archivées (1)'));
    await userEvent.click(screen.getByRole('button', { name: 'Rétablir' }));
    expect(categories().find((c) => c.name === 'Crédits')?.archived).toBe(false);
  });

  it('crée un lien d’invitation tant que le conjoint n’a pas rejoint', async () => {
    const repository = new MemoryRepository();
    await repository.createHousehold(UID_A, 'Camille');
    const clipboard = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipboard },
      configurable: true,
    });
    renderApp({ repository, path: '/reglages', user: camille });

    await userEvent.click(screen.getByRole('button', { name: 'Créer un lien d’invitation' }));
    const link = await screen.findByLabelText('Lien d’invitation');
    expect((link as HTMLInputElement).value).toMatch(/\/\?invitation=code-/);
    await userEvent.click(screen.getByRole('button', { name: 'Partager le lien' }));
    expect(clipboard).toHaveBeenCalledWith((link as HTMLInputElement).value);
    expect(screen.getByRole('status')).toHaveTextContent('Lien copié.');
  });

  it('modifie le prénom affiché', async () => {
    const { repository } = renderApp({
      repository: referenceHousehold(),
      path: '/reglages',
      user: camille,
    });
    const input = screen.getByLabelText('Prénom affiché');
    await userEvent.clear(input);
    await userEvent.type(input, 'Cam');
    await userEvent.click(
      within(screen.getByRole('form', { name: 'Mon profil' })).getByRole('button', {
        name: 'Enregistrer',
      }),
    );
    expect(repository.households.get(HID)?.profiles[UID_A]?.firstName).toBe('Cam');
  });
});

describe('choix segmenté', () => {
  it('se pilote au clavier avec les flèches', async () => {
    renderApp({ repository: referenceHousehold(), path: '/charges', user: camille });
    const commun = screen.getByRole('radio', { name: 'Commun' });
    commun.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Camille' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Dominique' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await userEvent.keyboard('a');
    expect(screen.getByRole('radio', { name: 'Dominique' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });
});
