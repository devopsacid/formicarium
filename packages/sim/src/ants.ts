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
 * Steps scale with `stepDt` (1, or up to 5 at reduced detail): displacement, turn limits and
 * deposits are multiplied by dt; heading noise by sqrt(dt). Randomness is counter-based, keyed
 * by (seed, system, tick, entity id, draw). No allocation per tick.
 */
import { ANTENNA_BAM, atan2Bam, dispX, dispY, headingDiff } from './detmath/angle.ts';
import { SIGMOID_Q16 } from './generated/tables.ts';
import type { FieldSet } from './fields.ts';
import { PheromoneType } from '@formicarium/protocol';
import { fmix32, mixH } from './murmur.ts';
import { systemKey, SystemId } from './rng.ts';
import { due, type TickContext } from './scheduler.ts';
import type { Sim, World } from './sim.ts';
import { LayeredSpatialHash } from './spatial-hash.ts';
import type { AntColumns } from './store.ts';
import { Carried, ExploreState, TARGET_TABLE, Task } from './tasks.ts';
import type { RuntimeAnt, RuntimeTuning } from './tuning.ts';
import type { ColonyStats, WorldTables } from './world.ts';

const ID_SCALE = 262_144; // 2^18, see makeId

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

export class AntSystem {
  readonly hash: LayeredSpatialHash;

  readonly #a: RuntimeAnt;
  readonly #tables: WorldTables;
  readonly #stats: ColonyStats;
  readonly #fields: FieldSet;
  readonly #cols: AntColumns;
  readonly #foodField: Int32Array;
  readonly #homeField: Int32Array;
  readonly #noEntryField: Int32Array;
  readonly #ringX: Int32Array;
  readonly #ringY: Int32Array;
  readonly #keyDecision = systemKey(SystemId.DECISION, 0);
  readonly #sqrtDt: Int32Array;
  // scratch results of #sense (avoids returning two values)
  readonly #sense2 = new Float64Array(2);
  /** Draws of the current ant: `#u[0]`, `#u[1]` = `rand(seed, key, tick, id, 0 and 1)`. */
  readonly #u = new Uint32Array(2);

  constructor(
    sim: Sim,
    tuning: RuntimeTuning,
    tables: WorldTables,
    stats: ColonyStats,
    fields: FieldSet,
    hash?: LayeredSpatialHash,
  ) {
    this.#a = tuning.ant;
    this.#sqrtDt = tuning.ant.sqrtDtQ8;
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

    sim.register('sensing', {
      id: SystemId.SENSING,
      run: (_ctx, w) => this.hash.rebuild(w.ants.cols, w.ants.hwm, false),
    });
    sim.register('decision', {
      id: SystemId.DECISION,
      run: (ctx, w) => this.#decide(ctx, w),
    });
    sim.register('movement', {
      id: SystemId.MOVEMENT,
      run: (ctx, w) => this.#move(ctx, w),
    });
    sim.register('interactions', {
      id: SystemId.INTERACT,
      run: (ctx, w) => this.#interact(ctx, w),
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
    out[0] = this.#fields.sample(field, x + dispX(reach, hl), y + dispY(reach, hl), tick);
    out[1] = this.#fields.sample(field, x + dispX(reach, hr), y + dispY(reach, hr), tick);
  }

  /**
   * Turn (BAM) away from no-entry sensed by the antennas at heading `h`, 0 when clear. With
   * equal readings the sign comes from bit 0 of `tie`.
   */
  #noEntryTurn(colony: number, x: number, y: number, h: number, tick: number, tie: number): number {
    const field = this.#noEntryField[colony] as number;
    if (field < 0 || this.#fields.fieldChunkCount(field) === 0) return 0;
    this.#sense(field, x, y, h, tick);
    const l = this.#sense2[0] as number;
    const r = this.#sense2[1] as number;
    if ((l > r ? l : r) < this.#a.noEntryMin) return 0;
    const turn = this.#a.noEntryTurnBam;
    return l > r ? turn : r > l ? -turn : tie & 1 ? turn : -turn;
  }

  #decide(ctx: TickContext, w: World): void {
    const c = this.#cols;
    const { stepDt, task, gen } = c;
    const tick = ctx.tick;
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      const tk = task[i] as number;
      const id = (gen[i] as number) * ID_SCALE + i;
      if (tk === Task.IDLE) {
        if (due(i, tick, dt, 10)) this.#idle(i, id, ctx);
      } else if (tk === Task.EXPLORE) this.#explore(i, dt, id, ctx);
      else this.#goHome(i, dt, id, ctx);
    }
  }

  #idle(i: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const tick = ctx.tick;
    const colony = c.colony[i] as number;
    const food = this.#foodField[colony] as number;
    let best = 0;
    let bestK = 0;
    if (food >= 0 && this.#fields.fieldChunkCount(food) > 0) {
      const x = c.posX[i] as number;
      const y = c.posY[i] as number;
      for (let k = 0; k < 8; k++) {
        const v = this.#fields.sample(
          food,
          x + (this.#ringX[k] as number),
          y + (this.#ringY[k] as number),
          tick,
        );
        if (v > best) {
          best = v;
          bestK = k;
        }
      }
    }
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
    if (timer >= a.searchMaxTicks) {
      c.task[i] = Task.RETURN_EMPTY;
      c.taskState[i] = 0;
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
    const turnAway = this.#noEntryTurn(colony, x, y, h, tick, u1);
    const blocked = turnAway !== 0;
    h += turnAway;

    const food = this.#foodField[colony] as number;
    const foodActive = food >= 0 && this.#fields.fieldChunkCount(food) > 0;
    if (c.taskState[i] === ExploreState.SEARCH) {
      const tri = (u0 & 0xffff) + (u0 >>> 16) - 65_535;
      h += (((tri * a.searchTurnNoiseBam) >> 16) * sq) >> 8;
      if (foodActive && !blocked) {
        this.#sense(food, x, y, h, tick);
        const l = this.#sense2[0] as number;
        const r = this.#sense2[1] as number;
        if ((l > r ? l : r) >= a.followDetect) {
          c.taskState[i] = ExploreState.FOLLOW;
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
        c.taskState[i] = ExploreState.SEARCH;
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
  #goHome(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#cols;
    const a = this.#a;
    const tick = ctx.tick;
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

  #move(ctx: TickContext, w: World): void {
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
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
      const dt = stepDt[i] as number;
      if (dt === 0) continue;
      const tk = task[i] as number;
      if (tk === Task.IDLE) continue;
      let h = heading[i] as number;
      let s = speed[i] as number;
      const x = posX[i] as number;
      const y = posY[i] as number;
      if (hash.countAt(layer[i] as number, x, y) > a.crowdThresholdAnts)
        s = (s * a.crowdSpeedQ8) >> 8;
      let nx = x + dispX(s, h) * dt;
      let ny = y + dispY(s, h) * dt;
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
      heading[i] = h;
      posX[i] = nx;
      posY[i] = ny;
      homeX[i] = (homeX[i] as number) - (nx - x);
      homeY[i] = (homeY[i] as number) - (ny - y);
      const col = colony[i] as number;
      if (tk === Task.EXPLORE) {
        const f = this.#homeField[col] as number;
        if (f >= 0 && a.homeDeposit > 0) {
          const hx = homeX[i] as number;
          const hy = homeY[i] as number;
          if (hx * hx + hy * hy <= a.homeDepositRangeSq)
            fields.queueDeposit(f, nx, ny, a.homeDeposit * dt, tick);
        }
      } else if (tk === Task.RETURN_FOOD) {
        const f = this.#foodField[col] as number;
        if (f >= 0) {
          const age = taskTimer[i] as number;
          let fade = 256 - Math.floor((age * 256) / a.foodDepositFadeTicks);
          if (fade < a.foodDepositMinQ8) fade = a.foodDepositMinQ8;
          const q = quality[(taskTarget[i] as number) - TARGET_TABLE] as number;
          fields.queueDeposit(f, nx, ny, ((a.foodDeposit * q * fade) / 65_280) * dt, tick);
        }
      }
    }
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

  #interact(ctx: TickContext, w: World): void {
    const c = this.#cols;
    const a = this.#a;
    const t = this.#tables;
    const { stepDt, task, taskState, heading, posX, posY, homeX, homeY, colony } = c;
    const rad2 = a.entranceRadiusPu * a.entranceRadiusPu;
    const piles = t.pileCount;
    for (let i = 0, n = w.ants.hwm; i < n; i++) {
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
              this.#fields.queueDeposit(
                ne,
                x,
                y,
                a.emptyPileNoEntry * (stepDt[i] as number),
                ctx.tick,
              );
            }
          }
        }
      } else if (tk !== Task.IDLE) {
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
}
