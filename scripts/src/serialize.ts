/**
 * Conversion des documents Firestore en JSON et retour, sans perte de type
 * pour les horodatages (seul type non JSON utilisé par l'appli).
 */

export interface TimestampLike {
  seconds: number;
  nanoseconds: number;
  toDate(): Date;
}

export interface DumpedDocument {
  id: string;
  data: Record<string, unknown>;
  collections: Record<string, DumpedDocument[]>;
}

export interface Dump {
  format: 'budgetmanager-backup';
  version: 1;
  projectId: string;
  createdAt: string;
  collections: Record<string, DumpedDocument[]>;
}

const TS_KEY = '__timestamp';

function isTimestamp(value: unknown): value is TimestampLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'seconds' in value &&
    'nanoseconds' in value &&
    'toDate' in value
  );
}

export function encode(value: unknown): unknown {
  if (isTimestamp(value)) return { [TS_KEY]: [value.seconds, value.nanoseconds] };
  if (Array.isArray(value)) return value.map(encode);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
  }
  return value;
}

export function decode(
  value: unknown,
  makeTimestamp: (seconds: number, nanoseconds: number) => unknown,
): unknown {
  if (Array.isArray(value)) return value.map((v) => decode(v, makeTimestamp));
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value);
    const [first] = entries;
    if (entries.length === 1 && first?.[0] === TS_KEY && Array.isArray(first[1])) {
      const [seconds, nanoseconds] = first[1] as [number, number];
      return makeTimestamp(seconds, nanoseconds);
    }
    return Object.fromEntries(entries.map(([k, v]) => [k, decode(v, makeTimestamp)]));
  }
  return value;
}

export function countDocuments(collections: Record<string, DumpedDocument[]>): number {
  return Object.values(collections).reduce(
    (total, docs) => total + docs.reduce((sum, d) => sum + 1 + countDocuments(d.collections), 0),
    0,
  );
}
