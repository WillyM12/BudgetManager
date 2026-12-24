import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HID, referenceHousehold, UID_A } from '../test/memoryRepository';
import { renderApp } from '../test/renderApp';

const camille = { uid: UID_A, displayName: 'Camille Durand' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-15T12:00:00'));
});

afterEach(() => {
  vi.useRealTimers();
});

function withOperations() {
  const repository = referenceHousehold();
  const data = repository.data.get(HID);
  if (data) {
    const tx = (id: string, date: string, label: string) => ({
      id,
      date,
      label,
      amount: -20,
      currency: 'EUR',
    });
    repository.data.set(HID, {
      ...data,
      transactions: [tx('a', '2026-11-20', 'CB PHARMACIE'), tx('b', '2026-12-02', 'CB LIBRAIRIE')],
    });
  }
  return repository;
}

describe('rappels', () => {
  it('se comptent sur la cloche et mènent là où agir', async () => {
    renderApp({ repository: withOperations(), user: camille });

    await userEvent.click(screen.getByRole('link', { name: 'Rappels : 4 en attente' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Rappels' })).toBeVisible();
    const list = screen.getByRole('list', { name: 'Rappels' });
    expect(
      within(list)
        .getAllByRole('button')
        .filter((b) => !b.getAttribute('aria-label')?.startsWith('Masquer'))
        .map((b) => b.textContent),
    ).toEqual([
      expect.stringMatching(/^2 opérations à classer/),
      expect.stringMatching(/^Novembre 2026 à clôturer/),
      // Au 15 décembre, les virements du mois ne sont pas arrivés.
      expect.stringMatching(/^Virement de Camille attendu/),
      expect.stringMatching(/^Virement de Dominique attendu/),
    ]);

    // Le mois à clôturer s'ouvre sur son bilan.
    await userEvent.click(within(list).getByRole('button', { name: /^Novembre 2026 à clôturer/ }));
    expect(screen.getByRole('heading', { level: 1, name: 'Bilan du mois' })).toBeVisible();
    expect(screen.getByText('Budget de novembre 2026')).toBeVisible();
  });

  it('se masquent pour les deux membres et se réaffichent', async () => {
    renderApp({ repository: withOperations(), user: camille });
    await userEvent.click(screen.getByRole('link', { name: 'Rappels : 4 en attente' }));

    await userEvent.click(
      screen.getByRole('button', { name: 'Masquer « Novembre 2026 à clôturer »' }),
    );
    expect(screen.queryByText('Novembre 2026 à clôturer')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rappels : 3 en attente' })).toBeVisible();
    expect(screen.getByText(/1 rappel masqué/)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Réafficher' }));
    expect(screen.getByText('Novembre 2026 à clôturer')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Rappels : 4 en attente' })).toBeVisible();
  });

  it('disent quand tout est à jour', async () => {
    renderApp({ repository: referenceHousehold(), user: camille });
    await userEvent.click(screen.getByRole('link', { name: 'Rappels' }));
    expect(screen.getByText('Aucune action n’attend pour l’instant.')).toBeVisible();
  });
});
