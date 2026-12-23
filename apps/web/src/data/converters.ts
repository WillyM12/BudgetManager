/**
 * Lecture du document du foyer. Le format des autres documents est dans
 * @budget/core (documents.ts), partagé avec les scripts.
 */
import type { DocData } from '@budget/core';
import type { Household, MemberProfile } from './model';

export function householdFromDoc(id: string, data: DocData): Household {
  const members = Array.isArray(data.members)
    ? data.members.filter((m): m is string => typeof m === 'string')
    : [];
  const rawProfiles = (data.profiles ?? {}) as Record<string, Partial<MemberProfile>>;
  const profiles: Record<string, MemberProfile> = {};
  for (const uid of members) {
    const raw = rawProfiles[uid];
    profiles[uid] = {
      firstName: raw?.firstName ?? '',
      ...(typeof raw?.transferPattern === 'string' ? { transferPattern: raw.transferPattern } : {}),
    };
  }
  const dismissedAlerts = Array.isArray(data.dismissedAlerts)
    ? data.dismissedAlerts.filter((k): k is string => typeof k === 'string')
    : [];
  const loanPatterns = Array.isArray(data.loanPatterns)
    ? data.loanPatterns.filter((k): k is string => typeof k === 'string' && k.trim() !== '')
    : [];
  return { id, members, profiles, dismissedAlerts, loanPatterns };
}

/**
 * Foyer à afficher quand un compte en a plusieurs (cas anormal, par exemple un
 * foyer créé seul avant d'en rejoindre un autre) : le foyer à deux d'abord,
 * puis le plus ancien. Le choix ne dépend ainsi pas de l'ordre des réponses.
 */
export function pickHousehold(
  docs: readonly { id: string; data: DocData }[],
): { id: string; data: DocData } | undefined {
  const size = (d: DocData) => (Array.isArray(d.members) ? d.members.length : 0);
  const created = (d: DocData) => {
    const value = d.createdAt as { toMillis?: () => number } | null | undefined;
    return typeof value?.toMillis === 'function' ? value.toMillis() : Number.POSITIVE_INFINITY;
  };
  return [...docs].sort(
    (a, b) => size(b.data) - size(a.data) || created(a.data) - created(b.data),
  )[0];
}
