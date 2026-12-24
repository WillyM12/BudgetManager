import { base64url, decodeJwt, fromBase64url } from './jwt.ts';
import { encryptPayload, sendPush, vapidAuthorization, type VapidKeys } from './webpush.ts';

/** Exemple de la RFC 8291 (§5 et annexe A). */
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  header:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};

const target = { endpoint: 'https://push.example/abc', p256dh: RFC.uaPublic, auth: RFC.auth };

async function vapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  return {
    publicKey: base64url(raw),
    privateKey: jwk.d ?? '',
    subject: 'https://appli.example',
  };
}

async function verifyVapid(authorization: string, vapid: VapidKeys) {
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(authorization);
  expect(match?.[2]).toBe(vapid.publicKey);
  const jwt = decodeJwt(match?.[1] ?? '');
  const key = await crypto.subtle.importKey(
    'raw',
    fromBase64url(vapid.publicKey).slice().buffer,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    jwt.signature.slice().buffer,
    new TextEncoder().encode(jwt.signingInput),
  );
  return { valid, header: jwt.header, payload: jwt.payload };
}

describe('Web Push', () => {
  it('chiffre comme l’exemple de la RFC 8291', async () => {
    const body = await encryptPayload(new TextEncoder().encode(RFC.plaintext), target, {
      salt: fromBase64url(RFC.salt),
      sender: { publicKey: RFC.asPublic, privateKey: RFC.asPrivate },
    });
    expect(base64url(body)).toBe(
      base64url(new Uint8Array([...fromBase64url(RFC.header), ...fromBase64url(RFC.ciphertext)])),
    );
  });

  it('tire un sel et une clé d’envoi neufs à chaque message', async () => {
    const message = new TextEncoder().encode(RFC.plaintext);
    const [a, b] = await Promise.all([
      encryptPayload(message, target),
      encryptPayload(message, target),
    ]);
    // En-tête de 86 octets, puis le message, son délimiteur et l'étiquette GCM.
    expect(a.length).toBe(86 + message.length + 1 + 16);
    expect(base64url(a.slice(0, 16))).not.toBe(base64url(b.slice(0, 16)));
    expect(base64url(a.slice(21, 86))).not.toBe(base64url(b.slice(21, 86)));
  });

  it('signe un jeton VAPID pour le service de push', async () => {
    const vapid = await vapidKeys();
    const now = Date.parse('2026-12-22T10:00:00Z');
    const { valid, header, payload } = await verifyVapid(
      await vapidAuthorization('https://push.example/abc?x=1', vapid, now),
      vapid,
    );
    expect(valid).toBe(true);
    expect(header).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(payload).toEqual({
      aud: 'https://push.example',
      exp: now / 1000 + 12 * 3600,
      sub: 'https://appli.example',
    });
  });

  it('refuse une clé publique VAPID mal formée', async () => {
    const vapid = { ...(await vapidKeys()), publicKey: base64url(new Uint8Array(10)) };
    await expect(vapidAuthorization('https://push.example/a', vapid, 0)).rejects.toThrow(
      'Clé publique P-256 invalide',
    );
  });

  it('envoie le message chiffré et rend le statut du service', async () => {
    const vapid = await vapidKeys();
    const calls: { url: string; init: RequestInit }[] = [];
    const status = await sendPush(
      target,
      { title: 'Titre', body: 'Texte', url: '/rappels', count: 1 },
      vapid,
      (url, init = {}) => {
        calls.push({ url, init });
        return Promise.resolve(new Response(null, { status: 201 }));
      },
      0,
    );
    expect(status).toBe(201);
    const [call] = calls;
    expect(call?.url).toBe(target.endpoint);
    const headers = new Headers(call?.init.headers);
    expect(headers.get('content-encoding')).toBe('aes128gcm');
    expect(headers.get('ttl')).toBe('86400');
    expect((await verifyVapid(headers.get('authorization') ?? '', vapid)).valid).toBe(true);
    expect(call?.init.body).toBeInstanceOf(ArrayBuffer);
  });
});
