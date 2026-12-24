import { createDeps, syncAll, type Env } from './app.ts';
import { fakeServer, NOW, PROJECT, rsaKeys } from './fake.test-utils.ts';
import { base64url, fromBase64url } from './jwt.ts';
import { notifyHousehold, parisDay, pushMessage, pushStatePath } from './notify.ts';
import { ecdhWith, type VapidKeys } from './webpush.ts';

/** Clés d'un navigateur abonné (celles de l'exemple de la RFC 8291). */
const BROWSER = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  privateKey: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

const HID = 'foyer';
const subs = `households/${HID}/pushSubscriptions`;

/** Déchiffre un message comme le navigateur (RFC 8291). */
async function decrypt(body: ArrayBuffer): Promise<unknown> {
  const bytes = new Uint8Array(body);
  const salt = bytes.slice(0, 16);
  const asPublic = bytes.slice(21, 86);
  const uaPublic = fromBase64url(BROWSER.p256dh);
  const ecdh = { name: 'ECDH', namedCurve: 'P-256' } as const;
  const priv = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      d: BROWSER.privateKey,
      x: base64url(uaPublic.slice(1, 33)),
      y: base64url(uaPublic.slice(33)),
    },
    ecdh,
    false,
    ['deriveBits'],
  );
  const pub = await crypto.subtle.importKey('raw', asPublic, ecdh, false, []);
  const secret = await crypto.subtle.deriveBits(ecdhWith(pub), priv, 256);
  const hkdf = async (s: Uint8Array, ikm: ArrayBuffer | Uint8Array, info: Uint8Array, n: number) =>
    crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: s, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      n * 8,
    );
  const text = (t: string) => new TextEncoder().encode(t);
  const ikm = await hkdf(
    fromBase64url(BROWSER.auth),
    secret,
    new Uint8Array([...text('WebPush: info\0'), ...uaPublic, ...asPublic]),
    32,
  );
  const cek = await hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, bytes.slice(86)),
  );
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}

async function vapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  const raw = (await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer;
  return { publicKey: base64url(raw), privateKey: jwk.d ?? '', subject: 'https://appli.example' };
}

/** Foyer de deux membres, un abonnement par téléphone ; `status` : réponse du service de push. */
async function setup(status: (endpoint: string) => number = () => 201) {
  const server = fakeServer({} as JsonWebKey);
  const pushes: { endpoint: string; message: unknown }[] = [];
  const fetchFn = async (input: string, init: RequestInit = {}) => {
    if (!input.startsWith('https://push.example/')) return server.fetchFn(input, init);
    pushes.push({ endpoint: input, message: await decrypt(init.body as ArrayBuffer) });
    return new Response(null, { status: status(input) });
  };
  const sa = await rsaKeys();
  const vapid = await vapidKeys();
  const env: Env = {
    EB_APP_ID: 'app-id',
    EB_PRIVATE_KEY: sa.pem,
    EB_ASPSP_NAME: 'Banque Test',
    EB_ASPSP_COUNTRY: 'FR',
    FIREBASE_PROJECT_ID: PROJECT,
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'sync@example', private_key: sa.pem }),
    APP_URL: 'https://appli.example/',
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  };
  const deps = { ...createDeps(env, fetchFn, () => NOW), vapid };
  const { docs } = server;
  docs.set(`households/${HID}`, {
    members: ['uid-a', 'uid-b'],
    profiles: { 'uid-a': { firstName: 'Camille' }, 'uid-b': { firstName: 'Dominique' } },
  });
  for (const [id, memberId] of [
    ['tel-a', 'uid-a'],
    ['tel-b', 'uid-b'],
  ] as const) {
    docs.set(`${subs}/${id}`, {
      memberId,
      endpoint: `https://push.example/${id}`,
      p256dh: BROWSER.p256dh,
      auth: BROWSER.auth,
    });
  }
  const transaction = (id: string, date: string, label: string) =>
    docs.set(`households/${HID}/transactions/${id}`, {
      date,
      label,
      amount: -20,
      currency: 'EUR',
    });
  return { docs, deps, env, fetchFn, pushes, transaction };
}

describe('notifications des rappels', () => {
  it('envoie une fois les rappels nouveaux à chaque téléphone du foyer', async () => {
    const s = await setup();
    s.transaction('t1', '2026-12-02', 'CB PHARMACIE');
    s.transaction('t0', '2026-11-20', 'CB LIBRAIRIE');

    expect(await notifyHousehold(s.deps, HID)).toEqual({ sent: 2 });
    expect(s.pushes.map((p) => p.endpoint)).toEqual([
      'https://push.example/tel-a',
      'https://push.example/tel-b',
    ]);
    expect(s.pushes[0]?.message).toEqual({
      title: '2 nouveaux rappels',
      body: '2 opérations à classer · Novembre 2026 à clôturer',
      url: '/rappels',
      count: 2,
    });
    expect(s.docs.get(pushStatePath(HID))).toEqual({
      sent: ['rappel:toClassify:t1', 'rappel:closeMonth:2026-11'],
      updatedAt: new Date(NOW).toISOString(),
    });

    // Rien de nouveau : rien n'est envoyé.
    expect(await notifyHousehold(s.deps, HID)).toEqual({ sent: 0 });
    expect(s.pushes).toHaveLength(2);

    // Une nouvelle opération à classer : le rappel repart, seul.
    s.transaction('t2', '2026-12-21', 'CB CINEMA');
    await notifyHousehold(s.deps, HID);
    expect(s.pushes.at(-1)?.message).toEqual({
      title: '3 opérations à classer',
      body: 'Touchez pour voir les rappels.',
      url: '/rappels',
      count: 2,
    });
  });

  it('n’envoie pas un rappel masqué', async () => {
    const s = await setup();
    s.transaction('t0', '2026-11-20', 'CB LIBRAIRIE');
    s.docs.set(`households/${HID}/transactions/t0`, {
      ...s.docs.get(`households/${HID}/transactions/t0`),
      manual: { kind: 'ignore' },
    });
    s.docs.set(`households/${HID}`, {
      ...s.docs.get(`households/${HID}`),
      dismissedAlerts: ['rappel:closeMonth:2026-11'],
    });
    expect(await notifyHousehold(s.deps, HID)).toEqual({ sent: 0 });
    expect(s.pushes).toEqual([]);
  });

  it('supprime un abonnement disparu et réessaie quand aucun envoi n’a abouti', async () => {
    const s = await setup((endpoint) => (endpoint.endsWith('tel-a') ? 410 : 503));
    s.transaction('t1', '2026-12-02', 'CB PHARMACIE');
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await notifyHousehold(s.deps, HID)).toEqual({ sent: 0 });
    expect(s.docs.has(`${subs}/tel-a`)).toBe(false);
    expect(s.docs.has(`${subs}/tel-b`)).toBe(true);
    expect(s.docs.has(pushStatePath(HID))).toBe(false);
    expect(error).toHaveBeenCalledWith('Foyer foyer : service de push en erreur (503)');
    error.mockRestore();
  });

  it('ignore un abonnement incomplet et un foyer sans téléphone', async () => {
    const s = await setup();
    s.docs.delete(`${subs}/tel-a`);
    s.docs.set(`${subs}/tel-b`, { memberId: 'uid-b', endpoint: 'https://push.example/x' });
    s.transaction('t1', '2026-12-02', 'CB PHARMACIE');
    expect(await notifyHousehold(s.deps, HID)).toEqual({ sent: 0 });
    expect(s.pushes).toEqual([]);
  });

  it('notifie après chaque synchronisation planifiée, si les clés VAPID sont fournies', async () => {
    const s = await setup();
    s.transaction('t1', '2026-12-02', 'CB PHARMACIE');
    s.docs.set('bankSessions/foyer', {
      sessionId: 's',
      accountUid: 'c',
      validUntil: '2026-12-01T00:00:00Z',
    });
    const without = createDeps({ ...s.env, VAPID_PRIVATE_KEY: '' }, s.fetchFn, () => NOW);
    await syncAll(without);
    expect(s.pushes).toEqual([]);

    // Autorisation expirée à la synchronisation : elle fait partie des rappels envoyés.
    await syncAll(createDeps(s.env, s.fetchFn, () => NOW));
    expect(s.pushes[0]?.message).toMatchObject({
      title: '2 nouveaux rappels',
      body: '1 opération à classer · Autorisation bancaire expirée',
    });
  });
});

describe('message et date', () => {
  it('résume plusieurs rappels en un message', () => {
    expect(pushMessage(['A', 'B', 'C'], 4)).toEqual({
      title: '3 nouveaux rappels',
      body: 'A · B · C',
      url: '/rappels',
      count: 4,
    });
  });

  it('prend le jour à Paris', () => {
    expect(parisDay(Date.parse('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(parisDay(Date.parse('2026-07-01T21:30:00Z'))).toBe('2026-07-01');
  });
});
