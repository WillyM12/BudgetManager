/*
 * Notifications des rappels, chargé par le service worker de l'appli
 * (vite.config.ts, workbox.importScripts). Le message vient du service de
 * synchronisation (workers/bank-sync/src/notify.ts) : { title, body, url, count }.
 */
/* global self, clients */

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    // Message illisible : notification générique.
  }
  const count = typeof message.count === 'number' ? message.count : null;
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(message.title || 'BudgetManager', {
        body: message.body || 'De nouveaux rappels vous attendent.',
        icon: '/pwa-192.png',
        lang: 'fr',
        // Un seul rappel affiché à la fois : le plus récent remplace le précédent.
        tag: 'rappels',
        data: { url: message.url || '/rappels' },
      }),
      count !== null && 'setAppBadge' in self.navigator
        ? (count > 0 ? self.navigator.setAppBadge(count) : self.navigator.clearAppBadge()).catch(
            () => undefined,
          )
        : Promise.resolve(),
    ]),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w ? w.navigate(url) : clients.openWindow(url)));
      return clients.openWindow(url);
    }),
  );
});
