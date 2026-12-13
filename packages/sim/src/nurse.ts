/**
 * NURSE task (ADR-008 sections e.1 and c): carries prey portions from the nest store to hungry
 * larvae and to the queen. S1-C's brood and queen systems give up their direct draw from the
 * store while nurses are allocated (`directFeeding` off) and credit what a nurse brings through
 * the hooks below.
 *
 * States (`taskState`): FETCH takes a portion at the STORE zone (carried as `Carried.PREY_PORTION`),
 * SEEK wanders over the BROOD zone looking for a hungry, unclaimed larva (or the hungry queen),
 * GO walks to the claimed target, stands for `larvaFeedBoutTicks` and credits the portion, and
 * RETURN_PORTION brings a portion nobody wanted back to the store.
 *
 * A claim on a larva is the larva's `taskTarget` = the nurse's id (and the nurse's `taskTarget` = the target's
 * id). The queen takes no claim: any number of nurses feed her at once. A claim is only believed while its holder is alive, a nurse, and points back: a nurse that
 * dies or quits leaves nothing to clean up.
 */
import { WorkerVisual, ZoneKind } from '@formicarium/protocol';
import { MAX_NESTS, type NestTable } from './nest.ts';
import { MAX_ROOMS_PER_NEST } from './rooms.ts';
import { SOIL_HEADROOM } from './soil.ts';
import type { NestWalker } from './nest-walk.ts';
import type { ColonyLedger } from './queen.ts';
import { EGG_Q24, queenBufferCapNg } from './queen.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import { Nutrient } from './runtime/foods.ts';
import type { Runtime } from './runtime/load.ts';
import { due, type TickContext } from './scheduler.ts';
import { Flag, Kind, idIndex, type AntStore } from './store.ts';
import type { NestStores } from './stores.ts';
import { Field, type NestNavigation } from './flowfield.ts';
import type { LayeredSpatialHash } from './spatial-hash.ts';
import { Carried, IdleState, TaskId, type TaskHandler, type TaskRegistry } from './tasks.ts';

/** Module copies of imported constants: a hot path reads a variable, not an export getter. */
const F_STORE = Field.STORE;
const F_BROOD = Field.BROOD;
const F_QUEEN = Field.QUEEN;
const F_PUPA = Field.PUPA;

/** What nurses need from the brood system (S1-C `BroodSystem` implements both methods). */
export interface BroodHooks {
  /** True when larva `i` is short of protein by more than half a portion. */
  hungry(i: number): boolean;
  /**
   * Credit protein (and sugar) that a nurse brought to larva `i`; returns the protein accepted
   * (capped at the larva's remaining need).
   */
  feedLarva(i: number, proteinNg: number, sugarNg?: number): number;
}

/** What nurses need from the queen. */
export interface QueenHooks {
  /** True when the queen's protein buffer wants a portion. */
  hungry(i: number): boolean;
  /** Credit protein to the queen's buffer; returns what she accepted. */
  feed(i: number, proteinNg: number): number;
  /**
   * Protein (ng) nurses may have on their way to her in a nest of several rooms: what she lays over
   * the feeding horizon at her target rate, at least one portion, never more than her shortfall
   * (numbers file 18.2).
   */
  inboundLimit(i: number): number;
}

export interface NurseHooks {
  brood: BroodHooks | null;
  queen: QueenHooks | null;
}

/**
 * `taskState` of a nurse. PICK_BROOD walks to a claimed egg, larva or pupa that lies outside its
 * preferred room, CARRY_BROOD brings it there (ADR-006 section 10.3, M2-C).
 */
export const NurseState = {
  FETCH: 0,
  SEEK: 1,
  GO: 2,
  RETURN_PORTION: 3,
  PICK_BROOD: 4,
  CARRY_BROOD: 5,
} as const;

/**
 * The queen's side of nursing on the columns S1-C's queen system keeps: her protein buffer is
 * `broodFed`, sized to two satiety windows of laying (queen.ts). She is hungry while the buffer is
 * under half of it (her satiety fill is 1 above that), and not while the colony is in famine
 * (the larvae come first).
 */
export function queenHooks(
  ants: AntStore,
  rt: Runtime,
  ledger: ColonyLedger,
  /** True when the nest on this layer has more than one room (numbers file 18.2 applies). */
  multiRoom: (layer: number) => boolean = () => false,
): QueenHooks {
  const sp = rt.species[rt.scenario.speciesIndex];
  if (sp === undefined) throw new Error('queenHooks needs a living scenario with a species');
  const window = rt.tuning.colony.queenLayingSatietyWindowTicks;
  const hungryQ8 = rt.tuning.nest.climate.queenHungryQ8;
  const horizon = rt.tuning.nest.climate.queenFeedHorizonTicks;
  const portionNg = rt.tuning.colony.larvaFeedPortionNg;
  const capOf = (i: number): number => {
    const target = ledger.targetRateQ24[ants.cols.colony[i] as number] as number;
    return queenBufferCapNg(target, window, sp.queen.proteinPerEggNg);
  };
  return {
    hungry(i) {
      const c = ants.cols;
      if (c.kind[i] !== Kind.QUEEN || ledger.famine[c.colony[i] as number] !== 0) return false;
      // she is not fed while she walks to the BROOD room (ADR-006 M2-BAL3, rule S2)
      if ((c.taskTarget[i] as number) !== 0) return false;
      if (multiRoom(c.layer[i] as number))
        return (c.broodFed[i] as number) * 256 < capOf(i) * hungryQ8;
      return (c.broodFed[i] as number) * 2 < capOf(i);
    },
    inboundLimit(i) {
      const short = capOf(i) - (ants.cols.broodFed[i] as number);
      const target = ledger.targetRateQ24[ants.cols.colony[i] as number] as number;
      const lay = Math.ceil((target * horizon) / EGG_Q24) * sp.queen.proteinPerEggNg;
      const want = lay > portionNg ? lay : portionNg;
      return want < short ? want : short;
    },
    feed(i, ng) {
      const c = ants.cols;
      const room = capOf(i) - (c.broodFed[i] as number);
      const take = room < ng ? room : ng;
      if (take <= 0) return 0;
      c.broodFed[i] = (c.broodFed[i] as number) + take;
      return take;
    },
  };
}

export interface NurseOptions {
  ants: AntStore;
  nests: NestTable;
  stores: NestStores;
  registry: TaskRegistry;
  rt: Runtime;
  hash: LayeredSpatialHash;
  walker: NestWalker;
  hooks: NurseHooks;
  /** Slot of the queen of a colony (`AllocationSystem.queenSlot`), -1 when unknown. */
  queenSlot: (colony: number) => number;
  /** The colony ledger: its famine flag narrows the larvae a nurse accepts (D3.3). */
  ledger: ColonyLedger;
  /** Rooms and flow fields: the steering between rooms (ADR-006 section 6.2). */
  nav: NestNavigation;
}

export class NurseTask {
  readonly #o: NurseOptions;
  readonly #key = systemKey(SystemId.TASKS, 0);
  readonly #pt = new Int32Array(2);
  readonly #portionNg: number;
  readonly #sugarPortionNg: number;
  readonly #boutTicks: number;
  readonly #sugarAboveQ8: number;
  readonly #feedRadiusSq: number;
  readonly #seekTimeoutTicks: number;
  readonly #waypointTicks: number;
  readonly #findPeriodTicks: number;
  readonly #portionsPerTrip: number;
  readonly #scanMax: number;
  readonly #famineFeedMinQ16: number;
  readonly #moveQ16: number;
  /** Slots a brood search reads: `queryScanMax` x 2. */
  readonly #probeMax: number;
  /** Entries a nurse looks at per search: `queryScanMax` x 8 (workers included). */
  readonly #lookMax: number;
  /** Per nest: the tick `#seekRoomOf` was computed at (-1: never) and its answer. */
  readonly #seekTick = new Int32Array(MAX_NESTS).fill(-1);
  readonly #seekRoomOf = new Int32Array(MAX_NESTS);
  /** Per colony: the tick `#inbound` was counted at (-1: never) and the portions on their way (ng). */
  readonly #inboundTick: Int32Array;
  readonly #inbound: Int32Array;
  readonly #roomHungry = new Int32Array(MAX_ROOMS_PER_NEST + 1);
  /**
   * `#seekRoom`'s memo of `BroodHooks.hungry` per slot: 0 unknown, 1 hungry, 2 not, valid while the
   * slot's `broodFed` and `broodProgress` equal `#hungryFed` and `#hungryProg` (the answer is a pure
   * function of those two for a larva with `size` 0; founding brood is always asked). Derived only,
   * never hashed or saved: a fresh task starts empty.
   */
  readonly #hungryMemo: Uint8Array;
  readonly #hungryFed: Float64Array;
  readonly #hungryProg: Float64Array;

  constructor(o: NurseOptions) {
    this.#o = o;
    const slots = o.ants.cols.kind.length;
    this.#hungryMemo = new Uint8Array(slots);
    this.#hungryFed = new Float64Array(slots);
    this.#hungryProg = new Float64Array(slots);
    this.#inboundTick = new Int32Array(o.ledger.colonyCount).fill(-1);
    this.#inbound = new Int32Array(o.ledger.colonyCount);
    const ct = o.rt.tuning.colony;
    this.#portionNg = ct.larvaFeedPortionNg;
    this.#sugarPortionNg = ct.larvaSugarPortionNg;
    this.#boutTicks = ct.larvaFeedBoutTicks;
    this.#sugarAboveQ8 = ct.nurseLarvaSugarAboveQ8;
    this.#seekTimeoutTicks = ct.nurseSeekTimeoutTicks;
    this.#waypointTicks = ct.nurseWaypointTicks;
    this.#findPeriodTicks = ct.nurseFindPeriodTicks;
    this.#portionsPerTrip = ct.nursePortionsPerTrip;
    const r = ct.contactRadiusPu * ct.nurseFeedRadiusContacts;
    this.#feedRadiusSq = r * r;
    this.#scanMax = ct.queryScanMax;
    this.#famineFeedMinQ16 = ct.famineFeedMinProgressQ16;
    this.#probeMax = ct.queryScanMax * 2;
    this.#moveQ16 = o.rt.tuning.nest.climate.broodMoveQ16;
    this.#lookMax = ct.queryScanMax * 8;
    o.registry.register(this.#handler());
  }

  #handler(): TaskHandler {
    const c = this.#o.ants.cols;
    return {
      task: TaskId.NURSE,
      leave: (i) => this.#leave(i),
      decide: (i, dt, id, ctx) => this.#decide(i, dt, id, ctx),
      interact: (i, ctx) => this.#interact(i, ctx),
      visual: (i) =>
        c.carriedType[i] === Carried.PREY_PORTION
          ? WorkerVisual.NURSE_WITH_PORTION
          : WorkerVisual.NURSE,
    };
  }

  /** Is `j` claimed by a living nurse other than `me` (an id)? */
  #claimedByOther(j: number, me: number): boolean {
    const { ants } = this.#o;
    const c = ants.cols;
    const t = c.taskTarget[j] as number;
    if (t === 0 || t === me) return false;
    if (!ants.isAlive(t)) return false;
    const k = idIndex(t);
    return (
      ((c.flags[k] as number) & Flag.DYING) === 0 &&
      c.task[k] === TaskId.NURSE &&
      c.taskTarget[k] === ants.idOf(j)
    );
  }

  /** A target is still good: alive, a hungry larva or the queen, claimed by `me`. */
  #valid(j: number, tid: number, me: number): boolean {
    const { ants, hooks } = this.#o;
    const c = ants.cols;
    if (!ants.isAlive(tid) || ((c.flags[j] as number) & Flag.DYING) !== 0) return false;
    // the queen takes any number of nurses at once (her buffer cap bounds what they can give)
    if (c.kind[j] === Kind.QUEEN) return hooks.queen !== null && hooks.queen.hungry(j);
    if (c.taskTarget[j] !== me) return false;
    return (
      c.kind[j] === Kind.BROOD &&
      c.broodStage[j] === 1 &&
      hooks.brood !== null &&
      hooks.brood.hungry(j)
    );
  }

  #leave(i: number): void {
    const { ants, stores, nests } = this.#o;
    const c = ants.cols;
    const me = ants.idOf(i);
    const tid = c.taskTarget[i] as number;
    if (tid !== 0 && c.taskState[i] === NurseState.GO && ants.isAlive(tid)) {
      const j = idIndex(tid);
      if (c.kind[j] !== Kind.QUEEN && c.taskTarget[j] === me) c.taskTarget[j] = 0;
    }
    if (
      tid !== 0 &&
      (c.taskState[i] === NurseState.PICK_BROOD || c.carriedType[i] === Carried.BROOD)
    )
      this.#releaseBrood(i, tid);
    if (c.carriedType[i] === Carried.PREY_PORTION) {
      const nest = nests.nestOfLayer(c.layer[i] as number);
      if (nest >= 0) stores.depositNutrient(nest, Nutrient.PREY, c.carriedAmount[i] as number);
      c.carriedType[i] = Carried.NONE;
      c.carriedAmount[i] = 0;
    }
    this.#o.walker.walk(i);
  }

  #decide(i: number, dt: number, id: number, ctx: TickContext): void {
    const { ants, nests, walker } = this.#o;
    const c = ants.cols;
    const nest = nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0) return;
    const st = c.taskState[i] as number;
    const pt = this.#pt;
    if (st === NurseState.PICK_BROOD) {
      this.#pick(i, dt, id, ctx, nest);
      return;
    }
    if (st === NurseState.CARRY_BROOD) {
      this.#carry(i, dt, id, ctx, nest);
      return;
    }
    if (st === NurseState.FETCH || st === NurseState.RETURN_PORTION) {
      if (
        st === NurseState.FETCH &&
        this.#o.nav.rooms.count(nest) > 1 &&
        due(i, ctx.tick, dt, this.#findPeriodTicks) &&
        this.#findBrood(i, id, ctx, nest)
      )
        return;
      if (nests.zoneCentre(nest, ZoneKind.STORE, pt))
        walker.steerTo(
          i,
          dt,
          id,
          ctx,
          this.#o.nav,
          nest,
          F_STORE,
          pt[0] as number,
          pt[1] as number,
        );
      return;
    }
    if (st === NurseState.SEEK) {
      let timer = (c.taskTimer[i] as number) + dt;
      if (timer > 65_535) timer = 65_535;
      c.taskTimer[i] = timer;
      if (timer >= this.#seekTimeoutTicks) {
        c.taskState[i] = NurseState.RETURN_PORTION;
        c.taskTimer[i] = 0;
        return;
      }
      // the search is the dearest step of a nurse: every `nurseFindPeriodTicks`, staggered by slot
      if (due(i, ctx.tick, dt, this.#findPeriodTicks) && this.#findTarget(i, id, ctx)) {
        c.taskState[i] = NurseState.GO;
        c.taskTimer[i] = 0;
        return;
      }
      // wander over the brood zone: a waypoint that changes every `nurseWaypointTicks`
      randTo(ctx.seed, this.#key, Math.floor(ctx.tick / this.#waypointTicks), id, 20);
      const lo = (randCell[0] as number) & 0xffff;
      const hi = (randCell[0] as number) >>> 16;
      // a nest of several rooms: the room that holds the most hungry larvae (numbers file 17.6 S1)
      const rooms = this.#o.nav.rooms;
      if (rooms.count(nest) > 1) {
        const room = this.#seekRoom(nest, ctx.tick);
        if (room > 0) {
          rooms.pointInRoom(nest, room, lo, hi, pt);
          const field =
            room === this.#o.nav.climate.preferredBrood(nest) ? F_BROOD : this.#fieldOf(nest, room);
          walker.steerTo(
            i,
            dt,
            id,
            ctx,
            this.#o.nav,
            nest,
            field,
            pt[0] as number,
            pt[1] as number,
          );
          return;
        }
      }
      if (!nests.pointInZoneHalves(nest, ZoneKind.BROOD, lo, hi, pt))
        nests.pointInChamberHalves(nest, lo, hi, pt);
      walker.steerTo(i, dt, id, ctx, this.#o.nav, nest, F_BROOD, pt[0] as number, pt[1] as number);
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
    if (dx * dx + dy * dy <= this.#feedRadiusSq) {
      walker.stand(i);
      c.taskTimer[i] = 0;
    } else if (c.kind[j] === Kind.QUEEN)
      // the queen may be in another room: follow the QUEEN field to her room
      walker.steerTo(
        i,
        dt,
        id,
        ctx,
        this.#o.nav,
        nest,
        F_QUEEN,
        c.posX[j] as number,
        c.posY[j] as number,
      );
    else walker.steer(i, dt, id, ctx, dx, dy);
  }

  /** The flow field that leads into a room other than the preferred BROOD room (F_BROOD: none does). */
  #fieldOf(nest: number, room: number): number {
    const rooms = this.#o.nav.rooms;
    if (rooms.tagCount(nest, room, ZoneKind.QUEEN) > 0) return F_QUEEN;
    return rooms.tagCount(nest, room, ZoneKind.STORE) > 0 ? F_STORE : F_BROOD;
  }

  /**
   * The room a nurse with a portion searches in a nest of several rooms: the room holding the most
   * hungry larvae (ties: the preferred BROOD room, then the lowest id), the preferred BROOD room
   * when no larva is hungry. Only rooms a flow field leads to qualify (the preferred BROOD room,
   * the QUEEN room and a STORE room: the BROOD field is seeded in the preferred room only); a
   * larva elsewhere is carried to the preferred room by the brood movers. Computed once per tick
   * and nest from the columns, so a loaded save gives the same answer as a straight run.
   */
  #seekRoom(nest: number, tick: number): number {
    if (this.#seekTick[nest] === tick) return this.#seekRoomOf[nest] as number;
    const { ants, nests, hooks, nav } = this.#o;
    const c = ants.cols;
    const rooms = nav.rooms;
    const pref = nav.climate.preferredBrood(nest);
    const per = this.#roomHungry;
    const count = rooms.count(nest);
    per.fill(0, 0, count + 1);
    const layer = nests.layer[nest] as number;
    const brood = hooks.brood;
    if (brood !== null) {
      // locals: the scan runs over every slot, once per tick and nest; the cheap column tests come
      // first (brood is a small share of the slots) and `roomAt` is read from the id plane
      const { layer: lay, kind, broodStage, flags, posX, posY, broodFed, broodProgress, size } = c;
      const memo = this.#hungryMemo;
      const memoFed = this.#hungryFed;
      const memoProg = this.#hungryProg;
      const ids = rooms.ids(nest);
      const soil = nests.soil;
      const w = soil.width(nest);
      const d = soil.depth(nest);
      const stride = soil.stride;
      for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
        if (
          kind[i] !== Kind.BROOD ||
          broodStage[i] !== 1 ||
          lay[i] !== layer ||
          ((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE
        )
          continue;
        const fed = broodFed[i] as number;
        const prog = broodProgress[i] as number;
        let h = memo[i] as number;
        if (h === 0 || size[i] !== 0 || memoFed[i] !== fed || memoProg[i] !== prog) {
          h = brood.hungry(i) ? 1 : 2;
          memo[i] = h;
          memoFed[i] = fed;
          memoProg[i] = prog;
        }
        if (h !== 1) continue;
        const cx = (posX[i] as number) >> 8;
        const cy = (posY[i] as number) >> 8;
        if (cx < 0 || cy < 0 || cx >= w || cy >= d) continue;
        const r = ids[(cy + SOIL_HEADROOM) * stride + cx] as number;
        if (r > 0) per[r] = (per[r] as number) + 1;
      }
    }
    let best = pref;
    let bestN = pref > 0 ? (per[pref] as number) : 0;
    for (let r = 1; r <= count; r++) {
      const n = per[r] as number;
      if (n <= bestN) continue;
      if (r !== pref && this.#fieldOf(nest, r) === F_BROOD) continue;
      best = r;
      bestN = n;
    }
    this.#seekTick[nest] = tick;
    this.#seekRoomOf[nest] = best;
    return best;
  }

  /**
   * Protein (ng, whole portions) that nurses of colony `colony` carry to the queen in slot `q` and
   * have not delivered yet: nurses in GO with her as target. Counted from the columns once per
   * tick and colony, so a loaded save answers like a straight run (ADR-006 M2-NQ).
   */
  #inboundNg(colony: number, q: number, tick: number): number {
    if (this.#inboundTick[colony] === tick) return this.#inbound[colony] as number;
    const { ants } = this.#o;
    const c = ants.cols;
    const qid = ants.idOf(q);
    let sum = 0;
    for (let k = 0, hwm = ants.hwm; k < hwm; k++) {
      if (
        c.taskTarget[k] !== qid ||
        c.taskState[k] !== NurseState.GO ||
        c.task[k] !== TaskId.NURSE ||
        c.carriedType[k] !== Carried.PREY_PORTION ||
        ((c.flags[k] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE
      )
        continue;
      const got = c.carriedAmount[k] as number;
      sum += got < this.#portionNg ? got : this.#portionNg;
    }
    this.#inboundTick[colony] = tick;
    this.#inbound[colony] = sum;
    return sum;
  }

  /** The target is gone or no longer wants food: look for another one with the portion. */
  #drop(i: number, tid: number, me: number): void {
    const { ants, walker } = this.#o;
    const c = ants.cols;
    if (tid !== 0 && ants.isAlive(tid)) {
      const j = idIndex(tid);
      if (c.taskTarget[j] === me) c.taskTarget[j] = 0;
    }
    c.taskTarget[i] = 0;
    c.taskState[i] = NurseState.SEEK;
    c.taskTimer[i] = 0;
    walker.walk(i);
  }

  /** True when the straight line from the nurse to the larva is free (the same room, or air all along). */
  #reachable(i: number, l: number): boolean {
    const c = this.#o.ants.cols;
    const nest = this.#o.nests.nestOfLayer(c.layer[i] as number);
    return nest < 0
      ? true
      : this.#o.nav.reachable(
          nest,
          c.posX[i] as number,
          c.posY[i] as number,
          c.posX[l] as number,
          c.posY[l] as number,
        );
  }

  /**
   * A nurse may pick the hungry queen. In a nest of several rooms only while the portions already
   * on their way to her stay under `inboundLimit` (the demand horizon, ADR-006 M2-NQ, numbers file 18.2); a one-room nest has no
   * limit. The nurse's own portion joins the count at once, so the nurses of one tick are counted too.
   */
  #queenWants(i: number, q: number, tick: number): boolean {
    const { nests, nav, hooks } = this.#o;
    const c = this.#o.ants.cols;
    const nest = nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0 || nav.rooms.count(nest) <= 1) return true;
    const colony = c.colony[i] as number;
    const inbound = this.#inboundNg(colony, q, tick);
    if (inbound >= (hooks.queen as QueenHooks).inboundLimit(q)) return false;
    const mine = c.carriedAmount[i] as number;
    this.#inbound[colony] = inbound + (mine < this.#portionNg ? mine : this.#portionNg);
    return true;
  }

  /** Claim the hungry queen, else a hungry larva within the 3 x 3 buckets. */
  #findTarget(i: number, me: number, ctx: TickContext): boolean {
    const { ants, hooks, hash, queenSlot } = this.#o;
    const c = ants.cols;
    let j = -1;
    if (hooks.queen !== null) {
      const q = queenSlot(c.colony[i] as number);
      if (
        q >= 0 &&
        c.kind[q] === Kind.QUEEN &&
        ((c.flags[q] as number) & (Flag.ALIVE | Flag.DYING)) === Flag.ALIVE &&
        c.layer[q] === c.layer[i] &&
        hooks.queen.hungry(q) &&
        this.#queenWants(i, q, ctx.tick)
      ) {
        // no claim on the queen: several nurses feed her at once, up to her shortfall
        c.taskTarget[i] = ants.idOf(q);
        return true;
      }
    }
    if (j < 0 && hooks.brood !== null) {
      // D3.3: in a famine only larvae in the last part of the stage get the protein
      const minProgress =
        this.#o.ledger.famine[c.colony[i] as number] !== 0 ? this.#famineFeedMinQ16 : 0;
      const runs = hash.query3x3(c.layer[i] as number, c.posX[i] as number, c.posY[i] as number);
      let total = 0;
      for (let r = 0; r < runs; r++)
        total += (hash.rangeEnd[r] as number) - (hash.rangeStart[r] as number);
      if (total > 0) {
        // D2.2 a: start at a random entry of the concatenated runs and wrap once, so that
        // neighbouring nurses do not all look at the same first larvae
        randTo(ctx.seed, this.#key, ctx.tick, me, 21);
        let off = (randCell[0] as number) % total;
        let r = 0;
        for (; r < runs; r++) {
          const len = (hash.rangeEnd[r] as number) - (hash.rangeStart[r] as number);
          if (off < len) break;
          off -= len;
        }
        let k = (hash.rangeStart[r] as number) + off;
        let seen = 0;
        let looked = 0; // every entry counts: a crowded chamber is mostly workers, not larvae
        for (
          let left = total;
          left > 0 && j < 0 && seen < this.#scanMax && looked < this.#lookMax;
        ) {
          if (k >= (hash.rangeEnd[r] as number)) {
            r = r + 1 < runs ? r + 1 : 0;
            k = hash.rangeStart[r] as number;
            continue;
          }
          left--;
          looked++;
          const l = hash.entries[k++] as number;
          if (c.kind[l] !== Kind.BROOD || c.broodStage[l] !== 1) continue;
          seen++;
          if (
            (c.broodProgress[l] as number) >= minProgress &&
            hooks.brood.hungry(l) &&
            this.#reachable(i, l) &&
            !this.#claimedByOther(l, me)
          )
            j = l;
        }
      }
    }
    if (j < 0) return false;
    c.taskTarget[j] = me;
    c.taskTarget[i] = ants.idOf(j);
    return true;
  }

  #interact(i: number, ctx: TickContext): void {
    const { ants, nests, stores, walker } = this.#o;
    const c = ants.cols;
    const nest = nests.nestOfLayer(c.layer[i] as number);
    if (nest < 0) return;
    const st = c.taskState[i] as number;
    if (st === NurseState.CARRY_BROOD) {
      this.#follow(i, idIndex(c.taskTarget[i] as number));
      return;
    }
    if (st === NurseState.FETCH || st === NurseState.RETURN_PORTION) {
      if (!this.#inStore(nest, c.posX[i] as number, c.posY[i] as number)) return;
      if (st === NurseState.RETURN_PORTION) {
        stores.depositNutrient(nest, Nutrient.PREY, c.carriedAmount[i] as number);
        c.carriedType[i] = Carried.NONE;
        c.carriedAmount[i] = 0;
        c.taskState[i] = NurseState.FETCH;
        c.taskTimer[i] = 0;
        return;
      }
      // D2.3: a nurse drinks at the store when it fetches (ADR-008 a.6 "tops up its own crop")
      const sp = this.#o.rt.species[c.species[i] as number];
      if (sp !== undefined) {
        const room = sp.worker.cropCapNg - (c.crop[i] as number);
        if (room > 0)
          c.crop[i] = (c.crop[i] as number) + stores.withdraw(nest, Nutrient.SUGAR, room);
      }
      const got = stores.withdraw(nest, Nutrient.PREY, this.#portionNg * this.#portionsPerTrip);
      if (got <= 0) {
        // nothing to carry: back to rest (the stimulus is 0 while the store is short anyway)
        this.#o.registry.setTask(i, TaskId.IDLE, IdleState.REST, ctx);
        return;
      }
      c.carriedType[i] = Carried.PREY_PORTION;
      c.carriedAmount[i] = got;
      c.taskState[i] = NurseState.SEEK;
      c.taskTimer[i] = 0;
      return;
    }
    if (st !== NurseState.GO || !walker.standing(i) || (c.taskTimer[i] as number) < this.#boutTicks)
      return;
    this.#feed(i);
  }

  /** The bout is over: credit the portion to the larva or the queen. */
  #feed(i: number): void {
    const { ants, hooks, walker } = this.#o;
    const c = ants.cols;
    const me = ants.idOf(i);
    const tid = c.taskTarget[i] as number;
    const j = idIndex(tid);
    if (!this.#valid(j, tid, me)) {
      this.#drop(i, tid, me);
      return;
    }
    const carried = c.carriedAmount[i] as number;
    const amount = carried < this.#portionNg ? carried : this.#portionNg; // one portion per feeding
    let accepted: number;
    if (c.kind[j] === Kind.QUEEN) accepted = (hooks.queen as QueenHooks).feed(j, amount);
    else {
      // larval sugar only from the part of the crop above the keep-back fill (D2.3)
      const sp = this.#o.rt.species[c.species[i] as number];
      const keep = sp === undefined ? 0 : (sp.worker.cropCapNg * this.#sugarAboveQ8) >> 8;
      const own = c.crop[i] as number;
      const sugar = own > keep ? Math.min(own - keep, this.#sugarPortionNg) : 0;
      const before = c.crop[j] as number;
      accepted = (hooks.brood as BroodHooks).feedLarva(j, amount, sugar);
      const used = (c.crop[j] as number) - before; // larval sugar is its crop column
      if (used > 0) c.crop[i] = (c.crop[i] as number) - used;
    }
    if (c.kind[j] !== Kind.QUEEN) c.taskTarget[j] = 0;
    c.taskTarget[i] = 0;
    c.taskTimer[i] = 0;
    const left = carried - accepted;
    if (left > 0) {
      c.carriedAmount[i] = left;
      c.taskState[i] = NurseState.SEEK;
    } else {
      c.carriedType[i] = Carried.NONE;
      c.carriedAmount[i] = 0;
      c.taskState[i] = NurseState.FETCH;
    }
    walker.walk(i);
  }

  // ---- moving brood (ADR-006 section 10.3) ----

  /** The room brood item `j` belongs in: the preferred PUPA room for a pupa, else the BROOD room (0 = none). */
  #homeRoom(nest: number, j: number): number {
    const cl = this.#o.nav.climate;
    return this.#o.ants.cols.broodStage[j] === 2 ? cl.preferredPupa(nest) : cl.preferredBrood(nest);
  }

  /** True when brood item `j` lies outside the room it belongs in. */
  #misplaced(nest: number, j: number): boolean {
    const home = this.#homeRoom(nest, j);
    if (home === 0) return false;
    const c = this.#o.ants.cols;
    return (
      this.#o.nav.rooms.roomAt(nest, (c.posX[j] as number) >> 8, (c.posY[j] as number) >> 8) !==
      home
    );
  }

  /**
   * A nurse without a portion looks for brood outside its preferred room. With probability
   * `climate.broodMoveProb` it reads a window of `queryScanMax` x 2 consecutive slots from a random
   * start (the brood odour reaches all of the nest) and claims the first egg, larva or pupa of its
   * layer that lies outside its room and that it can walk to (the same room, or air all along).
   * Only a nest with more than one room gets here, so a legacy chamber never scans.
   */
  #findBrood(i: number, me: number, ctx: TickContext, nest: number): boolean {
    const { ants } = this.#o;
    const c = ants.cols;
    randTo(ctx.seed, this.#key, ctx.tick, me, 23);
    if (((randCell[0] as number) & 0xffff) >= this.#moveQ16) return false;
    const hwm = ants.hwm;
    const lookMax = hwm < this.#probeMax ? hwm : this.#probeMax;
    let j = (randCell[0] as number) % hwm;
    const layer = c.layer[i];
    for (let k = 0; k < lookMax; k++, j = j + 1 === hwm ? 0 : j + 1) {
      if (
        c.kind[j] !== Kind.BROOD ||
        c.layer[j] !== layer ||
        ((c.flags[j] as number) & (Flag.ALIVE | Flag.DYING | Flag.CARRIED)) !== Flag.ALIVE ||
        !this.#misplaced(nest, j) ||
        this.#claimedByOther(j, me) ||
        !this.#reachable(i, j)
      )
        continue;
      c.taskTarget[j] = me;
      c.taskTarget[i] = ants.idOf(j);
      c.taskState[i] = NurseState.PICK_BROOD;
      c.taskTimer[i] = 0;
      return true;
    }
    return false;
  }

  /** Give up a claim on brood (still mine) and go back to fetching. */
  #releaseBrood(i: number, tid: number): void {
    const { ants, walker } = this.#o;
    const c = ants.cols;
    if (ants.isAlive(tid)) {
      const j = idIndex(tid);
      if (c.kind[j] === Kind.BROOD && c.taskTarget[j] === ants.idOf(i)) {
        c.taskTarget[j] = 0;
        c.flags[j] = (c.flags[j] as number) & ~Flag.CARRIED;
      }
    }
    if (c.carriedType[i] === Carried.BROOD) {
      c.carriedType[i] = Carried.NONE;
      c.carriedAmount[i] = 0;
    }
    c.taskTarget[i] = 0;
    c.taskTimer[i] = 0;
    walker.walk(i);
  }

  /** PICK_BROOD: walk to the claimed item and pick it up. */
  #pick(i: number, dt: number, id: number, ctx: TickContext, nest: number): void {
    const { ants, walker } = this.#o;
    const c = ants.cols;
    const tid = c.taskTarget[i] as number;
    const j = idIndex(tid);
    let timer = (c.taskTimer[i] as number) + dt;
    if (timer > 65_535) timer = 65_535;
    c.taskTimer[i] = timer;
    if (
      !ants.isAlive(tid) ||
      c.kind[j] !== Kind.BROOD ||
      ((c.flags[j] as number) & (Flag.DYING | Flag.CARRIED)) !== 0 ||
      c.taskTarget[j] !== id ||
      timer >= this.#seekTimeoutTicks ||
      !this.#misplaced(nest, j)
    ) {
      this.#releaseBrood(i, tid);
      c.taskState[i] = NurseState.FETCH;
      return;
    }
    const dx = (c.posX[j] as number) - (c.posX[i] as number);
    const dy = (c.posY[j] as number) - (c.posY[i] as number);
    if (dx * dx + dy * dy <= this.#feedRadiusSq) {
      c.flags[j] = (c.flags[j] as number) | Flag.CARRIED;
      c.carriedType[i] = Carried.BROOD;
      c.carriedAmount[i] = tid | 0;
      c.taskState[i] = NurseState.CARRY_BROOD;
      c.taskTimer[i] = 0;
      this.#follow(i, j);
      return;
    }
    walker.steer(i, dt, id, ctx, dx, dy);
  }

  /** CARRY_BROOD: follow the field of its room; put it down in that room (or where it is, when it cannot go). */
  #carry(i: number, dt: number, id: number, ctx: TickContext, nest: number): void {
    const { ants, walker, nav } = this.#o;
    const c = ants.cols;
    const tid = c.taskTarget[i] as number;
    const j = idIndex(tid);
    if (
      !ants.isAlive(tid) ||
      c.kind[j] !== Kind.BROOD ||
      ((c.flags[j] as number) & Flag.DYING) !== 0
    ) {
      this.#releaseBrood(i, tid);
      c.taskState[i] = NurseState.FETCH;
      return;
    }
    let timer = (c.taskTimer[i] as number) + dt;
    if (timer > 65_535) timer = 65_535;
    c.taskTimer[i] = timer;
    const home = this.#homeRoom(nest, j);
    const here = nav.rooms.roomAt(nest, (c.posX[i] as number) >> 8, (c.posY[i] as number) >> 8);
    const pt = this.#pt;
    if (home !== 0 && here === home) {
      // the first cell of the room, then a draw inside it
      randTo(ctx.seed, this.#key, ctx.tick, id, 22);
      nav.rooms.pointInRoom(
        nest,
        home,
        (randCell[0] as number) & 0xffff,
        (randCell[0] as number) >>> 16,
        pt,
      );
      c.posX[j] = pt[0] as number;
      c.posY[j] = pt[1] as number;
      this.#releaseBrood(i, tid);
      c.taskState[i] = NurseState.FETCH;
      return;
    }
    if (home === 0 || timer >= this.#seekTimeoutTicks) {
      this.#releaseBrood(i, tid);
      c.taskState[i] = NurseState.FETCH;
      return;
    }
    randTo(ctx.seed, this.#key, Math.floor(ctx.tick / this.#waypointTicks), id, 24);
    nav.rooms.pointInRoom(
      nest,
      home,
      (randCell[0] as number) & 0xffff,
      (randCell[0] as number) >>> 16,
      pt,
    );
    walker.steerTo(
      i,
      dt,
      id,
      ctx,
      nav,
      nest,
      c.broodStage[j] === 2 ? F_PUPA : F_BROOD,
      pt[0] as number,
      pt[1] as number,
    );
  }

  /** A carried brood item takes its carrier's layer and position. */
  #follow(i: number, j: number): void {
    const c = this.#o.ants.cols;
    if (c.kind[j] !== Kind.BROOD || ((c.flags[j] as number) & Flag.CARRIED) === 0) return;
    c.layer[j] = c.layer[i] as number;
    c.posX[j] = c.posX[i] as number;
    c.posY[j] = c.posY[i] as number;
  }

  #inStore(nest: number, x: number, y: number): boolean {
    const { nests } = this.#o;
    return (
      nests.zoneIndexOfKind(nest, ZoneKind.STORE) < 0 || nests.zoneAt(nest, x, y) === ZoneKind.STORE
    );
  }
}
