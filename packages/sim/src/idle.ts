/**
 * Idle behaviour of a living colony (ADR-008 sections e.4 step 3 and a.6): an idle worker is in
 * one of three states, `taskState` of task IDLE.
 *
 * - REST: stands still (the default, and the state of every ant that finished another task);
 * - MILL: a slow random walk inside the chamber (`millSpeedFraction` of the worker speed), so
 *   that contacts mix and trophallaxis (trophallaxis.ts) can carry food through the colony;
 * - FEED: the ant is hungry (crop fill under `idleFeedBelowFillFraction` and reserve under the
 *   refill threshold, with sugar in the store): it walks to the STORE zone, drinks the crop full
 *   and rests. It replaces the teleport drink of physiology, which `storeReachGate` now limits to
 *   the neighbourhood of the store.
 *
 * The state is chosen by `settle`, which the allocation (allocation.ts) calls at the evaluation of
 * an idle ant that took no lane. Walking is done by the ant system like any other task: the
 * handler below steers (decision phase) and drinks on arrival (interactions phase). Nothing here
 * allocates.
 */
import { WorkerVisual, ZoneKind } from '@formicarium/protocol';
import type { NestTable } from './nest.ts';
import type { NestWalker } from './nest-walk.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import { Nutrient } from './runtime/foods.ts';
import type { Runtime } from './runtime/load.ts';
import type { TickContext } from './scheduler.ts';
import type { AntStore } from './store.ts';
import type { NestStores } from './stores.ts';
import { Field, type NestNavigation } from './flowfield.ts';
import { IdleState, TaskId, type TaskHandler, type TaskRegistry } from './tasks.ts';

/** Module copies of imported constants: a hot path reads a variable, not an export getter. */
const F_STORE = Field.STORE;

/** What the allocation needs from the idle behaviour. */
export interface IdleHooks {
  /** Pick REST, MILL or FEED for idle worker `i`, which took no lane at this evaluation. */
  settle(i: number, ctx: TickContext): void;
}

export interface IdleOptions {
  ants: AntStore;
  nests: NestTable;
  stores: NestStores;
  registry: TaskRegistry;
  rt: Runtime;
  walker: NestWalker;
  nav: NestNavigation;
}

export class IdleTask implements IdleHooks {
  readonly #o: IdleOptions;
  readonly #key = systemKey(SystemId.TASKS, 0);
  readonly #pt = new Int32Array(2);
  readonly #millQ16: number;
  readonly #stopQ16: number;
  readonly #millSpeedQ8: number;
  readonly #feedBelowQ8: number;
  readonly #refillQ8: number;
  readonly #resCap: number[] = [];
  readonly #cropCap: number[] = [];

  constructor(o: IdleOptions) {
    this.#o = o;
    const ct = o.rt.tuning.colony;
    this.#millQ16 = ct.millQ16;
    this.#stopQ16 = ct.millStopQ16;
    this.#millSpeedQ8 = ct.millSpeedQ8;
    this.#feedBelowQ8 = ct.idleFeedBelowQ8;
    this.#refillQ8 = ct.reserveRefillThresholdQ8;
    for (const sp of o.rt.species) {
      this.#resCap[sp.index] = sp.worker.reserveCapNg;
      this.#cropCap[sp.index] = sp.worker.cropCapNg;
    }
    o.registry.register(this.#handler());
  }

  #handler(): TaskHandler {
    return {
      task: TaskId.IDLE,
      // an ant that leaves IDLE for a task walks at the worker speed (MILL walked slowly)
      leave: (i) => this.#o.walker.walk(i),
      decide: (i, dt, id, ctx) => this.#decide(i, dt, id, ctx),
      interact: (i) => this.#interact(i),
      visual: () => WorkerVisual.IDLE,
    };
  }

  /** Crop fill and reserve say the ant should drink, and the nest has sugar to drink. */
  #hungry(i: number, nest: number): boolean {
    const c = this.#o.ants.cols;
    const sp = c.species[i] as number;
    const cap = this.#cropCap[sp] as number;
    if ((c.crop[i] as number) * 256 >= this.#feedBelowQ8 * cap) return false;
    if ((c.reserve[i] as number) >= ((this.#resCap[sp] as number) * this.#refillQ8) >> 8)
      return false;
    return this.#o.stores.amount(nest, Nutrient.SUGAR) > 0;
  }

  #enter(i: number, state: number, ctx: TickContext): void {
    const w = this.#o.walker;
    this.#o.registry.setTask(i, TaskId.IDLE, state, ctx);
    if (state === IdleState.FEED) w.walk(i);
    else if (state === IdleState.MILL)
      this.#o.ants.cols.speed[i] = (w.walkSpeed(i) * this.#millSpeedQ8) >> 8;
    else w.walk(i); // REST never moves; the speed stays the worker's for the task that follows
  }

  settle(i: number, ctx: TickContext): void {
    const c = this.#o.ants.cols;
    const nest = this.#o.nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0) return;
    const state = c.taskState[i] as number;
    const hungry =
      this.#o.nests.zoneIndexOfKind(nest, ZoneKind.STORE) >= 0 && this.#hungry(i, nest);
    if (hungry) {
      if (state !== IdleState.FEED) this.#enter(i, IdleState.FEED, ctx);
      return;
    }
    if (state === IdleState.FEED) {
      this.#enter(i, IdleState.REST, ctx); // fed meanwhile (trophallaxis), or the store ran dry
      return;
    }
    randTo(ctx.seed, this.#key, ctx.tick, this.#o.ants.idOf(i), 21);
    const u = (randCell[0] as number) >>> 16;
    if (state === IdleState.REST) {
      if (u < this.#millQ16) this.#enter(i, IdleState.MILL, ctx);
    } else if (u < this.#stopQ16) this.#enter(i, IdleState.REST, ctx);
  }

  #decide(i: number, dt: number, id: number, ctx: TickContext): void {
    const c = this.#o.ants.cols;
    const state = c.taskState[i] as number;
    if (state === IdleState.MILL) {
      this.#o.walker.steer(i, dt, id, ctx, 0, 0);
    } else if (state === IdleState.FEED) {
      const nests = this.#o.nests;
      const nest = nests.nestOfLayer(c.layer[i] as number);
      if (nest >= 0 && nests.zoneCentre(nest, ZoneKind.STORE, this.#pt))
        this.#o.walker.steerTo(
          i,
          dt,
          id,
          ctx,
          this.#o.nav,
          nest,
          F_STORE,
          this.#pt[0] as number,
          this.#pt[1] as number,
        );
    }
  }

  /** FEED: inside the store zone, drink the crop full and rest. */
  #interact(i: number): void {
    const c = this.#o.ants.cols;
    if (c.taskState[i] !== IdleState.FEED) return;
    const { nests, stores, registry, walker } = this.#o;
    const nest = nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0) return;
    if (nests.zoneAt(nest, c.posX[i] as number, c.posY[i] as number) !== ZoneKind.STORE) return;
    const room = (this.#cropCap[c.species[i] as number] as number) - (c.crop[i] as number);
    if (room > 0) c.crop[i] = (c.crop[i] as number) + stores.withdraw(nest, Nutrient.SUGAR, room);
    registry.setTask(i, TaskId.IDLE, IdleState.REST, null);
    walker.walk(i);
  }
}
