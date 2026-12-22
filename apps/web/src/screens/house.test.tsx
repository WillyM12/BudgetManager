import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HID, referenceHousehold, UID_A, UID_B } from '../test/memoryRepository';
import { renderApp } from '../test/renderApp';

const camille = { uid: UID_A, displayName: 'Camille Durand' };
const euro = (text: string) => new RegExp(text.replace(/ /g, '\\s'));

/** Cas de référence, budget suivi à partir de décembre 2026 seulement. */
function household() {
  const repository = referenceHousehold();
  const data = repository.data.get(HID);
  if (data) {
    repository.data.set(HID, {
      ...data,
      householdSettings: data.householdSettings.map((s) => ({ ...s, from: '2026-12' as const })),
    });
  }
  return repository;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-15T12:00:00'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('maison', () => {
  it('tire la mensualité du calcul du mois et en déduit la dette', () => {
    renderApp({ repository: household(), path: '/maison', user: camille });

    const solde = screen.getByRole('region', { name: 'Solde' });
    // Part d'emprunt de Camille : 926,40 € au lieu de 700 €.
    expect(within(solde).getByText(euro('226,40 €'))).toBeVisible();
    expect(within(solde).getByText('Dominique doit cette somme à Camille')).toBeVisible();
    const paye = screen.getByRole('region', { name: 'Qui a payé quoi' });
    expect(within(paye).getByText(euro('226,40 € pour Camille'))).toBeVisible();
    expect(
      within(paye).getByText(euro('Camille 926,40 € · Dominique 473,60 €'), { exact: false }),
    ).toBeVisible();

    const annee = screen.getByRole('region', { name: '2026' });
    expect(within(annee).getByText('Mensualité · décembre 2026')).toBeVisible();
    expect(
      within(annee).getByText(euro('Camille 926,40 € · Dominique 473,60 € · calculée')),
    ).toBeVisible();
  });

  it('ajoute un apport payé par un seul', async () => {
    const { repository } = renderApp({ repository: household(), path: '/maison', user: camille });
    await userEvent.click(screen.getByRole('link', { name: '+ Ajouter un paiement' }));

    await userEvent.click(screen.getByRole('radio', { name: 'Apport' }));
    await userEvent.type(screen.getByLabelText('Libellé'), 'Apport notaire');
    const month = screen.getByLabelText('Mois');
    await userEvent.clear(month);
    await userEvent.type(month, '2025-07');
    await userEvent.type(screen.getByLabelText('Payé par Camille (€)'), '12000');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }));

    expect(repository.data.get(HID)?.housePayments).toEqual([
      expect.objectContaining({
        kind: 'downPayment',
        month: '2025-07',
        label: 'Apport notaire',
        amounts: { [UID_A]: 12000, [UID_B]: 0 },
      }),
    ]);
    const solde = screen.getByRole('region', { name: 'Solde' });
    expect(within(solde).getByText(euro('6 226,40 €'))).toBeVisible();
    // Deux mois de paiements : la courbe de la dette apparaît.
    expect(
      screen.getByRole('img', { name: /Dette de 6\s000,00\s€ en juillet 2025/ }),
    ).toBeVisible();
    expect(screen.getByRole('region', { name: '2025' })).toBeVisible();
  });

  it('corrige la mensualité calculée, puis revient au calcul', async () => {
    const { repository } = renderApp({ repository: household(), path: '/maison', user: camille });
    await userEvent.click(screen.getByRole('button', { name: /Mensualité · décembre 2026/ }));
    expect(
      screen.getByRole('heading', { name: 'Corriger la mensualité de décembre 2026' }),
    ).toBeVisible();

    for (const name of ['Camille', 'Dominique']) {
      const field = screen.getByLabelText(`Payé par ${name} (€)`);
      await userEvent.clear(field);
      await userEvent.type(field, '700');
    }
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }));
    expect(screen.getByText('Personne ne doit rien à l’autre.')).toBeVisible();
    expect(repository.data.get(HID)?.housePayments).toHaveLength(1);

    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: /Mensualité · décembre 2026/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer le paiement' }));
    expect(repository.data.get(HID)?.housePayments).toEqual([]);
    expect(screen.getByText('Dominique doit cette somme à Camille')).toBeVisible();
  });

  it('refuse un paiement sans montant', async () => {
    renderApp({ repository: household(), path: '/maison/nouveau', user: camille });
    await userEvent.type(screen.getByLabelText('Libellé'), 'Toiture');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer le paiement' }));
    expect(screen.getByText('Indiquez au moins un montant.')).toBeVisible();
  });

  it('signale un paiement introuvable', () => {
    renderApp({ repository: household(), path: '/maison/inconnu', user: camille });
    expect(screen.getByText('Ce paiement n’existe plus.')).toBeVisible();
  });
});
