import type { BankConnection, BankTransaction, MonthClosing, MonthKey } from '@budget/core';
import { act, screen, within } from '@testing-library/react';
import { reportWriteError } from '../data/writeErrors';
import userEvent from '@testing-library/user-event';
import { HID, referenceHousehold, UID_A, UID_B } from '../test/memoryRepository';
import { renderApp } from '../test/renderApp';

const camille = { uid: UID_A, displayName: 'Camille Durand' };
const euro = (text: string) => new RegExp(text.replace(/ /g, '\\s'));

const connection: BankConnection = {
  status: 'active',
  accountName: 'Compte joint',
  ibanMasked: '•••• 0189',
  validUntil: '2027-06-20T09:00:00Z',
  lastSyncAt: '2026-12-15T07:00:00Z',
};

const tx = (id: string, date: string, label: string, amount: number): BankTransaction => ({
  id,
  date,
  label,
  amount,
  currency: 'EUR',
});

function household(bank: { connection?: BankConnection; transactions?: BankTransaction[] } = {}) {
  const repository = referenceHousehold();
  const data = repository.data.get(HID);
  if (data) {
    repository.data.set(HID, {
      ...data,
      bankConnections: bank.connection ? [bank.connection] : [],
      transactions: bank.transactions ?? [],
    });
  }
  return repository;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('opérations du compte joint', () => {
  it('listent les opérations du mois par jour, avec les totaux', () => {
    renderApp({
      repository: household({
        connection,
        transactions: [
          tx('a', '2026-12-03', 'CB SUPERMARCHE', -54.2),
          tx('b', '2026-12-03', 'CB BOULANGERIE', -4.8),
          tx('c', '2026-12-05', 'VIR CAMILLE', 1980),
          tx('d', '2026-11-28', 'CB NOVEMBRE', -12),
        ],
      }),
      path: '/operations',
      user: camille,
    });

    const hero = screen.getByRole('region', { name: 'Dépenses du mois' });
    expect(within(hero).getByText(euro('59,00 €'))).toBeVisible();
    expect(within(hero).getByText(euro('Entrées : 1 980,00 €'))).toBeVisible();
    expect(screen.getByText(/Synchronisé le/)).toBeVisible();

    const days = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(days).toEqual(['Dépenses du mois', 'samedi 5 décembre', 'jeudi 3 décembre']);
    const jeudi = screen.getByRole('region', { name: 'jeudi 3 décembre' });
    expect(
      within(jeudi)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual([
      expect.stringMatching(/^CB SUPERMARCHEÀ classer-54,20\s€$/),
      expect.stringMatching(/^CB BOULANGERIEÀ classer-4,80\s€$/),
    ]);
    expect(screen.getByText(euro('\\+1 980,00 €'))).toBeVisible();
    expect(screen.queryByText('CB NOVEMBRE')).toBeNull();
  });

  it('actualisent à la demande', async () => {
    const repository = household({ connection });
    const refresh = vi.fn(() => Promise.resolve());
    repository.bank = { connect: vi.fn(), refresh };
    renderApp({ repository, path: '/operations', user: camille });
    await userEvent.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(refresh).toHaveBeenCalledWith(HID);
    expect(screen.getByText('Aucune opération ce mois-ci.')).toBeVisible();
  });

  it('invitent à relier le compte s’il ne l’est pas', () => {
    renderApp({ repository: household(), path: '/operations', user: camille });
    expect(screen.getByText('Le compte joint n’est pas encore relié à l’appli.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Relier le compte joint' })).toHaveAttribute(
      'href',
      '/reglages',
    );
  });
});

describe('filtres des opérations', () => {
  const transactions = [
    tx('a', '2026-12-03', 'CB SUPERMARCHÉ', -54.2),
    tx('b', '2026-12-03', 'CB BOULANGERIE', -4.8),
    tx('c', '2026-12-05', 'VIR LIVRET EPARGNE', 300),
    tx('d', '2026-11-28', 'CB SUPERMARCHE NOV', -12),
  ];
  const listed = () => screen.queryAllByRole('listitem').map((li) => li.textContent);

  const status = (name: string) =>
    within(screen.getByRole('group', { name: 'Statut' })).getByRole('button', { name });
  const direction = (name: string) =>
    within(screen.getByRole('group', { name: 'Sens' })).getByRole('button', { name });
  const period = (name: string) =>
    within(screen.getByRole('group', { name: 'Période' })).getByRole('button', { name });

  it('cherchent, filtrent et se gardent au retour du classement', async () => {
    const repository = household({ connection, transactions });
    renderApp({ repository, path: '/operations', user: camille });

    const search = screen.getByRole('searchbox', { name: 'Rechercher dans les libellés' });
    await userEvent.type(search, 'supermarche');
    expect(listed()).toEqual([expect.stringMatching(/^CB SUPERMARCHÉ/)]);
    expect(
      within(screen.getByRole('region', { name: 'Dépenses filtrées' })).getByText(euro('54,20 €')),
    ).toBeVisible();

    // Sur des dates choisies, novembre compris ; l'étiquette résume la période.
    await userEvent.click(screen.getByRole('button', { name: 'Plus de filtres' }));
    await userEvent.click(period('Dates choisies'));
    expect(screen.getByLabelText('Du')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Au')).toHaveValue('2026-12-31');
    expect(
      screen.getByRole('button', { name: 'Retirer le filtre 1 déc. → 31 déc.' }),
    ).toBeVisible();
    await userEvent.click(period('Dates choisies'));
    await userEvent.clear(screen.getByLabelText('Du'));
    await userEvent.type(screen.getByLabelText('Du'), '2026-11-01');
    expect(listed()).toHaveLength(2);
    await userEvent.clear(screen.getByLabelText('Au'));
    expect(
      screen.getByRole('button', { name: 'Retirer le filtre Depuis le 1 nov.' }),
    ).toBeVisible();
    expect(listed()).toHaveLength(2);
    await userEvent.type(screen.getByLabelText('Au'), '2026-12-10');
    await userEvent.clear(screen.getByLabelText('Du'));
    expect(
      screen.getByRole('button', { name: 'Retirer le filtre Jusqu’au 10 déc.' }),
    ).toBeVisible();

    // Classer une opération puis revenir : les filtres sont toujours là.
    await userEvent.click(screen.getByRole('link', { name: /CB SUPERMARCHÉ/ }));
    await userEvent.click(screen.getByRole('radio', { name: 'Vie courante' }));
    await userEvent.click(screen.getByRole('checkbox', { name: /Créer une règle/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));
    expect(screen.getByRole('searchbox')).toHaveValue('supermarche');
    // La règle créée au classement a aussi classé l'achat de novembre.
    expect(listed()).toEqual([
      expect.stringMatching(/^CB SUPERMARCHÉVie courante/),
      expect.stringMatching(/^CB SUPERMARCHE NOVVie courante/),
    ]);

    await userEvent.click(screen.getByRole('button', { name: /Plus de filtres/ }));
    await userEvent.selectOptions(screen.getByLabelText('Catégorie ou charge'), 'Vie courante');
    await userEvent.click(status('Classées'));
    await userEvent.click(direction('Débits'));
    expect(screen.getByRole('button', { name: /Plus de filtres\s*3/ })).toBeVisible();
    expect(listed()).toHaveLength(2);
    await userEvent.click(direction('Crédits'));
    expect(screen.getByText('Aucune opération ne correspond aux filtres.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le filtre Crédits' }));
    expect(listed()).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le filtre Vie courante' }));
    await userEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');

    await userEvent.click(screen.getByRole('button', { name: 'Tout effacer' }));
    expect(screen.getByRole('region', { name: 'Dépenses du mois' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Tout effacer' })).toBeNull();
    expect(listed()).toHaveLength(3);
  });

  it('trient par statut et par charge, sur le mois ou la période', async () => {
    const repository = household({ connection, transactions });
    renderApp({ repository, path: '/operations?filtre=a-classer', user: camille });
    expect(listed()).toHaveLength(3);
    await userEvent.click(status('Ignorées'));
    expect(screen.getByText('Aucune opération ne correspond aux filtres.')).toBeVisible();
    await userEvent.click(status('Toutes'));
    await userEvent.click(screen.getByRole('button', { name: 'Plus de filtres' }));
    await userEvent.selectOptions(screen.getByLabelText('Catégorie ou charge'), 'Courses');
    expect(screen.getByText('Aucune opération ne correspond aux filtres.')).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText('Catégorie ou charge'), 'Toutes');
    await userEvent.click(direction('Tous'));

    // Tout classé : un message adapté au mois, puis à la période.
    await act(async () => {
      for (const t of transactions)
        await repository.classifyTransaction(HID, t.id, { kind: 'ignore' });
    });
    await userEvent.click(status('À classer (0)'));
    expect(screen.getByText('Tout est classé ce mois-ci.')).toBeVisible();
    await userEvent.click(period('Dates choisies'));
    expect(screen.getByText('Tout est classé sur la période.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Retirer le filtre 1 déc/ }));
    expect(period('Mois affiché')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(period('Mois affiché'));
    await userEvent.click(screen.getByRole('button', { name: /Plus de filtres/ }));
    expect(screen.queryByRole('group', { name: 'Sens' })).toBeNull();
    await userEvent.click(status('Toutes'));
    expect(listed()).toHaveLength(3);
  });

  it('nomment un poste disparu', () => {
    renderApp({
      repository: household({ connection, transactions }),
      path: '/operations?poste=charge:inconnue',
      user: camille,
    });
    expect(screen.getByRole('button', { name: 'Retirer le filtre Poste supprimé' })).toBeVisible();
  });
});

describe('classement des opérations', () => {
  it('classe une opération en créant une règle, qui reconnaît aussi les semblables', async () => {
    const repository = household({
      connection,
      transactions: [
        tx('a', '2026-12-03', 'CB SUPERMARCHE DU CENTRE 03/12', -54.2),
        tx('b', '2026-12-08', 'CB SUPERMARCHE DU CENTRE 08/12', -20),
        tx('c', '2026-12-05', 'VIR LIVRET EPARGNE', 1980),
      ],
    });
    renderApp({ repository, path: '/', user: camille });
    await userEvent.click(screen.getByRole('link', { name: 'Classer' }));
    expect(screen.getByRole('button', { name: 'À classer (3)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await userEvent.click(screen.getByRole('link', { name: /SUPERMARCHE DU CENTRE 03\/12/ }));
    // La règle se crée sur demande : la case n'est pas cochée d'office.
    const makeRule = screen.getByRole('checkbox', { name: /Créer une règle/ });
    expect(makeRule).not.toBeChecked();
    expect(screen.queryByLabelText('Le libellé contient')).toBeNull();
    await userEvent.click(makeRule);
    expect(screen.getByLabelText('Le libellé contient')).toHaveValue('SUPERMARCHE DU CENTRE');
    expect(screen.getByText(/2 opérations correspondent/)).toBeVisible();
    await userEvent.click(screen.getByRole('radio', { name: 'Vie courante' }));
    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));

    // Retour à la liste filtrée : les deux opérations semblables sont classées.
    expect(screen.getByRole('button', { name: 'À classer (1)' })).toBeVisible();
    expect(repository.data.get(HID)?.rules).toEqual([
      expect.objectContaining({
        pattern: 'SUPERMARCHE DU CENTRE',
        direction: 'any',
        target: { kind: 'category', id: 'cat-1' },
      }),
    ]);
    expect(repository.data.get(HID)?.transactions.some((t) => t.manual)).toBe(false);
  });

  it('ne propose que les charges communes du compte joint', async () => {
    const repository = household({
      connection,
      transactions: [tx('a', '2026-12-03', 'PRLV ABONNEMENT', -30)],
    });
    renderApp({ repository, path: '/operations/a', user: camille });
    await userEvent.click(screen.getByRole('radio', { name: 'Charge' }));
    const offered = within(screen.getByRole('radiogroup', { name: /charge/i }))
      .getAllByRole('radio')
      .map((r) => r.textContent);
    // Ni les charges perso (Transport, Sport) ni la mutuelle payée hors du compte joint.
    expect(offered).toEqual(['Courses', 'Énergie']);
  });

  it('ignore un mouvement interne à la main, sans règle', async () => {
    const repository = household({
      connection,
      transactions: [
        tx('c', '2026-12-05', 'VIR LIVRET EPARGNE', 1980),
        tx('d', '2026-12-06', 'CB PHARMACIE', -9),
      ],
    });
    renderApp({ repository, path: '/operations/c', user: camille });
    await userEvent.click(screen.getByRole('radio', { name: 'Ignorer' }));
    expect(screen.getByRole('checkbox', { name: /Créer une règle/ })).not.toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));

    const hero = screen.getByRole('region', { name: 'Dépenses du mois' });
    // Le virement ignoré ne compte plus dans les entrées.
    expect(within(hero).getByText(euro('Entrées : 0,00 €'))).toBeVisible();
    expect(screen.getByText('Ignorée')).toBeVisible();
    expect(repository.data.get(HID)?.transactions[0]?.manual).toEqual({ kind: 'ignore' });

    await userEvent.click(screen.getByRole('link', { name: /VIR LIVRET EPARGNE/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Retirer le classement manuel' }));
    expect(repository.data.get(HID)?.transactions[0]?.manual).toBeUndefined();
  });

  it('répartit un ticket entre plusieurs catégories, dont une nouvelle', async () => {
    const repository = household({
      connection,
      transactions: [tx('a', '2026-12-03', 'CB SUPERMARCHE 03/12', -84.27)],
    });
    renderApp({ repository, path: '/operations/a', user: camille });
    await userEvent.click(screen.getByRole('radio', { name: 'Répartir' }));
    expect(screen.queryByRole('checkbox', { name: /Créer une règle/ })).toBeNull();

    // Toute la somme va d'abord à la première part.
    expect(
      screen.getAllByLabelText('Montant (€)').map((i) => (i as HTMLInputElement).value),
    ).toEqual(['84,27', '']);
    await userEvent.selectOptions(screen.getByLabelText('Part 1'), 'Vie courante');
    const [first, second] = screen.getAllByLabelText('Montant (€)');
    await userEvent.clear(first as HTMLElement);
    await userEvent.type(first as HTMLElement, '64,27');
    await userEvent.type(second as HTMLElement, '15');
    expect(screen.getByText(euro('Reste à répartir : 5,00 €'))).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: '+ Nouvelle catégorie' }));
    await userEvent.type(screen.getByLabelText('Nom de la catégorie'), 'Autre');
    await userEvent.click(screen.getByRole('button', { name: 'Créer' }));
    expect(screen.getByLabelText('Part 2')).toHaveDisplayValue('Autre');

    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));
    expect(screen.getByRole('alert')).toHaveTextContent(euro('84,27 € au total'));

    await userEvent.click(screen.getByRole('button', { name: '+ Ajouter une part' }));
    expect(screen.getAllByLabelText('Montant (€)').at(-1)).toHaveValue('5');
    await userEvent.selectOptions(screen.getByLabelText('Part 3'), 'Enfant');
    expect(screen.getByText('Tout le montant est réparti.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));

    const autre = repository.data.get(HID)?.categories.find((c) => c.name === 'Autre');
    expect(repository.data.get(HID)?.transactions[0]?.manual).toEqual({
      kind: 'split',
      parts: [
        { target: { kind: 'category', id: 'cat-1' }, amount: 64.27 },
        { target: { kind: 'category', id: autre?.id }, amount: 15 },
        { target: { kind: 'category', id: 'cat-2' }, amount: 5 },
      ],
    });
    expect(
      screen.getByText(euro('Vie courante 64,27 € · Autre 15,00 € · Enfant 5,00 €')),
    ).toBeVisible();
  });

  it('ignore une part d’un ticket, qui ne compte plus dans les dépenses', async () => {
    const repository = household({
      connection,
      transactions: [tx('a', '2026-12-03', 'CB SUPERMARCHE 03/12', -84.27)],
    });
    renderApp({ repository, path: '/operations/a', user: camille });
    await userEvent.click(screen.getByRole('radio', { name: 'Répartir' }));
    await userEvent.selectOptions(screen.getByLabelText('Part 1'), 'Vie courante');
    const [first, second] = screen.getAllByLabelText('Montant (€)');
    await userEvent.clear(first as HTMLElement);
    await userEvent.type(first as HTMLElement, '64,27');
    await userEvent.type(second as HTMLElement, '20');
    await userEvent.selectOptions(screen.getByLabelText('Part 2'), 'Ignorer (ne compte pas)');
    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));

    const hero = screen.getByRole('region', { name: 'Dépenses du mois' });
    expect(within(hero).getByText(euro('64,27 €'))).toBeVisible();
    expect(screen.getByText(euro('Vie courante 64,27 € · Ignorée 20,00 €'))).toBeVisible();
    expect(repository.data.get(HID)?.transactions[0]?.manual).toEqual({
      kind: 'split',
      parts: [
        { target: { kind: 'category', id: 'cat-1' }, amount: 64.27 },
        { target: { kind: 'ignore' }, amount: 20 },
      ],
    });
  });

  it('liste les règles avec leur nombre d’opérations, et les supprime', async () => {
    const repository = household({
      connection,
      transactions: [tx('a', '2026-12-03', 'CB PHARMACIE', -9)],
    });
    const data = repository.data.get(HID);
    if (data) {
      repository.data.set(HID, {
        ...data,
        rules: [
          {
            id: 'r1',
            pattern: 'PHARMACIE',
            direction: 'debit',
            target: { kind: 'category', id: 'cat-1' },
          },
        ],
      });
    }
    renderApp({ repository, path: '/reglages', user: camille });
    const card = screen.getByRole('region', { name: 'Règles de classement' });
    expect(within(card).getByText(/débits seulement · 1 opération/)).toBeVisible();
    await userEvent.click(
      within(card).getByRole('button', { name: 'Supprimer la règle « PHARMACIE »' }),
    );
    expect(within(card).getByText(/Aucune règle pour l’instant/)).toBeVisible();
    // L'opération classée par la règle garde son classement.
    expect(repository.data.get(HID)?.transactions[0]?.manual).toEqual({
      kind: 'category',
      id: 'cat-1',
    });
  });
});

describe('virements des membres vers le compte joint', () => {
  const transfers = () =>
    household({
      connection,
      transactions: [
        tx('a', '2026-11-28', 'VIR M CAMILLE DURAND', 1500),
        tx('b', '2026-12-03', 'VIR M CAMILLE DURAND', 400),
        tx('c', '2026-12-27', 'VIR M CAMILLE DURAND', 1980),
        tx('d', '2026-12-02', 'VIR DOMINIQUE', 2000),
      ],
    });

  it('sont reconnus au prénom et rapprochés du virement attendu sur l’accueil', () => {
    renderApp({ repository: transfers(), path: '/', user: camille });
    const card = screen.getByRole('region', { name: 'Virements vers le compte joint' });
    // Attendu : 1 980 € et 1 080 € (voir budget.test.tsx).
    // Seul le plus gros virement de Camille compte ; les 400 € sont à classer.
    expect(
      within(card).getByText(euro('Reçu 1 500,00 € le 28 nov., il manque 480,00 €')),
    ).toBeVisible();
    expect(within(card).getByText(euro('✓ Reçu le 2 déc., 920,00 € en plus'))).toBeVisible();
    // Le virement du 27 finance janvier.
    expect(screen.getByRole('heading', { name: '1 opération à classer' })).toBeVisible();
  });

  it('se rattachent à la main à un autre mois de budget', async () => {
    const repository = transfers();
    renderApp({ repository, path: '/operations/c', user: camille });
    expect(
      screen.getByText('Reconnue à son libellé : Virement de Camille · budget de janvier 2027.'),
    ).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: /Créer une règle/ })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'décembre 2026' }));
    await userEvent.click(screen.getByRole('button', { name: 'Classer' }));
    expect(repository.data.get(HID)?.transactions[2]?.manual).toEqual({
      kind: 'transfer',
      memberId: UID_A,
      month: '2026-12',
    });

    await userEvent.click(screen.getByRole('link', { name: 'Accueil' }));
    // Un virement rattaché à la main compte toujours, en plus du principal.
    expect(screen.getByText(euro('✓ Reçu le 27 déc., 1 500,00 € en plus'))).toBeVisible();
  });

  it('se désactivent ou se précisent dans le profil', async () => {
    const repository = transfers();
    renderApp({ repository, path: '/reglages', user: camille });
    const field = screen.getByLabelText('Mot dans le libellé de mon virement');
    expect(field).toHaveValue('Camille');
    await userEvent.clear(field);
    await userEvent.type(field, 'CAMILLE DURAND BUDGET');
    await userEvent.click(
      within(screen.getByRole('form', { name: 'Mon profil' })).getByRole('button', {
        name: 'Enregistrer',
      }),
    );
    expect(repository.households.get(HID)?.profiles[UID_A]).toEqual({
      firstName: 'Camille',
      transferPattern: 'CAMILLE DURAND BUDGET',
    });
    // Le libellé ne contient plus le motif : les virements de Camille sont à classer.
    await userEvent.click(screen.getByRole('link', { name: 'Opérations' }));
    expect(screen.getByRole('button', { name: 'À classer (2)' })).toBeVisible();
  });
});

describe('prêt immobilier', () => {
  it('reconnaît ses prélèvements, qui fixent la mensualité du mois suivant', async () => {
    const repository = household({
      connection,
      transactions: [
        tx('p1', '2026-11-06', 'ECH PRET CAP+IN 0001 03', -1185.7),
        tx('p2', '2026-11-06', 'ECH PRET CAP+IN 0001 02', -258.13),
        tx('p3', '2026-12-05', 'ECH PRET CAP+IN 0001 03', -1185.7),
        tx('p4', '2026-12-05', 'ECH PRET CAP+IN 0001 06', -183.65),
      ],
    });
    renderApp({ repository, path: '/reglages', user: camille });
    const form = screen.getByRole('form', { name: 'Prêt immobilier' });
    await userEvent.type(
      within(form).getByLabelText(/Libellés des prélèvements du prêt/),
      'ECH PRET CAP+IN 0001 03{enter}ECH PRET CAP+IN 0001 02{enter}',
    );
    await userEvent.click(within(form).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.households.get(HID)?.loanPatterns).toEqual([
      'ECH PRET CAP+IN 0001 03',
      'ECH PRET CAP+IN 0001 02',
    ]);

    // La mensualité ne se saisit plus : celle des paramètres est gardée pour les mois sans prélèvement.
    const foyer = screen.getByRole('form', { name: 'Paramètres du foyer' });
    expect(within(foyer).getByLabelText('Mensualité d’emprunt')).toHaveAttribute('readonly');
    expect(within(foyer).getByLabelText('Mensualité d’emprunt')).toHaveAccessibleDescription(
      'Calculée d’après les prélèvements du prêt de novembre 2026.',
    );
    await userEvent.click(within(foyer).getByRole('button', { name: 'Enregistrer' }));
    expect(repository.data.get(HID)?.householdSettings.at(-1)).toMatchObject({
      from: '2026-12',
      loanPayment: 1400,
    });
    expect(screen.queryByText(/emprunt 1\s400,00/)).toBeNull();

    await userEvent.click(screen.getByRole('link', { name: 'Accueil' }));
    await userEvent.click(screen.getByRole('link', { name: 'Voir le bilan complet' }));
    const loan = screen.getByRole('region', { name: 'Prêt immobilier' });
    expect(within(loan).getByText(euro('/ 1 443,83 €'))).toBeVisible();
    expect(within(loan).getByText(euro('Reste 258,13 € à prélever'))).toBeVisible();
    expect(
      within(loan).getByText('Mensualité prévue : les prélèvements de novembre 2026.'),
    ).toBeVisible();

    await userEvent.click(screen.getByRole('link', { name: 'Accueil' }));
    await userEvent.click(screen.getByRole('link', { name: 'Voir le détail du calcul' }));
    expect(screen.getByText(euro('1 443,83 €'))).toBeVisible();
    expect(
      screen.getByText('Mensualité : les prélèvements du prêt de novembre 2026.'),
    ).toBeVisible();

    // Un autre prêt (06) n'est pas reconnu : il reste à classer.
    await userEvent.click(screen.getByRole('link', { name: 'Opérations' }));
    expect(screen.getByRole('button', { name: 'À classer (1)' })).toBeVisible();
    expect(screen.getAllByRole('link', { name: /Prêt immobilier/ })).toHaveLength(1);
  });
});

describe('bilan du mois', () => {
  const month = () =>
    household({
      connection,
      transactions: [
        {
          ...tx('a', '2026-12-03', 'CB SUPERMARCHE', -1180),
          manual: { kind: 'category', id: 'cat-1' },
        },
        {
          ...tx('b', '2026-12-04', 'PRLV ENERGIE', -4320),
          manual: { kind: 'charge', id: 'energie' },
        },
        tx('c', '2026-12-08', 'CB PHARMACIE', -17.9),
        { ...tx('d', '2026-12-02', 'VIR CAMILLE', 1980), manual: { kind: 'ignore' } },
        {
          ...tx('e', '2026-12-10', 'CB SUPERMARCHE', -84.27),
          manual: {
            kind: 'split',
            parts: [
              { target: { kind: 'category', id: 'cat-2' }, amount: 64.27 },
              { target: { kind: 'ignore' }, amount: 20 },
            ],
          },
        },
      ],
    });

  it('compare par catégorie le dépensé au prévu, et montre le reste à part', async () => {
    renderApp({ repository: month(), path: '/bilan', user: camille });

    const hero = screen.getByRole('region', { name: 'Dépensé ce mois' });
    expect(within(hero).getByText(euro('1 244,27 €'))).toBeVisible();
    expect(within(hero).getByText(euro('Prévu : 1 100,00 €'))).toBeVisible();
    expect(within(hero).getByText(/2 catégories au-delà/)).toBeVisible();

    const byCategory = screen.getByRole('region', { name: 'Par catégorie' });
    const lines = [...(within(byCategory).getAllByRole('list')[0]?.children ?? [])].map(
      (li) => li.textContent,
    );
    expect(lines).toEqual([
      expect.stringMatching(
        /^Vie courante1\s180,00\s€ \/ 1\s100,00\s€Dépassé de 80,00\s€DépasséCourses0,00\s€ \/ 1\s100,00\s€Autre1\s180,00\s€1 opération/,
      ),
      expect.stringMatching(
        /^Enfant64,27\s€ \/ 0,00\s€À prévoir dans les chargesSans budget1 opération/,
      ),
    ]);
    // Détail par charge : ce qui est classé dans la catégorie seule va dans « Autre ».
    // Sans charge (Enfant), rien à détailler.
    const detail = within(byCategory).getByRole('list', { name: 'Détail de Vie courante' });
    expect([...detail.children].map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Courses0,00\s€ \/ 1\s100,00\s€$/),
      expect.stringMatching(/^Autre1\s180,00\s€$/),
    ]);
    expect(
      within(byCategory).queryByRole('list', { name: 'Détail de Enfant' }),
    ).not.toBeInTheDocument();
    // Chaque catégorie déplie ses opérations, qui mènent à leur classement.
    await userEvent.click(
      within(byCategory).getByText(
        (_, el) => el?.tagName === 'SUMMARY' && el.textContent === '1 opération de Vie courante',
      ),
    );
    expect(
      within(byCategory).getByRole('link', { name: '3 déc. · CB SUPERMARCHE' }),
    ).toHaveAttribute('href', '/operations/a');
    expect(
      within(byCategory).getByRole('link', { name: '10 déc. · CB SUPERMARCHE' }),
    ).toHaveAttribute('href', '/operations/e');

    const yearly = screen.getByRole('region', { name: 'Charges annuelles prélevées' });
    expect(within(yearly).getByText('Énergie')).toBeVisible();
    expect(within(yearly).getByText(euro('/ 4 320,00 € par an'))).toBeVisible();

    const aside = screen.getByRole('region', { name: 'Hors bilan' });
    expect(within(aside).getByRole('link', { name: '1 opération à classer' })).toHaveAttribute(
      'href',
      '/operations?filtre=a-classer',
    );
    expect(within(aside).getByText(euro('2 000,00 €'))).toBeVisible();

    // La liste des opérations ignorées se déplie, chacune menant à son classement.
    await userEvent.click(
      within(aside).getByText(/Ignoré \(mouvements internes…\) · 2 opérations/),
    );
    const ignored = within(aside)
      .getAllByRole('link', { name: /·/ })
      .map((a) => [a.textContent, a.getAttribute('href')]);
    expect(ignored).toEqual([
      ['2 déc. · VIR CAMILLE', '/operations/d'],
      ['10 déc. · CB SUPERMARCHE', '/operations/e'],
    ]);
    expect(within(aside).getByText(euro('1 980,00 €'))).toBeVisible();
    expect(within(aside).getByText(euro('20,00 €'))).toBeVisible();
  });

  it('s’affiche par catégorie sur l’accueil', async () => {
    renderApp({ repository: month(), path: '/', user: camille });
    const card = screen.getByRole('region', { name: 'Bilan du mois' });
    expect(within(card).getByText(euro('dépensés sur 1 100,00 € prévus'))).toBeVisible();
    expect(within(card).getByText('2 catégories au-delà du budget.')).toBeVisible();
    // L'anneau donne la part du prévu déjà dépensée (1 244,27 € sur 1 100 €).
    expect(within(card).getByRole('img', { name: '113 % du budget dépensé' })).toBeVisible();
    const lines = [...(within(card).getAllByRole('list')[0]?.children ?? [])].map(
      (li) => li.textContent,
    );
    expect(lines).toEqual([
      expect.stringMatching(
        /^Vie courante1\s180,00\s€ \/ 1\s100,00\s€Dépassé de 80,00\s€DépasséCourses0,00\s€ \/ 1\s100,00\s€Autre1\s180,00\s€1 opération/,
      ),
      expect.stringMatching(
        /^Enfant64,27\s€ \/ 0,00\s€À prévoir dans les chargesSans budget1 opération/,
      ),
    ]);
    // Comme dans le bilan, chaque catégorie déplie ses opérations.
    await userEvent.click(
      within(card).getByText(
        (_, el) => el?.tagName === 'SUMMARY' && el.textContent === '1 opération de Enfant',
      ),
    );
    const byCategory = within(card).getAllByRole('list')[0] as HTMLElement;
    expect(
      within(byCategory).getByRole('link', { name: '10 déc. · CB SUPERMARCHE' }),
    ).toHaveAttribute('href', '/operations/e');
    // Les opérations ignorées se déplient aussi.
    await userEvent.click(within(card).getByText(/Ignoré \(mouvements internes…\) · 2 opérations/));
    expect(within(card).getByRole('link', { name: '2 déc. · VIR CAMILLE' })).toHaveAttribute(
      'href',
      '/operations/d',
    );
    await userEvent.click(within(card).getByRole('link', { name: 'Voir le bilan complet' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Bilan du mois' })).toBeVisible();
  });
});

describe('clôture du mois', () => {
  // Camille reçoit des TR de 8 € ; le solde de sa carte est saisi avec ses revenus.
  function december(card: { november?: number; december?: number } = {}) {
    const repository = household({
      connection: { ...connection, balance: { amount: 1000, date: '2027-01-04' } },
      transactions: [
        {
          ...tx('a', '2026-12-03', 'CB SUPERMARCHE', -500),
          manual: { kind: 'category', id: 'cat-1' },
        },
        tx('b', '2026-12-08', 'CB PHARMACIE', -17.9),
        tx('c', '2027-01-02', 'VIR LIVRET', 200),
      ],
    });
    const data = repository.data.get(HID);
    if (data) {
      const balance = (value: number | undefined) =>
        value === undefined ? {} : { mealVoucherCardBalance: value };
      repository.data.set(HID, {
        ...data,
        memberSettings: data.memberSettings.map((m) =>
          m.memberId === UID_A ? { ...m, mealVoucherValue: 8 } : m,
        ),
        incomes: [
          ...data.incomes.map((i) =>
            i.memberId === UID_A ? { ...i, mealVoucherCount: 20, ...balance(card.november) } : i,
          ),
          {
            memberId: UID_A,
            month: '2026-12',
            salary: 3000,
            taxableIncome: 2800,
            mealVoucherCount: 20,
            ...balance(card.december),
          },
        ],
      });
    }
    return repository;
  }

  it('fige le bilan avec les TR dépensés d’après les revenus, puis se rouvre', async () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    const repository = december({ november: 10, december: 40 });
    renderApp({ repository, path: '/', user: camille });

    await userEvent.click(screen.getByRole('button', { name: 'Clôturer décembre 2026' }));
    const card = screen.getByRole('region', { name: 'Clôturer décembre 2026' });
    // Solde au 31 décembre : 1 000 € lus le 4 janvier, moins le virement du 2.
    expect(within(card).getByText(euro('800,00 €'))).toBeVisible();
    expect(
      within(card).getByText('1 opération est encore à classer : elle restera hors bilan.'),
    ).toBeVisible();
    // 10 € au début + 160 € reçus − 40 € à la fin, comme dans Revenus.
    expect(
      within(card)
        .getByText(/^Solde au début du mois/)
        .textContent.replace(/\s/g, ' '),
    ).toBe('Solde au début du mois 10,00 € + reçus 160,00 € − solde au 31 déc. 40,00 €');
    expect(within(card).queryByRole('textbox')).toBeNull();
    expect(within(card).getByLabelText('Courses payées en tickets restaurant')).toHaveValue(
      'cat-1',
    );
    await userEvent.click(within(card).getByRole('button', { name: 'Clôturer le mois' }));

    // Bilan figé : les TR s'ajoutent à « Vie courante » et se voient à part.
    expect(repository.data.get(HID)?.months).toEqual([
      expect.objectContaining({
        month: '2026-12',
        closedBy: UID_A,
        jointBalance: 800,
        mealVoucherCategoryId: 'cat-1',
        mealVoucherCards: { [UID_A]: { startBalance: 10, received: 160, endBalance: 40 } },
      }),
    ]);
    const closed = screen.getByRole('region', { name: 'Mois clôturé' });
    expect(within(closed).getByText(/Clôturé le .* par Camille/)).toBeVisible();
    expect(
      within(closed).getByText(
        euro('Tickets restaurant de Camille : 130,00 € dépensés, 40,00 € reportés'),
      ),
    ).toBeVisible();
    const hero = screen.getByRole('region', { name: 'Dépensé ce mois' });
    expect(within(hero).getByText(euro('630,00 €'))).toBeVisible();
    expect(within(hero).getByText(euro('dont 130,00 € en tickets restaurant'))).toBeVisible();
    const lines = within(screen.getByRole('region', { name: 'Par catégorie' }));
    expect(lines.getByText(euro('dont 130,00 € en tickets restaurant'))).toBeVisible();

    // Un classement fait après la clôture ne change plus le bilan.
    await act(async () => {
      await repository.classifyTransaction(HID, 'b', { kind: 'category', id: 'cat-1' });
    });
    expect(within(hero).getByText(euro('630,00 €'))).toBeVisible();

    // Rouvrir : le calcul redevient vivant.
    await userEvent.click(within(closed).getByRole('button', { name: 'Rouvrir le mois' }));
    await userEvent.click(within(closed).getByRole('button', { name: 'Annuler' }));
    await userEvent.click(within(closed).getByRole('button', { name: 'Rouvrir le mois' }));
    await userEvent.click(within(closed).getByRole('button', { name: 'Confirmer la réouverture' }));
    expect(repository.data.get(HID)?.months).toEqual([]);
    expect(
      within(screen.getByRole('region', { name: 'Dépensé ce mois' })).getByText(euro('517,90 €')),
    ).toBeVisible();
    expect(screen.getByRole('region', { name: 'Clôturer décembre 2026' })).toBeVisible();
  });

  it('renvoie vers les revenus quand le solde de la carte manque ou ne colle pas', async () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    const repository = december({ december: 500 });
    renderApp({ repository, path: '/bilan', user: camille });
    await userEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    const card = screen.getByRole('region', { name: 'Clôturer décembre 2026' });
    expect(within(card).getByText(/dépasse les TR disponibles/)).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Clôturer le mois' })).toBeDisabled();

    await act(async () => {
      await repository.saveIncome(HID, {
        memberId: UID_A,
        month: '2026-12',
        salary: 3000,
        taxableIncome: 2800,
        mealVoucherCount: 20,
      });
    });
    expect(
      within(card).getByText(
        'Le solde de sa carte au 31 déc. n’est pas encore saisi avec ses revenus.',
      ),
    ).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Clôturer le mois' })).toBeDisabled();
    await userEvent.click(
      within(card).getByRole('button', { name: 'Saisir les revenus de décembre 2026' }),
    );
    expect(screen.getByRole('heading', { name: 'Revenus' })).toBeVisible();
    expect(screen.getByText('Budget de janvier 2027')).toBeVisible();
  });

  it('attend la fin du mois, et montre un mois clôturé par l’autre membre', async () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    const repository = december();
    await repository.closeMonth(HID, {
      month: '2026-11',
      closedAt: '2026-12-01T08:00:00.000Z',
      closedBy: UID_B,
      jointBalance: null,
      mealVoucherCategoryId: null,
      mealVoucherCards: {},
      transfers: {},
      loanPayment: 0,
      review: {
        lines: [],
        planned: 0,
        spent: 0,
        mealVouchers: 0,
        overCount: 0,
        yearly: [],
        toClassify: { count: 0, spent: 0 },
        ignored: 0,
        loan: null,
      },
    });
    renderApp({ repository, path: '/bilan', user: camille });
    expect(
      screen.getByText('La clôture du mois sera possible à partir du 1er février 2027.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    const closed = screen.getByRole('region', { name: 'Mois clôturé' });
    expect(within(closed).getByText(/par Dominique/)).toBeVisible();
    expect(within(closed).getByText('non connu')).toBeVisible();
  });
});

describe('historique des mois clôturés', () => {
  const closing = (month: MonthKey, planned: number, spent: number): MonthClosing => ({
    month,
    closedAt: '2026-12-02T08:00:00.000Z',
    closedBy: UID_A,
    jointBalance: month === '2026-11' ? 812.4 : null,
    mealVoucherCategoryId: 'cat-1',
    mealVoucherCards: {},
    transfers: {
      [UID_A]: { expected: 1500, received: 1500 },
      [UID_B]: { expected: 900, received: 850 },
    },
    loanPayment: 0,
    review: {
      lines: [],
      planned,
      spent,
      mealVouchers: month === '2026-11' ? 130 : 0,
      overCount: spent > planned ? 2 : 0,
      yearly: [],
      toClassify: { count: 0, spent: 0 },
      ignored: 0,
      loan: null,
    },
  });

  it('donne le verdict de chaque mois et mène à son bilan', async () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    const repository = household({ transactions: [] });
    await repository.closeMonth(HID, closing('2026-10', 1000, 940));
    await repository.closeMonth(HID, closing('2026-11', 1000, 1080.5));
    renderApp({ repository, path: '/', user: camille });
    const nav = () => screen.getByRole('navigation', { name: 'Navigation principale' });
    await userEvent.click(within(nav()).getByRole('link', { name: 'Historique' }));
    expect(within(nav()).getByRole('link', { name: 'Historique' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const hero = screen.getByRole('region', { name: 'Mois dans le budget' });
    expect(within(hero).getByText('1 sur 2')).toBeVisible();
    expect(
      within(hero).getByText(euro('1 mois dépassé · 20,50 € au-delà du prévu au total')),
    ).toBeVisible();

    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'));
    expect(regions).toEqual(['resume', 'mois-2026-11', 'mois-2026-10']);
    const november = within(screen.getByRole('region', { name: 'Novembre 2026' }));
    expect(november.getByText('Dépassé')).toBeVisible();
    expect(november.getByText(euro('Dépassé de 80,50 € · 2 catégories au-delà'))).toBeVisible();
    expect(november.getByText(euro('dont 130,00 € en tickets restaurant'))).toBeVisible();
    expect(november.getByText(euro('812,40 €'))).toBeVisible();
    expect(november.getByText('Virement de Dominique')).toBeVisible();
    const october = within(screen.getByRole('region', { name: 'Octobre 2026' }));
    expect(october.getByText('OK')).toBeVisible();
    expect(october.getByText(euro('60,00 € sous le prévu'))).toBeVisible();
    expect(october.getByText('non connu')).toBeVisible();

    await userEvent.click(november.getByRole('button', { name: 'Voir le bilan de novembre 2026' }));
    expect(screen.getByRole('heading', { name: 'Bilan du mois' })).toBeVisible();
    expect(screen.getByText('Budget de novembre 2026')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Mois clôturé' })).toBeVisible();
  });

  it('explique comment remplir l’historique', async () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    renderApp({ repository: household({ transactions: [] }), path: '/historique', user: camille });
    expect(screen.getByRole('heading', { name: 'Aucun mois clôturé' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Bilan de décembre 2026' }));
    expect(screen.getByText('Budget de décembre 2026')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Clôturer décembre 2026' })).toBeVisible();
  });
});

describe('modification refusée par le serveur', () => {
  it('s’affiche dans l’appli, et se ferme', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderApp({ repository: household({ connection }), path: '/operations', user: camille });
    act(() => {
      reportWriteError({ code: 'permission-denied' });
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Le serveur a refusé cette modification');
    await userEvent.click(screen.getByRole('button', { name: 'Fermer le message' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('connexion bancaire dans les réglages', () => {
  it('ouvre la banque pour relier le compte joint', async () => {
    const repository = household();
    const connect = vi.fn(() => Promise.resolve('https://banque.example/autoriser'));
    repository.bank = { connect, refresh: vi.fn() };
    renderApp({ repository, path: '/reglages', user: camille });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });

    const card = screen.getByRole('region', { name: 'Compte joint' });
    await userEvent.click(within(card).getByRole('button', { name: 'Relier le compte joint' }));
    expect(connect).toHaveBeenCalledWith(HID);
    expect(assign).toHaveBeenCalledWith('https://banque.example/autoriser');
  });

  it('affiche le compte relié, le retour de la banque et l’échéance de l’autorisation', () => {
    const repository = household({
      connection: { ...connection, validUntil: '2026-12-25T09:00:00Z' },
    });
    repository.bank = { connect: vi.fn(), refresh: vi.fn() };
    renderApp({ repository, path: '/reglages?banque=ok', user: camille });

    const card = screen.getByRole('region', { name: 'Compte joint' });
    expect(within(card).getByRole('status')).toHaveTextContent('Compte joint relié');
    expect(within(card).getByText('•••• 0189')).toBeVisible();
    expect(within(card).getByText(/plus que 9 jours, pensez à la renouveler/)).toBeVisible();
    expect(within(card).getByRole('button', { name: 'Renouveler l’autorisation' })).toBeVisible();
  });

  it('signale une autorisation expirée, et l’absence de service', () => {
    renderApp({
      repository: household({ connection: { ...connection, status: 'expired' } }),
      path: '/reglages',
      user: camille,
    });
    const card = screen.getByRole('region', { name: 'Compte joint' });
    expect(within(card).getByText(/L’autorisation de la banque a pris fin/)).toBeVisible();
    expect(
      within(card).getByText('Synchronisation bancaire indisponible dans cet environnement.'),
    ).toBeVisible();
  });
});
