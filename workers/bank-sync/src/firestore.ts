/** Client Firestore minimal, par l'API REST (le SDK d'administration ne tourne pas dans un Worker). */
import type { Fetch } from './google.ts';

export type Data = Record<string, unknown>;

type Value =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: Value[] } }
  | { mapValue: { fields?: Record<string, Value> } };

export function toValue(value: unknown): Value {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
  if (typeof value === 'object') return { mapValue: { fields: toFields(value as Data) } };
  throw new Error(`Valeur non prise en charge : ${typeof value}`);
}

export function fromValue(value: Value): unknown {
  if ('nullValue' in value) return null;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('stringValue' in value) return value.stringValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(fromValue);
  return fromFields(value.mapValue.fields ?? {});
}

export const toFields = (data: Data): Record<string, Value> =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toValue(v)]));

export const fromFields = (fields: Record<string, Value>): Data =>
  Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, fromValue(v)]));

export interface Write {
  /** Chemin du document, ex. households/abc/transactions/xyz. */
  readonly path: string;
  readonly data: Data;
  /**
   * Champs écrits ; les autres champs du document sont conservés. Un champ du
   * masque absent de `data` est supprimé. Sans masque, le document est remplacé.
   */
  readonly mask?: readonly string[];
}

export class Firestore {
  private readonly root: string;

  constructor(
    private readonly projectId: string,
    private readonly token: () => Promise<string>,
    private readonly fetchFn: Fetch,
  ) {
    this.root = `projects/${projectId}/databases/(default)/documents`;
  }

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await this.token()}`);
    headers.set('content-type', 'application/json');
    return this.fetchFn(url, { ...init, headers });
  }

  private url(suffix: string) {
    return `https://firestore.googleapis.com/v1/${this.root}${suffix}`;
  }

  async get(path: string): Promise<Data | null> {
    const response = await this.call(this.url(`/${path}`));
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Firestore : lecture refusée (${String(response.status)})`);
    const doc = await response.json<{ fields?: Record<string, Value> }>();
    return fromFields(doc.fields ?? {});
  }

  /** Documents d'une collection (identifiant et données). */
  async list(collection: string): Promise<{ id: string; data: Data }[]> {
    const docs: { id: string; data: Data }[] = [];
    let pageToken = '';
    do {
      const query = `?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const response = await this.call(this.url(`/${collection}${query}`));
      if (!response.ok) throw new Error(`Firestore : liste refusée (${String(response.status)})`);
      const body = await response.json<{
        documents?: { name: string; fields?: Record<string, Value> }[];
        nextPageToken?: string;
      }>();
      for (const doc of body.documents ?? []) {
        docs.push({ id: doc.name.split('/').at(-1) ?? '', data: fromFields(doc.fields ?? {}) });
      }
      pageToken = body.nextPageToken ?? '';
    } while (pageToken);
    return docs;
  }

  /** Écritures groupées, par lots de 500 (limite de Firestore). */
  async commit(writes: readonly Write[]): Promise<void> {
    for (let i = 0; i < writes.length; i += 500) {
      const body = {
        writes: writes.slice(i, i + 500).map((w) => ({
          update: { name: `${this.root}/${w.path}`, fields: toFields(w.data) },
          ...(w.mask ? { updateMask: { fieldPaths: w.mask } } : {}),
        })),
      };
      const response = await this.call(this.url(':commit'), {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!response.ok)
        throw new Error(`Firestore : écriture refusée (${String(response.status)})`);
    }
  }

  async remove(path: string): Promise<void> {
    const response = await this.call(this.url(`/${path}`), { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
      throw new Error(`Firestore : suppression refusée (${String(response.status)})`);
    }
  }
}
