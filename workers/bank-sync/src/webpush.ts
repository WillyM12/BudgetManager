/**
 * Notifications Web Push, sans service tiers : signature VAPID (RFC 8292, ES256)
 * et chiffrement du message (RFC 8291, aes128gcm), avec WebCrypto.
 */
import { base64url, fromBase64url } from './jwt.ts';
import type { Fetch } from './google.ts';

/** Abonnement d'un navigateur, tel que PushSubscription.toJSON() le donne. */
export interface PushTarget {
  readonly endpoint: string;
  /** Clé publique P-256 du navigateur, base64url (65 octets, non compressée). */
  readonly p256dh: string;
  /** Secret d'authentification, base64url (16 octets). */
  readonly auth: string;
}

export interface VapidKeys {
  /** Clé publique P-256, base64url (65 octets) : celle que l'appli donne au navigateur. */
  readonly publicKey: string;
  /** Clé privée P-256, base64url (32 octets). */
  readonly privateKey: string;
  /** Contact de l'expéditeur : l'adresse de l'appli. */
  readonly subject: string;
}

const encoder = new TextEncoder();
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

/**
 * Paramètre ECDH standard (`public`). Les types de Cloudflare l'écrivent
 * `$public`, nom généré pour éviter un mot réservé ; le moteur attend `public`.
 */
export const ecdhWith = (publicKey: CryptoKey) =>
  ({ name: 'ECDH', public: publicKey }) as unknown as SubtleCryptoDeriveKeyAlgorithm;

/** Une copie dans un ArrayBuffer : WebCrypto refuse certaines vues typées. */
const buffer = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;

function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

/** Clé privée P-256 à partir de ses formes brutes (d, et le point public). */
function privateJwk(privateKey: string, publicKey: string): JsonWebKey {
  const point = fromBase64url(publicKey);
  if (point.length !== 65 || point[0] !== 4) throw new Error('Clé publique P-256 invalide');
  return {
    kty: 'EC',
    crv: 'P-256',
    d: privateKey,
    x: base64url(point.slice(1, 33)),
    y: base64url(point.slice(33, 65)),
    ext: true,
  };
}

/** En-tête Authorization d'un envoi : jeton VAPID signé pour le service de push. */
export async function vapidAuthorization(
  endpoint: string,
  vapid: VapidKeys,
  now: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'jwk',
    privateJwk(vapid.privateKey, vapid.publicKey),
    ECDSA,
    false,
    ['sign'],
  );
  const header = base64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = base64url(
    JSON.stringify({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + 12 * 3600,
      sub: vapid.subject,
    }),
  );
  const input = `${header}.${payload}`;
  // WebCrypto donne directement la signature brute r‖s attendue par JWS.
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(input),
  );
  return `vapid t=${input}.${base64url(signature)}, k=${vapid.publicKey}`;
}

async function hkdf(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', buffer(ikm), 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: buffer(salt), info: buffer(info) },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** Paramètres fixés par les tests ; tirés au hasard sinon. */
export interface EncryptOptions {
  readonly salt?: Uint8Array;
  readonly sender?: { readonly publicKey: string; readonly privateKey: string };
}

/** Corps chiffré d'un message (RFC 8291 : un seul enregistrement aes128gcm). */
export async function encryptPayload(
  plaintext: Uint8Array,
  target: PushTarget,
  options: EncryptOptions = {},
): Promise<Uint8Array> {
  const uaPublic = fromBase64url(target.p256dh);
  const authSecret = fromBase64url(target.auth);
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16));

  let senderPrivate: CryptoKey;
  let asPublic: Uint8Array;
  if (options.sender) {
    senderPrivate = await crypto.subtle.importKey(
      'jwk',
      privateJwk(options.sender.privateKey, options.sender.publicKey),
      ECDH,
      false,
      ['deriveBits'],
    );
    asPublic = fromBase64url(options.sender.publicKey);
  } else {
    const pair = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair;
    senderPrivate = pair.privateKey;
    asPublic = new Uint8Array(
      (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer,
    );
  }

  const uaKey = await crypto.subtle.importKey('raw', buffer(uaPublic), ECDH, false, []);
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(ecdhWith(uaKey), senderPrivate, 256),
  );
  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12);

  const aes = await crypto.subtle.importKey('raw', buffer(cek), 'AES-GCM', false, ['encrypt']);
  // Délimiteur 0x02 : dernier (et seul) enregistrement, sans remplissage.
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: buffer(nonce) },
      aes,
      buffer(concat(plaintext, new Uint8Array([2]))),
    ),
  );
  const recordSize = new Uint8Array([0, 0, 0x10, 0]); // 4096
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

/** Contenu d'une notification, lu par le service worker de l'appli (public/push-sw.js). */
export interface PushMessage {
  readonly title: string;
  readonly body: string;
  /** Écran ouvert d'un toucher. */
  readonly url: string;
  /** Nombre de rappels, pour la pastille de l'icône. */
  readonly count: number;
}

/**
 * Envoie une notification. Rend le statut du service de push : 404 ou 410
 * signifient un abonnement disparu (appli désinstallée, autorisation retirée).
 */
export async function sendPush(
  target: PushTarget,
  message: PushMessage,
  vapid: VapidKeys,
  fetchFn: Fetch,
  now: number,
): Promise<number> {
  const body = await encryptPayload(encoder.encode(JSON.stringify(message)), target);
  const response = await fetchFn(target.endpoint, {
    method: 'POST',
    headers: {
      authorization: await vapidAuthorization(target.endpoint, vapid, now),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      // Gardée un jour par le service de push si le téléphone est hors ligne.
      ttl: '86400',
      urgency: 'normal',
    },
    body: buffer(body),
  });
  return response.status;
}
