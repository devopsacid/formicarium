/**
 * UNDERTAKE task (ADR-008 sections e.1 and f.3): finds a cue-active corpse in the nest, carries
 * it through the portal to the midden on the surface, drops it and walks home.
 *
 * States (`taskState`): SEEK wanders over the chamber looking in the 3 x 3 buckets around it for a
 * cue-active, unclaimed corpse; GO walks to the claimed corpse and stands `undertakerPickupTicks`;
 * CARRY walks to the portal and crosses; TO_MIDDEN walks over the surface to the midden point and
 * drops the corpse (`CorpseState.MIDDEN`); RETURN follows the home vector back to the entrance
 * and re-enters, then SEEKs again (the allocation decides whether it stays).
 *
 * Claims work as the nurse's: the corpse's `taskTarget` is the undertaker's id and is believed
 * only while that undertaker lives, is on this task and points back. A carried corpse takes its
 * carrier's layer and position in the interaction phase, after the movement phase.
 */
import { WorkerVisual } from '@formicarium/protocol';
import { CorpseState } from './death.ts';
import type { NestTable } from './nest.ts';
import type { NestWalker } from './nest-walk.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import type { TickContext } from './scheduler.ts';
import type { LayeredSpatialHash } from './spatial-hash.ts';
import { Flag, Kind, idIndex, type AntStore } from './store.ts';
import { Carried, TaskId, type TaskHandler, type TaskRegistry } from './tasks.ts';
import type { RuntimeAnt } from './tuning.ts';

export const UndertakeState = { SEEK: 0, GO: 1, CARRY: 2, TO_MIDDEN: 3, RETURN: 4 } as const;

/** TODO(data): a searching undertaker picks a new waypoint in the chamber every 10 s. */
const WAYPOINT_TICKS = 100;
/** TODO(data): an undertaker picks up from this far, in contact radii. */
const PICKUP_RADIUS_FACTOR = 2;

export interface UndertakerOptions {
  ants: AntStore;
  nests: NestTable;
  registry: TaskRegistry;
  rt: Runtime;
  ant: RuntimeAnt;
  hash: LayeredSpatialHash;
  walker: NestWalker;
}

export class UndertakerTask {
  readonly #o: UndertakerOptions;
  readonly #key = systemKey(SystemId.TASKS, 0);
  readonly #pt = new Int32Array(2);
  readonly #pickupTicks: number;
  readonly #pickupRadiusSq: number;
  readonly #entranceRadiusPu: number;
  readonly #scanMax: number;

  constructor(o: UndertakerOptions) {
    this.#o = o;
    const ct = o.rt.tuning.colony;
    this.#pickupTicks = ct.undertakerPickupTicks;
    const r = ct.contactRadiusPu * PICKUP_RADIUS_FACTOR;
    this.#pickupRadiusSq = r * r;
    this.#entranceRadiusPu = o.ant.entranceRadiusPu;
    this.#scanMax = ct.queryScanMax;
    o.registry.register(this.#handler());
  }

  #handler(): TaskHandler {
    const c = this.#o.ants.cols;
    return {
      task: TaskId.UNDERTAKE,
      leave: (i) => this.#leave(i),
      decide: (i, dt, id, ctx) => this.#decide(i, dt, id, ctx),
      interact: (i) => this.#interact(i),
      visual: (i) =>
        c.carriedType[i] === Carried.CORPSE
          ? WorkerVisual.UNDERTAKER_WITH_CORPSE
          : WorkerVisual.UNDERTAKER,
    };
  }

  #claimedByOther(j: number, me: number): boolean {
    const { ants } = this.#o;
    const c = ants.cols;
    const t = c.taskTarget[j] as number;
    if (t === 0 || t === me) return false;
    if (!ants.isAlive(t)) return false;
    const k = idIndex(t);
    return (
      ((c.flags[k] as number) & Flag.DYING) === 0 &&
      c.task[k] === TaskId.UNDERTAKE &&
      c.taskTarget[k] === ants.idOf(j)
    );
  }

  /** The corpse still waits in the nest, claimed by `me`. */
  #valid(j: number, tid: number, me: number): boolean {
    const { ants } = this.#o;
    const c = ants.cols;
    return (
      ants.isAlive(tid) &&
      ((c.flags[j] as number) & (Flag.DYING | Flag.CARRIED)) === 0 &&
      c.kind[j] === Kind.CORPSE &&
      c.taskState[j] === CorpseState.CUE &&
      c.taskTarget[j] === me
    );
  }

  #leave(i: number): void {
    const { ants, walker } = this.#o;
    const c = ants.cols;
    const me = ants.idOf(i);
    const tid = c.taskTarget[i] as number;
    if (tid !== 0 && ants.isAlive(tid)) {
      const j = idIndex(tid);
      if (c.kind[j] === Kind.CORPSE && c.taskTarget[j] === me) {
        c.taskTarget[j] = 0;
        c.flags[j] = (c.flags[j] as number) & ~Flag.CARRIED;
      }
    }
    c.carriedType[i] = Carried.NONE;
    c.carriedAmount[i] = 0;
    walker.walk(i);
  }

  #steerTo(i: number, dt: number, id: number, ctx: TickContext, x: number, y: number): void {
    const c = this.#o.ants.cols;
    this.#o.walker.steer(i, dt, id, ctx, x - (c.posX[i] as number), y - (c.posY[i] as number));
  }

  #decide(i: number, dt: number, id: number, ctx: TickContext): void {
    const { ants, nests, walker } = this.#o;
    const c = ants.cols;
    const st = c.taskState[i] as number;
    const pt = this.#pt;
    if (st === UndertakeState.TO_MIDDEN || st === UndertakeState.RETURN) {
      if (c.layer[i] !== 0) return;
      if (st === UndertakeState.TO_MIDDEN) {
        const nest = nests.nestOfColony(c.colony[i] as number);
        if (nest >= 0)
          this.#steerTo(
            i,
            dt,
            id,
            ctx,
            nests.middenX[nest] as number,
            nests.middenY[nest] as number,
          );
      } else walker.steer(i, dt, id, ctx, c.homeX[i] as number, c.homeY[i] as number);
      return;
    }
    const nest = nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0) return;
    if (st === UndertakeState.CARRY) {
      this.#steerTo(i, dt, id, ctx, nests.portalX[nest] as number, nests.portalY[nest] as number);
      return;
    }
    if (st === UndertakeState.SEEK) {
      if (this.#findCorpse(i, id)) {
        c.taskState[i] = UndertakeState.GO;
        c.taskTimer[i] = 0;
        return;
      }
      randTo(ctx.seed, this.#key, Math.floor(ctx.tick / WAYPOINT_TICKS), id, 21);
      nests.pointInChamberHalves(
        nest,
        (randCell[0] as number) & 0xffff,
        (randCell[0] as number) >>> 16,
        pt,
      );
      this.#steerTo(i, dt, id, ctx, pt[0] as number, pt[1] as number);
      return;
    }
    // GO
    const tid = c.taskTarget[i] as number;
    const j = idIndex(tid);
    if (!this.#valid(j, tid, id)) {
      this.#drop(i, tid, id);
      return;
    }
    if (walker.standing(i)) {
      const timer = (c.taskTimer[i] as number) + dt;
      c.taskTimer[i] = timer > 65_535 ? 65_535 : timer;
      return;
    }
    const dx = (c.posX[j] as number) - (c.posX[i] as number);
    const dy = (c.posY[j] as number) - (c.posY[i] as number);
    if (dx * dx + dy * dy <= this.#pickupRadiusSq) {
      walker.stand(i);
      c.taskTimer[i] = 0;
    } else walker.steer(i, dt, id, ctx, dx, dy);
  }

  #drop(i: number, tid: number, me: number): void {
    const { ants, walker } = this.#o;
    const c = ants.cols;
    if (tid !== 0 && ants.isAlive(tid)) {
      const j = idIndex(tid);
      if (c.kind[j] === Kind.CORPSE && c.taskTarget[j] === me) c.taskTarget[j] = 0;
    }
    c.taskTarget[i] = 0;
    c.taskState[i] = UndertakeState.SEEK;
    c.taskTimer[i] = 0;
    walker.walk(i);
  }

  #findCorpse(i: number, me: number): boolean {
    const { ants, hash } = this.#o;
    const c = ants.cols;
    const runs = hash.query3x3(c.layer[i] as number, c.posX[i] as number, c.posY[i] as number);
    let seen = 0;
    for (let r = 0; r < runs; r++) {
      for (let k = hash.rangeStart[r] as number, e = hash.rangeEnd[r] as number; k < e; k++) {
        const j = hash.entries[k] as number;
        if (c.kind[j] !== Kind.CORPSE) continue;
        if (++seen > this.#scanMax) return false;
        if (
          c.taskState[j] !== CorpseState.CUE ||
          ((c.flags[j] as number) & Flag.CARRIED) !== 0 ||
          this.#claimedByOther(j, me)
        )
          continue;
        c.taskTarget[j] = me;
        c.taskTarget[i] = ants.idOf(j);
        return true;
      }
    }
    return false;
  }

  #interact(i: number): void {
    const { ants, nests, walker } = this.#o;
    const c = ants.cols;
    const st = c.taskState[i] as number;
    const me = ants.idOf(i);
    if (st === UndertakeState.GO) {
      if (!walker.standing(i) || (c.taskTimer[i] as number) < this.#pickupTicks) return;
      const tid = c.taskTarget[i] as number;
      const j = idIndex(tid);
      if (!this.#valid(j, tid, me)) {
        this.#drop(i, tid, me);
        return;
      }
      c.flags[j] = (c.flags[j] as number) | Flag.CARRIED;
      c.carriedType[i] = Carried.CORPSE;
      c.carriedAmount[i] = 0;
      c.taskState[i] = UndertakeState.CARRY;
      c.taskTimer[i] = 0;
      walker.walk(i);
      this.#follow(i, j);
    } else if (st === UndertakeState.CARRY) {
      const nest = nests.nestOfLayer(c.layer[i] as number);
      if (
        nest >= 0 &&
        nests.nearPortal(nest, c.posX[i] as number, c.posY[i] as number, this.#entranceRadiusPu)
      ) {
        nests.crossToSurface(nest, c, i);
        c.taskState[i] = UndertakeState.TO_MIDDEN;
      }
      this.#follow(i, idIndex(c.taskTarget[i] as number));
    } else if (st === UndertakeState.TO_MIDDEN) {
      const nest = nests.nestOfColony(c.colony[i] as number);
      const j = idIndex(c.taskTarget[i] as number);
      if (nest >= 0) {
        const dx = (c.posX[i] as number) - (nests.middenX[nest] as number);
        const dy = (c.posY[i] as number) - (nests.middenY[nest] as number);
        const r = this.#entranceRadiusPu;
        if (dx * dx + dy * dy <= r * r) {
          // drop: the corpse stays where the carrier stands
          this.#follow(i, j);
          c.flags[j] = (c.flags[j] as number) & ~Flag.CARRIED;
          c.taskState[j] = CorpseState.MIDDEN;
          c.taskTarget[j] = 0;
          c.carriedType[i] = Carried.NONE;
          c.taskTarget[i] = 0;
          c.taskState[i] = UndertakeState.RETURN;
          c.taskTimer[i] = 0;
          return;
        }
      }
      this.#follow(i, j);
    } else if (st === UndertakeState.RETURN) {
      const hx = c.homeX[i] as number;
      const hy = c.homeY[i] as number;
      const r = this.#entranceRadiusPu;
      if (c.layer[i] === 0 && hx * hx + hy * hy <= r * r) {
        const nest = nests.nestOfColony(c.colony[i] as number);
        if (nest >= 0) {
          nests.crossToNest(nest, c, i, r);
          c.taskState[i] = UndertakeState.SEEK;
          c.taskTimer[i] = 0;
        }
      }
    }
  }

  /** A carried corpse takes its carrier's layer and position. */
  #follow(i: number, j: number): void {
    const c = this.#o.ants.cols;
    if (c.kind[j] !== Kind.CORPSE || ((c.flags[j] as number) & Flag.CARRIED) === 0) return;
    c.layer[j] = c.layer[i] as number;
    c.posX[j] = c.posX[i] as number;
    c.posY[j] = c.posY[i] as number;
  }
}
