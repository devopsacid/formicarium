/**
 * Task allocation by response thresholds (ADR-008 section e, numbers file section 8).
 *
 * Registered as the TASKS system of the decision phase, before the ant systems. Every worker is
 * visited once per `taskEvaluationPeriodTicks` (staggered, `due`) and, at the same visit, the
 * census adds it to the window sums (hungry larvae, queen hunger, cue-active corpses, engaged
 * nurses and undertakers, crop fill, deliveries). At the end of each window (`tick % 10 = 9`)
 * the sums become the stimuli of the next window and the policy bias takes one ramp step; the
 * sums are reset.
 *
 * Stimuli per colony (Q8, one nest per colony in M1):
 *  - FORAGE: `(max(sugarNeed, preyNeed) + recruit) * room`. `sugarNeed` is the larger of the store
 *    need (the store against `storeBufferGameDays` of the colony's metabolism: workers, larvae at
 *    `larvaSugarDemandQ8` of a worker, the queen) and the crop need (ADR e.2: `1 - meanCropFill /
 *    0.6`). `preyNeed` is demand-proportional (`preyNeedQ8`): hungry larvae plus the queen's
 *    hunger per worker, damped by the prey store, so it no longer saturates on a handful of
 *    larvae. `recruit` scales the deliveries of the window by the need. `room` (`forageRoomQ8`)
 *    closes the loop on the foragers already out: it falls to 0 as they fill the pool of
 *    forager-age workers, so a shortage cannot send the whole colony outside.
 *  - Need-weighted trails (ADR a.5): the same window publishes `trailWeightQ8` per colony and
 *    nutrient, the nutrient's need relative to the larger of the two (floor `trailNeedFloorQ8`);
 *    the forager's food-trail deposit in ants.ts is multiplied by the weight of its load.
 *  - NURSE: hungry larvae plus queen hunger, per engaged nurse; 0 while the prey store holds less
 *    than one portion (a nurse has nothing to carry).
 *  - UNDERTAKE: cue-active corpses in the nest per undertaker.
 *  - GUARD, DIG, STORE, SCOUT, FIGHT: 0 in M1.
 *
 * An idle worker takes the first lane (rotating start) whose draw falls under
 * `s^n / (s^n + theta^n)`; an engaged worker in an evaluable state quits with a small
 * probability or when its stimulus falls under its threshold less the hysteresis; a forager
 * decides when it returns from a trip. No idle share is read anywhere: it emerges.
 */
import type { PolicyIntent } from '@formicarium/protocol';
import { PolicyKey, POLICY_KEY_COUNT } from '@formicarium/protocol';
import type { NestTable } from './nest.ts';
import type { IdleHooks } from './idle.ts';
import type { NurseHooks } from './nurse.ts';
import type { DigHooks } from './dig.ts';
import { randCell, randTo, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import { Nutrient } from './runtime/foods.ts';
import { due, dueStart } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { StateSection, WordSink, WordSource, World } from './sim.ts';
import { HashTag } from './sim.ts';
import { Flag, Kind, type AntStore } from './store.ts';
import type { NestStores } from './stores.ts';
import { BroodStage } from './brood.ts';
import { CorpseState } from './death.ts';
import { Carried, ForageState, IdleState, TaskId, type TaskRegistry } from './tasks.ts';
import { emaStep } from './queen.ts';
import { amount64Read, amount64Words } from './world.ts';

/** Lanes (task id = lane + 1, ADR-008 e.1). */
export const Lane = {
  FORAGE: 0,
  NURSE: 1,
  UNDERTAKE: 2,
  GUARD: 3,
  DIG: 4,
  STORE: 5,
  SCOUT: 6,
  FIGHT: 7,
} as const;
export const LANE_COUNT = 8;

/** Hash tag of the allocation state. */
export const ALLOC_HASH_TAG: number = HashTag.EVENTS + 3;

/** The crop fill at which the ADR e.2 crop need reaches 0, Q8 (0.6). */
const CROP_FULL_ENOUGH_Q8 = 154;
/** `NurseState` is defined in nurse.ts; the evaluable states are read here by value. */
const NURSE_FETCH = 0;
const NURSE_SEEK = 1;
const UNDERTAKE_SEEK = 0;
const DIG_TO_FACE = 0;

/** Ages (ticks) at which the age bias changes. */
export interface AgeBounds {
  callow: number;
  nurseEnd: number;
  forageStart: number;
}

/** Lane class of the age bias: 0 nurse, 1 forage-like, 2 middle. */
function laneClass(lane: number): number {
  return lane === Lane.NURSE ? 0 : lane === Lane.FORAGE || lane === Lane.SCOUT ? 1 : 2;
}

/**
 * Age bias of a lane (Q8): NURSE -B young, +B old; FORAGE and SCOUT the mirror image, linear
 * between `nurseEnd` and `forageStart`; the middle lanes +B/2, -B/2 inside the band, +B/2 after.
 * A callow worker (age under `callow`) gets `callowExtra` more on every lane but NURSE.
 */
export function ageBiasQ8(
  lane: number,
  age: number,
  b: AgeBounds,
  biasQ8: number,
  callowExtraQ8: number,
  digBiasQ8 = 128,
): number {
  // DIG goes from the inside to the outside: the forager bias at `digBiasQ8` of its size
  // (`tuning.dig.digForagerBiasFraction`, ADR-006 section 7.1)
  const dig = lane === Lane.DIG;
  const cls = dig ? 1 : laneClass(lane);
  if (dig) biasQ8 = (biasQ8 * digBiasQ8) >> 8;
  const span = b.forageStart - b.nurseEnd;
  let v: number;
  if (cls === 2) {
    const half = biasQ8 >> 1;
    v = age >= b.nurseEnd && age < b.forageStart ? -half : half;
  } else {
    // nurse: -B -> +B; forage: +B -> -B
    const lo = cls === 0 ? -biasQ8 : biasQ8;
    if (age < b.nurseEnd) v = lo;
    else if (age >= b.forageStart || span <= 0) v = -lo;
    else v = lo - Math.floor((2 * lo * (age - b.nurseEnd)) / span);
  }
  if (cls !== 0 && age < b.callow) v += callowExtraQ8;
  return v;
}

/** `floor(s^n * 65536 / (s^n + theta^n))`, exact in doubles (s, theta <= 255, n <= 4). */
export function engagementQ16(s: number, theta: number, n: number): number {
  let sn = 1;
  let tn = 1;
  for (let k = 0; k < n; k++) {
    sn *= s;
    tn *= theta;
  }
  return Math.floor((sn * 65_536) / (sn + tn));
}

/**
 * Prey forage need, Q8, demand-proportional (forage-need lane; replaces the ADR e.2 formula
 * `hungry / (store / 100 + 1)`, which saturated on a handful of hungry larvae).
 *
 * `demand` is the hungry larvae per worker against `satQ8` (hungry larvae per worker, Q8, at which
 * the need is 255): a bigger colony needs a smaller share of its workers to feed the same larvae,
 * so the need falls with the workers, not only with the store. `deficit` is the part of a buffer
 * of `bufferPortions` larva portions per hungry larva that the prey store does not yet hold.
 * Together the need is a proportional term (no integral wind-up on a stock that is empty because
 * nobody has delivered yet) damped by the store. Integers only.
 */
export function preyNeedQ8(
  hungry: number,
  workers: number,
  preyNg: number,
  portionNg: number,
  satQ8: number,
  bufferPortions: number,
): number {
  if (hungry <= 0) return 0;
  const w = workers > 1 ? workers : 1;
  const demandQ8 = Math.floor((255 * hungry * 256) / (w * satQ8));
  const demand = demandQ8 > 255 ? 255 : demandQ8;
  const buffer = hungry * bufferPortions * portionNg;
  if (preyNg >= buffer) return 0;
  const deficitQ8 = Math.floor(((buffer - preyNg) * 256) / buffer);
  return Math.floor((demand * deficitQ8) / 256);
}

/**
 * Room left for foragers, Q8 (256 = all of it, 0 = none): the loop that closes the FORAGE
 * stimulus on the foragers already engaged. The pool is the workers past the forage bias start
 * (`old`), at least `floorQ8 / 255` of the colony; the room is the share of that pool that is not
 * yet outside, `(pool - foragers) / pool`. The stimulus is multiplied by it, as the nurse
 * stimulus is divided by its engaged nurses (ADR-008 e.2: "engaging more workers lowers the
 * stimulus"). A need that stays saturated (hungry larvae, empty stores) would otherwise engage
 * almost every worker whatever its age, because a response threshold engages in seconds and a trip
 * lasts minutes; with the room term the share outside settles below the pool and the outside
 * hazard cannot empty the colony. The idle share is not read: it is what the others leave.
 */
export function forageRoomQ8(
  foragers: number,
  old: number,
  workers: number,
  floorQ8: number,
  capQ8 = 255,
): number {
  if (workers <= 0) return 256;
  const floor = Math.ceil((floorQ8 * workers) / 255);
  let pool = old > floor ? old : floor;
  // the pool never exceeds the cap share of the colony: an old colony does not send all of its
  // old workers out (the forager share is a fraction of the colony, B5)
  const cap = Math.ceil((capQ8 * workers) / 255);
  if (pool > cap) pool = cap;
  if (pool <= 0 || foragers >= pool) return 0;
  return Math.floor((256 * (pool - foragers)) / pool);
}

/**
 * Relative trail weight of one nutrient, Q8 (ADR-008 a.5): `need` against the larger of the two
 * needs (`top`), never under `floorQ8`; the nutrient in the larger deficit gets the full trail
 * (255). With no need at all (`top` 0) the trail is full.
 */
export function trailWeightQ8(need: number, top: number, floorQ8: number): number {
  if (top <= 0) return 255;
  const w = Math.floor((need * 255) / top);
  return w < floorQ8 ? floorQ8 : w;
}

/** `[sugar, prey]` weights (allocating; tests only, the system calls `trailWeightQ8`). */
export function trailWeightsQ8(sugarNeed: number, preyNeed: number, floorQ8: number): number[] {
  const top = sugarNeed > preyNeed ? sugarNeed : preyNeed;
  return [trailWeightQ8(sugarNeed, top, floorQ8), trailWeightQ8(preyNeed, top, floorQ8)];
}

/**
 * Cap of the FORAGE stimulus from the share of recent trips that delivered, Q8 (forager give-up at
 * colony level). `delivered` and `empty` are the averaged counts of trips that unloaded a load and
 * of trips that came back without one. With no trips seen there is no cap (255); when at least
 * `fullQ8 / 256` of the trips deliver there is none either; below that the cap falls linearly to
 * `floorQ8` (a few scouts) at no delivery. A shortage that the colony cannot meet (an empty prey
 * patch) so stops calling foragers out instead of keeping half the colony outside.
 */
export function forageTripCapQ8(
  delivered: number,
  empty: number,
  fullQ8: number,
  floorQ8: number,
): number {
  const trips = delivered + empty;
  if (trips <= 0) return 255;
  const shareQ8 = Math.floor((256 * delivered) / trips);
  if (shareQ8 >= fullQ8) return 255;
  return floorQ8 + Math.floor(((255 - floorQ8) * shareQ8) / fullQ8);
}

// window sums, per colony (Float64, exact integers)
const A_HUNGRY = 0;
const A_QUEEN_HUNGRY = 1;
const A_CUE = 2;
const A_NURSES = 3;
const A_UNDERTAKERS = 4;
const A_DELIVERIES = 5;
const A_CROP = 6;
const A_CROP_CAP = 7;
const A_WORKERS = 8;
const A_LARVAE = 9;
const A_QUEENS = 10;
const A_OLD = 11;
const A_FORAGERS = 12;
const A_EMPTY = 13;
const A_DELIVERIES_PREY = 14;
/** Engaged diggers (M2-G); hashed and saved only in a scenario with a soil block. */
const A_DIGGERS = 15;
const ACC_N = 16;
/** Window sums every scenario hashes; the digger count is the 16th, hashed with `withDig`. */
const ACC_BASE = 15;
const SIDE_BITS = 24;
const SIDE_LIMB = 1 << SIDE_BITS;

/** The policy key that drives a lane, or -1. */
const KEY_OF_LANE = [
  PolicyKey.FORAGE_BIAS,
  PolicyKey.NURSE_BIAS,
  -1,
  PolicyKey.GUARD_BIAS,
  PolicyKey.DIG_BIAS,
  -1,
  -1,
  -1,
];

/** Hashed allocation state of every colony. */
export class AllocationState {
  readonly colonyCount: number;
  /** Stimulus per `colony * 8 + lane`, Q8. */
  readonly stimulus: Uint8Array;
  /** Effective policy bias per `colony * 8 + lane`, Q16. */
  readonly biasEffQ16: Int32Array;
  /** Policy sliders per `colony * 7 + key`. */
  readonly policy: Int8Array;
  /**
   * Relative food-trail deposit weight per `colony * 2 + nutrient` (0 sugar, 1 prey), Q8
   * (ADR-008 a.5); 255 until the first window closes. Shared with the task registry.
   */
  readonly trailWeightQ8: Uint8Array;
  /**
   * Absolute need per `colony * 2 + nutrient` (0 sugar, 1 prey), Q8, of the last window: what a
   * forager at a pile looks at (ants.ts `#pickup`). 255 until the first window closes.
   */
  readonly needQ8: Uint8Array;
  /**
   * Averaged trips per window, Q16, per `colony * 3 + k` (0 delivered sugar, 1 delivered prey, 2 came
   * back empty):
   * what the FORAGE stimulus cap reads (`forageTripCapQ8`).
   */
  readonly tripEmaQ16: Int32Array;
  /**
   * Window sums per `colony * ACC_N + k`, as of the last `flush()`. The per-ant additions of the
   * running window wait in `side` (see `bump`), so `write` and every reader use `total(k)`.
   */
  readonly acc: Float64Array;
  /**
   * Running additions per acc index, two limbs (`2k` low 24 bits, `2k+1` the rest): integer cells,
   * because a Float64Array element read in code that V8 has not optimised allocates a heap number
   * (a small colony runs this per-ant code too rarely to tier up).
   */
  readonly side: Int32Array;
  /** Sugar buffer per colony of the last window, ng (derived, not hashed). */
  readonly bufferNg: Float64Array;

  /** Hash and save the digger count too (a scenario with a soil block; legacy hashes stay as they were). */
  readonly withDig: boolean;

  constructor(colonyCount: number, withDig = false) {
    this.colonyCount = colonyCount;
    this.withDig = withDig;
    this.stimulus = new Uint8Array(colonyCount * LANE_COUNT);
    this.biasEffQ16 = new Int32Array(colonyCount * LANE_COUNT);
    this.policy = new Int8Array(colonyCount * POLICY_KEY_COUNT);
    this.acc = new Float64Array(colonyCount * ACC_N);
    this.side = new Int32Array(colonyCount * ACC_N * 2);
    this.trailWeightQ8 = new Uint8Array(colonyCount * 2).fill(255);
    this.needQ8 = new Uint8Array(colonyCount * 2).fill(255);
    this.tripEmaQ16 = new Int32Array(colonyCount * 3);
    this.bufferNg = new Float64Array(colonyCount);
  }

  get #accHashed(): number {
    return this.withDig ? ACC_N : ACC_BASE;
  }

  /** Add `delta` (an integer below 2^29) to acc index `k` without touching the Float64Array. */
  bump(k: number, delta: number): void {
    const side = this.side;
    const lo = (side[2 * k] as number) + delta;
    if (lo >= SIDE_LIMB) {
      side[2 * k] = lo & (SIDE_LIMB - 1);
      side[2 * k + 1] = (side[2 * k + 1] as number) + (lo >> SIDE_BITS);
    } else side[2 * k] = lo;
  }

  /** Acc value `k` including the running additions. */
  total(k: number): number {
    return (
      (this.acc[k] as number) +
      (this.side[2 * k + 1] as number) * SIDE_LIMB +
      (this.side[2 * k] as number)
    );
  }

  /** Fold the running additions into `acc` (a window close reads `acc`). */
  flush(): void {
    const side = this.side;
    for (let k = 0; k < this.acc.length; k++) {
      this.acc[k] = this.total(k);
      side[2 * k] = 0;
      side[2 * k + 1] = 0;
    }
  }

  wordCount(): number {
    return (
      1 +
      this.stimulus.length +
      this.biasEffQ16.length +
      this.policy.length +
      this.trailWeightQ8.length +
      this.needQ8.length +
      this.tripEmaQ16.length +
      2 * this.colonyCount * this.#accHashed
    );
  }

  write(h: WordSink): void {
    h.word(this.colonyCount);
    for (let k = 0; k < this.stimulus.length; k++) h.word(this.stimulus[k] as number);
    for (let k = 0; k < this.biasEffQ16.length; k++) h.word(this.biasEffQ16[k] as number);
    for (let k = 0; k < this.policy.length; k++) h.word(this.policy[k] as number);
    for (let k = 0; k < this.trailWeightQ8.length; k++) h.word(this.trailWeightQ8[k] as number);
    for (let k = 0; k < this.needQ8.length; k++) h.word(this.needQ8[k] as number);
    for (let k = 0; k < this.tripEmaQ16.length; k++) h.word(this.tripEmaQ16[k] as number);
    for (let col = 0; col < this.colonyCount; col++)
      for (let j = 0; j < this.#accHashed; j++) amount64Words(h, this.total(col * ACC_N + j));
  }

  /**
   * Restore what `write` wrote. The window sums come back folded (`total` is what was written),
   * with the running additions empty; the next `flush` gives the same sums.
   */
  read(src: WordSource): void {
    if (src.word() !== this.colonyCount) throw new Error('save has another colony count');
    for (let k = 0; k < this.stimulus.length; k++) this.stimulus[k] = src.word();
    for (let k = 0; k < this.biasEffQ16.length; k++) this.biasEffQ16[k] = src.word() | 0;
    for (let k = 0; k < this.policy.length; k++) this.policy[k] = src.word() | 0;
    for (let k = 0; k < this.trailWeightQ8.length; k++) this.trailWeightQ8[k] = src.word();
    for (let k = 0; k < this.needQ8.length; k++) this.needQ8[k] = src.word();
    for (let k = 0; k < this.tripEmaQ16.length; k++) this.tripEmaQ16[k] = src.word() | 0;
    this.acc.fill(0);
    for (let col = 0; col < this.colonyCount; col++)
      for (let j = 0; j < this.#accHashed; j++) this.acc[col * ACC_N + j] = amount64Read(src);
    this.side.fill(0);
  }
}

/** Hash section ALLOC (tag 10). */
export function allocationSection(s: AllocationState): StateSection {
  return {
    tag: ALLOC_HASH_TAG,
    version: 1,
    wordCount: () => s.wordCount(),
    write: (h) => s.write(h),
    read: (src) => s.read(src),
  };
}

export interface AllocationOptions {
  ants: AntStore;
  nests: NestTable;
  stores: NestStores;
  registry: TaskRegistry;
  rt: Runtime;
  colonyCount: number;
  /** Hash and save the digger count (a scenario with a soil block). */
  withDig?: boolean;
}

export class AllocationSystem implements System<World> {
  readonly id = SystemId.TASKS;
  readonly state: AllocationState;
  /** Hooks into the brood and the queen (S1-C); null = no brood hunger, no queen care. */
  nurse: NurseHooks | null = null;
  /** Idle REST, MILL and FEED (idle.ts); null = idle ants stay where they are. */
  idle: IdleHooks | null = null;
  /** Per nest row, 1 while the predators' alarm holds idle ants inside (ADR-015); null without predators. */
  nestHold: Uint8Array | null = null;
  /** The digging (dig.ts): marked faces for the DIG stimulus; null = DIG stimulus 0. */
  dig: DigHooks | null = null;
  /** Test switch: keep the stimuli as set (`setStimulus`) instead of recomputing them. */
  freezeStimuli = false;

  readonly #queenSlot: Int32Array;
  readonly #ants: AntStore;
  readonly #nests: NestTable;
  readonly #stores: NestStores;
  readonly #reg: TaskRegistry;
  readonly #key = systemKey(SystemId.TASKS, 0);
  readonly #ageBounds: AgeBounds[] = [];
  readonly #cropCap: number[] = [];
  readonly #bufferPerWorkerNg: number;
  readonly #queenBufferNg: number;
  readonly #ct: Runtime['tuning']['colony'];
  readonly #n: number;
  readonly #portionNg: number;
  readonly #speciesRestQ8: number;
  readonly #digBiasQ8: number;

  constructor(o: AllocationOptions) {
    this.#ants = o.ants;
    this.#nests = o.nests;
    this.#stores = o.stores;
    this.#reg = o.registry;
    this.state = new AllocationState(o.colonyCount, o.withDig === true);
    this.#digBiasQ8 = o.rt.tuning.nest.dig.foragerBiasQ8;
    this.#queenSlot = new Int32Array(o.colonyCount).fill(-1);
    const ct = o.rt.tuning.colony;
    this.#ct = ct;
    this.#n = ct.thresholdExponent;
    this.#portionNg = ct.larvaFeedPortionNg;
    for (const sp of o.rt.species) {
      this.#ageBounds[sp.index] = {
        callow: sp.worker.callowTicks,
        nurseEnd: sp.worker.nurseBiasEndTicks,
        forageStart: sp.worker.forageBiasStartTicks,
      };
      this.#cropCap[sp.index] = sp.worker.cropCapNg;
    }
    const sp = o.rt.species[o.rt.scenario.speciesIndex];
    this.#speciesRestQ8 = sp === undefined ? 0 : sp.worker.restNgPerTickQ8;
    // the colony-average activity against rest, Q4 (35 = 2.2 x 16: 62 ug against 28 ug a game day)
    const restNgPerDay = (this.#speciesRestQ8 * 7200) / 256;
    const avgActivityQ4 =
      restNgPerDay > 0 ? Math.round((16 * ct.avgMetabolismNg) / restNgPerDay) : 0;
    this.#bufferPerWorkerNg = Math.floor(
      (this.#speciesRestQ8 * ct.storeBufferTicks * avgActivityQ4) / (256 * 16),
    );
    this.#queenBufferNg = Math.floor(
      (o.rt.tuning.colony.queenReserveCapNg * ct.storeBufferTicks) / 7200,
    );
    o.registry.trailWeightQ8 = this.state.trailWeightQ8;
    o.registry.pickupNeedQ8 = this.state.needQ8;
    o.registry.afterTrip = (i, ctx) => this.#afterTrip(i, ctx);
  }

  /**
   * After a load: `#queenSlot`, the slot of each colony's queen as of her last visit. A queen is
   * visited once per task-evaluation period, so after the first period every living queen has
   * been; inside it only those whose first due tick (>= 1: the founders commit at the end of
   * tick 0) has passed. A dead queen's stale slot is not rebuilt: every reader checks `kind` and
   * `ALIVE`.
   */
  restoreDerived(ants: AntStore, nextTick: number): void {
    this.#queenSlot.fill(-1);
    if (!this.#reg.allocationEnabled) return;
    const period = this.#ct.taskEvaluationPeriodTicks;
    const { flags, kind, colony } = ants.cols;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      if (kind[i] !== Kind.QUEEN) continue;
      const first = (period - (i % period)) % period || period; // first tick >= 1 with (i + t) % period = 0
      if (first <= nextTick - 1) this.#queenSlot[colony[i] as number] = i;
    }
  }

  // ---- readers ----

  stimulus(colony: number, lane: number): number {
    return this.state.stimulus[colony * LANE_COUNT + lane] as number;
  }

  /** Set a stimulus by hand (tests, with `freezeStimuli`). */
  setStimulus(colony: number, lane: number, q8: number): void {
    this.state.stimulus[colony * LANE_COUNT + lane] = q8;
  }

  /** The sugar store level at which the forage need is 0, ng, from the last window's workers. */
  sugarBufferNg(colony: number): number {
    return this.state.bufferNg[colony] as number;
  }

  /** Food-trail deposit weight of a nutrient (0 sugar, 1 prey), Q8. */
  trailWeightQ8(colony: number, nutrient: number): number {
    return this.state.trailWeightQ8[colony * 2 + nutrient] as number;
  }

  /** Slot of the colony's queen as of her last visit (-1 before it); check `kind` before use. */
  queenSlot(colony: number): number {
    return this.#queenSlot[colony] as number;
  }

  policy(colony: number, key: number): number {
    return this.state.policy[colony * POLICY_KEY_COUNT + key] as number;
  }

  /** Target bias of a lane, Q8: `-value * policyMaxShift / 100` (a positive slider lowers theta). */
  biasTargetQ8(colony: number, lane: number): number {
    const key = KEY_OF_LANE[lane] as number;
    if (key < 0) return 0;
    return Math.trunc((-this.policy(colony, key) * this.#ct.policyMaxShiftQ8) / 100) + 0;
  }

  biasEffQ16(colony: number, lane: number): number {
    return this.state.biasEffQ16[colony * LANE_COUNT + lane] as number;
  }

  /** Apply a validated policy intent (phase 1). */
  setPolicy(colony: number, key: number, value: number): void {
    this.state.policy[colony * POLICY_KEY_COUNT + key] = value;
  }

  handleIntent = (intent: PolicyIntent): void =>
    this.setPolicy(intent.colony, intent.key, intent.value);

  /** Effective threshold of worker `i` for a lane at `tick` (Q8, 1..255). */
  theta(i: number, lane: number, tick: number): number {
    const c = this.#ants.cols;
    const sp = c.species[i] as number;
    const age = (tick - (c.birthTick[i] as number)) >>> 0;
    const t =
      (c.thresholds[i * LANE_COUNT + lane] as number) +
      ageBiasQ8(
        lane,
        age,
        this.#ageBounds[sp] as AgeBounds,
        this.#ct.thresholdAgeBiasQ8,
        this.#ct.callowExtraBiasQ8,
        this.#digBiasQ8,
      ) +
      ((this.state.biasEffQ16[(c.colony[i] as number) * LANE_COUNT + lane] as number) >> 8);
    return t < 1 ? 1 : t > 255 ? 255 : t;
  }

  // ---- the system ----

  run = (ctx: TickContext, w: World): void => {
    if (!this.#reg.allocationEnabled) return;
    this.#sweep(ctx, w);
    const period = this.#ct.taskEvaluationPeriodTicks;
    if (ctx.tick % period === period - 1) this.#closeWindow();
  };

  // The ant loop is a method of its own: a hot loop is compiled by on-stack replacement through
  // to the end of its function, and the once-per-window close after it had no type feedback yet.
  #sweep(ctx: TickContext, w: World): void {
    const ants = w.ants;
    const c = ants.cols;
    const { flags, kind, stepDt } = c;
    const tick = ctx.tick;
    const period = this.#ct.taskEvaluationPeriodTicks;
    const state = this.state;
    const hooks = this.nurse;
    // dt = 1 for every stepping slot unless reduced detail: only every period-th slot is due
    const reduced = ctx.reducedDetail;
    const step = reduced ? 1 : period;
    for (let i = reduced ? 0 : dueStart(tick, period), hwm = ants.hwm; i < hwm; i += step) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, period)) continue;
      const k = kind[i] as number;
      if (k === Kind.WORKER) this.#worker(i, ctx);
      else if (k === Kind.BROOD) {
        if (c.broodStage[i] === BroodStage.LARVA)
          state.bump((c.colony[i] as number) * ACC_N + A_LARVAE, 1);
        if (hooks !== null && hooks.brood !== null && hooks.brood.hungry(i))
          state.bump((c.colony[i] as number) * ACC_N + A_HUNGRY, 1);
      } else if (k === Kind.QUEEN) {
        this.#queenSlot[c.colony[i] as number] = i;
        state.bump((c.colony[i] as number) * ACC_N + A_QUEENS, 1);
        if (hooks !== null && hooks.queen !== null && hooks.queen.hungry(i))
          state.bump((c.colony[i] as number) * ACC_N + A_QUEEN_HUNGRY, 1);
      } else if (k === Kind.CORPSE) {
        if (
          c.taskState[i] === CorpseState.CUE &&
          this.#nests.nestOfLayer(c.layer[i] as number) >= 0
        )
          state.bump((c.colony[i] as number) * ACC_N + A_CUE, 1);
      }
    }
  }

  /** Census of worker `i` and, when it may be re-allocated, its evaluation. */
  #worker(i: number, ctx: TickContext): void {
    const c = this.#ants.cols;
    const tick = ctx.tick;
    const col = c.colony[i] as number;
    const base = col * ACC_N;
    const accs = this.state;
    const task = c.task[i] as number;
    accs.bump(base + A_WORKERS, 1);
    if (
      (tick - (c.birthTick[i] as number)) >>> 0 >=
      this.#ageBounds[c.species[i] as number]!.forageStart
    )
      accs.bump(base + A_OLD, 1);
    if (task === TaskId.FORAGE) accs.bump(base + A_FORAGERS, 1);
    else if (task === TaskId.NURSE) accs.bump(base + A_NURSES, 1);
    else if (task === TaskId.UNDERTAKE) accs.bump(base + A_UNDERTAKERS, 1);
    else if (task === TaskId.DIG) accs.bump(base + A_DIGGERS, 1);
    if (this.#nests.nestOfLayer(c.layer[i] as number) < 0) return;
    accs.bump(base + A_CROP, c.crop[i] as number);
    accs.bump(base + A_CROP_CAP, this.#cropCap[c.species[i] as number] as number);

    const state = c.taskState[i] as number;
    const id = this.#ants.idOf(i);
    if (task === TaskId.IDLE) {
      // alarm at the entrance holds idle ants inside (ADR-015 addendum C); null without predators
      const hold = this.nestHold;
      const nest = this.#nests.nestOfLayer(c.layer[i] as number);
      if ((hold !== null && hold[nest] === 1) || !this.#engage(i, id, col, ctx))
        this.idle?.settle(i, ctx);
      return;
    }
    const evaluable =
      // a nurse is evaluable while it waits for a portion (FETCH, empty-handed) and while it seeks a
      // larva with no target (SEEK), carrying a portion or not: quitting returns the portion to the
      // store (nurse `leave`). A nurse that could quit only when empty-handed stayed through
      // minute-long seeks, and the stimulus never took the surplus nurses back.
      (task === TaskId.NURSE &&
        ((state === NURSE_FETCH && c.carriedType[i] === Carried.NONE) ||
          (state === NURSE_SEEK && c.taskTarget[i] === 0))) ||
      (task === TaskId.UNDERTAKE && state === UNDERTAKE_SEEK) ||
      // a digger is evaluable while it walks to a face with nothing in its mandibles
      (task === TaskId.DIG && state === DIG_TO_FACE && c.carriedType[i] === Carried.NONE);
    if (!evaluable) return;
    const lane = task - 1;
    randTo(ctx.seed, this.#key, tick, id, 0);
    if (
      (randCell[0] as number) >>> 16 < this.#ct.taskQuitQ16 ||
      this.stimulusOf(col, lane) + this.#ct.hysteresisQ8 < this.theta(i, lane, tick)
    )
      this.#reg.setTask(i, TaskId.IDLE, IdleState.REST, ctx);
  }

  stimulusOf(colony: number, lane: number): number {
    return this.state.stimulus[colony * LANE_COUNT + lane] as number;
  }

  /** An idle worker looks at the lanes from a rotating start; true when it took one. */
  #engage(i: number, id: number, col: number, ctx: TickContext): boolean {
    const tick = ctx.tick;
    randTo(ctx.seed, this.#key, tick, id, 0);
    const start = (randCell[0] as number) & 7;
    const stim = this.state.stimulus;
    for (let m = 0; m < LANE_COUNT; m++) {
      const lane = (start + m) & 7;
      const s = stim[col * LANE_COUNT + lane] as number;
      if (s === 0 || this.#reg.handler(lane + 1) === undefined) continue;
      const p = engagementQ16(s, this.theta(i, lane, tick), this.#n);
      randTo(ctx.seed, this.#key, tick, id, 1 + lane);
      if ((randCell[0] as number) >>> 16 < p) {
        this.#reg.setTask(i, lane + 1, 0, ctx);
        return true;
      }
    }
    return false;
  }

  /** A forager is back: quit with `forageQuitPerTripProb`, or when the stimulus is too low. */
  #afterTrip(i: number, ctx: TickContext | null): void {
    const c = this.#ants.cols;
    const col = c.colony[i] as number;
    const empty = c.taskState[i] !== ForageState.UNLOAD;
    if (empty) this.state.bump(col * ACC_N + A_EMPTY, 1);
    else {
      this.state.bump(col * ACC_N + A_DELIVERIES, 1);
      if (this.#reg.tripNutrient === 1) this.state.bump(col * ACC_N + A_DELIVERIES_PREY, 1);
    }
    let quit = true;
    if (ctx !== null && this.#reg.allocationEnabled) {
      const id = this.#ants.idOf(i);
      randTo(ctx.seed, this.#key, ctx.tick, id, 10);
      const u16 = (randCell[0] as number) >>> 16;
      let u11 = 65_536; // no second draw unless empty (never below a Q16 probability)
      if (empty) {
        randTo(ctx.seed, this.#key, ctx.tick, id, 11);
        u11 = (randCell[0] as number) >>> 16;
      }
      // a forager back without a load gives up with `forageEmptyQuitProb` on top (forager give-up)
      quit =
        u16 < this.#ct.forageQuitQ16 ||
        (empty && u11 < this.#ct.forageEmptyQuitQ16) ||
        this.stimulusOf(col, Lane.FORAGE) + this.#ct.hysteresisQ8 <
          this.theta(i, Lane.FORAGE, ctx.tick);
    }
    if (quit) this.#reg.setTask(i, TaskId.IDLE, IdleState.REST, ctx);
    else this.#reg.setTask(i, TaskId.FORAGE, ForageState.LEAVE, ctx);
  }

  /** End of a window: stimuli from the sums, one policy ramp step, sums reset. */
  #closeWindow(): void {
    const s = this.state;
    s.flush();
    const ct = this.#ct;
    const ramp = ct.policyRampTicks;
    const period = ct.taskEvaluationPeriodTicks;
    for (let col = 0; col < s.colonyCount; col++) {
      const base = col * ACC_N;
      // policy ramp: exponential approach with the time constant `policyRampTicks`
      for (let lane = 0; lane < LANE_COUNT; lane++) {
        const at = col * LANE_COUNT + lane;
        const diff = this.biasTargetQ8(col, lane) * 256 - (s.biasEffQ16[at] as number);
        if (diff === 0) continue;
        const step = Math.trunc((diff * period) / ramp);
        s.biasEffQ16[at] = (s.biasEffQ16[at] as number) + (step !== 0 ? step : diff > 0 ? 1 : -1);
      }
      const nest = this.#nests.nestOfColony(col);
      if (nest >= 0) {
        // the colony's sugar demand: workers, plus a larva counts `larvaSugarDemandQ8` of a worker
        // and the queen her reserve capacity (a buffer of workers alone ran dry on a brood-heavy
        // colony, switched the sugar need off, and starved the workers)
        s.bufferNg[col] =
          (s.acc[base + A_WORKERS] as number) * this.#bufferPerWorkerNg +
          Math.floor(
            ((s.acc[base + A_LARVAE] as number) *
              this.#bufferPerWorkerNg *
              this.#ct.larvaSugarDemandQ8) /
              256,
          ) +
          (s.acc[base + A_QUEENS] as number) * this.#queenBufferNg;
        const win = this.#ct.forageTripWindowTicks;
        const delivered = s.acc[base + A_DELIVERIES] as number;
        const prey = s.acc[base + A_DELIVERIES_PREY] as number;
        const sums = [delivered - prey, prey, s.acc[base + A_EMPTY] as number];
        for (let k = 0; k < 3; k++)
          s.tripEmaQ16[col * 3 + k] = emaStep(
            s.tripEmaQ16[col * 3 + k] as number,
            (sums[k] as number) * 65_536,
            period,
            win,
          );
        if (!this.freezeStimuli) this.#stimuli(col, nest);
      }
      s.acc.fill(0, base, base + ACC_N);
    }
  }

  #stimuli(col: number, nest: number): void {
    const s = this.state;
    const base = col * ACC_N;
    const a = s.acc;
    const out = s.stimulus;
    const at = col * LANE_COUNT;
    const ct = this.#ct;
    const sugar = this.#stores.amount(nest, Nutrient.SUGAR);
    const prey = this.#stores.amount(nest, Nutrient.PREY);
    const buffer = s.bufferNg[col] as number;

    // FORAGE
    let storeNeed = 255;
    if (buffer > 0) {
      const fill = sugar >= buffer ? 256 : Math.floor((sugar * 256) / buffer);
      storeNeed = Math.floor((255 * (256 - fill)) / 256);
    } else if ((a[base + A_WORKERS] as number) === 0) storeNeed = 0;
    let cropNeed = 0;
    const capSum = a[base + A_CROP_CAP] as number;
    if (capSum > 0) {
      const fillQ8 = Math.floor(((a[base + A_CROP] as number) * 256) / capSum);
      if (fillQ8 < CROP_FULL_ENOUGH_Q8)
        cropNeed = Math.floor((255 * (CROP_FULL_ENOUGH_Q8 - fillQ8)) / CROP_FULL_ENOUGH_Q8);
      // empty crops are refilled at the store (IDLE FEED, trophallaxis): they call for foragers
      // only as far as the store is short, never when it holds the buffer
      cropNeed = Math.floor((cropNeed * storeNeed) / 255);
    }
    const sugarNeed = storeNeed > cropNeed ? storeNeed : cropNeed;
    const hungry = a[base + A_HUNGRY] as number;
    // protein demand: hungry larvae and the queen's hunger (she lays only on protein), weighted as
    // the nurse stimulus does
    const preyNeed = preyNeedQ8(
      hungry + (a[base + A_QUEEN_HUNGRY] as number) * ct.queenCareWeight,
      a[base + A_WORKERS] as number,
      prey,
      this.#portionNg,
      ct.preyNeedHungryPerWorkerQ8,
      ct.preyStorePortionsPerLarva,
    );
    s.needQ8[col * 2] = clamp255(sugarNeed);
    s.needQ8[col * 2 + 1] = clamp255(preyNeed);
    const top = sugarNeed > preyNeed ? sugarNeed : preyNeed;
    s.trailWeightQ8[col * 2] = trailWeightQ8(sugarNeed, top, ct.trailNeedFloorQ8);
    s.trailWeightQ8[col * 2 + 1] = trailWeightQ8(preyNeed, top, ct.trailNeedFloorQ8);
    const need = sugarNeed > preyNeed ? sugarNeed : preyNeed;
    let recruit = (a[base + A_DELIVERIES] as number) * ct.recruitPerDeliveryQ8;
    if (recruit > 255) recruit = 255;
    recruit = Math.floor((recruit * need) / 255);
    const room = forageRoomQ8(
      a[base + A_FORAGERS] as number,
      a[base + A_OLD] as number,
      a[base + A_WORKERS] as number,
      ct.forageShareFloorQ8,
      ct.forageShareCapQ8,
    );
    // each nutrient's call is capped by the share of recent trips that delivered it
    const emptyEma = s.tripEmaQ16[col * 3 + 2] as number;
    const capS = forageTripCapQ8(
      s.tripEmaQ16[col * 3] as number,
      emptyEma,
      ct.forageTripProductiveQ8,
      ct.forageGiveUpFloorQ8,
    );
    const capP = forageTripCapQ8(
      s.tripEmaQ16[col * 3 + 1] as number,
      emptyEma,
      ct.forageTripProductiveQ8,
      ct.forageGiveUpFloorQ8,
    );
    const callS = sugarNeed > capS ? capS : sugarNeed;
    const callP = preyNeed > capP ? capP : preyNeed;
    const total = (callS > callP ? callS : callP) + recruit;
    // a nest with no open entrance has nobody to send out (a founding colony sealed in, M2-F)
    out[at + Lane.FORAGE] =
      this.#nests.openEntrances(nest) === 0 ? 0 : clamp255(Math.floor((total * room) / 256));

    // NURSE
    const nurses = a[base + A_NURSES] as number;
    if (prey < this.#portionNg) out[at + Lane.NURSE] = 0;
    else {
      const load = hungry + (a[base + A_QUEEN_HUNGRY] as number) * ct.queenCareWeight;
      const cap = (nurses + 1) * ct.larvaePerNurse;
      out[at + Lane.NURSE] = load >= cap ? 255 : Math.floor((255 * load) / cap);
    }

    // UNDERTAKE
    const cue = a[base + A_CUE] as number;
    const ucap = ((a[base + A_UNDERTAKERS] as number) + 1) * ct.corpsesPerUndertaker;
    out[at + Lane.UNDERTAKE] = cue >= ucap ? 255 : Math.floor((255 * cue) / ucap);

    // GUARD, DIG, STORE, SCOUT, FIGHT: nothing to respond to in M1; DIG answers the marked faces
    for (let lane = Lane.GUARD; lane < LANE_COUNT; lane++) out[at + lane] = 0;
    const dig = this.dig;
    if (dig !== null) {
      // ADR-006 section 7.1: 255 * min(1, faces / ((engaged + 1) * cellsPerDigger))
      const faces = dig.markedFaceCells(nest);
      const cap = ((a[base + A_DIGGERS] as number) + 1) * dig.cellsPerDigger;
      out[at + Lane.DIG] = faces >= cap ? 255 : Math.floor((255 * faces) / cap);
    }
  }
}

function clamp255(v: number): number {
  return v > 255 ? 255 : v < 0 ? 0 : v;
}
