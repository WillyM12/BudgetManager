/**
 * Modifications refusées par le serveur. L'appli n'attend pas ses écritures
 * (hors ligne, spec §7) : sans ce signalement, une écriture refusée (règles
 * d'accès, données invalides) serait annulée sans que personne le sache.
 */
import type { Repository } from './model';

type Listener = (message: string) => void;

const listeners = new Set<Listener>();

export function onWriteError(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function describeWriteError(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'permission-denied') {
    return 'Le serveur a refusé cette modification : elle n’a pas été enregistrée.';
  }
  return 'Une modification n’a pas pu être enregistrée. Réessayez plus tard.';
}

export function reportWriteError(error: unknown): void {
  console.error(error);
  const message = describeWriteError(error);
  listeners.forEach((listener) => {
    listener(message);
  });
}

/** Écritures que les écrans lancent sans les attendre. */
const FIRE_AND_FORGET = [
  'setAlertsDismissed',
  'saveLoanPatterns',
  'updateProfile',
  'saveHouseholdSettings',
  'saveMemberSettings',
  'saveIncome',
  'saveCategory',
  'saveCharge',
  'deleteCharge',
  'saveHousePayment',
  'deleteHousePayment',
  'saveRule',
  'deleteRule',
  'classifyTransaction',
  'closeMonth',
  'reopenMonth',
] as const satisfies readonly (keyof Repository)[];

/** Le même dépôt, qui signale en plus les écritures refusées. */
export function reportingWrites(repository: Repository): Repository {
  const writes = new Set<PropertyKey>(FIRE_AND_FORGET);
  return new Proxy(repository, {
    get(target, name, receiver) {
      const value: unknown = Reflect.get(target, name, receiver);
      if (typeof value !== 'function') return value;
      const method = value as (...args: unknown[]) => unknown;
      if (!writes.has(name)) return method.bind(target);
      return (...args: unknown[]) =>
        (method.apply(target, args) as Promise<void>).catch((error: unknown) => {
          reportWriteError(error);
          throw error;
        });
    },
  });
}
