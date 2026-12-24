import { createDeps, handleRequest, pickAccount, syncAll, type Env } from './app.ts';
import type { EbTransaction } from './enablebanking.ts';
import { decodeJwt } from './jwt.ts';
import {
  fakeServer,
  firebaseToken,
  NOW,
  PROJECT,
  rsaKeys,
  type FakeBank,
} from './fake.test-utils.ts';

const WORKER = 'https://bank-sync.example.workers.dev';
const APP = 'https://appli.example';

const tx = (over: Partial<EbTransaction> = {}): EbTransaction => ({
  entry_reference: 'ref-1',
  transaction_amount: { amount: '54.20', currency: 'EUR' },
  credit_debit_indicator: 'DBIT',
  status: 'BOOK',
  booking_date: '2026-12-03',
  remittance_information: ['CB SUPERMARCHE  03/12'],
  ...over,
});

async function setup(bank: FakeBank = {}, overrides: Partial<Env> = {}) {
  const firebase = await rsaKeys();
  const eb = await rsaKeys();
  const sa = await rsaKeys();
  const server = fakeServer(firebase.jwk, bank);
  const env: Env = {
    EB_APP_ID: 'app-id',
    EB_PRIVATE_KEY: eb.pem,
    EB_ASPSP_NAME: 'Banque Test',
    EB_ASPSP_COUNTRY: 'FR',
    FIREBASE_PROJECT_ID: PROJECT,
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'sync@example', private_key: sa.pem }),
    APP_URL: `${APP}/`,
    ...overrides,
  };
  const deps = createDeps(env, server.fetchFn, () => NOW);
  server.docs.set('households/foyer', { members: ['uid-a', 'uid-b'] });
  const waits: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => waits.push(p),
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  const call = (path: string, init: RequestInit = {}) =>
    handleRequest(new Request(`${WORKER}${path}`, init), deps, ctx);
  const token = (claims: Record<string, unknown> = {}) =>
    firebaseToken(firebase.privateKey, claims);
  return { ...server, deps, call, token, waits };
}

const post = (token: string, body: unknown = { hid: 'foyer' }) => ({
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'cf-connecting-ip': '192.0.2.1',
    'user-agent': 'Test',
  },
  body: JSON.stringify(body),
});

describe('connexion du compte joint', () => {
  it('renvoie l’adresse de la banque à un membre du foyer', async () => {
    const s = await setup();
    const response = await s.call('/connect', post(await s.token()));
    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(APP);
    expect(await response.json()).toEqual({ url: 'https://banque.example/autoriser?x=1' });

    const auth = s.calls.find((c) => c.url.endsWith('/auth'));
    const body = auth?.body as {
      redirect_url: string;
      state: string;
      access: { valid_until: string };
    };
    expect(body.redirect_url).toBe(`${WORKER}/callback`);
    // 180 jours moins une heure de marge.
    expect(Date.parse(body.access.valid_until)).toBe(NOW + 15_552_000_000 - 3_600_000);
    expect(s.docs.get(`bankStates/${body.state}`)).toMatchObject({ hid: 'foyer', uid: 'uid-a' });

    // Jeton Enable Banking : application, émetteur et audience attendus.
    const jwt = decodeJwt(auth?.headers.get('authorization')?.slice(7) ?? '');
    expect(jwt.header).toMatchObject({ alg: 'RS256', kid: 'app-id' });
    expect(jwt.payload).toMatchObject({ iss: 'enablebanking.com', aud: 'api.enablebanking.com' });
  });

  it('refuse sans jeton, avec un jeton d’un autre projet ou hors du foyer', async () => {
    const s = await setup();
    expect((await s.call('/connect', { method: 'POST', body: '{}' })).status).toBe(401);
    expect((await s.call('/connect', post(await s.token({ aud: 'autre' })))).status).toBe(401);
    expect((await s.call('/connect', post(await s.token({ exp: 1 })))).status).toBe(401);
    expect((await s.call('/connect', post(await s.token({ sub: 'intrus' })))).status).toBe(403);
    expect(await s.call('/connect', post(await s.token(), { hid: '../x' }))).toMatchObject({
      status: 400,
    });
    expect((await s.call('/inconnu')).status).toBe(404);
    expect((await s.call('/connect', { method: 'OPTIONS' })).status).toBe(204);
  });
});

describe('erreurs', () => {
  it('donnent leur cause à l’appli, sans secret', async () => {
    const s = await setup({}, { EB_ASPSP_NAME: 'Banque Inconnue' });
    const response = await s.call('/connect', post(await s.token()));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error:
        'Erreur du service bancaire : Banque introuvable chez Enable Banking : Banque Inconnue (FR)',
    });
  });
});

describe('retour de la banque', () => {
  const session = {
    session_id: 'session-1',
    accounts: [
      {
        uid: 'compte-1',
        name: 'Compte joint',
        account_id: { iban: 'FR7630006000011234567890189' },
      },
    ],
    access: { valid_until: '2027-06-20T09:00:00Z' },
  };

  it('enregistre la session, masque l’IBAN et lance la première synchronisation', async () => {
    const s = await setup({ session, transactions: [[tx()]] });
    s.docs.set('bankStates/etat-1', {
      hid: 'foyer',
      uid: 'uid-a',
      createdAt: new Date(NOW - 60_000).toISOString(),
    });
    const response = await s.call('/callback?code=c0de&state=etat-1');
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(`${APP}/reglages?banque=ok`);
    expect(s.docs.has('bankStates/etat-1')).toBe(false);
    expect(s.docs.get('bankSessions/foyer')).toEqual({
      sessionId: 'session-1',
      accountUid: 'compte-1',
      validUntil: '2027-06-20T09:00:00Z',
      createdBy: 'uid-a',
    });
    await Promise.all(s.waits);
    expect(s.docs.get('households/foyer/bankConnections/joint')).toMatchObject({
      status: 'active',
      accountName: 'Compte joint',
      ibanMasked: '•••• 0189',
      lastSyncAt: new Date(NOW).toISOString(),
    });
    const transactions = [...s.docs].filter(([k]) =>
      k.startsWith('households/foyer/transactions/'),
    );
    expect(transactions.map(([, v]) => v)).toEqual([
      { date: '2026-12-03', label: 'CB SUPERMARCHE 03/12', amount: -54.2, currency: 'EUR' },
    ]);
  });

  it('renvoie dans l’appli en cas de refus, d’état inconnu ou expiré', async () => {
    const s = await setup({ session });
    expect((await s.call('/callback?state=inconnu&code=c')).headers.get('location')).toContain(
      'banque=invalide',
    );
    s.docs.set('bankStates/vieux', {
      hid: 'foyer',
      uid: 'uid-a',
      createdAt: new Date(NOW - 7_200_000).toISOString(),
    });
    expect((await s.call('/callback?state=vieux&code=c')).headers.get('location')).toContain(
      'banque=expire',
    );
    s.docs.set('bankStates/refus', {
      hid: 'foyer',
      uid: 'uid-a',
      createdAt: new Date(NOW).toISOString(),
    });
    expect(
      (await s.call('/callback?state=refus&error=access_denied')).headers.get('location'),
    ).toContain('banque=refus');
    expect(s.docs.has('bankSessions/foyer')).toBe(false);
  });

  it('refuse un compte autre que celui de l’IBAN configuré', async () => {
    const s = await setup({ session }, { EB_ACCOUNT_IBAN: 'FR7600000000000000000000222' });
    s.docs.set('bankStates/e', {
      hid: 'foyer',
      uid: 'uid-a',
      createdAt: new Date(NOW).toISOString(),
    });
    expect((await s.call('/callback?state=e&code=c')).headers.get('location')).toContain(
      'banque=autre-compte',
    );
    const t = await setup({ session: { ...session, accounts: [] } });
    t.docs.set('bankStates/e', {
      hid: 'foyer',
      uid: 'uid-a',
      createdAt: new Date(NOW).toISOString(),
    });
    expect((await t.call('/callback?state=e&code=c')).headers.get('location')).toContain(
      'banque=aucun-compte',
    );
    expect(s.docs.has('bankSessions/foyer') || t.docs.has('bankSessions/foyer')).toBe(false);
  });
});

describe('choix du compte joint', () => {
  const a = { uid: 'a', account_id: { iban: 'FR76 0000 0000 0000 0000 0000 111' } };
  const b = { uid: 'b', account_id: { iban: 'FR7600000000000000000000222' } };
  it('prend le compte de l’IBAN configuré, sinon le premier compte autorisé', () => {
    expect(pickAccount([a, b], 'fr76 0000 0000 0000 0000 0000 222')).toBe(b);
    expect(pickAccount([a, b], 'FR7699')).toBeUndefined();
    expect(pickAccount([a, b], undefined)).toBe(a);
    expect(pickAccount([], undefined)).toBeUndefined();
  });
});

describe('synchronisation', () => {
  async function connected(bank: FakeBank) {
    const s = await setup(bank);
    s.docs.set('bankSessions/foyer', {
      sessionId: 's',
      accountUid: 'compte-1',
      validUntil: '2027-06-20T09:00:00Z',
    });
    s.docs.set('households/foyer/bankConnections/joint', {
      status: 'active',
      lastSyncAt: '2026-12-20T10:00:00Z',
    });
    return s;
  }

  it('reprend 10 jours avant la dernière synchronisation, toutes pages comprises, sans toucher au classement', async () => {
    const s = await connected({
      transactions: [
        [tx(), tx({ entry_reference: 'ref-2', status: 'PDNG' })],
        [
          tx({
            entry_reference: 'ref-3',
            credit_debit_indicator: 'CRDT',
            transaction_amount: { amount: '1980.00', currency: 'EUR' },
            remittance_information: [],
            debtor: { name: 'VIR CAMILLE' },
          }),
        ],
      ],
    });
    const first = await s.call('/sync', post(await s.token()));
    expect(await first.json()).toEqual({ count: 2 });
    const request = s.calls.find((c) => c.url.includes('/transactions'));
    expect(new URL(request?.url ?? '').searchParams.get('date_from')).toBe('2026-12-10');
    // Utilisateur présent : la banque en est informée.
    expect(request?.headers.get('psu-ip-address')).toBe('192.0.2.1');

    // Un classement fait dans l'appli survit à la synchronisation suivante.
    const key = [...s.docs.keys()].find(
      (k) => k.includes('/transactions/') && s.docs.get(k)?.amount === 1980,
    );
    s.docs.set(key ?? '', { ...s.docs.get(key ?? ''), categoryId: 'salaires' });
    s.docs.set('bankStates/abandon', { hid: 'foyer', createdAt: '2026-12-21T10:00:00Z' });
    s.docs.set('bankStates/recent', { hid: 'foyer', createdAt: new Date(NOW).toISOString() });
    await syncAll(s.deps);
    expect([...s.docs.keys()].filter((k) => k.startsWith('bankStates/'))).toEqual([
      'bankStates/recent',
    ]);
    expect(s.docs.get(key ?? '')).toEqual({
      date: '2026-12-03',
      label: 'VIR CAMILLE',
      amount: 1980,
      currency: 'EUR',
      categoryId: 'salaires',
    });
  });

  it('lit le solde du compte joint, comptable de préférence, sans bloquer la synchronisation', async () => {
    const joint = 'households/foyer/bankConnections/joint';
    const s = await connected({
      transactions: [[tx()]],
      balances: [
        { balance_amount: { amount: '1900.00', currency: 'EUR' }, balance_type: 'ITAV' },
        {
          balance_amount: { amount: '2310.45', currency: 'EUR' },
          balance_type: 'CLBD',
          reference_date: '2026-12-21',
        },
      ],
    });
    await s.call('/sync', post(await s.token()));
    expect(s.docs.get(joint)).toMatchObject({ balance: 2310.45, balanceDate: '2026-12-21' });

    // Sans date de référence : celle du jour. Type inconnu : retenu faute de mieux.
    const t = await connected({
      balances: [{ balance_amount: { amount: '-12.5', currency: 'EUR' }, balance_type: 'AUTRE' }],
    });
    await syncAll(t.deps);
    expect(t.docs.get(joint)).toMatchObject({ balance: -12.5, balanceDate: '2026-12-22' });

    // Solde absent, illisible ou refusé : la synchronisation passe, l'ancien solde reste.
    for (const balances of [
      undefined,
      [{ balance_amount: { amount: 'n/a', currency: 'EUR' }, balance_type: 'CLBD' }],
      'erreur' as const,
    ]) {
      const u = await connected({ transactions: [[tx()]], ...(balances ? { balances } : {}) });
      u.docs.set(joint, { ...u.docs.get(joint), balance: 100, balanceDate: '2026-12-01' });
      await syncAll(u.deps);
      expect(u.docs.get(joint)).toMatchObject({
        status: 'active',
        balance: 100,
        balanceDate: '2026-12-01',
      });
    }
  });

  it('signale une autorisation expirée ou retirée', async () => {
    const s = await connected({ error: { status: 401, body: '{"error":"EXPIRED_SESSION"}' } });
    const response = await s.call('/sync', post(await s.token()));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: 'Erreur du service bancaire : Enable Banking : erreur 401 {"error":"EXPIRED_SESSION"}',
    });
    expect(s.docs.get('households/foyer/bankConnections/joint')).toMatchObject({
      status: 'expired',
    });

    const t = await connected({ error: { status: 503, body: 'indisponible' } });
    await syncAll(t.deps);
    expect(t.docs.get('households/foyer/bankConnections/joint')).toMatchObject({ status: 'error' });

    const u = await connected({});
    u.docs.set('bankSessions/foyer', {
      sessionId: 's',
      accountUid: 'c',
      validUntil: '2026-12-01T00:00:00Z',
    });
    await syncAll(u.deps);
    expect(u.docs.get('households/foyer/bankConnections/joint')).toMatchObject({
      status: 'expired',
    });
    expect(u.calls.some((c) => c.url.includes('/transactions'))).toBe(false);
  });
});
