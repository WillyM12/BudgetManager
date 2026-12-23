/**
 * Google : jeton d'accès du compte de service (pour Firestore) et vérification
 * des jetons d'identité Firebase envoyés par l'appli.
 */
import { decodeJwt, importPrivateKey, signJwt, verifySignature } from './jwt.ts';

export interface ServiceAccount {
  readonly client_email: string;
  readonly private_key: string;
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function parseServiceAccount(json: string): ServiceAccount {
  const data = JSON.parse(json) as Partial<ServiceAccount>;
  if (!data.client_email || !data.private_key) throw new Error('Compte de service invalide');
  return { client_email: data.client_email, private_key: data.private_key };
}

/** Jeton d'accès OAuth du compte de service, mis en cache jusqu'à 5 min de sa fin. */
export function serviceAccountToken(
  account: ServiceAccount,
  fetchFn: Fetch,
  now = () => Date.now(),
) {
  let cached: { token: string; expiresAt: number } | null = null;
  return async (): Promise<string> => {
    if (cached && cached.expiresAt - 300_000 > now()) return cached.token;
    const iat = Math.floor(now() / 1000);
    const assertion = await signJwt(
      { alg: 'RS256', typ: 'JWT' },
      {
        iss: account.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp: iat + 3600,
      },
      await importPrivateKey(account.private_key),
    );
    const response = await fetchFn('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!response.ok) throw new Error(`Jeton Google refusé (${String(response.status)})`);
    const body = await response.json<{ access_token: string; expires_in: number }>();
    cached = { token: body.access_token, expiresAt: now() + body.expires_in * 1000 };
    return body.access_token;
  };
}

const FIREBASE_KEYS =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

/** Vérifie un jeton d'identité Firebase et renvoie l'uid de l'utilisateur. */
export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  fetchFn: Fetch,
  now = () => Date.now(),
): Promise<string> {
  const jwt = decodeJwt(token);
  const { alg, kid } = jwt.header;
  const { iss, aud, exp, iat, sub } = jwt.payload;
  const seconds = now() / 1000;
  if (alg !== 'RS256' || typeof kid !== 'string') throw new Error('Jeton : algorithme refusé');
  if (iss !== `https://securetoken.google.com/${projectId}` || aud !== projectId) {
    throw new Error('Jeton : mauvais projet');
  }
  if (typeof exp !== 'number' || exp < seconds) throw new Error('Jeton expiré');
  if (typeof iat !== 'number' || iat > seconds + 60) throw new Error('Jeton : date invalide');
  if (typeof sub !== 'string' || !sub) throw new Error('Jeton : utilisateur manquant');

  const response = await fetchFn(FIREBASE_KEYS);
  if (!response.ok) throw new Error('Clés Firebase indisponibles');
  const { keys } = await response.json<{ keys: (JsonWebKey & { kid?: string })[] }>();
  const jwk = keys.find((k) => k.kid === kid);
  if (!jwk || !(await verifySignature(jwt, jwk))) throw new Error('Jeton : signature invalide');
  return sub;
}
