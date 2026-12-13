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
  #bump(i: number): void {
    this.#counts[i] = (this.#counts[i] as number) + 1;
  }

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
    // `RoomMap.roomAt` inlined (one method call per entity is the pass's main cost): the id plane has
    // `SOIL_HEADROOM_CELLS` rows above the section (the sim's `SOIL_HEADROOM`, 32); a test compares
    // the result with `roomAt`.
    const ids = rooms.ids(row);
    const stride = nav.soil.stride;
    const sw = nav.soil.width(row);
    const sd = nav.soil.depth(row);
    const layer = NEST_LAYER_BASE + row;
    const own = c.nests.colony[row] as number;
    const ants = c.sim.world.ants;
    const k = ants.cols;
    const n = ants.hwm;
    for (let i = 0; i < n; i++) {
      const f = k.flags[i] as number;
      if ((f & Flag.ALIVE) === 0 || k.layer[i] !== layer) continue;
      const cx = (k.posX[i] as number) >> 8;
      const cy = (k.posY[i] as number) >> 8;
      const room =
        cx < 0 || cy < 0 || cx >= sw || cy >= sd
          ? 0
          : (ids[(cy + SOIL_HEADROOM_CELLS) * stride + cx] as number);
      const at = (room <= MAX_ROOMS_PER_NEST ? (rowOfRoom[room] as number) : 0) * W;
      const kind = k.kind[i] as number;
      if (kind === Kind.CORPSE) {
        this.#bump(at + OccWord.CORPSES);
        continue;
      }
      // the nest layer is one colony's; adults and brood of another colony are not counted
      if (k.colony[i] !== own) continue;
      if (kind === Kind.WORKER) {
        const task = k.task[i] as number;
        if (task <= TaskId.FIGHT) this.#bump(at + OccWord.TASK_FIRST + task);
        if (task === TaskId.IDLE) {
          const s = k.taskState[i];
          if (s === IdleState.REST) this.#bump(at + OccWord.IDLE_REST);
          else if (s === IdleState.MILL) this.#bump(at + OccWord.IDLE_MILL);
          else if (s === IdleState.FEED) this.#bump(at + OccWord.IDLE_FEED);
        }
        const ct = k.carriedType[i] as number;
        if (
          ct === CarriedType.SUGAR_LOAD ||
          ct === CarriedType.PREY_LOAD ||
          ct === CarriedType.PREY_PORTION ||
          ct === CarriedType.SEED
        )
          this.#bump(at + OccWord.CARRYING_FOOD);
        if (task === TaskId.NURSE) {
          const target = k.taskTarget[i] as number;
          const slot = target & ((1 << ENTITY_INDEX_BITS) - 1);
          if (
            target !== 0 &&
            slot < n &&
            ((k.flags[slot] as number) & Flag.ALIVE) !== 0 &&
            k.kind[slot] === Kind.QUEEN &&
            k.gen[slot] === target >>> ENTITY_INDEX_BITS
          )
            this.#bump(at + OccWord.QUEEN_ATTENDANTS);
        }
      } else if (kind === Kind.QUEEN) {
        this.#bump(at + OccWord.QUEENS);
      } else if (kind === Kind.MALE || kind === Kind.GYNE) {
        this.#bump(at + OccWord.ALATES);
      } else if (kind === Kind.BROOD) {
        const stage = k.broodStage[i] as number;
        if (stage === 0) this.#bump(at + OccWord.EGGS);
        else if (stage === 1) this.#bump(at + OccWord.LARVAE);
        else if (stage === 2) this.#bump(at + OccWord.PUPAE);
        if ((f & Flag.CARRIED) !== 0) this.#bump(at + OccWord.BROOD_CARRIED);
      }
    }
    return rows;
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
