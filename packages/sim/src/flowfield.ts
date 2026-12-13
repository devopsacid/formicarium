/**
 * Distance fields and navigation inside a nest (ADR-006 section 6.2, the second level of the
 * hierarchy). Per nest row, up to eight u16 cost fields over the air cells of the section:
 * orthogonal step 2, diagonal step 3 with no corner cutting, 65,534 saturated, 65,535 unreachable.
 *
 * The fields are exact shortest-path costs, so they are a pure function of the planes and the
 * derived seed sets (never of how they were computed): opening a cell or adding a seed relaxes
 * the fields from the changed cells (decrease only); closing a cell or removing a seed
 * recomputes the affected field. Both run inside the topology commit, so at every tick boundary
 * the fields equal a rebuild from the planes. They are derived: not hashed, not saved.
 *
 * `NestNavigation` ties the derived data of a row together as one topology-commit consumer:
 * rooms (`rooms.ts`), the fields below, the climate and preferred rooms (`climate.ts`), and
 * answers the steering and congestion queries of the tasks. Nothing allocates after construction.
 */
import { ZoneKind } from '@formicarium/protocol';
import { NestClimate, RoomFlag, type ClimateOptions } from './climate.ts';
import { EntranceFlag, MAX_ENTRANCES_PER_NEST } from './world.ts';
import { NO_ENTRANCE, type NestTable } from './nest.ts';
import type { RuntimeNestTuning } from './runtime/nest-tuning.ts';
import { RoomMap } from './rooms.ts';
import { Mark, SOIL_HEADROOM, type SoilGrid } from './soil.ts';

export const Field = {
  EXIT: 0,
  QUEEN: 1,
  BROOD: 2,
  PUPA: 3,
  STORE: 4,
  DIG: 5,
  ENTRY: 6,
  /** GRANARY (MS) or WINTER (M3.8). */
  SPARE: 7,
} as const;
export const FIELD_COUNT = 8;
export const UNREACHABLE = 65_535;
export const SATURATED = 65_534;

/** Local copies of imported constants: hot loops then read a module variable, not an export getter. */
const HEAD = SOIL_HEADROOM;
const MARK_DIG = Mark.DIG;
const MARK_FILL = Mark.FILL;
const T_QUEEN = ZoneKind.QUEEN;
const T_STORE = ZoneKind.STORE;
const T_ENTRY = ZoneKind.ENTRY;
const T_GUARD = ZoneKind.GUARD;
const T_GRANARY = ZoneKind.GRANARY;
const T_WINTER = ZoneKind.WINTER;
const T_BROOD = ZoneKind.BROOD;
const T_PUPA = ZoneKind.PUPA;
const COST_ORTHO = 2;
const COST_DIAG = 3;
/** `state` plane bit: the cell is a passable air cell of the section; bits 0..7 are the seeds. */
const AIR = 0x100;
/** Opened or seeded cells one commit relaxes before it falls back to recomputing the fields. */
const LIST_CAP = 2_048;

/** Raw seed bits (`raw` plane): what each cell is, before the fallbacks and the preferred rooms. */
const R_QUEEN = 1;
const R_STORE = 2;
const R_DIG = 4;
const R_ENTRY = 8;
const R_SPARE = 16;
const R_BROOD = 32;
const R_PUPA = 64;

export interface NavigationStats {
  /** Field recomputations and relaxations run so far (tests, benches). */
  recomputes: number;
  relaxations: number;
  /** Next-step table entries computed so far (cache misses of `steer`). */
  tableBuilds: number;
}

export class FlowFields {
  readonly soil: SoilGrid;
  readonly planeSize: number;
  readonly #data: Uint16Array[][] = [];
  readonly #state: Uint16Array[] = [];
  readonly #prev: Uint16Array[] = [];
  readonly #queue: Int32Array;
  readonly #inq: Uint8Array;
  readonly #offs: Int32Array;
  readonly #qcap: number;
  #head = 0;
  #tail = 0;
  #size = 0;

  constructor(soil: SoilGrid) {
    this.soil = soil;
    // one spare row at the end so a neighbour read below the last section row stays in range
    this.planeSize = soil.stride * (soil.rowsAllocated + 1);
    for (let r = 0; r < soil.rows; r++) {
      const fields: Uint16Array[] = [];
      for (let f = 0; f < FIELD_COUNT; f++)
        fields.push(new Uint16Array(this.planeSize).fill(UNREACHABLE));
      this.#data.push(fields);
      this.#state.push(new Uint16Array(this.planeSize));
      this.#prev.push(new Uint16Array(this.planeSize));
    }
    this.#qcap = soil.maxW * soil.maxD + 1;
    this.#queue = new Int32Array(this.#qcap);
    this.#inq = new Uint8Array(this.planeSize);
    const s = soil.stride;
    // N, E, S, W, NE, SE, SW, NW
    this.#offs = Int32Array.from([-s, 1, s, -1, -s + 1, s + 1, s - 1, -s - 1]);
  }

  /** The cost field `f` of a row by plane index (`soil.index`). */
  data(row: number, f: number): Uint16Array {
    return (this.#data[row] as Uint16Array[])[f] as Uint16Array;
  }
  /** The cell state plane: AIR (0x100) and the effective seed bits 0..7. */
  state(row: number): Uint16Array {
    return this.#state[row] as Uint16Array;
  }
  prev(row: number): Uint16Array {
    return this.#prev[row] as Uint16Array;
  }
  cost(row: number, f: number, cx: number, cy: number): number {
    return this.data(row, f)[(cy + HEAD) * this.soil.stride + cx] as number;
  }

  clear(row: number): void {
    for (let f = 0; f < FIELD_COUNT; f++) this.data(row, f).fill(UNREACHABLE);
    this.state(row).fill(0);
    this.prev(row).fill(0);
  }

  #push(idx: number): void {
    if ((this.#inq[idx] as number) !== 0) return;
    this.#inq[idx] = 1;
    this.#queue[this.#tail] = idx;
    this.#tail = this.#tail + 1 === this.#qcap ? 0 : this.#tail + 1;
    this.#size++;
  }

  /** Label-correcting drain: every popped cell offers its cost to its air neighbours. */
  #drain(field: Uint16Array, state: Uint16Array, w: number): void {
    const stride = this.soil.stride;
    const offs = this.#offs;
    while (this.#size > 0) {
      const idx = this.#queue[this.#head] as number;
      this.#head = this.#head + 1 === this.#qcap ? 0 : this.#head + 1;
      this.#size--;
      this.#inq[idx] = 0;
      const v = field[idx] as number;
      const x = idx % stride;
      for (let k = 0; k < 8; k++) {
        const n = idx + (offs[k] as number);
        if (((state[n] as number) & AIR) === 0) continue;
        if (k < 4) {
          // x neighbours never wrap: W at x 0 and E at the last column are not in the section
          if (k === 1 ? x + 1 >= w : k === 3 && x === 0) continue;
        } else {
          const ex = k === 4 || k === 5 ? 1 : -1; // east or west step
          if (ex === 1 ? x + 1 >= w : x === 0) continue;
          const sy = k === 4 || k === 7 ? -stride : stride;
          if (
            ((state[idx + ex] as number) & AIR) === 0 ||
            ((state[idx + sy] as number) & AIR) === 0
          )
            continue;
        }
        let nv = v + (k < 4 ? COST_ORTHO : COST_DIAG);
        if (nv > SATURATED) nv = SATURATED;
        if (nv < (field[n] as number)) {
          field[n] = nv;
          this.#push(n);
        }
      }
    }
  }

  /**
   * Full recompute of field `f` of a row: the seeds are the air cells (`air[0..n)`, as
   * `cy << 16 | cx`) whose state has bit `f`.
   */
  recompute(row: number, f: number, air: Int32Array, n: number): void {
    const s = this.soil;
    const field = this.data(row, f);
    const state = this.state(row);
    const w = s.width(row);
    const stride = s.stride;
    field.fill(UNREACHABLE);
    const bit = 1 << f;
    this.#head = 0;
    this.#tail = 0;
    this.#size = 0;
    for (let k = 0; k < n; k++) {
      const cell = air[k] as number;
      const i = ((cell >> 16) + HEAD) * stride + (cell & 0xffff);
      if (((state[i] as number) & bit) !== 0) {
        field[i] = 0;
        this.#push(i);
      }
    }
    this.#drain(field, state, w);
  }

  /**
   * Decrease-only update of field `f` after cells opened or became seeds: `cells[0..n)` are
   * plane indices. A seed cell costs 0; any other listed air cell takes the best offer of its
   * neighbours; the change then spreads.
   */
  relax(row: number, f: number, cells: Int32Array, n: number): void {
    const s = this.soil;
    const field = this.data(row, f);
    const state = this.state(row);
    const stride = s.stride;
    const w = s.width(row);
    const offs = this.#offs;
    const bit = 1 << f;
    this.#head = 0;
    this.#tail = 0;
    this.#size = 0;
    for (let c = 0; c < n; c++) {
      const idx = cells[c] as number;
      const st = state[idx] as number;
      if ((st & AIR) === 0) continue;
      let v: number;
      if ((st & bit) !== 0) v = 0;
      else {
        v = UNREACHABLE;
        const x = idx % stride;
        for (let k = 0; k < 8; k++) {
          const nb = idx + (offs[k] as number);
          if (((state[nb] as number) & AIR) === 0) continue;
          if (k === 1 ? x + 1 >= w : k === 3 && x === 0) continue;
          if (k >= 4) {
            const ex = k === 4 || k === 5 ? 1 : -1;
            if (ex === 1 ? x + 1 >= w : x === 0) continue;
            const sy = k === 4 || k === 7 ? -stride : stride;
            if (
              ((state[idx + ex] as number) & AIR) === 0 ||
              ((state[idx + sy] as number) & AIR) === 0
            )
              continue;
          }
          const fv = field[nb] as number;
          if (fv === UNREACHABLE) continue;
          let nv = fv + (k < 4 ? COST_ORTHO : COST_DIAG);
          if (nv > SATURATED) nv = SATURATED;
          if (nv < v) v = nv;
        }
      }
      if (v < (field[idx] as number)) {
        field[idx] = v;
        this.#push(idx);
      }
      // an opened cell also allows diagonal steps between its neighbours (the corner it no
      // longer blocks): offer every reachable neighbour again
      for (let k = 0; k < 8; k++) {
        const nb = idx + (offs[k] as number);
        if (((state[nb] as number) & AIR) !== 0 && (field[nb] as number) !== UNREACHABLE)
          this.#push(nb);
      }
    }
    this.#drain(field, state, w);
  }
}

/**
 * The derived navigation data of every nest row, built by one topology-commit consumer:
 * rooms, EXIT field, room distances, climate and preferred rooms, the remaining fields.
 */
export class NestNavigation {
  /**
   * The seat of the queen of a row (set by the scenario installer, null elsewhere): -1 = no queen
   * or the rule is off, -2 = she is walking to the preferred BROOD room, otherwise `cy << 16 | cx`
   * of the cell she sits in. In a row with several rooms it moves the QUEEN seeds to her room
   * (ADR-006 addendum M2-BAL3, rule S2). Must read hashed state only and allocate nothing.
   */
  queenSeat: ((row: number) => number) | null = null;
  readonly nests: NestTable;
  readonly soil: SoilGrid;
  readonly rooms: RoomMap;
  readonly fields: FlowFields;
  readonly climate: NestClimate;
  readonly stats: NavigationStats = { recomputes: 0, relaxations: 0, tableBuilds: 0 };
  readonly #raw: Uint8Array[] = [];
  readonly #list: Int32Array;
  // cached plane references and section sizes for the hot queries (fixed arrays, sizes set at commit)
  readonly #stride: number;
  readonly #w: Int32Array;
  readonly #d: Int32Array;
  readonly #fieldPlanes: Uint16Array[] = [];
  readonly #statePlanes: Uint16Array[] = [];
  readonly #idPlanes: Uint16Array[] = [];
  readonly #capPlanes: Uint8Array[] = [];
  /**
   * Per row and field (`row * FIELD_COUNT + f`): a lazy cache of the step `steer` takes from each
   * plane cell. An entry is `version << 4 | k` (k = N, E, S, W, NE, SE, SW, NW or NO_STEP) and
   * is valid only while its version equals `#ver` of the field. Every topology commit, environment
   * recompute and reseed of a row bumps the versions of its fields, which invalidates the whole
   * row at once with no rebuild cost; a cell is computed on the first steer that needs it. When a
   * version would wrap, the table is cleared. Derived (not hashed, not saved), preallocated.
   */
  readonly #next: Uint16Array[] = [];
  readonly #ver: Uint16Array;
  /** Per row: the raw seed counts QUEEN, STORE, ENTRY of the last scan. */
  readonly #counts: Int32Array;
  /** Per row: the plane indices of the EXIT seeds of the last scan, -1 = none. */
  readonly #exitCells: Int32Array;
  readonly #exitNew = new Int32Array(MAX_ENTRANCES_PER_NEST);
  #exitGone = 0;
  #listN = 0;

  constructor(nests: NestTable, tuning: RuntimeNestTuning, options: ClimateOptions) {
    this.nests = nests;
    this.soil = nests.soil;
    this.rooms = new RoomMap(nests.soil, {
      minWidthCells: tuning.soil.roomMinWidthCells,
      minCells: tuning.soil.roomMinCells,
      tunnelAntsPerCmWidth: tuning.tunnel.antsPerCmWidth,
    });
    this.fields = new FlowFields(nests.soil);
    this.climate = new NestClimate(nests, this.rooms, tuning, options);
    for (let r = 0; r < nests.soil.rows; r++) this.#raw.push(new Uint8Array(this.fields.planeSize));
    this.#list = new Int32Array(LIST_CAP);
    this.#stride = nests.soil.stride;
    this.#w = new Int32Array(nests.soil.rows);
    this.#d = new Int32Array(nests.soil.rows);
    for (let r = 0; r < nests.soil.rows; r++) {
      for (let f = 0; f < FIELD_COUNT; f++) {
        this.#fieldPlanes.push(this.fields.data(r, f));
        this.#next.push(new Uint16Array(this.fields.planeSize));
      }
      this.#statePlanes.push(this.fields.state(r));
      this.#idPlanes.push(this.rooms.ids(r));
      this.#capPlanes.push(this.rooms.tunnelCapacity(r));
    }
    this.#ver = new Uint16Array(nests.soil.rows * FIELD_COUNT).fill(1);
    this.#counts = new Int32Array(nests.soil.rows * 3);
    this.#exitCells = new Int32Array(nests.soil.rows * MAX_ENTRANCES_PER_NEST).fill(-1);
    nests.soil.onTopologyCommit((row) => this.commit(row));
  }

  // ---- the commit ----

  /** Rebuild every derived structure of a row from the planes (run by the topology commit). */
  commit(row: number): void {
    const s = this.soil;
    this.#invalidate(row);
    this.#w[row] = s.isFilled(row) ? s.width(row) : 0;
    this.#d[row] = s.isFilled(row) ? s.depth(row) : 0;
    if (!s.isFilled(row)) {
      this.rooms.rebuild(row);
      this.fields.clear(row);
      this.climate.clear(row);
      this.#exitCells.fill(-1, row * MAX_ENTRANCES_PER_NEST, (row + 1) * MAX_ENTRANCES_PER_NEST);
      return;
    }
    this.rooms.rebuild(row);
    this.fields.prev(row).set(this.fields.state(row));
    const full = this.#scanCells(row);
    // EXIT first: the room distances and the climate read it
    this.#update(row, 1 << Field.EXIT, full, this.#exitGone);
    this.#finishRooms(row);
    this.#seedsAndFields(row, full);
  }

  /**
   * Environment cadence (every `environmentPeriodTicks`, staggered by row): recompute the
   * climate of a row (groundwater, rain and the moisture class change it without a plane
   * change) and, when the preferred rooms moved, the fields that follow them.
   */
  environment(row: number): void {
    if (!this.soil.isFilled(row)) return;
    if (!this.climate.recompute(row)) return;
    this.#invalidate(row);
    this.fields.prev(row).set(this.fields.state(row));
    this.#listN = 0;
    this.#seedsAndFields(row, false);
  }

  /**
   * The room the queen lives in: the preferred BROOD room; when every BROOD room is flooded (none
   * is preferred), the lowest-id dry room with QUEEN-tagged cells, so that she is not left to
   * drown in a flooded brood room (a deviation from ADR-006 M2-BAL3 S2, which left her there);
   * 0 when there is none.
   */
  queenTarget(row: number): number {
    const p = this.climate.preferredBrood(row);
    if (p > 0) return p;
    for (let r = 1, n = this.rooms.count(row); r <= n; r++)
      if (
        this.rooms.tagCount(row, r, ZoneKind.QUEEN) > 0 &&
        (this.climate.roomFlags(row, r) & RoomFlag.FLOODED) === 0
      )
        return r;
    return 0;
  }

  /**
   * Run the effective-seed pass of a row again without a plane change or a room rebuild: the
   * QUEEN seeds follow the queen (`queenSeat`). Only the fields whose seeds changed are
   * recomputed. Called when she starts or aborts a walk and when she dies.
   */
  reseed(row: number): void {
    if (!this.soil.isFilled(row)) return;
    this.#invalidate(row);
    this.fields.prev(row).set(this.fields.state(row));
    this.#listN = 0;
    this.#seedsAndFields(row, false);
  }

  /**
   * One pass over the section: the AIR bit of `state` (every seed bit cleared), the raw seed bits
   * and their counts, and the diff of the air cells against the committed state: closed cells
   * force a recompute, opened ones go to the relaxation list. The EXIT seeds (open entrance cells)
   * are added after the pass. Returns true when every field must be recomputed.
   */
  #scanCells(row: number): boolean {
    const s = this.soil;
    const soil = s.soil(row);
    const mark = s.mark(row);
    const state = this.fields.state(row);
    const prev = this.fields.prev(row);
    const raw = this.#raw[row] as Uint8Array;
    const w = s.width(row);
    const d = s.depth(row);
    const stride = s.stride;
    let full = false;
    let n = 0;
    let cQueen = 0;
    let cStore = 0;
    let cEntry = 0;
    state.fill(0);
    const air = this.rooms.airList(row);
    for (let k = 0, na = this.rooms.airCount(row); k < na; k++) {
      const cell = air[k] as number;
      const cx = cell & 0xffff;
      const cy = cell >> 16;
      const i = (cy + HEAD) * stride + cx;
      state[i] = AIR;
      if (((prev[i] as number) & AIR) === 0) {
        if (n < LIST_CAP) this.#list[n++] = i;
        else full = true;
      }
      const m = mark[i] as number;
      const tag = m >> 4;
      let r = 0;
      if (tag !== 0) {
        if (tag === T_QUEEN) {
          r = R_QUEEN;
          cQueen++;
        } else if (tag === T_STORE) {
          r = R_STORE;
          cStore++;
        } else if (tag === T_ENTRY || tag === T_GUARD) {
          r = R_ENTRY;
          cEntry++;
        } else if (tag === T_GRANARY || tag === T_WINTER) r = R_SPARE;
        else if (tag === T_BROOD) r = R_BROOD;
        else if (tag === T_PUPA) r = R_PUPA;
      }
      if (
        (m & MARK_FILL) !== 0 ||
        (cy > 0 && isDig(soil, mark, i - stride)) ||
        (cx > 0 && isDig(soil, mark, i - 1)) ||
        (cx + 1 < w && isDig(soil, mark, i + 1)) ||
        (cy + 1 < d && isDig(soil, mark, i + stride))
      )
        r |= R_DIG;
      raw[i] = r;
    }
    // a cell that was air and is rock now forces a recompute of every field
    const pa = this.rooms.prevAirList(row);
    for (let k = 0, np = this.rooms.prevAirCount(row); k < np && !full; k++) {
      const cell = pa[k] as number;
      if (soil[((cell >> 16) + HEAD) * stride + (cell & 0xffff)] !== 0) full = true;
    }
    const c = row * 3;
    this.#counts[c] = cQueen;
    this.#counts[c + 1] = cStore;
    this.#counts[c + 2] = cEntry;
    // open entrance cells seed EXIT (a sealed or filled one does not); they are remembered, so
    // that a removed seed is found without a scan
    const nests = this.nests;
    const world = nests.world;
    const lb = row * MAX_ENTRANCES_PER_NEST;
    const old = this.#exitCells;
    const fresh = this.#exitNew;
    let k2 = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[lb + k] as number;
      if (e === NO_ENTRANCE || ((world.entranceFlags[e] as number) & EntranceFlag.OPEN) === 0)
        continue;
      const i = HEAD * stride + (world.entranceCellX[e] as number);
      if (((state[i] as number) & AIR) === 0) continue;
      state[i] = (state[i] as number) | 1;
      fresh[k2++] = i;
      if (((prev[i] as number) & 1) === 0) {
        if (n < LIST_CAP) this.#list[n++] = i;
        else full = true;
      }
    }
    let gone = 0;
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const oi = old[lb + k] as number;
      if (oi < 0) continue;
      let kept = false;
      for (let q = 0; q < k2; q++) if (fresh[q] === oi) kept = true;
      if (!kept) gone = 1; // an entrance sealed, removed or filled
    }
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++)
      old[lb + k] = k < k2 ? (fresh[k] as number) : -1;
    this.#exitGone = gone;
    this.#listN = n;
    return full;
  }

  /** Bring the fields of `bits` up to date with the new state: recompute or relax. */
  #update(row: number, bits: number, full: boolean, gone: number): void {
    for (let f = 0; f < FIELD_COUNT; f++) {
      if ((bits & (1 << f)) === 0) continue;
      if (full || (gone & (1 << f)) !== 0) {
        this.fields.recompute(row, f, this.rooms.airList(row), this.rooms.airCount(row));
        this.stats.recomputes++;
      } else if (this.#listN > 0) {
        this.fields.relax(row, f, this.#list, this.#listN);
        this.stats.relaxations++;
      }
    }
  }

  /** Room EXIT distances (min EXIT cost over the room's cells), then the climate. */
  #finishRooms(row: number): void {
    const rooms = this.rooms;
    for (let r = 1, n = rooms.count(row); r <= n; r++)
      rooms.setExitDistance(row, r, this.#roomExit(row, r));
    this.climate.recompute(row);
  }

  /**
   * The smallest EXIT distance over the cells of room `r`. A method of its own: a loop nest is
   * compiled by on-stack replacement for its inner loop only, and every later call then
   * deoptimised on leaving that loop ("exit from OSR'd inner loop").
   */
  #roomExit(row: number, r: number): number {
    const rooms = this.rooms;
    const exit = this.fields.data(row, Field.EXIT);
    const stride = this.soil.stride;
    const list = rooms.cellList(row);
    let best = UNREACHABLE;
    const from = rooms.listStart(row, r);
    for (let k = from, e = from + rooms.cellCount(row, r); k < e; k++) {
      const cell = list[k] as number;
      const v = exit[((cell >> 16) + HEAD) * stride + (cell & 0xffff)] as number;
      if (v < best) best = v;
    }
    return best;
  }

  /** The effective seeds (fallbacks, preferred rooms) into `state`, then the other fields. */
  #seedsAndFields(row: number, fullAll: boolean): void {
    const s = this.soil;
    const raw = this.#raw[row] as Uint8Array;
    const state = this.fields.state(row);
    const prev = this.fields.prev(row);
    const stride = s.stride;
    const cQueen = this.#counts[row * 3] as number;
    const cStore = this.#counts[row * 3 + 1] as number;
    const cEntry = this.#counts[row * 3 + 2] as number;
    // QUEEN fallback: the room nearest the main entrance by EXIT distance (ties: lowest id)
    let queenRoom = 0;
    if (cQueen === 0) {
      let best = 1 << 30;
      for (let r = 1, n = this.rooms.count(row); r <= n; r++) {
        const v = this.rooms.exitDistance(row, r);
        if (v < best) {
          best = v;
          queenRoom = r;
        }
      }
    }
    const ids = this.rooms.ids(row);
    const prefBrood = this.climate.preferredBrood(row);
    const prefPupa = this.climate.pupaRoom(row);
    const q = 1 << Field.QUEEN;
    const b = 1 << Field.BROOD;
    const p = 1 << Field.PUPA;
    const st = 1 << Field.STORE;
    const dg = 1 << Field.DIG;
    const en = 1 << Field.ENTRY;
    const sp = 1 << Field.SPARE;
    const queenOwn = cQueen > 0;
    // a nest of several rooms with a queen who lives in it: the QUEEN seeds are her room (or her
    // cell in a tunnel); while she walks, the preferred BROOD room (rule S2)
    let seatRoom = 0;
    let seatCell = -1;
    let seated = false;
    const seatHook = this.queenSeat;
    if (seatHook !== null && this.rooms.count(row) > 1) {
      const seat = seatHook(row);
      const target = seat === -2 ? this.queenTarget(row) : 0;
      if (seat === -2 && target > 0) {
        seated = true;
        seatRoom = target;
      } else if (seat >= 0) {
        const cx = seat & 0xffff;
        const cy = seat >>> 16;
        seatRoom = this.rooms.roomAt(row, cx, cy);
        seatCell = (cy + HEAD) * stride + cx;
        seated = true;
      }
    }
    const storeOwn = cStore > 0;
    const entryOwn = cEntry > 0;
    let n = this.#listN;
    let full = fullAll;
    let gone = 0;
    const air = this.rooms.airList(row);
    for (let k = 0, na = this.rooms.airCount(row); k < na; k++) {
      const cell = air[k] as number;
      const i = ((cell >> 16) + HEAD) * stride + (cell & 0xffff);
      const old = state[i] as number;
      const was = prev[i] as number;
      const r = raw[i] as number;
      let e = old & (AIR | 1); // AIR and EXIT as scanned
      if (
        seated
          ? seatRoom > 0
            ? ids[i] === seatRoom
            : i === seatCell
          : queenOwn
            ? (r & R_QUEEN) !== 0
            : queenRoom > 0
              ? ids[i] === queenRoom
              : (old & 1) !== 0
      )
        e |= q;
      if (prefBrood > 0 ? ids[i] === prefBrood && (r & R_BROOD) !== 0 : (e & q) !== 0) e |= b;
      if (prefPupa > 0 ? ids[i] === prefPupa && (r & R_PUPA) !== 0 : (e & b) !== 0) e |= p;
      if (storeOwn ? (r & R_STORE) !== 0 : (e & q) !== 0) e |= st;
      if ((r & R_DIG) !== 0) e |= dg;
      if (entryOwn ? (r & R_ENTRY) !== 0 : (old & 1) !== 0) e |= en;
      if ((r & R_SPARE) !== 0) e |= sp;
      state[i] = e;
      if (e !== was) {
        gone |= was & ~e & 0xfe;
        // seeds added on a cell that was air already: list it (new air cells are listed already)
        if ((was & AIR) !== 0 && (e & ~was & 0xfe) !== 0) {
          if (n < LIST_CAP) this.#list[n++] = i;
          else full = true;
        }
      }
    }
    this.#listN = n;
    this.#update(row, 0xff & ~(1 << Field.EXIT), full, gone);
  }

  // ---- queries ----

  /**
   * The vector (pu) an ant at `(x, y)` should steer along to reach `(tx, ty)` on nest `row`:
   * straight at the target when both are in the same room (as M1), else toward the centre of the
   * neighbour cell with the lowest cost in `field` (ties: N, E, S, W, NE, SE, SW, NW). Straight
   * at the target too when the ant is in rock or outside the section, the field is unreachable
   * or zero here, or no neighbour improves on it. Writes `out[0..1]`; no allocation. Hot: it
   * reads cached plane references and exits at the first test that decides.
   */
  steer(
    row: number,
    field: number,
    x: number,
    y: number,
    tx: number,
    ty: number,
    out: Int32Array,
  ): void {
    out[0] = tx - x;
    out[1] = ty - y;
    const cx = x >> 8;
    const cy = y >> 8;
    const w = this.#w[row] as number;
    const d = this.#d[row] as number;
    if (cx < 0 || cy < 0 || cx >= w || cy >= d) return;
    const stride = this.#stride;
    const idx = (cy + HEAD) * stride + cx;
    const key = row * FIELD_COUNT + field;
    const table = this.#next[key] as Uint16Array;
    const e = table[idx] as number;
    let bk: number;
    if (e >> 4 === (this.#ver[key] as number)) bk = e & 15;
    else {
      bk = this.#scanStep(row, this.#fieldPlanes[key] as Uint16Array, idx, cx, cy, w, d);
      table[idx] = ((this.#ver[key] as number) << 4) | bk;
      this.stats.tableBuilds++;
    }
    if (bk === NO_STEP) return;
    const ids = this.#idPlanes[row] as Uint16Array;
    const rid = ids[idx] as number;
    if (rid !== 0) {
      const tcx = tx >> 8;
      const tcy = ty >> 8;
      if (tcx >= 0 && tcy >= 0 && tcx < w && tcy < d && ids[(tcy + HEAD) * stride + tcx] === rid)
        return;
    }
    if (bk === NO_STEP) return;
    out[0] = (cx + (STEP_X[bk] as number)) * 256 + 128 - x;
    out[1] = (cy + (STEP_Y[bk] as number)) * 256 + 128 - y;
  }

  /** Invalidate the step caches of every field of a row. */
  #invalidate(row: number): void {
    for (let f = 0; f < FIELD_COUNT; f++) {
      const key = row * FIELD_COUNT + f;
      const v = (this.#ver[key] as number) + 1;
      if (v > 4095) {
        (this.#next[key] as Uint16Array).fill(0);
        this.#ver[key] = 1;
      } else this.#ver[key] = v;
    }
  }

  /**
   * The step from the cell `(cx, cy)` (plane index `idx`, cost `f[idx]` neither 0 nor
   * unreachable): the first lowest of N, E, S, W, NE, SE, SW, NW that improves on the cell, a
   * diagonal not cutting a rock corner; NO_STEP when none does. No allocation.
   */
  #scanStep(
    row: number,
    f: Uint16Array,
    idx: number,
    cx: number,
    cy: number,
    w: number,
    d: number,
  ): number {
    const state = this.#statePlanes[row] as Uint16Array;
    const stride = this.#stride;
    let best = f[idx] as number; // rock reads UNREACHABLE too
    if (best === UNREACHABLE || best === 0) return NO_STEP;
    let bk = NO_STEP;
    for (let k = 0; k < 8; k++) {
      const dx = STEP_X[k] as number;
      const dy = STEP_Y[k] as number;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= d) continue;
      const nv = f[idx + dy * stride + dx] as number;
      if (nv >= best) continue;
      if (k >= 4 && ((state[idx + dx] as number) & AIR) === 0) continue;
      if (k >= 4 && ((state[idx + dy * stride] as number) & AIR) === 0) continue;
      best = nv;
      bk = k;
    }
    return bk;
  }

  /**
   * True when the straight segment between two points of the nest crosses only air cells
   * (sampled every quarter cell). Used to refuse a target behind rock.
   */
  canSee(row: number, x0: number, y0: number, x1: number, y1: number): boolean {
    const s = this.soil;
    const state = this.fields.state(row);
    const stride = s.stride;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const ax = dx < 0 ? -dx : dx;
    const ay = dy < 0 ? -dy : dy;
    const steps = ((ax > ay ? ax : ay) >> 6) + 1;
    // integer stepping (one division up front): no heap numbers in a cold, unoptimised function
    const qx = Math.trunc(dx / steps);
    const qy = Math.trunc(dy / steps);
    const rx = dx - qx * steps;
    const ry = dy - qy * steps;
    let px = x0;
    let py = y0;
    let ex = 0;
    let ey = 0;
    for (let k = 0; k <= steps; k++) {
      const cx = px >> 8;
      const cy = py >> 8;
      if (cx < 0 || cy < 0 || cx >= s.width(row) || cy >= s.depth(row)) return false;
      if (((state[(cy + HEAD) * stride + cx] as number) & AIR) === 0) return false;
      px += qx;
      py += qy;
      ex += rx;
      ey += ry;
      if (ex >= steps) {
        px++;
        ex -= steps;
      } else if (ex <= -steps) {
        px--;
        ex += steps;
      }
      if (ey >= steps) {
        py++;
        ey -= steps;
      } else if (ey <= -steps) {
        py--;
        ey += steps;
      }
    }
    return true;
  }

  /**
   * True when an ant at one point can walk straight to the other: both in the same room (as M1
   * assumed for its one chamber), or air all along the segment.
   */
  reachable(row: number, x0: number, y0: number, x1: number, y1: number): boolean {
    const a = this.rooms.roomAt(row, x0 >> 8, y0 >> 8);
    if (a !== 0 && a === this.rooms.roomAt(row, x1 >> 8, y1 >> 8)) return true;
    return this.canSee(row, x0, y0, x1, y1);
  }

  /**
   * Speed factor (Q8, 256 = 1) of a mover at `(x, y)`: the CO2 slowdown of the room of its cell
   * (ADR-006 10.2); tunnels, rock and cells outside the section are 256.
   */
  speedQ8At(row: number, x: number, y: number): number {
    const cx = x >> 8;
    const cy = y >> 8;
    if (cx < 0 || cy < 0 || cx >= (this.#w[row] as number) || cy >= (this.#d[row] as number))
      return 256;
    const rid = (this.#idPlanes[row] as Uint16Array)[(cy + HEAD) * this.#stride + cx] as number;
    return rid === 0 ? 256 : this.climate.co2SpeedQ8(row, rid);
  }

  /** Ants a 4 cm bucket holds at this point before it slows (0: a room, rock or outside). */
  tunnelCapacityAt(row: number, x: number, y: number): number {
    const cx = x >> 8;
    const cy = y >> 8;
    if (cx < 0 || cy < 0 || cx >= (this.#w[row] as number) || cy >= (this.#d[row] as number))
      return 0;
    return (this.#capPlanes[row] as Uint8Array)[(cy + HEAD) * this.#stride + cx] as number;
  }
}

/** Step cache entry: no neighbour improves on the cell. */
const NO_STEP = 15;
const STEP_X = Int8Array.from([0, 1, 0, -1, 1, 1, -1, -1]);
const STEP_Y = Int8Array.from([-1, 0, 1, 0, -1, 1, 1, -1]);

const isDig = (soil: Uint8Array, mark: Uint8Array, i: number): boolean =>
  soil[i] !== 0 && ((mark[i] as number) & MARK_DIG) !== 0;
