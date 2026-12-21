import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRepository, referenceHousehold, UID_A } from './test/memoryRepository';
import { authMock, pwaMock } from './test/mocks';
import { emitUser, renderApp } from './test/renderApp';

const camille = { uid: UID_A, displayName: 'Camille Durand', email: 'camille@example.com' };

beforeEach(() => {
  pwaMock.needRefresh = false;
  vi.clearAllMocks();
});

describe('connexion', () => {
  it('propose la connexion quand personne n’est connecté', () => {
    renderApp({ user: null });
    expect(screen.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  });

  it('lance la connexion Google', async () => {
    renderApp({ user: null });
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter avec Google' }));
    expect(authMock.signInWithPopup).toHaveBeenCalledOnce();
  });

  it('affiche une erreur si la connexion échoue', async () => {
    authMock.signInWithPopup.mockRejectedValueOnce(new Error('popup fermée'));
    renderApp({ user: null });
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter avec Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La connexion a échoué');
  });

  it('attend la réponse de Firebase avant d’afficher quoi que ce soit', () => {
    renderApp();
    expect(screen.queryByRole('button', { name: 'Se connecter avec Google' })).toBeNull();
    emitUser(null);
    expect(screen.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  });

  it('permet de se déconnecter depuis les réglages', async () => {
    renderApp({ repository: referenceHousehold(), path: '/reglages', user: camille });
    await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(authMock.signOut).toHaveBeenCalledOnce();
    expect(screen.getByText(/^Version /)).toBeVisible();
  });
});

describe('mise à jour', () => {
  it('propose la mise à jour sans recharger d’office', async () => {
    pwaMock.needRefresh = true;
    renderApp({ user: null });
    expect(screen.getByRole('status')).toHaveTextContent('Nouvelle version disponible');
    expect(pwaMock.update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour' }));
    expect(pwaMock.update).toHaveBeenCalledWith(true);
  });
});

describe('navigation', () => {
  it('renvoie une adresse inconnue vers l’accueil', () => {
    renderApp({ repository: referenceHousehold(), path: '/inconnue', user: camille });
    expect(screen.getByRole('heading', { name: 'Budget du mois' })).toBeVisible();
    expect(window.location.pathname).toBe('/');
  });

  it('passe d’un écran à l’autre par le menu', async () => {
    renderApp({ repository: referenceHousehold(), user: camille });
    const nav = () => screen.getByRole('navigation', { name: 'Navigation principale' });
    await userEvent.click(within(nav()).getByRole('link', { name: 'Charges' }));
    expect(screen.getByRole('heading', { name: 'Charges' })).toBeVisible();
    expect(within(nav()).getByRole('link', { name: 'Charges' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await userEvent.click(within(nav()).getByRole('link', { name: 'Revenus' }));
    expect(screen.getByRole('heading', { name: 'Revenus' })).toBeVisible();
  });
});

describe('mise en route du foyer', () => {
  it('crée le foyer avec le prénom proposé par Google', async () => {
    const repository = new MemoryRepository();
    renderApp({ repository, user: camille });

    expect(screen.getByLabelText('Votre prénom')).toHaveValue('Camille');
    await userEvent.click(screen.getByRole('button', { name: 'Créer notre foyer' }));

    expect(await screen.findByRole('heading', { name: 'Budget du mois' })).toBeVisible();
    const [household] = [...repository.households.values()];
    expect(household?.members).toEqual([UID_A]);
    expect(screen.getByRole('link', { name: 'Inviter mon conjoint' })).toBeVisible();
  });

  it('exige un prénom', async () => {
    renderApp({ user: { ...camille, displayName: null } });
    await userEvent.click(screen.getByRole('button', { name: 'Créer notre foyer' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Indiquez votre prénom');
  });

  it('invite le conjoint, qui rejoint le foyer avec le lien', async () => {
    const repository = new MemoryRepository();
    const hid = await repository.createHousehold(UID_A, 'Camille');
    const invitation = await repository.createInvitation(hid, UID_A, 'Camille');

    renderApp({
      repository,
      path: `/?invitation=${invitation.code}`,
      user: { uid: 'uid-membre-b', displayName: 'Dominique Martin' },
    });

    expect(
      await screen.findByText('Camille vous invite à partager le budget du foyer.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Rejoindre le foyer' }));

    expect(await screen.findByRole('heading', { name: 'Budget du mois' })).toBeVisible();
    expect(repository.households.get(hid)?.members).toEqual([UID_A, 'uid-membre-b']);
    expect(window.location.search).toBe('');
  });

  it('signale une invitation inconnue', async () => {
    renderApp({ path: '/?invitation=inconnue', user: camille });
    expect(await screen.findByRole('heading', { name: 'Invitation invalide' })).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Créer un nouveau foyer à la place' }),
    );
    expect(screen.getByRole('button', { name: 'Créer notre foyer' })).toBeVisible();
  });
});
