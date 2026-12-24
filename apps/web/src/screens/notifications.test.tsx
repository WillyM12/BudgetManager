import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { referenceHousehold, UID_A } from '../test/memoryRepository';
import { renderApp } from '../test/renderApp';
import { browserPush, PushDenied } from '../pwa/push';

vi.mock('../pwa/push', async (original) => {
  const actual = await original<typeof import('../pwa/push')>();
  return {
    ...actual,
    browserPush: { status: vi.fn(), enable: vi.fn(), disable: vi.fn() },
  };
});

const camille = { uid: UID_A, displayName: 'Camille Durand' };
const push = vi.mocked(browserPush);
const SUBSCRIPTION = { endpoint: 'https://push.example/tel', p256dh: 'cle', auth: 'secret' };

beforeEach(() => {
  vi.resetAllMocks();
});

async function openSettings(status: Awaited<ReturnType<typeof browserPush.status>>) {
  push.status.mockResolvedValue(status);
  const repository = referenceHousehold();
  renderApp({ repository, user: camille, path: '/reglages' });
  await screen.findByRole('heading', { level: 1, name: 'Réglages' });
  return repository;
}

describe('notifications', () => {
  it('s’activent puis se désactivent sur ce téléphone', async () => {
    const repository = await openSettings('off');
    push.enable.mockResolvedValue(SUBSCRIPTION);
    await userEvent.click(await screen.findByRole('button', { name: 'Activer sur ce téléphone' }));
    expect(await screen.findByText(/Activées sur ce téléphone/)).toBeVisible();
    expect(repository.pushSubscriptions.get(SUBSCRIPTION.endpoint)).toMatchObject({
      uid: UID_A,
      p256dh: 'cle',
    });

    push.disable.mockResolvedValue(SUBSCRIPTION.endpoint);
    await userEvent.click(screen.getByRole('button', { name: 'Désactiver sur ce téléphone' }));
    expect(await screen.findByRole('button', { name: 'Activer sur ce téléphone' })).toBeVisible();
    expect(repository.pushSubscriptions.size).toBe(0);
  });

  it('expliquent un refus ou un navigateur sans notifications', async () => {
    await openSettings('off');
    push.enable.mockRejectedValue(new PushDenied());
    await userEvent.click(await screen.findByRole('button', { name: 'Activer sur ce téléphone' }));
    expect(await screen.findByText(/Les notifications sont bloquées/)).toBeVisible();
  });

  it('défont l’abonnement si l’enregistrement échoue', async () => {
    const repository = await openSettings('off');
    push.enable.mockResolvedValue(SUBSCRIPTION);
    push.disable.mockResolvedValue(SUBSCRIPTION.endpoint);
    vi.spyOn(repository, 'savePushSubscription').mockRejectedValue(new Error('hors ligne'));
    await userEvent.click(await screen.findByRole('button', { name: 'Activer sur ce téléphone' }));
    expect(await screen.findByText(/Activation impossible/)).toBeVisible();
    expect(push.disable.mock.calls).toHaveLength(1);
  });

  it('guident l’iPhone', async () => {
    await openSettings('unsupported');
    expect(await screen.findByText(/Sur iPhone, ajoutez d’abord l’appli/)).toBeVisible();
  });

  it('n’apparaissent pas quand l’environnement ne les propose pas', async () => {
    await openSettings('unavailable');
    expect(screen.queryByRole('heading', { name: 'Notifications' })).not.toBeInTheDocument();
  });
});
