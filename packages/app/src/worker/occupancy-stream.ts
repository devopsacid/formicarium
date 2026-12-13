import {
  CarriedType,
  MAX_ROOMS_PER_NEST,
  OCCUPANCY_MAX_ROWS,
  OCCUPANCY_ROW_WORDS,
  OccWord,
  SOIL_HEADROOM_CELLS,
  TaskId,
  encodeOccupancy,
} from '@formicarium/protocol';
import {
  ENTITY_INDEX_BITS,
  Flag,
  IdleState,
  Kind,
  NEST_LAYER_BASE,
  type Colony,
} from '@formicarium/sim';

/** `ZoneKind` ids are 0..15 (`RoomMap` keeps 16 tag counters per room). */
const TAG_COUNT = 16;
const W = OCCUPANCY_ROW_WORDS;
/** 1 for a carried type that counts as food (sugar, prey load, prey portion, seed), by carried-type byte. */
const FOOD_CARRIED = new Uint8Array(256);
FOOD_CARRIED[CarriedType.SUGAR_LOAD] = 1;
FOOD_CARRIED[CarriedType.PREY_LOAD] = 1;
FOOD_CARRIED[CarriedType.PREY_PORTION] = 1;
FOOD_CARRIED[CarriedType.SEED] = 1;

/**
 * Per-room occupancy of one nest (ADR-014 section 3; protocol 7). Lives in the worker path and
 * runs outside `sim.step`: one read-only pass over the entity columns, only for the subscribed
 * nest, into one preallocated counter array. Only the outgoing buffer is allocated. It never
 * calls a sim method that mutates.
 */
export class OccupancyStream {
  readonly #colony: Colony;
  readonly #counts = new Int32Array(OCCUPANCY_MAX_ROWS * W);
  /** Row index of a room id in the message (0 = not in a listed room). */
  readonly #rowOfRoom = new Uint8Array(MAX_ROOMS_PER_NEST + 1);
  readonly #last = new Int32Array(OCCUPANCY_MAX_ROWS * W);
  #lastRows = -1;
  #lastNest = -1;

  constructor(colony: Colony) {
    this.#colony = colony;
  }

  /** Forget what was sent, so the next `read` of any nest sends. */
  reset(): void {
    this.#lastRows = -1;
    this.#lastNest = -1;
  }

  /**
   * Count nest row `row` now. Returns the encoded message, or null when the nest has no section,
   * or (unless `force`) when the counts equal the last message of this nest.
   */
  read(row: number, force: boolean): ArrayBuffer | null {
    const c = this.#colony;
    const nav = c.nav;
    if (nav === null || !Number.isInteger(row) || row < 0 || row >= nav.soil.rows) return null;
    if (row >= c.nests.count || !nav.soil.isFilled(row)) return null;
    const rows = this.#count(row);
    const words = rows * W;
    let changed = force || row !== this.#lastNest || rows !== this.#lastRows;
    if (!changed) {
      for (let i = 0; i < words; i++) {
        if (this.#counts[i] !== this.#last[i]) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return null;
    this.#last.set(this.#counts.subarray(0, words));
    this.#lastRows = rows;
    this.#lastNest = row;
    return encodeOccupancy(
      row,
      NEST_LAYER_BASE + row,
      c.nests.colony[row] as number,
      this.#counts,
      rows,
    );
  }

  /** Fill `#counts` for nest `row`; returns the row count. Used by `read` and the tests. */
  #count(row: number): number {
    const c = this.#colony;
    const nav = c.nav as NonNullable<Colony['nav']>;
    const rooms = nav.rooms;
    const counts = this.#counts;
    const rowOfRoom = this.#rowOfRoom;
    rowOfRoom.fill(0);
    // rows: 0 = outside every listed room, then the rooms in id order (as in the `soil` message)
    let rows = 1;
    const listed = Math.min(rooms.count(row), MAX_ROOMS_PER_NEST);
    for (let id = 1; id <= listed; id++) {
      const cells = rooms.cellCount(row, id);
      if (cells === 0) continue;
      rowOfRoom[id] = rows;
      rows++;
    }
    counts.fill(0, 0, rows * W);
    for (let id = 1; id <= listed; id++) {
      const r = rowOfRoom[id] as number;
      if (r === 0) continue;
      const at = r * W;
      counts[at + OccWord.ROOM_ID] = id;
      counts[at + OccWord.CELLS] = rooms.cellCount(row, id);
      let mask = 0;
      for (let t = 0; t < TAG_COUNT; t++) if (rooms.tagCount(row, id, t) > 0) mask |= 1 << t;
      counts[at + OccWord.TAG_MASK] = mask;
    }
    // `RoomMap.roomAt` inlined (one method call per ant was the main cost): the id plane has `SOIL_HEADROOM_CELLS`
    // rows above the section (the sim's `SOIL_HEADROOM`, 32); a test compares with `roomAt`.
    const ids = rooms.ids(row);
    const stride = nav.soil.stride;
    const sw = nav.soil.width(row);
    const sd = nav.soil.depth(row);
    const layer = NEST_LAYER_BASE + row;
    const own = c.nests.colony[row] as number;
    const ants = c.sim.world.ants;
    const k = ants.cols;
    const n = ants.hwm;
    // columns and constants in locals: one property load each, outside the loop
    const kLayer = k.layer;
    const kFlags = k.flags;
    const kKind = k.kind;
    const kColony = k.colony;
    const kPosX = k.posX;
    const kPosY = k.posY;
    const kTask = k.task;
    const kBrood = k.broodStage;
    const kState = k.taskState;
    const kCarried = k.carriedType;
    const planeBase = SOIL_HEADROOM_CELLS * stride;
    const ALIVE = Flag.ALIVE;
    const KIND_WORKER = Kind.WORKER;
    const KIND_BROOD = Kind.BROOD;
    for (let i = 0; i < n; i++) {
      if (kLayer[i] !== layer) continue;
      const f = kFlags[i] as number;
      if ((f & ALIVE) === 0) continue;
      const cx = (kPosX[i] as number) >> 8;
      const cy = (kPosY[i] as number) >> 8;
      // unsigned compare: a negative cell fails `< sw` as a huge number
      let room = 0;
      if (cx >>> 0 < sw && cy >>> 0 < sd) room = ids[planeBase + cy * stride + cx] as number;
      const at = (room <= MAX_ROOMS_PER_NEST ? (rowOfRoom[room] as number) : 0) * W;
      const kind = kKind[i] as number;
      if (kind === KIND_BROOD) {
        if (kColony[i] !== own) continue;
        const stage = kBrood[i] as number;
        if (stage <= 2)
          counts[at + OccWord.EGGS + stage] = (counts[at + OccWord.EGGS + stage] as number) + 1;
        if ((f & Flag.CARRIED) !== 0)
          counts[at + OccWord.BROOD_CARRIED] = (counts[at + OccWord.BROOD_CARRIED] as number) + 1;
      } else if (kind === KIND_WORKER) {
        if (kColony[i] !== own) continue;
        const task = kTask[i] as number;
        if (task <= TaskId.FIGHT)
          counts[at + OccWord.TASK_FIRST + task] =
            (counts[at + OccWord.TASK_FIRST + task] as number) + 1;
        if (task === TaskId.IDLE) {
          const st = kState[i];
          if (st === IdleState.REST)
            counts[at + OccWord.IDLE_REST] = (counts[at + OccWord.IDLE_REST] as number) + 1;
          else if (st === IdleState.MILL)
            counts[at + OccWord.IDLE_MILL] = (counts[at + OccWord.IDLE_MILL] as number) + 1;
          else if (st === IdleState.FEED)
            counts[at + OccWord.IDLE_FEED] = (counts[at + OccWord.IDLE_FEED] as number) + 1;
        } else if (task === TaskId.NURSE && this.#attendsQueen(i, n)) {
          counts[at + OccWord.QUEEN_ATTENDANTS] =
            (counts[at + OccWord.QUEEN_ATTENDANTS] as number) + 1;
        }
        counts[at + OccWord.CARRYING_FOOD] =
          (counts[at + OccWord.CARRYING_FOOD] as number) +
          (FOOD_CARRIED[kCarried[i] as number] as number);
      } else if (kind === Kind.CORPSE) {
        counts[at + OccWord.CORPSES] = (counts[at + OccWord.CORPSES] as number) + 1;
      } else if (kColony[i] !== own) {
        continue;
      } else if (kind === Kind.QUEEN) {
        counts[at + OccWord.QUEENS] = (counts[at + OccWord.QUEENS] as number) + 1;
      } else if (kind === Kind.MALE || kind === Kind.GYNE) {
        counts[at + OccWord.ALATES] = (counts[at + OccWord.ALATES] as number) + 1;
      }
    }
    return rows;
  }

  /** A NURSE worker whose target is a live queen of the same generation (rare, so out of the loop). */
  #attendsQueen(i: number, n: number): boolean {
    const k = this.#colony.sim.world.ants.cols;
    const target = k.taskTarget[i] as number;
    const slot = target & ((1 << ENTITY_INDEX_BITS) - 1);
    return (
      target !== 0 &&
      slot < n &&
      ((k.flags[slot] as number) & Flag.ALIVE) !== 0 &&
      k.kind[slot] === Kind.QUEEN &&
      k.gen[slot] === target >>> ENTITY_INDEX_BITS
    );
  }

  /**
   * Test helper: the counters of the last pass for nest `row` (a fresh pass, nothing is sent or
   * remembered). Row count first, then the words.
   */
  snapshot(row: number): { rows: number; words: Int32Array } | null {
    const nav = this.#colony.nav;
    if (nav === null || row < 0 || row >= nav.soil.rows || !nav.soil.isFilled(row)) return null;
    const rows = this.#count(row);
    return { rows, words: this.#counts.slice(0, rows * W) };
  }
}
