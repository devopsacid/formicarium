/**
 * The M0 ant agent (spec sections 5 and 13). Phases:
 *
 * - sensing: rebuild the spatial hash (counting sort over positions of moving ants);
 * - decision: per ant, by task. IDLE at the entrance: leave with a base or recruited
 *   probability (every 10th tick, staggered). EXPLORE: SEARCH is a correlated random walk
 *   that notices a food trail with its two antennas (+-30 degrees ahead) and turns into FOLLOW;
 *   FOLLOW turns toward the stronger antenna with a probability from the sigmoid table of the
 *   normalised difference, plus heading noise, and loses the trail with a probability that
 *   falls with concentration. RETURN_FOOD and RETURN_EMPTY steer by the path-integration home
 *   vector (updated by the exact displacement every step) with a weak home-marker bias.
 *   No-entry repels everything except a carrier on its way home;
 * - movement: displacement, world edge reflection, home vector update, pheromone deposits
 *   (home marker while out, food trail scaled by pile quality and fading with the age of the
 *   load while carrying), queued and flushed at the end of the tick;
 * - interactions: pick up at a pile, drop at the entrance.
 *
 * Living colonies (ADR-008, `living` option): the same machinery runs the FORAGE task across
 * layers. The decision, movement and interaction phases dispatch per ant through the
 * `TaskRegistry`; FORAGE (this file) walks LEAVE to the portal, crosses to the surface, SEARCH or
 * FOLLOW with the M0 behaviour, picks up a real-sized load from a pile, RETURN_LOAD to the
 * entrance, crosses back, UNLOAD walks it to the STORE zone and calls `StoreApi.deposit`. Idle
 * ants rest in the nest. Toy scenarios take the M0 branches, unchanged.
 *
 * Steps scale with `stepDt` (1, or up to 5 at reduced detail): displacement, turn limits and
 * deposits are multiplied by dt; heading noise by sqrt(dt). Randomness is counter-based, keyed
 * by (seed, system, tick, entity id, draw). No allocation per tick.
 */
import { ANTENNA_BAM, atan2Bam, dispX, dispY, headingDiff } from './detmath/angle.ts';
import { SIGMOID_Q16 } from './generated/tables.ts';
import type { FieldSet } from './fields.ts';
import { PheromoneType, WorkerVisual, ZoneKind } from '@formicarium/protocol';
import type { ColonyLedger } from './queen.ts';
import { fmix32, mixH } from './murmur.ts';
import { systemKey, SystemId } from './rng.ts';
import { due, type TickContext } from './scheduler.ts';
import type { Sim, World } from './sim.ts';
import { LayeredSpatialHash } from './spatial-hash.ts';
import { NO_NEST, type AntColumns } from './store.ts';
import { FIRST_NEST_LAYER, type NestTable } from './nest.ts';
import { Field, type NestNavigation } from './flowfield.ts';

import { Nutrient, foodIndex, type RuntimeFoods } from './runtime/foods.ts';
import type { RuntimeSpecies } from './runtime/species.ts';
import type { StoreApi } from './store-api.ts';
import {
  Carried,
  ExploreState,
  ForageState,
  IdleState,
  TARGET_TABLE,
  Task,
  TaskId,
  type TaskHandler,
  type TaskRegistry,
} from './tasks.ts';
import type { RuntimeAnt, RuntimeTuning } from './tuning.ts';
import type { TerrainSim } from './terrain/sim.ts';
import type { PanicState } from './predators/panic.ts';
import type { ColonyStats, WorldTables } from './world.ts';
/** Module copies of imported constants: a hot path reads a variable, not an export getter. */
const F_EXIT = Field.EXIT;
const F_STORE = Field.STORE;
const NEST_LAYER0 = FIRST_NEST_LAYER;

const ID_SCALE = 262_144; // 2^18, see makeId
/** `taskTarget` of a searching forager that scouts (a pile target is `TARGET_TABLE + p`, never 1). */
const SCOUT_MARK = 1;
/** `taskTarget` of a forager that refused a pile: `REFUSED_MARK + nutrient`; it ignores that nutrient and trails for the rest of the search. */
const REFUSED_MARK = 2;
const SUGAR_FOOD = foodIndex('sugar');
const PREY_FOOD = foodIndex('prey');

/**
 * Draws 0 and 1 of `rand(seed, keyDecision, tick, id, draw)` into `out[0]`, `out[1]`, with the
 * common prefix hashed once. Results leave through a typed array so no boxed number crosses a
 * call boundary (checked against `rand` in the hash-coverage test).
 */
export function decisionDraw(
  seed: number,
  keyDecision: number,
  tick: number,
  id: number,
  out: Uint32Array,
): void {
  let h = seed | 0;
  h = mixH(h, keyDecision);
  h = mixH(h, tick);
  h = mixH(h, id);
  out[0] = fmix32(mixH(h, 0) ^ 20);
  out[1] = fmix32(mixH(h, 1) ^ 20);
}

/** Ascending slot list of the ants that act this tick (see `AntSystem.active`). */
export class ActiveSlots {
  readonly slots: Int32Array;
  count = 0;
  constructor(capacity: number) {
    this.slots = new Int32Array(capacity);
  }
}

/** What a living colony adds to the ant system (ADR-008). */
export interface LivingOptions {
  nests: NestTable;
  registry: TaskRegistry;
  store: StoreApi;
  foods: RuntimeFoods;
  species: readonly RuntimeSpecies[];
  /** The colony ledger: a prey load unloaded during a famine counts as income (D3.2). */
  ledger: ColonyLedger;
  /** Rooms, flow fields and tunnel capacities of the nests (ADR-006 sections 6.1, 6.2). */
  nav: NestNavigation;
  /** The terrain of a biome run (ADR-012 2.4), else null: speed factors, the sweep and the deposit rule. */
  terrain: TerrainSim | null;
  /** The predators of the run (ADR-015 addendum C): panic and bird-disc turns; null when the flag is off. */
  panic?: PanicState | null;
}

export class AntSystem {
  readonly hash: LayeredSpatialHash;
  /**
   * Slots that can act this tick, ascending: `stepDt > 0`, and in a living colony not a resting
   * IDLE ant (brood, queen and corpses rest). Built by the decision phase, after allocation, and
   * read by movement and interactions; they still test each ant, because a task can change in
   * between (a superset, never a subset).
   */
  readonly active: ActiveSlots;

  readonly #a: RuntimeAnt;
  readonly #tables: WorldTables;
  readonly #stats: ColonyStats;
  readonly #fields: FieldSet;
  readonly #cols: AntColumns;
  readonly #foodField: Int32Array;
  readonly #homeField: Int32Array;
  readonly #noEntryField: Int32Array;
  /** Predator panic (ADR-015), null without the flag: then every panic branch is one compare. */
  readonly #panic: PanicState | null;
  readonly #ringX: Int32Array;
  readonly #ringY: Int32Array;
  readonly #keyDecision = systemKey(SystemId.DECISION, 0);
  readonly #sqrtDt: Int32Array;
  readonly #cadence: number;
  /** LEAVE/UNLOAD field-steer cadence in a nest with several rooms (1 in a war scenario). */
  readonly #fieldCadence: number;
  // scratch results of #sense (avoids returning two values)
  readonly #sense2 = new Float64Array(2);
  /** Draws of the current ant: `#u[0]`, `#u[1]` = `rand(seed, key, tick, id, 0 and 1)`. */
  readonly #u = new Uint32Array(2);
  /** Direction index of the strongest probe of the last `#ringBest`. */
  #ringK = 0;
  /** Reading of the strongest probe of the last `#ringBest` (a cell: a returned double is boxed). */
  readonly #ringV = new Float64Array(1);
  // living colony (null in toy runs)
  readonly #living: LivingOptions | null;
  /** Explore sub-states: M0 0 and 1, FORAGE 1 and 2. */
  readonly #stSearch: number;
  readonly #stFollow: number;
  /** Per species index: load ng by food index. */
  readonly #loadNg: Int32Array[] = [];
  /** Scratch of the swept cell test: start x, y, target x, y, heading. */
  readonly #p5 = new Int32Array(5);
  /** The terrain of a biome run, else null (every terrain branch is skipped). */
  readonly #terrain: TerrainSim | null;
  readonly #pt = new Int32Array(2);
  /** Crowding slowdown on nest layers (tuning `nestCrowdSlowdown`). */
  readonly #nestCrowd: boolean;
  readonly #sourceFeedTicks: number;
  readonly #scoutQ16: number;
  /** Search limit of a living forager, ticks (`colony.forageSearchMaxS`); the toy keeps `ant.searchMaxS`. */
  readonly #searchMaxLiving: number;
  readonly #needFloorQ8: number;
  readonly #scoutIgnoreTicks: number;
  /** Food trail only for a load of at least this Q8 share of a full one; 0 = always (S10a). */
  readonly #trailMinLoadQ8: number;
  /** Per species index: worker crop capacity, ng. */
  readonly #cropCap: number[] = [];

  constructor(
    sim: Sim,
    tuning: RuntimeTuning,
    tables: WorldTables,
    stats: ColonyStats,
    fields: FieldSet,
    hash?: LayeredSpatialHash,
    living?: LivingOptions,
  ) {
    this.#living = living ?? null;
    this.#terrain = living?.terrain ?? null;
    this.#panic = living?.panic ?? null;
    this.#nestCrowd = tuning.colony.nestCrowdSlowdown;
    this.#sourceFeedTicks = tuning.colony.sourceFeedTicks;
    this.#scoutQ16 = tuning.colony.scoutQ16;
    this.#searchMaxLiving = tuning.colony.forageSearchMaxTicks;
    this.#needFloorQ8 = tuning.colony.trailNeedFloorQ8;
    this.#scoutIgnoreTicks = tuning.colony.scoutIgnoreTicks;
    this.#trailMinLoadQ8 = tuning.ant.forageTrailMinLoadQ8;
    this.#stSearch = living === undefined ? ExploreState.SEARCH : ForageState.SEARCH;
    this.#stFollow = living === undefined ? ExploreState.FOLLOW : ForageState.FOLLOW;
    this.#a = tuning.ant;
    this.#sqrtDt = tuning.ant.sqrtDtQ8;
    // a war scenario (two or more colonies) keeps per-tick steering: its battle length is banded
    this.#cadence = stats.colonyCount > 1 ? 1 : tuning.ant.walkerSteerCadenceTicks;
    this.#fieldCadence = stats.colonyCount > 1 ? 1 : tuning.ant.nestFieldSteerCadenceTicks;
    this.#tables = tables;
    this.#stats = stats;
    this.#fields = fields;
    this.#cols = sim.world.ants.cols;
    const n = stats.colonyCount;
    this.#foodField = new Int32Array(n);
    this.#homeField = new Int32Array(n);
    this.#noEntryField = new Int32Array(n);
    for (let c = 0; c < n; c++) {
      this.#foodField[c] = fields.fieldIndex(c, PheromoneType.FoodTrail);
      this.#homeField[c] = fields.fieldIndex(c, PheromoneType.Home);
      this.#noEntryField[c] = fields.fieldIndex(c, PheromoneType.NoEntry);
    }
    // eight probe points around the entrance for recruitment sensing, at 45 degree steps
    this.#ringX = new Int32Array(8);
    this.#ringY = new Int32Array(8);
    const reach = tuning.ant.recruitSenseRadiusPu * 16; // pu as a dispX "speed" argument
    for (let k = 0; k < 8; k++) {
      this.#ringX[k] = dispX(reach, k * 8192);
      this.#ringY[k] = dispY(reach, k * 8192);
    }
    this.hash =
      hash ??
      new LayeredSpatialHash(
        [{ layer: 0, widthPu: tables.widthPu, heightPu: tables.heightPu }],
        sim.world.ants.capacity,
      );

    this.active = new ActiveSlots(sim.world.ants.capacity);
    if (living !== undefined) {
      for (const sp of living.species) {
        this.#loadNg[sp.index] = sp.worker.loadNg;
        this.#cropCap[sp.index] = sp.worker.cropCapNg;
      }
      living.registry.register(this.#forageHandler());
    } else {
      sim.register('sensing', {
        id: SystemId.SENSING,
        run: (_ctx, w) => this.hash.rebuild(w.ants.cols, w.ants.hwm, false),
      });
    }
    sim.register('decision', {
      id: SystemId.DECISION,
      run: (ctx, w) => (living === undefined ? this.#decide(ctx, w) : this.#decideLiving(ctx, w)),
    });
    sim.register('movement', {
      id: SystemId.MOVEMENT,
      run: (ctx) => this.#move(ctx),
    });
    sim.register('interactions', {
      id: SystemId.INTERACT,
      run: (ctx) => (living === undefined ? this.#interact(ctx) : this.#interactLiving(ctx)),
    });
  }

  /** Draws 0 and 1 of the current ant into `#u` (see `decisionDraw`). */
  #draw(seed: number, tick: number, id: number): void {
    decisionDraw(seed, this.#keyDecision, tick, id, this.#u);
  }

  /** Sample both antennas of heading `h` at (x, y); results in `#sL` and `#sR`. */
  #sense(field: number, x: number, y: number, h: number, tick: number): void {
    const reach = this.#a.antennaReachUnits;
    const hl = (h - ANTENNA_BAM) & 0xffff;
    const hr = (h + ANTENNA_BAM) & 0xffff;
    const out = this.#sense2;
    this.#fields.sampleInto(out, 0, field, x + dispX(reach, hl), y + dispY(reach, hl), tick);
    this.#fields.sampleInto(out, 1, field, x + dispX(reach, hr), y + dispY(reach, hr), tick);
  }

  /**
   * Turn (BAM) away from no-entry sensed by the antennas at heading `h`, 0 when clear. With
   * equal readings the sign comes from bit 0 of `tie`.
   */
  #noEntryTurn(colony: number, x: number, y: number, h: number, tick: number, tie: number): number {
    const field = this.#noEntryField[colony] as number;
    if (field >= 0 && this.#fields.fieldChunkCount(field) !== 0) {
      this.#sense(field, x, y, h, tick);
      const l = this.#sense2[0] as number;
      const r = this.#sense2[1] as number;
      if ((l > r ? l : r) >= this.#a.noEntryMin) {
        const turn = this.#a.noEntryTurnBam;
        return l > r ? turn : r > l ? -turn : tie & 1 ? turn : -turn;
      }
    }
    const panic = this.#panic;
    return panic === null ? 0 : this.#panicTurn(panic, colony, x, y, h, tick, tie);
  }

  /**
   * Predator panic (ADR-015 addendum C), after no-entry: inside the bird's disc a forager turns
   * away from its centre; where the colony's own alarm reads at least `detectUnits` on the stronger
   * antenna it turns away from the stronger side. Stateless: the alarm's half-life ends it.
   */
  #panicTurn(
    panic: PanicState,
    colony: number,
    x: number,
    y: number,
    h: number,
    tick: number,
    tie: number,
  ): number {
    const turn = this.#a.noEntryTurnBam;
    if (panic.birdActive !== 0) {
      const dx = x - panic.birdX;
      const dy = y - panic.birdY;
      if (dx * dx + dy * dy <= panic.birdR2)
        return headingDiff(h, atan2Bam(dy, dx)) >= 0 ? turn : -turn;
    }
    const field = panic.alarmField[colony] as number;
    // an alarm chunk under the ant, else nothing can read at the detection level (the chunk is
    // 128 cm, the antennas reach a few cm): without this every forager sensed every tick
    if (field < 0 || !this.#fields.hasChunkAt(field, x, y)) return 0;
    this.#sense(field, x, y, h, tick);
    const l = this.#sense2[0] as number;
    const r = this.#sense2[1] as number;
    if ((l > r ? l : r) < panic.detectUnits) return 0;
    return l > r ? turn : r > l ? -turn : tie & 1 ? turn : -turn;
  }

  #decide(ctx: TickContext, w: World): void {
    const c = this.#cols;
    const { stepDt, task, gen } = c;
    const tick = ctx.tick;
    const slots = this.active.slots;
    let count = 0;
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      slots[count++] = i;
      const tk = task[i] as number;
      const id = (gen[i] as number) * ID_SCALE + i;
      if (tk === Task.IDLE) {
        if (due(i, tick, dt, 10)) this.#idle(i, id, ctx);
      } else if (tk === Task.EXPLORE) this.#explore(i, dt, id, ctx);
      else if (tk <= Task.RETURN_EMPTY) this.#goHome(i, dt, id, ctx);
    }
    this.active.count = count;
  }

  /**
   * Strongest food-trail reading on the eight probe points around ant `i` (0 when none, left in `#ringV`); the
   * direction index (first maximum) is left in `#ringK`.
   */
  #ringBest(i: number, tick: number): void {
    const c = this.#cols;
    const food = this.#foodField[c.colony[i] as number] as number;
    let best = 0;
    let bestK = 0;
    if (food >= 0 && this.#fields.fieldChunkCount(food) > 0) {
      const x = c.posX[i] as number;
      const y = c.posY[i] as number;
      for (let k = 0; k < 8; k++) {
        this.#fields.sampleInto(
          this.#sense2,
          0,
          food,
          x + (this.#ringX[k] as number),
          y + (this.#ringY[k] as number),
          tick,
        );
        const v = this.#sense2[0] as number;
        if (v > best) {
          best = v;
          bestK = k;
        }
      }
    }
    this.#ringK = bestK;
    this.#ringV[0] = best;
  }

  #idle(i: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const tick = ctx.tick;
    this.#ringBest(i, tick);
    const best = this.#ringV[0] as number;
    const bestK = this.#ringK;
    const recruited = best >= a.recruitMin;
    this.#draw(ctx.seed, tick, id);
    const u = this.#u[0] as number;
    if (u >>> 16 >= (recruited ? a.recruitLeaveQ16 : a.idleLeaveQ16)) return;
    c.task[i] = Task.EXPLORE;
    c.taskTimer[i] = 0;
    if (recruited) {
      c.taskState[i] = ExploreState.FOLLOW;
      c.heading[i] = (bestK * 8192 + (u & 0x7ff) - 1024) & 0xffff;
      c.lastTrail[i] = best;
    } else {
      c.taskState[i] = ExploreState.SEARCH;
      c.heading[i] = u & 0xffff;
    }
  }

  #explore(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const tick = ctx.tick;
    let timer = (c.taskTimer[i] as number) + dt;
    if (timer > 65_535) timer = 65_535;
    c.taskTimer[i] = timer;
    if (timer >= (this.#living === null ? a.searchMaxTicks : this.#searchMaxLiving)) {
      if (this.#living === null) {
        c.task[i] = Task.RETURN_EMPTY;
        c.taskState[i] = 0;
      } else c.taskState[i] = ForageState.RETURN_EMPTY;
      return;
    }
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    let h = c.heading[i] as number;
    const colony = c.colony[i] as number;
    this.#draw(ctx.seed, tick, id);
    const u0 = this.#u[0] as number;
    const u1 = this.#u[1] as number;
    const sq = this.#sqrtDt[dt] as number;

    // No-entry ahead: turn away from the stronger antenna, and do not steer toward a trail on
    // this tick (the trail through a painted line or a depleted pile must not pull the ant back).
    const turnAway = this.#noEntryTurn(colony, x, y, h, tick, u1 & 1);
    const blocked = turnAway !== 0;
    h += turnAway;

    const food = this.#foodField[colony] as number;
    const foodActive = food >= 0 && this.#fields.fieldChunkCount(food) > 0;
    if (c.taskState[i] === this.#stSearch) {
      const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
      h += (((tri * a.searchTurnNoiseBam) >> 16) * sq) >> 8;
      if (
        foodActive &&
        !blocked &&
        !(
          (c.taskTarget[i] === SCOUT_MARK && timer < this.#scoutIgnoreTicks) ||
          ((c.taskTarget[i] as number) - REFUSED_MARK <= 1 &&
            (c.taskTarget[i] as number) >= REFUSED_MARK)
        )
      ) {
        this.#sense(food, x, y, h, tick);
        const l = this.#sense2[0] as number;
        const r = this.#sense2[1] as number;
        if ((l > r ? l : r) >= a.followDetect) {
          c.taskState[i] = this.#stFollow;
          c.lastTrail[i] = (l + r) * 0.5;
        }
      }
    } else {
      let l = 0;
      let r = 0;
      if (foodActive) {
        this.#sense(food, x, y, h, tick);
        l = this.#sense2[0] as number;
        r = this.#sense2[1] as number;
      }
      const hx = c.homeX[i] as number;
      const hy = c.homeY[i] as number;
      if (hx * hx + hy * hy > 4 * a.entranceRadiusPu * a.entranceRadiusPu) {
        const toNest = headingDiff(h, atan2Bam(hy, hx));
        if (toNest > -a.followHomewardLimitBam && toNest < a.followHomewardLimitBam) h += 32_768;
      }
      const conc = (l + r) * 0.5;
      let pLoss =
        Math.floor((a.trailLossBaseQ16 * a.trailLossHalf) / (a.trailLossHalf + conc)) * dt;
      if (pLoss > 65_536) pLoss = 65_536;
      if (blocked || u1 >>> 16 < pLoss) {
        c.taskState[i] = this.#stSearch;
      } else {
        const sum = l + r;
        // sigmoidLookupQ16 inlined: a double argument would be boxed at a non-inlined call
        let si = Math.floor(Math.fround(((a.followGain * (l - r)) / sum) * 64)) + 512;
        si = si < 0 ? 0 : si > 1023 ? 1023 : si;
        const p = sum > 0 ? (SIGMOID_Q16[si] as number) : 32_768;
        let turn = a.followTurnBam * dt;
        if (turn > 16_384) turn = 16_384;
        h += (u1 & 0xffff) < p ? -turn : turn;
        const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
        h += (((tri * a.followNoiseBam) >> 16) * sq) >> 8;
        c.lastTrail[i] = conc;
      }
    }
    c.heading[i] = h & 0xffff;
  }

  /** RETURN_FOOD and RETURN_EMPTY: steer by the home vector. */
  #goHome(i: number, dt0: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const tick = ctx.tick;
    // a straight walker re-steers every `walkerSteerCadenceTicks`-th tick (staggered by slot),
    // with the turn limit and noise of the whole interval (the dt maths of reduced detail)
    let dt = dt0;
    if (dt0 === 1 && this.#cadence > 1) {
      if (!due(i, tick, 1, this.#cadence)) return;
      dt = this.#cadence;
    }
    let timer = (c.taskTimer[i] as number) + dt;
    if (timer > 65_535) timer = 65_535;
    c.taskTimer[i] = timer;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    let h = c.heading[i] as number;
    const hx = c.homeX[i] as number;
    const hy = c.homeY[i] as number;
    const colony = c.colony[i] as number;
    this.#draw(ctx.seed, tick, id);
    const u0 = this.#u[0] as number;

    // A carrier too tries to go around a no-entry line: it turns away and does not steer home
    // on that tick; home steering resumes once the antennas are clear of the mark.
    const turnAway = this.#noEntryTurn(colony, x, y, h, tick, u0 >>> 8);
    h += turnAway;
    if (turnAway === 0 && (hx !== 0 || hy !== 0)) {
      const diff = headingDiff(h, atan2Bam(hy, hx));
      let maxTurn = a.returnTurnMaxBam * dt;
      if (maxTurn > 16_384) maxTurn = 16_384;
      h += diff > maxTurn ? maxTurn : diff < -maxTurn ? -maxTurn : diff;
    }
    const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
    h += (((tri * a.returnNoiseBam) >> 16) * (this.#sqrtDt[dt] as number)) >> 8;

    const home = this.#homeField[colony] as number;
    if (home >= 0 && this.#fields.fieldChunkCount(home) > 0) {
      this.#sense(home, x, y, h, tick);
      const l = this.#sense2[0] as number;
      const r = this.#sense2[1] as number;
      if ((l > r ? l : r) >= a.homeMarkerMin && l !== r)
        h += l > r ? -a.returnMarkerTurnBam : a.returnMarkerTurnBam;
    }
    c.heading[i] = h & 0xffff;
  }

  #move(ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const {
      stepDt,
      task,
      heading,
      speed,
      layer,
      posX,
      posY,
      homeX,
      homeY,
      colony,
      taskTimer,
      taskTarget,
    } = c;
    const tick = ctx.tick;
    const maxX = this.#tables.widthPu - 1;
    const maxY = this.#tables.heightPu - 1;
    const hash = this.hash;
    const fields = this.#fields;
    const quality = this.#tables.pileQualityQ8;
    const needW = this.#living === null ? null : this.#living.registry.trailWeightQ8;
    const nav = this.#living === null ? null : this.#living.nav;
    const slots = this.active.slots;
    const terr = this.#terrain; // null for a scenario without a biome: every terrain branch is skipped
    for (let k = 0, n = this.active.count; k < n; k++) {
      const i = slots[k] as number;
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      const tk = task[i] as number;
      if (tk === Task.IDLE && (this.#living === null || c.taskState[i] === IdleState.REST))
        continue;
      if (
        this.#living !== null &&
        tk === TaskId.FORAGE &&
        c.taskState[i] === ForageState.FEED_AT_SOURCE
      )
        continue;
      let h = heading[i] as number;
      let s = speed[i] as number;
      const x = posX[i] as number;
      const y = posY[i] as number;
      const lay = layer[i] as number;
      if ((lay === 0 || this.#nestCrowd) && hash.countAt(lay, x, y) > a.crowdThresholdAnts)
        s = (s * a.crowdSpeedQ8) >> 8;
      else if (lay !== 0 && nav !== null) {
        // tunnel congestion (ADR-006 section 6.1): a bucket over the capacity of its tunnel slows
        // everyone in it; rooms keep `nestCrowdSlowdown` false and never slow
        const cap = nav.tunnelCapacityAt(lay - NEST_LAYER0, x, y);
        if (cap !== 0 && hash.countAt(lay, x, y) > cap) s = (s * a.crowdSpeedQ8) >> 8;
      }
      if (terr !== null && lay === 0) s = terr.scaleSpeed(s, x, y, h); // feature, slope and wading (ADR-012 2.4)
      if (lay !== 0 && nav !== null) {
        // CO2 of the room (ADR-006 section 10.2): too few shafts in a big nest slow everything in it
        const f = nav.speedQ8At(lay - NEST_LAYER0, x, y);
        if (f !== 256) s = (s * f) >> 8;
      }
      let nx = x + dispX(s, h) * dt;
      let ny = y + dispY(s, h) * dt;
      if (lay !== 0) {
        // nest cells (living colonies only): the swept test stops at the first solid cell
        // (ADR-006 section 6.1); a step inside one cell cannot hit a wall and skips the call
        if (x >> 8 !== nx >> 8 || y >> 8 !== ny >> 8) {
          const p = this.#p5;
          p[0] = x;
          p[1] = y;
          p[2] = nx;
          p[3] = ny;
          p[4] = h;
          const nests = (this.#living as LivingOptions).nests;
          nests.sweep(nests.nestOfLayer(lay), p);
          nx = p[2] as number;
          ny = p[3] as number;
          h = p[4] as number;
        }
      } else {
        if (nx < 0) {
          nx = 0;
          h = (32_768 - h) & 0xffff;
        } else if (nx > maxX) {
          nx = maxX;
          h = (32_768 - h) & 0xffff;
        }
        if (ny < 0) {
          ny = 0;
          h = (65_536 - h) & 0xffff;
        } else if (ny > maxY) {
          ny = maxY;
          h = (65_536 - h) & 0xffff;
        }
        if (terr !== null && terr.mayBlock && (x >> 9 !== nx >> 9 || y >> 9 !== ny >> 9)) {
          // blocking kinds and deep water (ADR-012 2.4 item 2)
          const p = this.#p5;
          p[0] = x;
          p[1] = y;
          p[2] = nx;
          p[3] = ny;
          p[4] = h;
          terr.sweep(p);
          nx = p[2] as number;
          ny = p[3] as number;
          h = p[4] as number;
        }
      }
      heading[i] = h;
      posX[i] = nx;
      posY[i] = ny;
      homeX[i] = (homeX[i] as number) - (nx - x);
      homeY[i] = (homeY[i] as number) - (ny - y);
      if (lay !== 0) continue; // no fields on nest layers (ADR-008 b.4)
      const col = colony[i] as number;
      let out = tk === Task.EXPLORE;
      let carrying = tk === Task.RETURN_FOOD;
      if (this.#living !== null) {
        const st = c.taskState[i] as number;
        out = tk === TaskId.FORAGE && (st === ForageState.SEARCH || st === ForageState.FOLLOW);
        carrying = tk === TaskId.FORAGE && st === ForageState.RETURN_LOAD;
      }
      if (out) {
        const f = this.#homeField[col] as number;
        if (f >= 0 && a.homeDeposit > 0) {
          const hx = homeX[i] as number;
          const hy = homeY[i] as number;
          if (hx * hx + hy * hy <= a.homeDepositRangeSq) {
            fields.depositAmount[0] = a.homeDeposit * dt;
            if (terr === null || terr.allowDeposit(nx, ny))
              fields.queueDepositScratch(f, nx, ny, tick);
          }
        }
      } else if (carrying) {
        const f = this.#foodField[col] as number;
        if (f >= 0 && this.#fullEnough(i)) {
          const age = taskTimer[i] as number;
          let fade = 256 - Math.floor((age * 256) / a.foodDepositFadeTicks);
          if (fade < a.foodDepositMinQ8) fade = a.foodDepositMinQ8;
          const q = quality[(taskTarget[i] as number) - TARGET_TABLE] as number;
          let amount = (a.foodDeposit * q * fade) / 65_280;
          if (needW !== null)
            // need-weighted trail (ADR-008 a.5): the colony's relative need of the carried nutrient
            amount =
              (amount *
                (needW[col * 2 + (c.carriedType[i] === Carried.PREY_LOAD ? 1 : 0)] as number)) /
              255;
          fields.depositAmount[0] = amount * dt;
          if (terr === null || terr.allowDeposit(nx, ny))
            fields.queueDepositScratch(f, nx, ny, tick);
        }
      }
    }
  }

  /** S10a (numbers file 20.2): false when the carried load is under the trail minimum of a full one. */
  #fullEnough(i: number): boolean {
    const q8 = this.#trailMinLoadQ8;
    if (q8 === 0 || this.#living === null) return true;
    const c = this.#cols;
    const loads = this.#loadNg[c.species[i] as number];
    if (loads === undefined) return true;
    const pile = (c.taskTarget[i] as number) - TARGET_TABLE;
    const full = loads[this.#tables.pileFood[pile] as number] as number;
    return (c.carriedAmount[i] as number) * 256 >= full * q8;
  }

  /** Settle an ant inside the nest: snap to the entrance (home vector zero) and go idle. */
  #enterNest(i: number): void {
    const c = this.#cols;
    c.posX[i] = (c.posX[i] as number) + (c.homeX[i] as number);
    c.posY[i] = (c.posY[i] as number) + (c.homeY[i] as number);
    c.homeX[i] = 0;
    c.homeY[i] = 0;
    c.task[i] = Task.IDLE;
    c.taskState[i] = 0;
    c.taskTimer[i] = 0;
    c.lastTrail[i] = 0;
  }

  #interact(ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const t = this.#tables;
    const { stepDt, task, taskState, heading, posX, posY, homeX, homeY, colony } = c;
    const rad2 = a.entranceRadiusPu * a.entranceRadiusPu;
    const piles = t.pileCount;
    const slots = this.active.slots;
    for (let k = 0, n = this.active.count; k < n; k++) {
      const i = slots[k] as number;
      if ((stepDt[i] as number) === 0) continue;
      const tk = task[i] as number;
      if (tk === Task.EXPLORE) {
        const x = posX[i] as number;
        const y = posY[i] as number;
        if (
          taskState[i] === ExploreState.FOLLOW &&
          (c.taskTimer[i] as number) >= a.nestReenterAfterTicks
        ) {
          // a follower that led back to the nest goes inside instead of circling the entrance
          const hx = homeX[i] as number;
          const hy = homeY[i] as number;
          if (hx * hx + hy * hy <= rad2) {
            this.#enterNest(i);
            continue;
          }
        }
        for (let p = 0; p < piles; p++) {
          const dx = x - (t.pileX[p] as number);
          const dy = y - (t.pileY[p] as number);
          const r = t.pileRadiusPu[p] as number;
          if (dx * dx + dy * dy > r * r) continue;
          const taken = t.takeFromPile(p, a.loadUnits);
          if (taken > 0) {
            c.carriedType[i] = Carried.FOOD;
            c.carriedAmount[i] = taken;
            task[i] = Task.RETURN_FOOD;
            taskState[i] = 0;
            c.taskTimer[i] = 0;
            c.taskTarget[i] = TARGET_TABLE + p;
            heading[i] = ((heading[i] as number) + 32_768) & 0xffff;
            break;
          } else {
            // The pile is empty: stop following its trail and lay no-entry where the ant stands,
            // so the dead branch repels the ants that come after it (spec: "laid at a depleted
            // trail branch").
            const ne = this.#noEntryField[colony[i] as number] as number;
            if (taskState[i] === ExploreState.FOLLOW) taskState[i] = ExploreState.SEARCH;
            if (ne >= 0 && a.emptyPileNoEntry > 0) {
              // a forager that finds nothing at the end of a trail gives up and goes home
              task[i] = Task.RETURN_EMPTY;
              taskState[i] = 0;
              this.#fields.depositAmount[0] = a.emptyPileNoEntry * (stepDt[i] as number);
              this.#fields.queueDepositScratch(ne, x, y, ctx.tick);
            }
          }
        }
      } else if (tk !== Task.IDLE && tk <= Task.RETURN_EMPTY) {
        const hx = homeX[i] as number;
        const hy = homeY[i] as number;
        if (hx * hx + hy * hy <= rad2) {
          if (tk === Task.RETURN_FOOD) {
            const fd = this.#stats.foodDelivered;
            const cc = colony[i] as number;
            fd[cc] = (fd[cc] as number) + (c.carriedAmount[i] as number);
            c.carriedType[i] = Carried.NONE;
            c.carriedAmount[i] = 0;
            c.taskTarget[i] = 0;
          }
          this.#enterNest(i);
        }
      }
    }
  }

  // ---- living colony: the FORAGE task (ADR-008 sections b.2 and e.1) ----

  #forageHandler(): TaskHandler {
    return {
      task: TaskId.FORAGE,
      decide: (i, dt, id, ctx) => this.#forageDecide(i, dt, id, ctx),
      interact: (i, ctx) => this.#forageInteract(i, ctx),
      visual: (i) => {
        const st = this.#cols.taskState[i] as number;
        if (
          st === ForageState.RETURN_LOAD ||
          st === ForageState.UNLOAD ||
          st === ForageState.FEED_AT_SOURCE
        )
          return this.#cols.carriedType[i] === Carried.PREY_LOAD
            ? WorkerVisual.CARRYING_PREY
            : WorkerVisual.CARRYING_SUGAR;
        return st === ForageState.RETURN_EMPTY
          ? WorkerVisual.RETURNING_EMPTY
          : WorkerVisual.FORAGE_OUTBOUND;
      },
    };
  }

  /** Decision phase of a living colony: every non-idle ant goes through its task's handler. */
  #decideLiving(ctx: TickContext, w: World): void {
    const c = this.#cols;
    const { stepDt, task, gen } = c;
    const reg = (this.#living as LivingOptions).registry;
    const slots = this.active.slots;
    let count = 0;
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      const tk = task[i] as number;
      if (tk === TaskId.IDLE && c.taskState[i] === IdleState.REST) continue; // resting ants stay put
      slots[count++] = i;
      reg.handler(tk)?.decide(i, dt, (gen[i] as number) * ID_SCALE + i, ctx);
    }
    this.active.count = count;
  }

  #forageDecide(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const st = c.taskState[i] as number;
    if (st === ForageState.FEED_AT_SOURCE) {
      // drinking at the source: stand still, then turn home with the load
      let timer = (c.taskTimer[i] as number) + dt;
      if (timer > 65_535) timer = 65_535;
      if (timer >= this.#sourceFeedTicks) {
        c.taskState[i] = ForageState.RETURN_LOAD;
        c.taskTimer[i] = 0;
        c.heading[i] = ((c.heading[i] as number) + 32_768) & 0xffff;
      } else c.taskTimer[i] = timer;
    } else if (st === ForageState.SEARCH || st === ForageState.FOLLOW)
      this.#explore(i, dt, id, ctx);
    else if (st === ForageState.RETURN_LOAD || st === ForageState.RETURN_EMPTY)
      this.#goHome(i, dt, id, ctx);
    else if (st === ForageState.LEAVE) this.#steerLeave(i, dt, id, ctx);
    else if (st === ForageState.UNLOAD) this.#steerUnload(i, dt, id, ctx);
  }

  /**
   * The step of a nest walker steering through rooms: `dt` itself in a one-room nest (M1's
   * per-tick steering, unchanged), and in a nest with several rooms every `nestFieldSteerCadenceTicks`-th
   * tick (staggered by slot, the turn limit and noise scaled by the interval, as `#goHome` does), or
   * 0 for a tick to skip. Field lookups are the cost of a crowded nest (ADR-006 section 13).
   */
  #nestStep(i: number, dt: number, ctx: TickContext, nest: number, nav: NestNavigation): number {
    if (dt === 1 && this.#fieldCadence > 1 && nav.rooms.count(nest) > 1)
      return due(i, ctx.tick, 1, this.#fieldCadence) ? this.#fieldCadence : 0;
    return dt;
  }

  /**
   * LEAVE: toward the entrance (the home vector points at it): straight inside its room, else along
   * the EXIT field (ADR-006 section 6.2; the home vector is the fallback).
   */
  #steerLeave(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const { nests, nav } = this.#living as LivingOptions;
    const nest = nests.nestOfLayer(c.layer[i] as number);
    const hx = c.homeX[i] as number;
    const hy = c.homeY[i] as number;
    if (nest < 0) {
      this.#steerInNest(i, dt, id, ctx, hx, hy);
      return;
    }
    const step = this.#nestStep(i, dt, ctx, nest, nav);
    if (step === 0) return;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    nav.steer(nest, F_EXIT, x, y, x + hx, y + hy, this.#pt);
    this.#steerInNest(i, step, id, ctx, this.#pt[0] as number, this.#pt[1] as number);
  }

  /** UNLOAD: toward the store zone, along the STORE field from another room. */
  #steerUnload(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const { nests, nav } = this.#living as LivingOptions;
    const nest = nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0 || !nests.zoneCentre(nest, ZoneKind.STORE, this.#pt)) return;
    const step = this.#nestStep(i, dt, ctx, nest, nav);
    if (step === 0) return;
    const tx = this.#pt[0] as number;
    const ty = this.#pt[1] as number;
    nav.steer(nest, F_STORE, c.posX[i] as number, c.posY[i] as number, tx, ty, this.#pt);
    this.#steerInNest(i, step, id, ctx, this.#pt[0] as number, this.#pt[1] as number);
  }

  /**
   * Walk toward the vector (dx, dy) inside a chamber: the bounded turn and noise of `#goHome`,
   * without fields (there are none on nest layers).
   */
  #steerInNest(i: number, dt: number, id: number, ctx: TickContext, dx: number, dy: number): void {
    const c = this.#cols;
    const a = this.#a;
    let timer = (c.taskTimer[i] as number) + dt;
    if (timer > 65_535) timer = 65_535;
    c.taskTimer[i] = timer;
    this.#draw(ctx.seed, ctx.tick, id);
    const u0 = this.#u[0] as number;
    let h = c.heading[i] as number;
    if (dx !== 0 || dy !== 0) {
      const diff = headingDiff(h, atan2Bam(dy, dx));
      let maxTurn = a.returnTurnMaxBam * dt;
      if (maxTurn > 16_384) maxTurn = 16_384;
      h += diff > maxTurn ? maxTurn : diff < -maxTurn ? -maxTurn : diff;
    }
    const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
    h += (((tri * a.returnNoiseBam) >> 16) * (this.#sqrtDt[dt] as number)) >> 8;
    c.heading[i] = h & 0xffff;
  }

  #interactLiving(ctx: TickContext): void {
    const c = this.#cols;
    const { stepDt, task } = c;
    const reg = (this.#living as LivingOptions).registry;
    const slots = this.active.slots;
    for (let k = 0, n = this.active.count; k < n; k++) {
      const i = slots[k] as number;
      if ((stepDt[i] as number) === 0) continue;
      const tk = task[i] as number;
      if (tk !== TaskId.IDLE || c.taskState[i] !== IdleState.REST)
        reg.handler(tk)?.interact?.(i, ctx);
    }
  }

  #forageInteract(i: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const { nests, registry, store, ledger } = this.#living as LivingOptions;
    const rad2 = a.entranceRadiusPu * a.entranceRadiusPu;
    const st = c.taskState[i] as number;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    if (st === ForageState.LEAVE) {
      const nest = nests.nestOfLayer(c.layer[i] as number);
      if (nest >= 0 && nests.nearPortal(nest, x, y, a.entranceRadiusPu)) {
        // drink before going out (the store is in the same chamber): a forager that never meets a
        // sugar pile, or only prey, would otherwise run dry outside and starve
        const cap = this.#cropCap[c.species[i] as number] as number;
        const room = cap - (c.crop[i] as number);
        if (room > 0)
          c.crop[i] = (c.crop[i] as number) + store.withdraw(nest, Nutrient.SUGAR, room);
        nests.crossToSurface(nest, c, i);
        this.#exitDecision(i, ctx);
      }
    } else if (st === ForageState.SEARCH || st === ForageState.FOLLOW) {
      const hx = c.homeX[i] as number;
      const hy = c.homeY[i] as number;
      if (
        st === ForageState.FOLLOW &&
        (c.taskTimer[i] as number) >= a.nestReenterAfterTicks &&
        hx * hx + hy * hy <= rad2
      ) {
        // a follower that led back to the nest goes inside instead of circling the entrance
        this.#crossHome(i, ctx);
        return;
      }
      this.#pickup(i, ctx);
    } else if (st === ForageState.RETURN_LOAD || st === ForageState.RETURN_EMPTY) {
      const hx = c.homeX[i] as number;
      const hy = c.homeY[i] as number;
      if (hx * hx + hy * hy <= rad2) this.#crossHome(i, ctx);
    } else if (st === ForageState.UNLOAD) {
      const nest = nests.nestOfLayer(c.layer[i] as number);
      if (nest < 0) return;
      const inStore =
        nests.zoneIndexOfKind(nest, ZoneKind.STORE) < 0 ||
        nests.zoneAt(nest, x, y) === ZoneKind.STORE;
      if (!inStore) return;
      const amount = c.carriedAmount[i] as number;
      const pile = (c.taskTarget[i] as number) - TARGET_TABLE;
      const food =
        pile >= 0 && pile < this.#tables.pileCount
          ? (this.#tables.pileFood[pile] as number)
          : c.carriedType[i] === Carried.PREY_LOAD
            ? PREY_FOOD
            : SUGAR_FOOD;
      store.deposit(nest, food, amount);
      if (c.carriedType[i] === Carried.PREY_LOAD) {
        const col = c.colony[i] as number;
        if (ledger.famine[col] !== 0) {
          const sum = (ledger.famineIncomeNg[col] as number) + amount;
          ledger.famineIncomeNg[col] = sum < 2_147_483_647 ? sum : 2_147_483_647;
        }
      }
      registry.tripNutrient = c.carriedType[i] === Carried.PREY_LOAD ? 1 : 0;
      c.carriedType[i] = Carried.NONE;
      c.carriedAmount[i] = 0;
      registry.afterTrip(i, ctx);
    }
  }

  /** Surface to nest at the entrance; a carrier goes on to UNLOAD, an empty ant ends its trip. */
  #crossHome(i: number, ctx: TickContext): void {
    const c = this.#cols;
    const { nests, registry } = this.#living as LivingOptions;
    // the ant's own nest (entity column); an ant without one uses its colony's first nest
    let nest = c.nest[i] as number;
    if (nest === NO_NEST || nest >= nests.count) nest = nests.nestOfColony(c.colony[i] as number);
    if (nest < 0) return;
    if (!nests.crossToNest(nest, c, i, this.#a.entranceRadiusPu)) return; // every entrance sealed
    c.lastTrail[i] = 0;
    // drink at the entrance on return (the store is in the same chamber): a forager that ran dry
    // outside, or rests at the entrance after the trip, would otherwise starve beyond the store reach
    const cap = this.#cropCap[c.species[i] as number] as number;
    const room = cap - (c.crop[i] as number);
    if (room > 0)
      c.crop[i] =
        (c.crop[i] as number) +
        (this.#living as LivingOptions).store.withdraw(nest, Nutrient.SUGAR, room);
    if (c.carriedType[i] !== Carried.NONE) {
      c.taskState[i] = ForageState.UNLOAD;
      c.taskTimer[i] = 0;
    } else registry.afterTrip(i, ctx);
  }

  /**
   * The M0 exit decision, run at once on the surface after the portal: follow the strongest
   * food-trail probe around the entrance when it reads at least `recruitMin`, else search with a
   * random heading.
   */
  #exitDecision(i: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    this.#ringBest(i, ctx.tick);
    const best = this.#ringV[0] as number;
    const id = (c.gen[i] as number) * ID_SCALE + i;
    this.#draw(ctx.seed, ctx.tick, id);
    const u = this.#u[0] as number;
    c.taskTimer[i] = 0;
    const scout = best >= a.recruitMin && this.#u[1]! >>> 16 < this.#scoutQ16;
    if (best >= a.recruitMin && !scout) {
      c.taskState[i] = ForageState.FOLLOW;
      c.heading[i] = (this.#ringK * 8192 + (u & 0x7ff) - 1024) & 0xffff;
      c.lastTrail[i] = best;
    } else {
      c.taskState[i] = ForageState.SEARCH;
      c.heading[i] = u & 0xffff;
      // a scout leaves the trail corridor: it ignores trails for `scoutIgnoreTicks`
      c.taskTarget[i] = scout ? SCOUT_MARK : 0;
    }
  }

  /** SEARCH or FOLLOW on a pile: take one real-sized load, or find it empty and give up. */
  #pickup(i: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const t = this.#tables;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    if (!t.pileNear(x, y)) return;
    const loads = this.#loadNg[c.species[i] as number];
    const needW = (this.#living as LivingOptions).registry.pickupNeedQ8;
    for (let p = 0, piles = t.pileCount; p < piles; p++) {
      const dx = x - (t.pileX[p] as number);
      const dy = y - (t.pileY[p] as number);
      const r = t.pileRadiusPu[p] as number;
      if (dx * dx + dy * dy > r * r) continue;
      if (needW !== null && t.pileStock[p]! > 0) {
        // take the pile by the colony's need of its nutrient (`pickupNeedQ8`, floor `trailNeedFloorQ8`): a
        // pile of a satisfied nutrient is passed over for the rest of this search
        const nutrient = t.pileNutrient[p] as number;
        const mark = c.taskTarget[i] as number;
        if (mark === REFUSED_MARK + nutrient) continue;
        const need = needW[(c.colony[i] as number) * 2 + nutrient] as number;
        const w = need > this.#needFloorQ8 ? need : this.#needFloorQ8;
        if (w < 255) {
          this.#draw(ctx.seed, ctx.tick, (c.gen[i] as number) * ID_SCALE + i);
          if ((this.#u[1] as number) >>> 24 >= w) {
            c.taskState[i] = ForageState.SEARCH;
            c.taskTarget[i] = REFUSED_MARK + nutrient;
            continue;
          }
        }
      }
      const taken = t.takeFromPile(
        p,
        loads === undefined ? a.loadUnits : (loads[t.pileFood[p] as number] as number),
      );
      if (taken > 0) {
        c.carriedType[i] =
          t.pileNutrient[p] === Nutrient.SUGAR ? Carried.SUGAR_LOAD : Carried.PREY_LOAD;
        c.carriedAmount[i] = taken;
        c.taskTimer[i] = 0;
        c.taskTarget[i] = TARGET_TABLE + p;
        if (t.pileNutrient[p] === Nutrient.SUGAR && this.#cropCap[c.species[i] as number]! > 0) {
          // drink at the source (ADR-008 a.5): fill the crop from the pile, then wait
          const room = (this.#cropCap[c.species[i] as number] as number) - (c.crop[i] as number);
          const drunk = room > 0 ? t.takeFromPile(p, room) : 0;
          c.crop[i] = (c.crop[i] as number) + drunk;
          c.taskState[i] = ForageState.FEED_AT_SOURCE;
        } else {
          c.taskState[i] = ForageState.RETURN_LOAD;
          c.heading[i] = ((c.heading[i] as number) + 32_768) & 0xffff;
        }
        return;
      }
      // empty pile: stop following its trail and lay no-entry where the ant stands
      const ne = this.#noEntryField[c.colony[i] as number] as number;
      if (c.taskState[i] === ForageState.FOLLOW) c.taskState[i] = ForageState.SEARCH;
      if (ne >= 0 && a.emptyPileNoEntry > 0) {
        c.taskState[i] = ForageState.RETURN_EMPTY;
        this.#fields.depositAmount[0] = a.emptyPileNoEntry * (c.stepDt[i] as number);
        this.#fields.queueDepositScratch(ne, x, y, ctx.tick);
      }
    }
  }
}
