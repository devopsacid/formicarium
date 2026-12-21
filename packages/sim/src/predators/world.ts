/**
 * The state of a predator world besides the animal columns: the bird event, the counters and the
 * per-colony kill budget (ADR-015 section 2.5 and addendum B, D). All of it is hashed and saved
 * in the ANIMALS section.
 */
import type { StateSection, WordSink, WordSource, World } from '../sim.ts';
import { MAX_COLONIES } from '../world.ts';
import { ANIMAL_REGISTRY_VERSION, type AnimalStore } from './store.ts';

/** Words of the bird record (`PredatorWorld.bird`). */
export const BirdWord = {
  STATE: 0,
  KIND: 1,
  X: 2,
  Y: 3,
  RADIUS_PU: 4,
  /** Ticks left in the phase. */
  PHASE_TICKS: 5,
  /** Ticks to the next once-per-second check of the visit. */
  STRIKE_TIMER: 6,
  KILLS: 7,
  EVENTS_CUM: 8,
  /** Start tick of the day's visit, `NO_VISIT` when there is none. */
  NEXT_VISIT: 9,
  /** 1 when the player dropped this event. */
  PLACED: 10,
  COUNT: 11,
} as const;
export const NO_VISIT = -1;

/** Words of `PredatorWorld.counters`. */
export const Counter = {
  KILLS_HUNTER: 0,
  KILLS_BIRD: 1,
  PLACED: 2,
  PLACE_REFUSED: 3,
  SPAWN_SHORT: 4,
  /** -1 = none. */
  LAST_KILL_TICK: 5,
  LAST_KILL_X: 6,
  LAST_KILL_Y: 7,
  REFUSED_ENTRANCE: 8,
  REFUSED_SMALL: 9,
  REFUSED_BUDGET: 10,
  /** First tick a player bird may be dropped again. */
  PLAYER_BIRD_READY: 11,
  /** `PlaceRefusal` of the last refusal. */
  REFUSED_WHY: 12,
  COUNT: 13,
} as const;

/** Words per colony of the budget: `budgetMilli`, `carry`, `workersAtAccrual`. */
export const BUDGET_WORDS = 3;

export class PredatorWorld {
  readonly bird = new Int32Array(BirdWord.COUNT);
  readonly counters = new Int32Array(Counter.COUNT);
  /** Per colony, milli-kills; never below -2,000. */
  readonly budget = new Int32Array(MAX_COLONIES);
  /** Per colony, 0..71: the remainder of the accrual division. */
  readonly carry = new Int32Array(MAX_COLONIES);
  /** Per colony, the living workers read at the last accrual. */
  readonly workersAtAccrual = new Uint32Array(MAX_COLONIES);

  constructor() {
    this.bird[BirdWord.NEXT_VISIT] = NO_VISIT;
    this.counters[Counter.LAST_KILL_TICK] = -1;
  }

  static readonly wordCount = BirdWord.COUNT + Counter.COUNT + 3 * MAX_COLONIES;
}

/** The ANIMALS section, tag 14 (ADR-015 section 2.5): the store columns, then `PredatorWorld`. */
export function animalsSection(store: AnimalStore, pw: PredatorWorld, tag: number): StateSection {
  return {
    tag,
    version: ANIMAL_REGISTRY_VERSION,
    wordCount(): number {
      let words = 1;
      for (const c of store.columns) if (c.hashed) words += (store.hwm * c.slotBytes + 3) >> 2;
      return words + PredatorWorld.wordCount;
    },
    write(h: WordSink): void {
      const hwm = store.hwm;
      h.word(hwm);
      for (const c of store.columns)
        if (c.hashed) h.bytes(store.u32, store.u8, c.offset, hwm * c.slotBytes);
      for (const w of pw.bird) h.word(w >>> 0);
      for (const w of pw.counters) h.word(w >>> 0);
      for (const w of pw.budget) h.word(w >>> 0);
      for (const w of pw.carry) h.word(w >>> 0);
      for (const w of pw.workersAtAccrual) h.word(w >>> 0);
    },
    read(src: WordSource, _w: World): void {
      const hwm = src.word();
      if (hwm > store.capacity) throw new Error(`animal hwm ${hwm} is over the capacity`);
      for (const c of store.columns) if (c.hashed) src.bytes(store.u8, c.offset, hwm * c.slotBytes);
      store.restoreBookkeeping(hwm);
      for (let k = 0; k < pw.bird.length; k++) pw.bird[k] = src.word() | 0;
      for (let k = 0; k < pw.counters.length; k++) pw.counters[k] = src.word() | 0;
      for (let k = 0; k < pw.budget.length; k++) pw.budget[k] = src.word() | 0;
      for (let k = 0; k < pw.carry.length; k++) pw.carry[k] = src.word() | 0;
      for (let k = 0; k < pw.workersAtAccrual.length; k++) pw.workersAtAccrual[k] = src.word();
    },
  };
}
