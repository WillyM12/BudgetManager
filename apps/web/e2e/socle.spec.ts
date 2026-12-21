import { expect, test } from '@playwright/test';

test('affiche l’écran de connexion', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('BudgetManager');
  await expect(page.getByRole('heading', { name: 'BudgetManager' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
});

test('est installable : manifeste et service worker', async ({ page, request }) => {
  const manifest: unknown = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'BudgetManager', lang: 'fr', display: 'standalone' });

  await page.goto('/');
  const registered = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active?.scriptURL ?? null;
  });
  expect(registered).toMatch(/\/sw\.js$/);
});

test('renvoie l’appli sur toute adresse (navigation côté client)', async ({ page }) => {
  await page.goto('/charges');
  await expect(page.getByRole('button', { name: 'Se connecter avec Google' })).toBeVisible();
});
