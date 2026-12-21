import type { ColonyPanel, PredatorPanel } from '@formicarium/protocol';

/** One hourly sample of the colony (the page's `TaskHistory`): workers per task id 0..7 and brood. */
export interface HistorySample {
  tick: number;
  tasks: readonly number[];
  eggs: number;
  larvae: number;
  pupae: number;
}

/** Workers of the viewed nest by department (occupancy rows summed by tag), for "Where the workers are". */
export interface WhereView {
  /** Departments that have a room, in tag order (`ZoneKind`), with the workers inside. */
  departments: { tag: number; n: number }[];
  /** Workers in air outside any room, not digging. */
  tunnels: number;
  /** Workers digging. */
  digging: number;
  /** Workers outside the nest (the panel's `workersOutside`). */
  outside: number;
}

/** What the colony drawer shows: the latest panel words (null = no living colony) and open state. */
export interface ColonyState {
  panel: ColonyPanel | null;
  open: boolean;
  /** The newest hourly samples, oldest first (at most 72 are drawn). */
  history: readonly HistorySample[];
  /** Null while no nest is viewed or the worker has not sent occupancy. */
  where: WhereView | null;
  /** The predator panel while the run has predators (ADR-015), else null. */
  predators: PredatorPanel | null;
}

export interface ColonyStore {
  get(): ColonyState;
  set(patch: Partial<ColonyState>): void;
  subscribe(listener: (state: ColonyState) => void): () => void;
}

export function createColonyStore(initial: Partial<ColonyState> = {}): ColonyStore {
  let state: ColonyState = {
    panel: null,
    open: false,
    history: [],
    where: null,
    predators: null,
    ...initial,
  };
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
