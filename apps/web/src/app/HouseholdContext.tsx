import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Household, HouseholdData } from '../data/model';
import { memberViews, type MemberView } from './members';
import { useRepository } from './RepositoryContext';

export type HouseholdState =
  | { status: 'loading' }
  | { status: 'none' }
  | {
      status: 'ready';
      household: Household;
      data: HouseholdData;
      members: MemberView[];
    };

const HouseholdContext = createContext<HouseholdState | null>(null);

export function HouseholdProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const repository = useRepository();
  const [household, setHousehold] = useState<Household | null | undefined>(undefined);
  // Données étiquetées par foyer : en changeant de foyer, les anciennes sont ignorées.
  const [loaded, setLoaded] = useState<{ hid: string; data: HouseholdData } | null>(null);

  useEffect(() => repository.watchHousehold(uid, setHousehold), [repository, uid]);

  const hid = household?.id;
  useEffect(() => {
    if (!hid) return;
    return repository.watchData(hid, (data) => {
      setLoaded({ hid, data });
    });
  }, [repository, hid]);

  const data = loaded && loaded.hid === hid ? loaded.data : null;
  const state = useMemo<HouseholdState>(() => {
    if (household === undefined) return { status: 'loading' };
    if (household === null) return { status: 'none' };
    if (data === null) return { status: 'loading' };
    return { status: 'ready', household, data, members: memberViews(household) };
  }, [household, data]);

  return <HouseholdContext value={state}>{children}</HouseholdContext>;
}

export function useHouseholdState(): HouseholdState {
  const value = use(HouseholdContext);
  if (!value) throw new Error('useHouseholdState doit être utilisé dans <HouseholdProvider>');
  return value;
}

/** Foyer chargé ; à n'utiliser que sous l'écran qui vérifie `status === 'ready'`. */
export function useHousehold() {
  const state = useHouseholdState();
  if (state.status !== 'ready') throw new Error('Foyer non chargé');
  return state;
}
