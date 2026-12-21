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
    profiles[uid] = { firstName: rawProfiles[uid]?.firstName ?? '' };
  }
  return { id, members, profiles };
}
