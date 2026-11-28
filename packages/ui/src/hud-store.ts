import type { BridgeMode, SpeedLevel } from '@formicarium/protocol';

export interface HudState {
  bridge: BridgeMode | null;
  tick: number;
  tickMs: number;
  entities: number;
  fps: number;
  lagTicks: number;
  speed: SpeedLevel;
  paused: boolean;
  error: string | null;
}

export const initialHudState: HudState = {
  bridge: null,
  tick: 0,
  tickMs: 0,
  entities: 0,
  fps: 0,
  lagTicks: 0,
  speed: 1,
  paused: false,
  error: null,
};

export interface HudStore {
  get(): HudState;
  set(patch: Partial<HudState>): void;
  subscribe(listener: (state: HudState) => void): () => void;
}

/** Tiny observable; the page updates it at most a few times per second. */
export function createHudStore(initial: HudState = initialHudState): HudStore {
  let state = initial;
  const listeners = new Set<(s: HudState) => void>();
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
