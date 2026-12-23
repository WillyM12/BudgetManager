import type { BankConnection, BankTransaction } from '@budget/core';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HID, referenceHousehold, UID_A } from '../test/memoryRepository';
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
      expect.stringMatching(/^CB SUPERMARCHE-54,20\s€$/),
      expect.stringMatching(/^CB BOULANGERIE-4,80\s€$/),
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
