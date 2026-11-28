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
import { rand, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import { Activity } from './runtime/species.ts';
import { Nutrient } from './runtime/foods.ts';
import { due } from './scheduler.ts';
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

/** Turn an adult slot into a corpse in place (ADR-008 f.2). Single hand-off point for S2-C. */
export function becomeCorpse(cols: AntColumns, i: number, cause: number, tick: number): void {
  cols.kind[i] = Kind.CORPSE;
  cols.deathCause[i] = cause;
  cols.deathTick[i] = tick;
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
    const offerQ8 = ct.trophallaxisOfferAboveQ8;
    const hazardOn = ct.outsideHazardEnabled;
    const tick = ctx.tick;
    const seed = ctx.seed;
    const nests = this.#nests;
    const stores = this.#stores;
    const species0 = this.#rt.species;
    const access = this.storeAccess;

    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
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
      if (
        hazardOn &&
        onSurface &&
        !queen &&
        rand(seed, this.#key, tick, id, 1) < sp.worker.outsideHazardQ32 * period
      ) {
        this.#die(cols, i, DeathCause.OUTSIDE, tick);
        continue;
      }

      // metabolism
      const cropCap = queen ? ct.queenCropCapNg : sp.worker.cropCapNg;
      const resCap = queen ? ct.queenReserveCapNg : sp.worker.reserveCapNg;
      // an idle ant that mills or walks to the store moves (taskState of IDLE: 0 REST, 1 MILL, 2 FEED)
      const moving =
        !queen &&
        (speed[i] as number) > 0 &&
        ((cols.task[i] as number) !== 0 || (cols.taskState[i] as number) !== 0);
      let act: number = Activity.REST;
      if (!queen) {
        if (
          (carriedType[i] as number) !== 0 ||
          (moving && (crop[i] as number) * 256 > offerQ8 * cropCap)
        )
          act = Activity.CARRY;
        else if (moving) act = Activity.WALK;
      }
      const costQ12 = queen ? sp.queenRestCostQ12 : (sp.workerCostQ12[act] as number);
      const cost =
        (costQ12 >> 12) + (rand(seed, this.#key, tick, id, 0) >>> 20 < (costQ12 & 4095) ? 1 : 0);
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
