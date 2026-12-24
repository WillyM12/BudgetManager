/**
 * Abonnement de ce téléphone aux notifications (Web Push). Le service de
 * synchronisation envoie les rappels aux abonnements enregistrés dans le foyer.
 */
import type { PushSubscriptionData } from '../data/model';

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '';

/**
 * - unavailable : notifications non configurées pour cet environnement ;
 * - unsupported : navigateur sans Web Push (sur iPhone : appli non installée) ;
 * - denied : refusées dans les réglages du téléphone ou du navigateur.
 */
export type PushStatus = 'unavailable' | 'unsupported' | 'denied' | 'off' | 'on';

/** Notifications refusées par l'utilisateur à la demande d'autorisation. */
export class PushDenied extends Error {}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const supported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Sans service worker (développement), pas d'abonnement possible. */
async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  return navigator.serviceWorker.getRegistration();
}

export const browserPush = {
  async status(): Promise<PushStatus> {
    if (!VAPID_PUBLIC_KEY) return 'unavailable';
    if (!supported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    const subscription = await (await registration())?.pushManager.getSubscription();
    return subscription ? 'on' : 'off';
  },

  /** Demande l'autorisation puis abonne ce téléphone. */
  async enable(): Promise<PushSubscriptionData> {
    if ((await Notification.requestPermission()) !== 'granted') throw new PushDenied();
    const reg = await registration();
    if (!reg) throw new Error('Service worker absent');
    const subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: fromBase64url(VAPID_PUBLIC_KEY),
    });
    const { keys } = subscription.toJSON();
    const p256dh = keys?.p256dh;
    const auth = keys?.auth;
    if (!p256dh || !auth) throw new Error('Abonnement sans clés');
    return { endpoint: subscription.endpoint, p256dh, auth };
  },

  /** Désabonne ce téléphone ; rend l'adresse d'envoi de l'abonnement retiré. */
  async disable(): Promise<string | null> {
    const subscription = await (await registration())?.pushManager.getSubscription();
    if (!subscription) return null;
    await subscription.unsubscribe();
    return subscription.endpoint;
  },
};

export type PushApi = typeof browserPush;
