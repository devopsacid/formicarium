import type { WarPanel } from '@formicarium/protocol';

/**
 * What the war UI shows: the latest war panel (null before the first aggregate and in a normal
 * scenario), whether the panel is open, whether the end banner was dismissed ("Keep watching"),
 * which colony the A/B overlay toggle shows and a short notice (a brush refusal).
 */
export interface WarState {
  panel: WarPanel | null;
  open: boolean;
  bannerDismissed: boolean;
  /** Colony whose Home (territory) and Alarm overlays are shown. */
  overlayColony: number;
  notice: 'brushRefused' | null;
}

export interface WarStore {
  get(): WarState;
  set(patch: Partial<WarState>): void;
  subscribe(listener: (state: WarState) => void): () => void;
}

export function createWarStore(initial: Partial<WarState> = {}): WarStore {
  let state: WarState = {
    panel: null,
    open: true,
    bannerDismissed: false,
    overlayColony: 0,
    notice: null,
    ...initial,
  };
  const listeners = new Set<(s: WarState) => void>();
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

/** Two panels equal in every word: the page skips a store update when nothing changed. */
export function samePanel(a: WarPanel | null, b: WarPanel | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (
    a.state !== b.state ||
    a.colonyCount !== b.colonyCount ||
    a.playerColony !== b.playerColony ||
    a.winner !== b.winner ||
    a.endReason !== b.endReason ||
    a.endTick !== b.endTick ||
    a.maxTick !== b.maxTick
  )
    return false;
  return a.colonies.every((row, i) => {
    const o = b.colonies[i];
    return (
      o !== undefined && (Object.keys(row) as (keyof typeof row)[]).every((k) => row[k] === o[k])
    );
  });
}
