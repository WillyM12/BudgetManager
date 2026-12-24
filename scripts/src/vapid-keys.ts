/**
 * Clés VAPID des notifications (docs/03-mise-en-place.md §6) : une paire par
 * environnement. Affiche la clé publique (variable) et la clé privée (secret) ;
 * rien n'est écrit sur le disque.
 *
 *   pnpm --filter @budget/scripts vapid-keys
 */
import { webcrypto } from 'node:crypto';

const base64url = (bytes: ArrayBuffer) => Buffer.from(bytes).toString('base64url');

export async function vapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const { d } = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
  if (!d) throw new Error('Clé privée absente');
  return {
    publicKey: base64url(await webcrypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: d,
  };
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const { publicKey, privateKey } = await vapidKeys();
  console.log(`Variable VAPID_PUBLIC_KEY :\n${publicKey}\n`);
  console.log(`Secret VAPID_PRIVATE_KEY (à ne jamais partager ni committer) :\n${privateKey}`);
}
