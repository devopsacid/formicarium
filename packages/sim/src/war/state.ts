/**
 * War state (ADR-011 section 3.3): one Int32 word array, hashed raw as section tag 16 (`WAR`,
 * section version 1). Header words, then one block of `COLONY_WORDS` per colony. The holder
 * counts, damage buffers and runtime constants are derived and not hashed.
 */
import type { StateSection, WordSink, WordSource } from '../sim.ts';
import type { ColonyStats } from '../world.ts';
import { NO_COLONY, WarPhase } from './tasks.ts';

export const WAR_HASH_TAG = 16;
export const WAR_SECTION_VERSION = 1;

/** Header word offsets. */
export const WarHeader = {
  STATE: 0,
  WINNER: 1,
  REASON: 2,
  END_TICK: 3,
  PLAYER: 4,
  COLONY_COUNT: 5,
} as const;
export const HEADER_WORDS = 8;
export const COLONY_WORDS = 64;
/** Fight sites remembered per colony. */
export const RING_SITES = 8;

/** Word offsets inside a colony block. */
export const WarCol = {
  ALIVE: 0,
  INSIDE: 1,
  FIGHTING: 2,
  INJURED: 3,
  DEATHS: 4,
  KILLS: 5,
  CORPSES_RETRIEVED: 6,
  CORPSE_FOOD: 7,
  LOOT_IN: 8,
  LOOT_OUT: 9,
  SPENT: 10,
  FOOD_LOST: 11,
  RAID_PRESSURE: 12,
  NEST_STATE: 13,
  BREACH_TICK: 14,
  HOLD_TICKS: 15,
  DEATHS_WIN: 16,
  KILLS_WIN: 17,
  CONTACTS_WIN: 18,
  LAST_STROKE: 19,
  STROKES_PERIOD: 20,
  DEATHS_PREV: 21,
  KILLS_PREV: 22,
  CONTACTS_PREV: 23,
  REINFORCED: 24,
  START_ANTS: 25,
  RING_HEAD: 26,
  OUT_TICK: 27,
  /** The AI raid front: where its alarm path has got to (x, y), and whether it is set. */
  FRONT_X: 56,
  FRONT_Y: 57,
  FRONT_SET: 58,
  /** `RING_SITES` entries of (x, y, tick). */
  RING: 28,
} as const;

export class WarState {
  readonly colonyCount: number;
  readonly words: Int32Array;

  constructor(colonyCount: number, playerColony: number) {
    this.colonyCount = colonyCount;
    this.words = new Int32Array(HEADER_WORDS + colonyCount * COLONY_WORDS);
    this.words[WarHeader.STATE] = WarPhase.RUNNING;
    this.words[WarHeader.WINNER] = NO_COLONY;
    this.words[WarHeader.PLAYER] = playerColony;
    this.words[WarHeader.COLONY_COUNT] = colonyCount;
    for (let c = 0; c < colonyCount; c++) this.words[this.base(c) + WarCol.OUT_TICK] = -1;
  }

  base(colony: number): number {
    return HEADER_WORDS + colony * COLONY_WORDS;
  }

  get(colony: number, k: number): number {
    return this.words[this.base(colony) + k] as number;
  }

  set(colony: number, k: number, v: number): void {
    this.words[this.base(colony) + k] = v;
  }

  add(colony: number, k: number, d: number): void {
    const i = this.base(colony) + k;
    this.words[i] = (this.words[i] as number) + d;
  }

  get phase(): number {
    return this.words[WarHeader.STATE] as number;
  }
  get winner(): number {
    return this.words[WarHeader.WINNER] as number;
  }
  get reason(): number {
    return this.words[WarHeader.REASON] as number;
  }
  get endTick(): number {
    return this.words[WarHeader.END_TICK] as number;
  }

  /** Remember a fight site of `colony` (own knowledge of the AI). */
  recordSite(colony: number, x: number, y: number, tick: number): void {
    const b = this.base(colony);
    const head = this.words[b + WarCol.RING_HEAD] as number;
    const at = b + WarCol.RING + (head % RING_SITES) * 3;
    this.words[at] = x;
    this.words[at + 1] = y;
    this.words[at + 2] = tick;
    this.words[b + WarCol.RING_HEAD] = head + 1;
  }

  /** Index into `words` of the latest fight site of `colony`, or -1 when none. */
  latestSite(colony: number): number {
    const b = this.base(colony);
    const head = this.words[b + WarCol.RING_HEAD] as number;
    return head === 0 ? -1 : b + WarCol.RING + ((head - 1) % RING_SITES) * 3;
  }

  /** The colony store, derived from hashed words (ADR-011 section 3.3). */
  foodStore(colony: number, stats: ColonyStats): number {
    return (
      (stats.foodDelivered[colony] as number) +
      this.get(colony, WarCol.CORPSE_FOOD) +
      this.get(colony, WarCol.LOOT_IN) -
      this.get(colony, WarCol.LOOT_OUT) -
      this.get(colony, WarCol.SPENT)
    );
  }

  hashSection(): StateSection {
    const words = this.words;
    return {
      tag: WAR_HASH_TAG,
      version: WAR_SECTION_VERSION,
      wordCount: () => 1 + words.length,
      write(h: WordSink) {
        h.word(WAR_SECTION_VERSION);
        for (let k = 0; k < words.length; k++) h.word(words[k] as number);
      },
      read(src: WordSource) {
        if (src.word() !== WAR_SECTION_VERSION) throw new Error('save has another war layout');
        for (let k = 0; k < words.length; k++) words[k] = src.word() | 0;
      },
    };
  }
}
