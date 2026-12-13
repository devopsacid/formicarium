/**
 * The queen (ADR-008 c.3, numbers file section 2): satiety over a 0.5-game-day window, laying by
 * the converted rate with a deterministic accumulator, eggs spawned as entities in the BROOD zone
 * through the store's deferred spawn, and the orphan state when she is gone.
 *
 * - Laying runs every tick for the queen of each colony. Every `physiologyPeriodTicks` ticks the
 *   evaluation counts the workers, finds the queen, updates the satiety EMAs and recomputes the
 *   rate: `min(max, base + perWorker x workers)` per tick (already x 365/28 at load) times the
 *   satiety, kept as a Q24 egg count per tick.
 * - Protein: until the nurses of S2-C carry it, the queen draws it from the nest prey store
 *   herself (`directFeeding`, a narrow hook S2-C switches off). Her buffer is the `broodFed`
 *   column (ng), topped up to two satiety windows of laying.
 * - Satiety is the smaller of two EMAs of how well her need was met, in Q16 over the window:
 *   protein (the share of her top-up request that was granted; 1 while the buffer is full) and
 *   sugar (her crop plus reserve against half a game day of her metabolism).
 *   Deviation from ADR c.3: an EMA of the delivered fraction instead of a ratio of two EMAs. When
 *   what arrives follows what she asks for, the ratio form has no restoring force (any satiety is a
 *   fixed point); the request-outcome form recovers when protein returns and still falls with a
 *   time constant of one window when it stops.
 * - Per-colony state lives in `ColonyLedger`, hashed in the COLONY section (colony.ts, `writeLedger`).
 */
import { QueenState } from '@formicarium/protocol';
import { Field, UNREACHABLE, type NestNavigation } from './flowfield.ts';
import { RoomFlag } from './climate.ts';
import { stepQueenTo } from './queen-walk.ts';
import type { NestTable } from './nest.ts';
import { SPAWN_ROLE_LAID_EGG } from './newborn.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import { Nutrient } from './runtime/foods.ts';
import type { Runtime } from './runtime/load.ts';
import type { System, TickContext } from './scheduler.ts';
import type { WordSink, WordSource, World } from './sim.ts';
import { Flag, Kind, idIndex, type AntStore } from './store.ts';
import type { NestStores } from './stores.ts';
import { ZoneKind } from '@formicarium/protocol';

/** The 8-neighbourhood in the order of the fields: N, E, S, W, NE, SE, SW, NW. */
const DX = Int8Array.from([0, 1, 0, -1, 1, 1, -1, -1]);
const DY = Int8Array.from([-1, 0, 1, 0, -1, 1, 1, -1]);

const ONE_Q16 = 65_536;
/** One egg in the Q24 laying accumulator. */
export const EGG_Q24 = 16_777_216;

/**
 * The queen's protein buffer cap (ng): two satiety windows of laying at the target rate, at least
 * one egg's worth per window. Nurses size what they bring to her by this.
 */
export function queenBufferCapNg(
  targetRateQ24: number,
  windowTicks: number,
  proteinPerEggNg: number,
): number {
  const eggsWindow = Math.max(1, Math.ceil((targetRateQ24 * windowTicks) / EGG_Q24));
  return 2 * eggsWindow * proteinPerEggNg;
}
/** Eggs per tick in Q24 to eggs per game day. */
const TICKS_PER_DAY = 7200;

/** Per-colony queen and brood state (hashed). Typed arrays, indexed by colony. */
export class ColonyLedger {
  readonly colonyCount: number;
  /** Laying accumulator, Q24 eggs. */
  readonly acc: Uint32Array;
  /** EMA of protein and sugar satisfaction, Q16. */
  readonly protSatQ16: Uint32Array;
  readonly sugarSatQ16: Uint32Array;
  /** Eggs per tick, Q24: the target rate (before satiety) and the effective rate. */
  readonly targetRateQ24: Uint32Array;
  readonly layRateQ24: Uint32Array;
  /** `QueenState` of the colony: NONE (never had one), ALIVE, DEAD (orphan). */
  readonly queenState: Uint8Array;
  readonly queenId: Uint32Array;
  /** Tick the queen was found gone (evaluation tick), 0 while she lives. */
  readonly queenLostTick: Uint32Array;
  /** Living workers at the last evaluation. */
  readonly workers: Uint32Array;
  /**
   * 1 while a larva of the colony has been stalled for `larvaStallLimitTicks` (set by the brood
   * system every period). The queen yields the store to the larvae while it holds, so protein
   * that cannibalism returns to the store does not restart her laying (N10 P1).
   */
  readonly famine: Uint8Array;
  /**
   * Prey delivered by foragers since the famine began, ng (D3.2). Reset when the flag goes 0 to 1;
   * the flag clears when it reaches `famineClearPortionsCount` portions. Cannibalism and triage
   * deposits never add to it: recycled brood is not income.
   */
  readonly famineIncomeNg: Uint32Array;
  /** Tick the famine flag was last set (the floor of `famineMaxDurationGameDays`); 0 before. */
  readonly famineSinceTick: Uint32Array;
  /** Cumulative counts. */
  readonly eggsLaid: Uint32Array;
  readonly eclosed: Uint32Array;
  readonly cannibalised: Uint32Array;
  /** Laying brake, an EMA of min(hungry-larvae brake, sugar-store brake), Q16 (colony phase). */
  readonly brakeQ16: Uint32Array;
  /** Larvae eaten by triage in the current period (reset by the colony phase). */
  readonly triagePeriod: Uint32Array;

  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    const u32 = (): Uint32Array => new Uint32Array(colonyCount);
    this.acc = u32();
    this.protSatQ16 = u32().fill(ONE_Q16);
    this.sugarSatQ16 = u32().fill(ONE_Q16);
    this.targetRateQ24 = u32();
    this.layRateQ24 = u32();
    this.queenState = new Uint8Array(colonyCount);
    this.queenId = u32();
    this.queenLostTick = u32();
    this.workers = u32();
    this.famine = new Uint8Array(colonyCount);
    this.famineIncomeNg = new Uint32Array(colonyCount);
    this.famineSinceTick = u32();
    this.eggsLaid = u32();
    this.eclosed = u32();
    this.cannibalised = u32();
    this.brakeQ16 = u32().fill(ONE_Q16);
    this.triagePeriod = u32();
  }

  /** `min(protein, sugar)` satiety, Q16. */
  satietyQ16(colony: number): number {
    const p = this.protSatQ16[colony] as number;
    const s = this.sugarSatQ16[colony] as number;
    return p < s ? p : s;
  }

  /** Effective laying rate in eggs per game day (target x satiety). For panels and tests. */
  eggsPerGameDay(colony: number): number {
    return ((this.layRateQ24[colony] as number) * TICKS_PER_DAY) / EGG_Q24;
  }
}

/** Hash words per colony of `writeLedger`. */
export const LEDGER_WORDS_PER_COLONY = 17;

/**
 * Laying brake from the hungry share of the larvae (D2.2 b), Q16: 1 up to `h0`, `floor` from
 * `h1`, linear between (never below the floor). No larvae: no brake.
 */
export function layBrakeQ16(
  hungry: number,
  larvae: number,
  h0: number,
  h1: number,
  floor: number,
): number {
  if (larvae <= 0) return ONE_Q16;
  const hs = Math.floor((hungry * ONE_Q16) / larvae);
  if (hs <= h0) return ONE_Q16;
  if (hs >= h1) return floor;
  const b = Math.floor(((h1 - hs) * ONE_Q16) / (h1 - h0));
  return b > floor ? b : floor;
}

/**
 * Laying brake from the sugar store (D2.2 b), Q16: the store against `fraction` of the store
 * target (the allocation system's sugar buffer); no target, no brake.
 */
export function sugarBrakeQ16(storeSugar: number, bufferNg: number, fractionQ16: number): number {
  const sb = Math.floor((bufferNg * fractionQ16) / ONE_Q16);
  if (sb <= 0 || storeSugar >= sb) return ONE_Q16;
  return Math.floor((storeSugar * ONE_Q16) / sb);
}

/** Hash the ledger of every colony, in the order of the former section 8. */
export function writeLedger(l: ColonyLedger, h: WordSink): void {
  for (let c = 0; c < l.colonyCount; c++) {
    h.word(l.acc[c] as number);
    h.word(l.protSatQ16[c] as number);
    h.word(l.sugarSatQ16[c] as number);
    h.word(l.targetRateQ24[c] as number);
    h.word(l.layRateQ24[c] as number);
    h.word(l.queenState[c] as number);
    h.word(l.queenId[c] as number);
    h.word(l.queenLostTick[c] as number);
    h.word(l.workers[c] as number);
    h.word(l.famine[c] as number);
    h.word(l.famineIncomeNg[c] as number);
    h.word(l.famineSinceTick[c] as number);
    h.word(l.eggsLaid[c] as number);
    h.word(l.eclosed[c] as number);
    h.word(l.cannibalised[c] as number);
    h.word(l.brakeQ16[c] as number);
    h.word(l.triagePeriod[c] as number);
  }
}

/** Restore the ledger of every colony from the words `writeLedger` wrote. */
export function readLedger(l: ColonyLedger, src: WordSource): void {
  for (let c = 0; c < l.colonyCount; c++) {
    l.acc[c] = src.word();
    l.protSatQ16[c] = src.word();
    l.sugarSatQ16[c] = src.word();
    l.targetRateQ24[c] = src.word();
    l.layRateQ24[c] = src.word();
    l.queenState[c] = src.word();
    l.queenId[c] = src.word();
    l.queenLostTick[c] = src.word();
    l.workers[c] = src.word();
    l.famine[c] = src.word();
    l.famineIncomeNg[c] = src.word();
    l.famineSinceTick[c] = src.word();
    l.eggsLaid[c] = src.word();
    l.eclosed[c] = src.word();
    l.cannibalised[c] = src.word();
    l.brakeQ16[c] = src.word();
    l.triagePeriod[c] = src.word();
  }
}

/** EMA step toward `x` with the window ADR-008 c.3 gives: truncated toward zero, at least 1. */
export function emaStep(cur: number, x: number, period: number, window: number): number {
  const d = x - cur;
  if (d === 0) return cur;
  const step = Math.trunc((d * period) / window);
  return cur + (step !== 0 ? step : d > 0 ? 1 : -1);
}

/**
 * The founding phase's hooks into the queen (ADR-006 section 8, M2-F). Set by the scenario
 * installer in a founding scenario only; null elsewhere, where nothing below changes.
 */
export interface QueenFoundingGate {
  /** True while colony `colony` is sealed in: the sugar-store brake does not apply (she pays from her reserve). */
  claustral(colony: number): boolean;
  /** True once the colony is open (founding is over): the queen's walk to the BROOD room may run. */
  settled(colony: number): boolean;
  /** False while the colony may not lay (before the seal and its first-egg delay, after the batch). */
  mayLay(colony: number, tick: number): boolean;
  /** Size marker of an egg laid now (0 = an ordinary egg): the nanitic size of founding brood. */
  eggMarker(colony: number): number;
  /** An egg was queued. */
  onLaid(colony: number): void;
}

export class QueenSystem implements System<World> {
  readonly id = SystemId.QUEEN;
  /**
   * While true the queen draws her protein from the nest prey store at each evaluation. S2-C
   * sets it to false when nurses feed her (`broodFed` of the queen); the satiety then follows her
   * buffer instead.
   */
  directFeeding = true;
  /** Founding hooks (M2-F); null outside a founding scenario. */
  foundingGate: QueenFoundingGate | null = null;
  /**
   * Rooms and climate of the nests (set at install). A nest with more than one listed room lays
   * into its preferred BROOD room; a nest with one room (every legacy chamber) lays at a BROOD-zone
   * point as before, so every legacy hash is unchanged.
   */
  navigation: NestNavigation | null = null;

  readonly #rt: Runtime;
  readonly #nests: NestTable;
  readonly #stores: NestStores;
  readonly #ledger: ColonyLedger;
  readonly #slot: Int32Array;
  readonly #count: Uint32Array;
  readonly #key = systemKey(SystemId.QUEEN, 0);
  readonly #pt = new Int32Array(2);
  readonly #minStayTicks: number;
  readonly #walkTimeoutTicks: number;
  readonly #walkStep: number;

  constructor(rt: Runtime, nests: NestTable, stores: NestStores, ledger: ColonyLedger) {
    this.#rt = rt;
    this.#nests = nests;
    this.#stores = stores;
    this.#ledger = ledger;
    this.#slot = new Int32Array(ledger.colonyCount).fill(-1);
    this.#count = new Uint32Array(ledger.colonyCount);
    const nt = rt.tuning.nest;
    this.#minStayTicks = nt.climate.queenMinStayTicks;
    this.#walkTimeoutTicks = nt.climate.queenWalkTimeoutTicks;
    const sp = rt.species[rt.scenario.speciesIndex];
    this.#walkStep = Math.max(1, ((sp?.founding?.queenWalkSpeedUnits ?? 0) + 8) >> 4);
  }

  /**
   * After a load: the per-colony queen slot that `#lay` reads between two evaluations (every
   * `physiologyPeriodTicks`). It is rescanned from the loaded columns; before the first
   * evaluation that found a queen (a save within the first period) it stays empty, as in the
   * saved run. `#count` is refilled by every evaluation before it is read.
   */
  restoreDerived(w: World, nextTick: number): void {
    this.#slot.fill(-1);
    this.#count.fill(0);
    if (nextTick <= this.#rt.tuning.colony.physiologyPeriodTicks) return;
    const ants = w.ants;
    const { flags, kind, colony } = ants.cols;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (kind[i] === Kind.QUEEN && (this.#slot[colony[i] as number] as number) < 0)
        this.#slot[colony[i] as number] = i;
    }
  }

  run = (ctx: TickContext, w: World): void => {
    if (ctx.tick % this.#rt.tuning.colony.physiologyPeriodTicks === 0) this.#evaluate(ctx.tick, w);
    if (this.navigation !== null) this.#walk(w);
    this.#lay(ctx, w);
  };

  // ---- the queen lives in the preferred BROOD room (ADR-006 addendum M2-BAL3, rule S2) ----

  /**
   * The nest row of colony `c`'s queen `i` when rule S2 applies to her (a navigation, a nest of
   * several rooms, a settled colony), else -1. A queen of any other nest is never written.
   */
  #placeRow(cols: AntStore['cols'], i: number, c: number): number {
    const nav = this.navigation;
    if (nav === null) return -1;
    const nest = this.#nests.nestOfLayer(cols.layer[i] as number);
    if (nest < 0 || nav.rooms.count(nest) <= 1) return -1;
    const g = this.foundingGate;
    return g !== null && !g.settled(c) ? -1 : nest;
  }

  /**
   * The seat of the queen of nest `row` for the QUEEN field (`NestNavigation.queenSeat`): -1 = none,
   * -2 = walking, else `cy << 16 | cx`. Reads the ledger and her columns, not the slot caches, so
   * it is right after a load. Allocates nothing.
   */
  seatOf(row: number, ants: AntStore): number {
    const L = this.#ledger;
    const colony = this.#nests.colony[row] as number;
    if (L.queenState[colony] !== QueenState.ALIVE) return -1;
    const id = L.queenId[colony] as number;
    if (id === 0 || !ants.isAlive(id)) return -1;
    const i = idIndex(id);
    const c = ants.cols;
    if (
      c.kind[i] !== Kind.QUEEN ||
      ((c.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE ||
      c.layer[i] !== this.#nests.layer[row]
    )
      return -1;
    const g = this.foundingGate;
    if (g !== null && !g.settled(colony)) return -1;
    if ((c.taskTarget[i] as number) !== 0) return -2;
    return (((c.posY[i] as number) >> 8) << 16) | ((c.posX[i] as number) >> 8);
  }

  #air(nest: number, x: number, y: number): boolean {
    const soil = this.#nests.soil;
    return (
      x >= 0 &&
      y >= 0 &&
      x < soil.width(nest) &&
      y < soil.depth(nest) &&
      soil.getSoil(nest, x, y) === 0
    );
  }

  /** A step to neighbour `k` of `(x, y)` is allowed: the cell is air, and a diagonal passes air corners. */
  #canStep(nest: number, x: number, y: number, k: number): boolean {
    const dx = DX[k] as number;
    const dy = DY[k] as number;
    if (!this.#air(nest, x + dx, y + dy)) return false;
    return k < 4 || (this.#air(nest, x + dx, y) && this.#air(nest, x, y + dy));
  }

  /**
   * The next cell of a walk from `(x, y)` as `1 + (cy << 16 | cx)`, or 0 when none improves: in the
   * preferred room `p` the seat step (strictly nearer the room's centroid by Chebyshev distance;
   * ties the smaller squared distance, then the order), else the neighbour with the lowest QUEEN
   * cost strictly below the cost here (ties the order).
   */
  #nextCell(nest: number, p: number, x: number, y: number): number {
    const nav = this.navigation as NestNavigation;
    const rooms = nav.rooms;
    let best = -1;
    if (rooms.roomAt(nest, x, y) === p) {
      const gx = rooms.centroidX(nest, p);
      const gy = rooms.centroidY(nest, p);
      const ax = x > gx ? x - gx : gx - x;
      const ay = y > gy ? y - gy : gy - y;
      const cur = ax > ay ? ax : ay;
      let bc = cur;
      let bs = 0;
      for (let k = 0; k < 8; k++) {
        const nx = x + (DX[k] as number);
        const ny = y + (DY[k] as number);
        if (rooms.roomAt(nest, nx, ny) !== p || !this.#canStep(nest, x, y, k)) continue;
        const dx = nx > gx ? nx - gx : gx - nx;
        const dy = ny > gy ? ny - gy : gy - ny;
        const c = dx > dy ? dx : dy;
        if (c >= cur) continue;
        const sq = dx * dx + dy * dy;
        if (best >= 0 && (c > bc || (c === bc && sq >= bs))) continue;
        bc = c;
        bs = sq;
        best = k;
      }
    } else {
      let bv = nav.fields.cost(nest, Field.QUEEN, x, y);
      for (let k = 0; k < 8; k++) {
        if (!this.#canStep(nest, x, y, k)) continue;
        const v = nav.fields.cost(nest, Field.QUEEN, x + (DX[k] as number), y + (DY[k] as number));
        if (v >= bv) continue;
        bv = v;
        best = k;
      }
    }
    if (best < 0) return 0;
    return 1 + (((y + (DY[best] as number)) << 16) | (x + (DX[best] as number)));
  }

  #sit(cols: AntStore['cols'], i: number): void {
    cols.taskTarget[i] = 0;
    cols.taskTimer[i] = 0;
  }

  #abort(cols: AntStore['cols'], i: number, nest: number): void {
    this.#sit(cols, i);
    (this.navigation as NestNavigation).reseed(nest);
  }

  /** Every tick: a walking queen takes a step (before she lays). */
  #walk(w: World): void {
    const cols = w.ants.cols;
    const nav = this.navigation as NestNavigation;
    for (let c = 0; c < this.#ledger.colonyCount; c++) {
      const i = this.#slot[c] as number;
      if (i < 0 || (cols.taskTarget[i] as number) === 0) continue;
      if (((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (cols.kind[i] !== Kind.QUEEN) continue;
      const nest = this.#placeRow(cols, i, c);
      const p = nest < 0 ? 0 : nav.queenTarget(nest);
      if (nest < 0 || p === 0) {
        // rooms merged, or every BROOD room is gone: she seats where she stands
        const row = this.#nests.nestOfLayer(cols.layer[i] as number);
        this.#sit(cols, i);
        if (row >= 0) nav.reseed(row);
        continue;
      }
      const t = (cols.taskTimer[i] as number) + 1;
      cols.taskTimer[i] = t > 65_535 ? 65_535 : t;
      const code = (cols.taskTarget[i] as number) - 1;
      const nx = code & 0xffff;
      const ny = code >>> 16;
      if (this.#air(nest, nx, ny)) {
        if (!stepQueenTo(cols, i, nx * 256 + 128, ny * 256 + 128, this.#walkStep)) continue;
      }
      // at the centre of the cell, or the cell was closed: choose the next one from her own cell
      const cx = (cols.posX[i] as number) >> 8;
      const cy = (cols.posY[i] as number) >> 8;
      const next = this.#nextCell(nest, p, cx, cy);
      if (next !== 0) cols.taskTarget[i] = next;
      else if (nav.rooms.roomAt(nest, cx, cy) === p)
        this.#sit(cols, i); // seated
      else this.#abort(cols, i, nest);
    }
  }

  /** Once per physiology period: a seated queen counts her stay and may start a walk; a walk may time out. */
  #place(cols: AntStore['cols'], i: number, c: number, period: number): void {
    const nest = this.#placeRow(cols, i, c);
    if (nest < 0) return;
    const nav = this.navigation as NestNavigation;
    if ((cols.taskTarget[i] as number) !== 0) {
      if ((cols.taskTimer[i] as number) >= this.#walkTimeoutTicks) this.#abort(cols, i, nest);
      return;
    }
    // the first look after she sat down (or the rule came on): the QUEEN field takes her seat
    if ((cols.taskTimer[i] as number) === 0) nav.reseed(nest);
    const t = (cols.taskTimer[i] as number) + period;
    cols.taskTimer[i] = t > 65_535 ? 65_535 : t;
    const p = nav.queenTarget(nest);
    const cx = (cols.posX[i] as number) >> 8;
    const cy = (cols.posY[i] as number) >> 8;
    const room = nav.rooms.roomAt(nest, cx, cy);
    if (p === 0 || room === p) return;
    const flooded = room > 0 && (nav.climate.roomFlags(nest, room) & RoomFlag.FLOODED) !== 0;
    if (!flooded && t < this.#minStayTicks) return;
    if (
      p === nav.climate.preferredBrood(nest) &&
      nav.fields.cost(nest, Field.BROOD, cx, cy) >= UNREACHABLE
    )
      return;
    // start: the QUEEN field now seeds the preferred room, and she takes her first step
    cols.taskTimer[i] = 0;
    cols.taskTarget[i] = 1 + ((cy << 16) | cx);
    nav.reseed(nest);
    const next = this.#nextCell(nest, p, cx, cy);
    if (next === 0) this.#abort(cols, i, nest);
    else cols.taskTarget[i] = next;
  }

  /**
   * Count the live workers and find the first queen of each colony. Its own method: a loop over
   * every ant is compiled by on-stack replacement through to the end of its function, and the
   * per-colony code after it (rarely run, without feedback) made that code deoptimise each call.
   */
  #scan(w: World): void {
    const ants = w.ants;
    const { flags, kind, colony } = ants.cols;
    const slot = this.#slot;
    const count = this.#count;
    slot.fill(-1);
    count.fill(0);
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const k = kind[i] as number;
      if (k === Kind.WORKER) {
        count[colony[i] as number]!++;
      } else if (k === Kind.QUEEN && slot[colony[i] as number]! < 0) {
        slot[colony[i] as number] = i;
      }
    }
  }

  #evaluate(tick: number, w: World): void {
    const ants = w.ants;
    const slot = this.#slot;
    const count = this.#count;
    const L = this.#ledger;
    this.#scan(w);
    const ct = this.#rt.tuning.colony;
    const sp = this.#rt.species[this.#rt.scenario.speciesIndex];
    if (sp === undefined) return;
    const period = ct.physiologyPeriodTicks;
    const window = ct.queenLayingSatietyWindowTicks;
    const q = sp.queen;
    for (let c = 0; c < L.colonyCount; c++) {
      L.workers[c] = count[c] as number;
      const i = slot[c] as number;
      if (i < 0) {
        if (L.queenState[c] === QueenState.ALIVE) {
          L.queenState[c] = QueenState.DEAD;
          L.queenLostTick[c] = tick;
          L.queenId[c] = 0;
        }
        L.layRateQ24[c] = 0;
        L.targetRateQ24[c] = 0;
        continue;
      }
      L.queenState[c] = QueenState.ALIVE;
      L.queenId[c] = ants.idOf(i);
      const workers = count[c] as number;
      let rateQ32 = q.eggBasePerTickQ32 + q.eggsPerWorkerPerTickQ32 * workers;
      if (rateQ32 > q.eggMaxPerTickQ32) rateQ32 = q.eggMaxPerTickQ32;
      const target = Math.floor(rateQ32 / 256);
      L.targetRateQ24[c] = target;

      // protein: the buffer holds two windows of laying; the request is the top-up
      const cap = queenBufferCapNg(target, window, q.proteinPerEggNg);
      const cols = ants.cols;
      let buf = cols.broodFed[i] as number;
      let fill = ONE_Q16;
      if (L.famine[c] !== 0) {
        fill = 0; // the larvae come first
      } else if (this.directFeeding) {
        const deficit = cap - buf;
        if (deficit > 0) {
          const nest = this.#nests.nestOfLayer(cols.layer[i] as number);
          const got = nest < 0 ? 0 : this.#stores.withdraw(nest, Nutrient.PREY, deficit);
          buf += got;
          fill = Math.floor((got * ONE_Q16) / deficit);
        }
      } else {
        fill = Math.min(ONE_Q16, Math.floor((buf * 2 * ONE_Q16) / cap));
      }
      cols.broodFed[i] = buf;
      L.protSatQ16[c] = emaStep(L.protSatQ16[c] as number, fill, period, window);

      // sugar: stock against half a game day of her metabolism
      const needWindow = (sp.queenRestCostQ12 >> 12) * Math.floor(window / period);
      const stock = (cols.crop[i] as number) + (cols.reserve[i] as number);
      const fillS =
        needWindow > 0 ? Math.min(ONE_Q16, Math.floor((stock * ONE_Q16) / needWindow)) : ONE_Q16;
      L.sugarSatQ16[c] = emaStep(L.sugarSatQ16[c] as number, fillS, period, window);

      // D2.2 b: laying follows how well the larvae are fed and how much sugar is stored
      const brake = this.foundingGate?.claustral(c) === true ? ONE_Q16 : (L.brakeQ16[c] as number);
      L.layRateQ24[c] = Math.floor(
        (Math.floor((target * L.satietyQ16(c)) / ONE_Q16) * brake) / ONE_Q16,
      );
      if (this.navigation !== null) this.#place(cols, i, c, period);
    }
  }

  #lay(ctx: TickContext, w: World): void {
    const ants = w.ants;
    const cols = ants.cols;
    const L = this.#ledger;
    const slot = this.#slot;
    const sp = this.#rt.species[this.#rt.scenario.speciesIndex];
    if (sp === undefined) return;
    const prot = sp.queen.proteinPerEggNg;
    const room = ants.capacity - this.#rt.tuning.colony.spawnReserve;
    for (let c = 0; c < L.colonyCount; c++) {
      const i = slot[c] as number;
      if (i < 0) continue;
      // a queen removed earlier this tick is DYING: she lays nothing from now on
      if (((cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (cols.kind[i] !== Kind.QUEEN) continue;
      const gate = this.foundingGate;
      if (gate !== null && !gate.mayLay(c, ctx.tick)) continue;
      let acc = (L.acc[c] as number) + (L.layRateQ24[c] as number);
      if ((cols.taskTarget[i] as number) !== 0) {
        // walking to the BROOD room: no egg, and no burst after the walk (rule S2)
        L.acc[c] = acc > EGG_Q24 ? EGG_Q24 : acc;
        continue;
      }
      if (acc >= EGG_Q24) {
        const buf = cols.broodFed[i] as number;
        if (buf >= prot && ants.liveCount < room && this.#spawnEgg(ctx, w, i, c)) {
          acc -= EGG_Q24;
          cols.broodFed[i] = buf - prot;
          L.eggsLaid[c]!++;
          gate?.onLaid(c);
        } else if (acc > EGG_Q24) {
          acc = EGG_Q24; // blocked: one egg waits, no burst later
        }
      }
      L.acc[c] = acc;
    }
  }

  /** Queue an egg at a deterministic point of the BROOD zone; false if the spawn queue is full. */
  #spawnEgg(ctx: TickContext, w: World, queen: number, colony: number): boolean {
    const ants = w.ants;
    const cols = ants.cols;
    const nests = this.#nests;
    const nest = nests.nestOfLayer(cols.layer[queen] as number);
    if (nest < 0) return false;
    const id = ants.idOf(queen);
    randTo(ctx.seed, this.#key, ctx.tick, id, 0);
    const lo = (randCell[0] as number) & 0xffff;
    const hi = (randCell[0] as number) >>> 16;
    const pt = this.#pt;
    const nav = this.navigation;
    const preferred =
      nav !== null && nav.rooms.count(nest) > 1 ? nav.climate.preferredBrood(nest) : 0;
    // rule S2: a settled queen of a nest with several rooms lays into the room she sits in
    const seat =
      nav !== null && this.#placeRow(cols, queen, colony) >= 0
        ? nav.rooms.roomAt(
            nest,
            (cols.posX[queen] as number) >> 8,
            (cols.posY[queen] as number) >> 8,
          )
        : 0;
    if (seat > 0) nav?.rooms.pointInRoom(nest, seat, lo, hi, pt);
    else if (preferred > 0) nav?.rooms.pointInRoom(nest, preferred, lo, hi, pt);
    else if (!nests.pointInZoneHalves(nest, ZoneKind.BROOD, lo, hi, pt)) {
      // a founding queen's only room is hers (M2-F); a legacy chamber has no gate and a BROOD zone
      if (this.foundingGate === null || !nests.pointInZoneHalves(nest, ZoneKind.QUEEN, lo, hi, pt))
        nests.pointInChamberHalves(nest, lo, hi, pt);
    }
    randTo(ctx.seed, this.#key, ctx.tick, id, 1);
    const heading = (randCell[0] as number) >>> 16;
    const q = ants.spawn(
      Kind.BROOD,
      pt[0] as number,
      pt[1] as number,
      cols.layer[queen] as number,
      heading,
      0,
      colony,
    );
    if (q < 0) return false;
    ants.spawnArgs[q * 4] = SPAWN_ROLE_LAID_EGG;
    ants.spawnArgs[q * 4 + 1] = ctx.tick;
    ants.spawnArgs[q * 4 + 2] = this.foundingGate?.eggMarker(colony) ?? 0;
    return true;
  }
}
