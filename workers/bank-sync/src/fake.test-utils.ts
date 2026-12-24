/**
 * Faux serveurs pour les tests : Google (jetons, clés Firebase), Firestore
 * (API REST, en mémoire) et Enable Banking. Aucune requête ne sort.
 */
import { base64url, signJwt } from './jwt.ts';
import { fromFields, toFields, type Data } from './firestore.ts';
import type { EbBalance, EbSession, EbTransaction } from './enablebanking.ts';

export const PROJECT = 'demo-projet';
export const NOW = Date.parse('2026-12-22T10:00:00Z');

const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

export async function rsaKeys() {
  const pair = (await crypto.subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;
  const pkcs8 = (await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer;
  const body = base64url(pkcs8).replace(/-/g, '+').replace(/_/g, '/');
  const pem = `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----\n`;
  const jwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  return { pem, jwk, privateKey: pair.privateKey };
}

export async function firebaseToken(
  privateKey: CryptoKey,
  claims: Record<string, unknown> = {},
): Promise<string> {
  const iat = Math.floor(NOW / 1000) - 10;
  return signJwt(
    { alg: 'RS256', kid: 'cle-1', typ: 'JWT' },
    {
      iss: `https://securetoken.google.com/${PROJECT}`,
      aud: PROJECT,
      sub: 'uid-a',
      iat,
      exp: iat + 3600,
      ...claims,
    },
    privateKey,
  );
}

export interface FakeBank {
  session?: EbSession;
  transactions?: EbTransaction[][];
  /** Soldes du compte ; « erreur » : la banque refuse de les donner. */
  balances?: EbBalance[] | 'erreur';
  error?: { status: number; body: string };
}

/** Serveur simulé ; `docs` est la base Firestore en mémoire, `calls` le journal. */
export function fakeServer(firebaseJwk: JsonWebKey, bank: FakeBank = {}) {
  const docs = new Map<string, Data>();
  const calls: { url: string; body?: unknown; headers: Headers }[] = [];
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  const fs = `https://firestore.googleapis.com/v1/${root}`;

  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  const handle = (input: string, init: RequestInit): Response => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const body =
      typeof init.body === 'string' && init.body.startsWith('{')
        ? (JSON.parse(init.body) as unknown)
        : init.body;
    calls.push({ url: input, body, headers });
    const method = init.method ?? 'GET';

    if (input === 'https://oauth2.googleapis.com/token') {
      return reply({ access_token: 'jeton-google', expires_in: 3600 });
    }
    if (input.includes('securetoken@system.gserviceaccount.com')) {
      return reply({ keys: [{ ...firebaseJwk, kid: 'cle-1' }] });
    }
    if (input.startsWith(fs)) {
      const path = decodeURIComponent(url.pathname).replace(`/v1/${root}`, '').replace(/^\//, '');
      if (path === ':commit' || url.pathname.endsWith(':commit')) {
        for (const w of (
          body as {
            writes: {
              update: { name: string; fields: never };
              updateMask?: { fieldPaths: string[] };
            }[];
          }
        ).writes) {
          const key = w.update.name.replace(`${root}/`, '');
          const data = fromFields(w.update.fields);
          if (w.updateMask) {
            const merged = { ...(docs.get(key) ?? {}) };
            for (const field of w.updateMask.fieldPaths) {
              if (field in data) merged[field] = data[field];
              else Reflect.deleteProperty(merged, field);
            }
            docs.set(key, merged);
          } else docs.set(key, data);
        }
        return reply({});
      }
      if (method === 'DELETE') {
        docs.delete(path);
        return reply({});
      }
      if (docs.has(path))
        return reply({ name: `${root}/${path}`, fields: toFields(docs.get(path) ?? {}) });
      const children = [...docs].filter(
        ([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'),
      );
      if (children.length > 0) {
        return reply({
          documents: children.map(([k, v]) => ({ name: `${root}/${k}`, fields: toFields(v) })),
        });
      }
      return path.split('/').length % 2 === 1 ? reply({}) : reply({ error: 'absent' }, 404);
    }
    if (url.origin === 'https://api.enablebanking.com') {
      if (bank.error) return new Response(bank.error.body, { status: bank.error.status });
      if (url.pathname === '/aspsps') {
        return reply({
          aspsps: [{ name: 'Banque Test', country: 'FR', maximum_consent_validity: 15_552_000 }],
        });
      }
      if (url.pathname === '/auth') return reply({ url: 'https://banque.example/autoriser?x=1' });
      if (url.pathname === '/sessions') return reply(bank.session);
      if (url.pathname.endsWith('/balances')) {
        if (bank.balances === 'erreur') return reply({ error: 'indisponible' }, 503);
        return reply(bank.balances === undefined ? {} : { balances: bank.balances });
      }
      if (url.pathname.endsWith('/transactions')) {
        const pages = bank.transactions ?? [[]];
        const page = Number(url.searchParams.get('continuation_key') ?? 0);
        return reply({
          transactions: pages[page] ?? [],
          continuation_key: page + 1 < pages.length ? String(page + 1) : null,
        });
      }
    }
    return reply({ error: `inattendu : ${method} ${input}` }, 500);
  };
  const fetchFn = (input: string, init: RequestInit = {}) => Promise.resolve(handle(input, init));
  return { fetchFn, docs, calls };
}
