import { act } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Auth, User } from 'firebase/auth';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';

const firebaseAuth = vi.hoisted(() => ({
  listener: null as ((user: Partial<User> | null) => void) | null,
  signInWithPopup: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {
    providerId = 'google.com';
  },
  onAuthStateChanged: (_auth: Auth, cb: (user: Partial<User> | null) => void) => {
    firebaseAuth.listener = cb;
    return () => {};
  },
  signInWithPopup: firebaseAuth.signInWithPopup,
  signOut: firebaseAuth.signOut,
}));

const pwa = vi.hoisted(() => ({ needRefresh: false, update: vi.fn() }));
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [pwa.needRefresh, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: pwa.update,
  }),
}));

function renderApp() {
  render(
    <AuthProvider auth={{} as Auth}>
      <App />
    </AuthProvider>,
  );
}

function emit(user: Partial<User> | null) {
  act(() => firebaseAuth.listener?.(user));
}

beforeEach(() => {
  pwa.needRefresh = false;
  vi.clearAllMocks();
});

describe('App', () => {
  it('propose la connexion quand personne n’est connecté', () => {
    renderApp();
    emit(null);
    expect(screen.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
  });

  it('lance la connexion Google', async () => {
    renderApp();
    emit(null);
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter avec Google' }));
    expect(firebaseAuth.signInWithPopup).toHaveBeenCalledOnce();
  });

  it('affiche une erreur si la connexion échoue', async () => {
    firebaseAuth.signInWithPopup.mockRejectedValueOnce(new Error('popup fermée'));
    renderApp();
    emit(null);
    await userEvent.click(screen.getByRole('button', { name: 'Se connecter avec Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La connexion a échoué');
  });

  it('accueille l’utilisateur connecté par son prénom et affiche la version', () => {
    renderApp();
    emit({ uid: 'a', displayName: 'Camille Durand', email: 'camille@example.com' });
    expect(screen.getByRole('heading', { name: 'Bonjour Camille' })).toBeVisible();
    expect(screen.getByText(/^Version /)).toBeVisible();
  });

  it('permet de se déconnecter', async () => {
    renderApp();
    emit({ uid: 'a', displayName: 'Camille Durand', email: 'camille@example.com' });
    await userEvent.click(screen.getByRole('button', { name: 'Se déconnecter' }));
    expect(firebaseAuth.signOut).toHaveBeenCalledOnce();
  });

  it('propose la mise à jour sans recharger d’office', async () => {
    pwa.needRefresh = true;
    renderApp();
    emit(null);
    expect(screen.getByRole('status')).toHaveTextContent('Nouvelle version disponible');
    expect(pwa.update).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Mettre à jour' }));
    expect(pwa.update).toHaveBeenCalledWith(true);
  });
});
