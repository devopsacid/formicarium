/**
 * Physiology system, phase 8 (ADR-008 sections a.2 and f): per-ant metabolism by activity with
 * stochastic rounding, crop -> private reserve, drinking from the nest store, starvation
 * slowdown and death, the outside hazard and ageing, for workers and queens.
 *
 * Each ant is visited once per `physiologyPeriodTicks` (staggered by `due`, so a far ant that
 * steps with dt = 5 is still visited once per period) and pays the cost of a whole period, so
 * the total consumption does not depend on the step size.
 *
 * Death here is the minimal hand-off for S2-C's `die()` (ADR-008 f.2, adult branch): the slot
 * becomes `Kind.CORPSE` with `deathCause` and `deathTick`, speed, task and holdings cleared.
 * Corpse cue, undertakers and decay are S2-C.
 */
import { DeathCause } from '@formicarium/protocol';
import { randInto, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import type { RuntimeActivity } from './runtime/species.ts';
import { Carried, ForageState, IdleState, TaskId } from './tasks.ts';
import { Nutrient } from './runtime/foods.ts';
import { due, dueStart } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { World } from './sim.ts';
import { Flag, Kind, type AntColumns } from './store.ts';
import type { NestTable } from './nest.ts';
import { NestStores } from './stores.ts';

/**
 * `flags` column bit of a starving ant (empty crop, reserve below `slowBelowReserve`). The
 * snapshot adapter maps it to `EntityFlag.STARVING`. Bits 4-7 of `flags` were reserved; this
 * takes bit 4 (16) until `Flag` in store.ts names it.
 */
export const STARVING_FLAG: number = Flag.STARVING;

/**
 * Activity factor of a worker, Q8 (256 = rest), D2.1. An ant that is not moving pays rest
 * whatever it holds. A moving one pays `1 + (loco - 1) x speed / speedUnits` where `loco` is the
 * walk factor plus the cost of the crop liquid (scaled by the fill; a sugar load counts as a full
 * crop) and of the external load, capped at `carryRatio`.
 */
export function workerFactorQ8(
  a: RuntimeActivity,
  moving: boolean,
  carried: number,
  crop: number,
  cropCap: number,
  speed: number,
  speedUnits: number,
): number {
  if (!moving) return 256;
  const fillQ8 = carried === Carried.SUGAR_LOAD ? 256 : Math.floor((crop * 256) / cropCap);
  const loco =
    a.walkQ8 +
    ((a.cropExtraQ8 * (fillQ8 > 256 ? 256 : fillQ8)) >> 8) +
    (a.loadExtraQ8[carried] as number);
  let f = 256 + Math.floor(((loco - 256) * speed) / speedUnits);
  if (f > a.capQ8) f = a.capQ8;
  return f;
}

/** Turn an adult slot into a corpse in place (ADR-008 f.2). Single hand-off point for S2-C. */
export function becomeCorpse(cols: AntColumns, i: number, cause: number, tick: number): void {
  cols.kind[i] = Kind.CORPSE;
  cols.deathCause[i] = cause;
  cols.deathTick[i] = tick;
  cols.infection[i] = 0; // a corpse's spores are its age, not a state (disease.ts)
  cols.speed[i] = 0;
  cols.task[i] = 0;
  cols.taskState[i] = 0;
  cols.taskTarget[i] = 0;
  cols.carriedType[i] = 0;
  cols.carriedAmount[i] = 0;
  cols.crop[i] = 0;
  cols.reserve[i] = 0;
  cols.flags[i] = (cols.flags[i] as number) & ~(STARVING_FLAG | Flag.CARRIED);
}

export class PhysiologySystem implements System<World> {
  readonly id = SystemId.PHYSIO;
  /**
   * The death path of S2-C (`DeathSystem.die`): when set, starvation, ageing and the outside
   * hazard call it instead of `becomeCorpse`, so that the deaths are counted and loads released.
   */
  onDeath: ((i: number, cause: number) => void) | null = null;
  /**
   * The disease visit of M2-H (`DiseaseSystem.visit`), called once per period for each living
   * worker and queen after ageing and the outside hazard; true means the ant died of it and the
   * rest of its visit is skipped. Null (default) in every scenario without disease.
   */
  visitHook: ((i: number, tick: number) => boolean) | null = null;
  /**
   * Surface drowning (ADR-012 2.4 item 3): called once per period for each living surface worker
   * after the outside hazard; true means the ant drowned (cause DROWNING). Null (default) in every
   * scenario without a biome.
   */
  surfaceHook: ((i: number, tick: number) => boolean) | null = null;
  /**
   * Scale of the outside hazard in Q16 (65,536 = unchanged). A run with the predators flag sets
   * `outsideHazardScaleFraction` (ADR-015 addendum E); every other run keeps 65,536 and the
   * original comparison.
   */
  hazardScaleQ16 = 65_536;
  /**
   * Gate of `surfaceHook` (ADR-012 ruling idea 4): per environment cell 1 where drowning may
   * happen. The hook runs only for a worker whose cell is set; null means no gate.
   */
  surfaceGate: Uint8Array | null = null;
  /** Width of the gate's environment grid, cells. */
  surfaceGateWidth = 0;
  /**
   * Colony to Q8 (256 = 1): the share of her rest metabolism its queen pays. The sealed founding
   * queen of M2-F pays `foundingQueenMetabolismRatio` (numbers file 3.4); null everywhere else.
   */
  queenRestScaleQ8: ((colony: number) => number) | null = null;
  /**
   * Nanitics (M2-F): workers whose `size` column equals `size` pay `scaleQ8` of the metabolism of
   * a worker (the mass ratio to the power 3/4, numbers file 3.3). Null everywhere else.
   */
  naniticRest: { size: number; scaleQ8: number } | null = null;
  /**
   * Where an ant with an empty crop may drink straight from the nest store: `(nest, x, y)` in
   * the chamber. The drink is the fallback for ants that trophallaxis (trophallaxis.ts) did not
   * feed. Null (default) allows it anywhere in the nest; `storeReachGate` limits it to the
   * neighbourhood of the store zone so that food has to spread through the colony. It gates
   * workers only: the queen is fed by the workers around her, which this model stands in for by
   * letting her drink from the store wherever she is.
   */
  storeAccess: ((nest: number, x: number, y: number) => boolean) | null = null;
  readonly #rt: Runtime;
  readonly #nests: NestTable;
  readonly #stores: NestStores;
  readonly #key = systemKey(SystemId.PHYSIO, 0);
  /** Draw cell (see `randInto`). */
  readonly #r = new Uint32Array(1);

  constructor(rt: Runtime, nests: NestTable, stores: NestStores) {
    this.#rt = rt;
    this.#nests = nests;
    this.#stores = stores;
  }

  #die(cols: AntColumns, i: number, cause: number, tick: number): void {
    if (this.onDeath !== null) this.onDeath(i, cause);
    else becomeCorpse(cols, i, cause, tick);
  }

  run = (ctx: TickContext, w: World): void => {
    const ants = w.ants;
    const cols = ants.cols;
    const { flags, kind, stepDt, crop, reserve, speed, layer, species, carriedType } = cols;
    const ct = this.#rt.tuning.colony;
    const period = ct.physiologyPeriodTicks;
    const refillQ8 = ct.reserveRefillThresholdQ8;
    const slowQ8 = ct.slowBelowReserveQ8;
    const hazardOn = ct.outsideHazardEnabled;
    const tick = ctx.tick;
    const seed = ctx.seed;
    const nests = this.#nests;
    const stores = this.#stores;
    const species0 = this.#rt.species;
    const access = this.storeAccess;
    const visitHook = this.visitHook;
    const surfaceHook = this.surfaceHook;
    const gate = this.surfaceGate;
    const gateW = this.surfaceGateWidth;
    const posX = cols.posX;
    const posY = cols.posY;

    const reduced = ctx.reducedDetail;
    const step = reduced ? 1 : period;
    for (let i = reduced ? 0 : dueStart(tick, period), hwm = ants.hwm; i < hwm; i += step) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const k = kind[i] as number;
      if (k !== Kind.WORKER && k !== Kind.QUEEN) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, period)) continue;
      const sp = species0[species[i] as number];
      if (sp === undefined) continue;
      const queen = k === Kind.QUEEN;
      const id = ants.idOf(i);

      // ageing
      const life = cols.lifespanTicks[i] as number;
      if (life > 0 && (tick - (cols.birthTick[i] as number)) >>> 0 >= life) {
        this.#die(cols, i, DeathCause.AGE, tick);
        continue;
      }
      const onSurface = (layer[i] as number) === 0;
      // outside hazard (colony.outsideHazardEnabled), workers on the surface
      if (hazardOn && onSurface && !queen) {
        randInto(this.#r, 0, seed, this.#key, tick, id, 1);
        const hazard = sp.worker.outsideHazardQ32 * period;
        if (
          (this.#r[0] as number) <
          (this.hazardScaleQ16 === 65_536 ? hazard : (hazard * this.hazardScaleQ16) / 65_536)
        ) {
          this.#die(cols, i, DeathCause.OUTSIDE, tick);
          continue;
        }
      }
      if (
        surfaceHook !== null &&
        onSurface &&
        !queen &&
        (gate === null ||
          gate[((posY[i] as number) >> 12) * gateW + ((posX[i] as number) >> 12)] !== 0) &&
        surfaceHook(i, tick)
      ) {
        this.#die(cols, i, DeathCause.DROWNING, tick);
        continue;
      }
      if (visitHook !== null && visitHook(i, tick)) continue;

      // metabolism
      const cropCap = queen ? ct.queenCropCapNg : sp.worker.cropCapNg;
      const resCap = queen ? ct.queenReserveCapNg : sp.worker.reserveCapNg;
      // D2.1: a worker pays more than rest only while it moves. Stand states: a resting idle ant and
      // a forager drinking at the source (its speed column stays up), a nurse in its bout (speed 0)
      let costQ12: number;
      if (queen) {
        const scale = this.queenRestScaleQ8;
        costQ12 =
          scale === null
            ? sp.queenRestCostQ12
            : Math.floor((sp.queenRestCostQ12 * scale(cols.colony[i] as number)) / 256);
      } else {
        const tk = cols.task[i] as number;
        const ts = cols.taskState[i] as number;
        const stand =
          (tk === TaskId.IDLE && ts === IdleState.REST) ||
          (tk === TaskId.FORAGE && ts === ForageState.FEED_AT_SOURCE);
        const factor = workerFactorQ8(
          sp.activity,
          !stand && (speed[i] as number) > 0,
          carriedType[i] as number,
          crop[i] as number,
          cropCap,
          speed[i] as number,
          sp.worker.speedUnits,
        );
        costQ12 = (sp.worker.restNgPerTickQ8 * factor * period) >> 4;
        const nan = this.naniticRest;
        if (nan !== null && (cols.size[i] as number) === nan.size)
          costQ12 = Math.floor((costQ12 * nan.scaleQ8) / 256);
      }
      randInto(this.#r, 0, seed, this.#key, tick, id, 0);
      const cost = (costQ12 >> 12) + ((this.#r[0] as number) >>> 20 < (costQ12 & 4095) ? 1 : 0);
      let r = (reserve[i] as number) - cost;
      let c = crop[i] as number;
      const refillBelow = (resCap * refillQ8) >> 8;

      // self-feeding: an empty crop and a low reserve in the nest drinks from the store
      if (c === 0 && r < refillBelow && !onSurface) {
        const n = nests.nestOfLayer(layer[i] as number);
        if (
          n >= 0 &&
          (queen || access === null || access(n, cols.posX[i] as number, cols.posY[i] as number))
        )
          c = stores.withdraw(n, Nutrient.SUGAR, cropCap);
      }
      // crop -> reserve
      if (r < refillBelow && c > 0) {
        const room = resCap - (r > 0 ? r : 0);
        const move = c < room ? c : room;
        // a negative `r` first pays its debt out of the move
        r += move;
        c -= move;
      }
      crop[i] = c;
      if (r <= 0 && c === 0) {
        reserve[i] = 0;
        this.#die(cols, i, DeathCause.STARVATION, tick);
        continue;
      }
      reserve[i] = r;

      // starvation slowdown
      const starving = c === 0 && r < (resCap * slowQ8) >> 8;
      const was = ((flags[i] as number) & STARVING_FLAG) !== 0;
      if (starving) {
        if (!was) flags[i] = (flags[i] as number) | STARVING_FLAG;
        if (!queen) {
          const slow = (sp.worker.speedUnits * ct.starveSpeedQ8) >> 8;
          if ((speed[i] as number) > slow) speed[i] = slow;
        }
      } else if (was) {
        flags[i] = (flags[i] as number) & ~STARVING_FLAG;
        if (!queen && (speed[i] as number) === (sp.worker.speedUnits * ct.starveSpeedQ8) >> 8)
          speed[i] = sp.worker.speedUnits;
      }
    }
  };
}
