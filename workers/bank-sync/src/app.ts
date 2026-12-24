/**
 * Routes du service :
 *   POST /connect   (jeton Firebase) → adresse de la banque pour autoriser le compte
 *   GET  /callback  retour de la banque → session enregistrée, retour dans l'appli
 *   POST /sync      (jeton Firebase) → « Actualiser » : synchronisation immédiate
 * et la tâche planifiée, qui synchronise tous les foyers connectés.
 */
import { maskIban } from '@budget/core';
import { EbError, EnableBanking, type EbAccount, type PsuHeaders } from './enablebanking.ts';
import { Firestore } from './firestore.ts';
import {
  parseServiceAccount,
  serviceAccountToken,
  verifyFirebaseIdToken,
  type Fetch,
} from './google.ts';
import { notifyHousehold } from './notify.ts';
import { connectionPath, sessionPath, syncHousehold } from './sync.ts';
import type { VapidKeys } from './webpush.ts';

export interface Env {
  /** Identifiant de l'application Enable Banking (UUID). */
  readonly EB_APP_ID: string;
  /** Secret : clé privée de l'application, PEM PKCS#8. */
  readonly EB_PRIVATE_KEY: string;
  /** Banque du compte joint, nom exact chez Enable Banking, et pays. */
  readonly EB_ASPSP_NAME: string;
  readonly EB_ASPSP_COUNTRY: string;
  /** IBAN du compte joint, quand la banque autorise plusieurs comptes. */
  readonly EB_ACCOUNT_IBAN?: string;
  readonly FIREBASE_PROJECT_ID: string;
  /** Secret : clé JSON du compte de service (accès Firestore). */
  readonly FIREBASE_SERVICE_ACCOUNT: string;
  /** Adresse de l'appli : retour après autorisation, origine autorisée (CORS). */
  readonly APP_URL: string;
  /** Clés VAPID des notifications (scripts/src/vapid-keys.ts) ; absentes : pas de notification. */
  readonly VAPID_PUBLIC_KEY?: string;
  /** Secret. */
  readonly VAPID_PRIVATE_KEY?: string;
}

export interface Deps {
  readonly env: Env;
  readonly db: Firestore;
  readonly bank: EnableBanking;
  readonly fetchFn: Fetch;
  readonly now: () => number;
}

export function createDeps(env: Env, fetchFn: Fetch, now = () => Date.now()): Deps {
  const token = serviceAccountToken(
    parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT),
    fetchFn,
    now,
  );
  return {
    env,
    fetchFn,
    now,
    db: new Firestore(env.FIREBASE_PROJECT_ID, token, fetchFn),
    bank: new EnableBanking(env.EB_APP_ID, env.EB_PRIVATE_KEY, fetchFn, now),
  };
}

const STATE_TTL = 3_600_000;
/** Marge sous la durée maximale de la banque, pour qu'elle accepte la demande. */
const CONSENT_MARGIN = 3_600_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function cors(env: Env): Record<string, string> {
  return {
    'access-control-allow-origin': new URL(env.APP_URL).origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

const json = (env: Env, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...cors(env) },
  });

const backToApp = (env: Env, result: string) =>
  Response.redirect(`${new URL('/reglages', env.APP_URL).href}?banque=${result}`, 302);

/** Membre authentifié du foyer demandé. */
async function member(deps: Deps, request: Request): Promise<{ uid: string; hid: string }> {
  const auth = request.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) throw new HttpError(401, 'Connexion requise');
  let uid: string;
  try {
    uid = await verifyFirebaseIdToken(
      auth.slice(7),
      deps.env.FIREBASE_PROJECT_ID,
      deps.fetchFn,
      deps.now,
    );
  } catch {
    throw new HttpError(401, 'Connexion refusée');
  }
  const body = await request.json<{ hid?: unknown }>().catch(() => ({ hid: undefined }));
  if (typeof body.hid !== 'string' || !/^[\w-]{1,64}$/.test(body.hid)) {
    throw new HttpError(400, 'Foyer manquant');
  }
  const household = await deps.db.get(`households/${body.hid}`);
  const members = household?.members;
  if (!Array.isArray(members) || !members.includes(uid)) throw new HttpError(403, 'Accès refusé');
  return { uid, hid: body.hid };
}

function psuHeaders(request: Request): PsuHeaders | undefined {
  const ip = request.headers.get('cf-connecting-ip');
  return ip ? { ip, userAgent: request.headers.get('user-agent') ?? '' } : undefined;
}

async function connect(deps: Deps, request: Request): Promise<Response> {
  const { uid, hid } = await member(deps, request);
  const { env, bank, db, now } = deps;
  const maxSeconds = await bank.maxConsentSeconds(env.EB_ASPSP_NAME, env.EB_ASPSP_COUNTRY);
  const state = crypto.randomUUID();
  await db.commit([
    { path: `bankStates/${state}`, data: { hid, uid, createdAt: new Date(now()).toISOString() } },
  ]);
  const url = await bank.startAuth({
    aspspName: env.EB_ASPSP_NAME,
    country: env.EB_ASPSP_COUNTRY,
    redirectUrl: new URL('/callback', request.url).href,
    state,
    validUntil: new Date(now() + maxSeconds * 1000 - CONSENT_MARGIN).toISOString(),
  });
  return json(env, { url });
}

async function callback(deps: Deps, request: Request, ctx: ExecutionContext): Promise<Response> {
  const { env, db, bank, now } = deps;
  const params = new URL(request.url).searchParams;
  const state = params.get('state') ?? '';
  const stored = /^[\w-]{1,64}$/.test(state) ? await db.get(`bankStates/${state}`) : null;
  if (!stored || typeof stored.hid !== 'string') return backToApp(env, 'invalide');
  await db.remove(`bankStates/${state}`);
  const created = typeof stored.createdAt === 'string' ? Date.parse(stored.createdAt) : 0;
  if (now() - created > STATE_TTL) return backToApp(env, 'expire');

  const code = params.get('code');
  if (!code || params.get('error')) return backToApp(env, 'refus');

  const session = await bank.createSession(code);
  if (session.accounts.length === 0) return backToApp(env, 'aucun-compte');
  const account = pickAccount(session.accounts, env.EB_ACCOUNT_IBAN);
  if (!account) {
    console.error(`IBAN configuré absent des ${String(session.accounts.length)} comptes autorisés`);
    return backToApp(env, 'autre-compte');
  }
  const validUntil = session.access?.valid_until ?? new Date(now() + 90 * 86_400_000).toISOString();
  const hid = stored.hid;
  await db.commit([
    {
      path: sessionPath(hid),
      data: {
        sessionId: session.session_id,
        accountUid: account.uid,
        validUntil,
        createdBy: stored.uid,
      },
    },
    {
      path: connectionPath(hid),
      data: {
        status: 'active',
        accountName: account.name ?? 'Compte joint',
        ibanMasked: maskIban(account.account_id?.iban ?? ''),
        validUntil,
      },
      mask: ['status', 'accountName', 'ibanMasked', 'validUntil', 'lastError'],
    },
  ]);
  // Premières opérations tout de suite, sans faire attendre le retour dans l'appli.
  ctx.waitUntil(
    syncHousehold(deps, hid).catch((e: unknown) => {
      console.error(e);
    }),
  );
  return backToApp(env, 'ok');
}

const compact = (iban: string | null | undefined) => (iban ?? '').replace(/\s/g, '').toUpperCase();

/**
 * Compte joint parmi les comptes autorisés : celui de l'IBAN configuré
 * (obligatoire en production, voir deploy.yml), sinon le premier.
 */
export function pickAccount(accounts: readonly EbAccount[], iban: string | undefined) {
  if (iban) return accounts.find((a) => compact(a.account_id?.iban) === compact(iban));
  return accounts[0];
}

async function sync(deps: Deps, request: Request): Promise<Response> {
  const { hid } = await member(deps, request);
  const result = await syncHousehold(deps, hid, psuHeaders(request));
  return json(deps.env, result);
}

/**
 * Cause d'une erreur, affichable dans l'appli : jamais de secret (clés,
 * jetons) dans ces messages, seulement l'étape et la réponse du service appelé.
 */
function describe(error: unknown): string {
  if (error instanceof EbError) return `${error.message} ${error.body.slice(0, 300)}`;
  if (error instanceof Error)
    return `${error.name === 'Error' ? '' : `${error.name} : `}${error.message}`;
  return 'inconnue';
}

export async function handleRequest(
  request: Request,
  deps: Deps,
  ctx: ExecutionContext,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  try {
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: cors(deps.env) });
    if (request.method === 'POST' && pathname === '/connect') return await connect(deps, request);
    if (request.method === 'POST' && pathname === '/sync') return await sync(deps, request);
    if (request.method === 'GET' && pathname === '/callback')
      return await callback(deps, request, ctx);
    return json(deps.env, { error: 'Introuvable' }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json(deps.env, { error: error.message }, error.status);
    console.error(error);
    if (pathname === '/callback') return backToApp(deps.env, 'erreur');
    return json(deps.env, { error: `Erreur du service bancaire : ${describe(error)}` }, 502);
  }
}

/** Tâche planifiée : chaque foyer connecté, l'un après l'autre, et ménage des demandes abandonnées. */
function vapidKeys(env: Env): VapidKeys | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
  return publicKey && privateKey ? { publicKey, privateKey, subject: env.APP_URL } : null;
}

export async function syncAll(deps: Deps): Promise<void> {
  for (const { id, data } of await deps.db.list('bankStates')) {
    const created = typeof data.createdAt === 'string' ? Date.parse(data.createdAt) : 0;
    if (deps.now() - created > STATE_TTL) await deps.db.remove(`bankStates/${id}`);
  }
  const vapid = vapidKeys(deps.env);
  for (const { id } of await deps.db.list('bankSessions')) {
    await syncHousehold(deps, id).catch((e: unknown) => {
      console.error(`Foyer ${id} :`, e);
    });
    // Même après un échec : l'autorisation bancaire expirée est justement à rappeler.
    if (vapid) {
      await notifyHousehold({ ...deps, vapid }, id).catch((e: unknown) => {
        console.error(`Foyer ${id}, notifications :`, e);
      });
    }
  }
}
