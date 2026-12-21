import type { AnimalRow, CellInfo, InspectInfo, Nest } from '@formicarium/protocol';
import type { PileCardInput } from './inspect-format.ts';
import type { RoomCardInput } from './room-card-format.ts';

/** What the card is about. Piles and zones are table rows, so they need no worker round-trip. */
export type InspectTarget =
  | { kind: 'entity'; id: number }
  | { kind: 'pile'; index: number }
  | { kind: 'zone'; nest: number; zone: number }
  /**
   * A room of the viewed nest (nest-detail-view 3.3): by room id, as the `soil` room table lists
   * it. `cell` is the cell that was clicked, when there was one: its rows go in "Cell details".
   */
  | { kind: 'room'; nest: number; room: number; cell?: { x: number; y: number } }
  /** A soil cell of a nest row (protocol 5, `inspectCell`); `y` is negative above the ground line. */
  | { kind: 'cell'; nest: number; x: number; y: number }
  /** A ground cell of an environment world (ADR-012); the kind and water depth are read when picked. */
  | { kind: 'ground'; tx: number; ty: number; feature: number; depthHq: number }
  /** A predator (ADR-015): its animal row `slot` and the generation it had when picked. */
  | { kind: 'animal'; slot: number; gen: number };

/** One worker answer for an entity, plus what only the snapshot knows. */
export interface InspectAnswer {
  id: number;
  alive: boolean;
  tick: number;
  info: InspectInfo;
  /** The snapshot's STARVING flag when the answer arrived. */
  starving: boolean;
}

export interface InspectState {
  target: InspectTarget | null;
  /** Newest answer for the entity target (null until it arrives). */
  answer: InspectAnswer | null;
  /** The last answer that said the entity is alive: what "died" refers to. */
  lastAlive: InspectAnswer | null;
  /** Newest `cellInfo` answer for the cell target (null until it arrives). */
  cell: CellInfo | null;
  /** Tables the pile and zone cards read (refreshed at 4 Hz by the page). */
  piles: PileCardInput[];
  nests: Nest[];
  /** The room target's data (room, occupancy row, nest numbers), refreshed by the page. */
  room: RoomCardInput | null;
  /** The room card was opened from the keyboard: move the focus into it. */
  focusCard: boolean;
  /** The picked animal's newest row (read from the snapshot by the page, 4 Hz); null until read. */
  animal: AnimalRow | null;
  /** The picked animal is gone (hid, or its row was reused): the card keeps its last row with a notice. */
  animalGone: boolean;
}

export interface InspectStore {
  get(): InspectState;
  set(patch: Partial<InspectState>): void;
  subscribe(listener: (state: InspectState) => void): () => void;
}

export const initialInspectState: InspectState = {
  target: null,
  answer: null,
  lastAlive: null,
  cell: null,
  piles: [],
  nests: [],
  room: null,
  focusCard: false,
  animal: null,
  animalGone: false,
};

export function createInspectStore(initial: Partial<InspectState> = {}): InspectStore {
  let state: InspectState = { ...initialInspectState, ...initial };
  const listeners = new Set<(s: InspectState) => void>();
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

export const sameTarget = (a: InspectTarget | null, b: InspectTarget | null): boolean => {
  if (a === null || b === null) return a === b;
  if (a.kind === 'entity') return b.kind === 'entity' && a.id === b.id;
  if (a.kind === 'pile') return b.kind === 'pile' && a.index === b.index;
  if (a.kind === 'animal') return b.kind === 'animal' && a.slot === b.slot && a.gen === b.gen;
  if (a.kind === 'ground') return b.kind === 'ground' && a.tx === b.tx && a.ty === b.ty;
  if (a.kind === 'cell')
    return b.kind === 'cell' && a.nest === b.nest && a.x === b.x && a.y === b.y;
  if (a.kind === 'room')
    return (
      b.kind === 'room' &&
      a.nest === b.nest &&
      a.room === b.room &&
      a.cell?.x === b.cell?.x &&
      a.cell?.y === b.cell?.y
    );
  return b.kind === 'zone' && a.nest === b.nest && a.zone === b.zone;
};

/** Start inspecting `target`: the previous answers are forgotten. */
export function select(state: InspectState, target: InspectTarget): InspectState {
  if (sameTarget(state.target, target)) return state;
  return {
    ...state,
    target,
    answer: null,
    lastAlive: null,
    cell: null,
    room: null,
    animal: null,
    animalGone: false,
  };
}

/** Stop inspecting. */
export function clear(state: InspectState): InspectState {
  return state.target === null
    ? state
    : {
        ...state,
        target: null,
        answer: null,
        lastAlive: null,
        cell: null,
        room: null,
        focusCard: false,
        animal: null,
        animalGone: false,
      };
}

/** Take a worker answer; one for another entity than the target (a late message) is dropped. */
export function applyAnswer(state: InspectState, answer: InspectAnswer): InspectState {
  const t = state.target;
  if (t === null || t.kind !== 'entity' || t.id !== answer.id) return state;
  return { ...state, answer, lastAlive: answer.alive ? answer : state.lastAlive };
}

/** Take a `cellInfo` answer; one for another cell than the target (a late message) is dropped. */
export function applyCellAnswer(
  state: InspectState,
  at: { nest: number; x: number; y: number },
  info: CellInfo,
): InspectState {
  const t = state.target;
  if (t === null) return state;
  const wanted = t.kind === 'room' ? t.cell : t.kind === 'cell' ? t : undefined;
  const nest = t.kind === 'room' || t.kind === 'cell' ? t.nest : -1;
  if (wanted === undefined || nest !== at.nest || wanted.x !== at.x || wanted.y !== at.y)
    return state;
  return { ...state, cell: info };
}

/** Take the animal row the page read for the target; `row` null means the animal is gone (the last row stays). */
export function applyAnimal(state: InspectState, row: AnimalRow | null): InspectState {
  if (state.target?.kind !== 'animal') return state;
  return row === null
    ? { ...state, animalGone: true }
    : { ...state, animal: row, animalGone: false };
}
