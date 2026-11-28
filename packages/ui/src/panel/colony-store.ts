import type { ColonyPanel } from '@formicarium/protocol';

/** What the colony drawer shows: the latest panel words (null = no living colony) and open state. */
export interface ColonyState {
  panel: ColonyPanel | null;
  open: boolean;
}

export interface ColonyStore {
  get(): ColonyState;
  set(patch: Partial<ColonyState>): void;
  subscribe(listener: (state: ColonyState) => void): () => void;
}

export function createColonyStore(initial: Partial<ColonyState> = {}): ColonyStore {
  let state: ColonyState = { panel: null, open: false, ...initial };
  const listeners = new Set<(s: ColonyState) => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const l of [...listeners]) l(state);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
