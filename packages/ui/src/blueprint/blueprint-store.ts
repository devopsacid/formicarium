import type { BlueprintDraft, BlueprintDrag, BlueprintMode, Cell } from './blueprint-logic.ts';

/** What the blueprint tool tells the player after a commit. */
export type BlueprintStatus =
  { kind: 'idle' } | { kind: 'sent'; pieces: number } | { kind: 'rejected'; detail: string };

export interface BlueprintState {
  mode: BlueprintMode;
  /** Zone kind of a new chamber (0 = general). */
  tag: number;
  /** Pointer drag in progress (corner cells). */
  drag: BlueprintDrag | null;
  /** First corner set from the keyboard, waiting for the second. */
  anchor: Cell | null;
  /** The rectangle waiting for Confirm. */
  draft: BlueprintDraft | null;
  /** What the draft would do, for the summary text: cells to dig, blocked, marks to clear. */
  stats: { toDig: number; blocked: number; marked: number } | null;
  status: BlueprintStatus;
}

export const initialBlueprintState: BlueprintState = {
  mode: 'dig',
  tag: 0,
  drag: null,
  anchor: null,
  draft: null,
  stats: null,
  status: { kind: 'idle' },
};

export interface BlueprintStore {
  get(): BlueprintState;
  set(patch: Partial<BlueprintState>): void;
  subscribe(listener: (state: BlueprintState) => void): () => void;
}

export function createBlueprintStore(initial: Partial<BlueprintState> = {}): BlueprintStore {
  let state: BlueprintState = { ...initialBlueprintState, ...initial };
  const listeners = new Set<(s: BlueprintState) => void>();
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

/** Discard the draft, the drag and the keyboard anchor. */
export const discarded = (): Partial<BlueprintState> => ({
  drag: null,
  anchor: null,
  draft: null,
  stats: null,
});
