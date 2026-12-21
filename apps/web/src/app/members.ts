import type { Household } from '../data/model';

/** Couleurs des membres, reprises de la maquette : bleu pour le premier, orange pour le second. */
const PALETTE = [
  { color: 'var(--color-member-1)', tint: 'var(--color-member-1-tint)' },
  { color: 'var(--color-member-2)', tint: 'var(--color-member-2-tint)' },
] as const;

export interface MemberView {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly tint: string;
}

export function memberViews(household: Household): MemberView[] {
  return household.members.map((id, index) => ({
    id,
    name: household.profiles[id]?.firstName || `Membre ${String(index + 1)}`,
    ...(PALETTE[index] ?? PALETTE[0]),
  }));
}
