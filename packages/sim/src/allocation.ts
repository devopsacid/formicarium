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
 *  - FORAGE: `max(sugarNeed, preyNeed) + recruit`. `sugarNeed` is the larger of the store need
 *    (the store against `storeBufferGameDays` of the colony's metabolism) and the crop need (ADR
 *    e.2: `1 - meanCropFill / 0.6`); `preyNeed` follows the hungry larvae against the prey store;
 *    `recruit` scales the deliveries of the window by the need.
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
import type { StateHasher } from './hash.ts';
import type { NestTable } from './nest.ts';
import type { NurseHooks } from './nurse.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import { Nutrient } from './runtime/foods.ts';
import { due } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { HashSection, World } from './sim.ts';
import { HashTag } from './sim.ts';
import { Flag, Kind, type AntStore } from './store.ts';
import type { NestStores } from './stores.ts';
import { CorpseState } from './death.ts';
import { Carried, ForageState, IdleState, TaskId, type TaskRegistry } from './tasks.ts';
import { amount64Words } from './world.ts';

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

/**
 * TODO(data): the colony's average metabolism against its resting cost, Q4 (28/16 = 1.75, the
 * 35 against 20 ug per game day of the numbers file), used to size the sugar buffer of a store.
 */
const AVG_ACTIVITY_Q4 = 28;
/** The crop fill at which the ADR e.2 crop need reaches 0, Q8 (0.6). */
const CROP_FULL_ENOUGH_Q8 = 154;
/** `NurseState` is defined in nurse.ts; the evaluable states are read here by value. */
const NURSE_FETCH = 0;
const NURSE_SEEK = 1;
const UNDERTAKE_SEEK = 0;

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
): number {
  const cls = laneClass(lane);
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
const ACC_N = 9;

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
  /** Window sums per `colony * ACC_N + k`. */
  readonly acc: Float64Array;
  /** Sugar buffer per colony of the last window, ng (derived, not hashed). */
  readonly bufferNg: Float64Array;

  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    this.stimulus = new Uint8Array(colonyCount * LANE_COUNT);
    this.biasEffQ16 = new Int32Array(colonyCount * LANE_COUNT);
    this.policy = new Int8Array(colonyCount * POLICY_KEY_COUNT);
    this.acc = new Float64Array(colonyCount * ACC_N);
    this.bufferNg = new Float64Array(colonyCount);
  }

  wordCount(): number {
    return (
      1 + this.stimulus.length + this.biasEffQ16.length + this.policy.length + 2 * this.acc.length
    );
  }

  write(h: StateHasher): void {
    h.word(this.colonyCount);
    for (let k = 0; k < this.stimulus.length; k++) h.word(this.stimulus[k] as number);
    for (let k = 0; k < this.biasEffQ16.length; k++) h.word(this.biasEffQ16[k] as number);
    for (let k = 0; k < this.policy.length; k++) h.word(this.policy[k] as number);
    for (let k = 0; k < this.acc.length; k++) amount64Words(h, this.acc[k] as number);
  }
}

/** Hash section ALLOC (tag 10). */
export function allocationSection(s: AllocationState): HashSection {
  return {
    tag: ALLOC_HASH_TAG,
    wordCount: () => s.wordCount(),
    write: (h) => s.write(h),
  };
}

export interface AllocationOptions {
  ants: AntStore;
  nests: NestTable;
  stores: NestStores;
  registry: TaskRegistry;
  rt: Runtime;
  colonyCount: number;
}

export class AllocationSystem implements System<World> {
  readonly id = SystemId.TASKS;
  readonly state: AllocationState;
  /** Hooks into the brood and the queen (S1-C); null = no brood hunger, no queen care. */
  nurse: NurseHooks | null = null;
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
  readonly #ct: Runtime['tuning']['colony'];
  readonly #n: number;
  readonly #portionNg: number;
  readonly #speciesRestQ8: number;

  constructor(o: AllocationOptions) {
    this.#ants = o.ants;
    this.#nests = o.nests;
    this.#stores = o.stores;
    this.#reg = o.registry;
    this.state = new AllocationState(o.colonyCount);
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
    this.#bufferPerWorkerNg = Math.floor(
      (this.#speciesRestQ8 * ct.storeBufferTicks * AVG_ACTIVITY_Q4) / (256 * 16),
    );
    o.registry.afterTrip = (i, ctx) => this.#afterTrip(i, ctx);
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
      ) +
      ((this.state.biasEffQ16[(c.colony[i] as number) * LANE_COUNT + lane] as number) >> 8);
    return t < 1 ? 1 : t > 255 ? 255 : t;
  }

  // ---- the system ----

  run = (ctx: TickContext, w: World): void => {
    if (!this.#reg.allocationEnabled) return;
    const ants = w.ants;
    const c = ants.cols;
    const { flags, kind, stepDt } = c;
    const tick = ctx.tick;
    const period = this.#ct.taskEvaluationPeriodTicks;
    const acc = this.state.acc;
    const hooks = this.nurse;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, period)) continue;
      const k = kind[i] as number;
      if (k === Kind.WORKER) this.#worker(i, ctx);
      else if (k === Kind.BROOD) {
        if (hooks !== null && hooks.brood !== null && hooks.brood.hungry(i))
          acc[(c.colony[i] as number) * ACC_N + A_HUNGRY]!++;
      } else if (k === Kind.QUEEN) {
        this.#queenSlot[c.colony[i] as number] = i;
        if (hooks !== null && hooks.queen !== null && hooks.queen.hungry(i))
          acc[(c.colony[i] as number) * ACC_N + A_QUEEN_HUNGRY]!++;
      } else if (k === Kind.CORPSE) {
        if (
          c.taskState[i] === CorpseState.CUE &&
          this.#nests.nestOfLayer(c.layer[i] as number) >= 0
        )
          acc[(c.colony[i] as number) * ACC_N + A_CUE]!++;
      }
    }
    if (tick % period === period - 1) this.#closeWindow();
  };

  /** Census of worker `i` and, when it may be re-allocated, its evaluation. */
  #worker(i: number, ctx: TickContext): void {
    const c = this.#ants.cols;
    const tick = ctx.tick;
    const col = c.colony[i] as number;
    const base = col * ACC_N;
    const acc = this.state.acc;
    const task = c.task[i] as number;
    acc[base + A_WORKERS]!++;
    if (task === TaskId.NURSE) acc[base + A_NURSES]!++;
    else if (task === TaskId.UNDERTAKE) acc[base + A_UNDERTAKERS]!++;
    if (this.#nests.nestOfLayer(c.layer[i] as number) < 0) return;
    acc[base + A_CROP]! += c.crop[i] as number;
    acc[base + A_CROP_CAP]! += this.#cropCap[c.species[i] as number] as number;

    const state = c.taskState[i] as number;
    const id = this.#ants.idOf(i);
    if (task === TaskId.IDLE) {
      this.#engage(i, id, col, ctx);
      return;
    }
    const evaluable =
      (task === TaskId.NURSE &&
        c.carriedType[i] === Carried.NONE &&
        (state === NURSE_FETCH || (state === NURSE_SEEK && c.taskTarget[i] === 0))) ||
      (task === TaskId.UNDERTAKE && state === UNDERTAKE_SEEK);
    if (!evaluable) return;
    const lane = task - 1;
    const u0 = rand(ctx.seed, this.#key, tick, id, 0);
    if (
      u0 >>> 16 < this.#ct.taskQuitQ16 ||
      this.stimulusOf(col, lane) + this.#ct.hysteresisQ8 < this.theta(i, lane, tick)
    )
      this.#reg.setTask(i, TaskId.IDLE, IdleState.REST, ctx);
  }

  stimulusOf(colony: number, lane: number): number {
    return this.state.stimulus[colony * LANE_COUNT + lane] as number;
  }

  /** An idle worker looks at the lanes from a rotating start. */
  #engage(i: number, id: number, col: number, ctx: TickContext): void {
    const tick = ctx.tick;
    const start = rand(ctx.seed, this.#key, tick, id, 0) & 7;
    const stim = this.state.stimulus;
    for (let m = 0; m < LANE_COUNT; m++) {
      const lane = (start + m) & 7;
      const s = stim[col * LANE_COUNT + lane] as number;
      if (s === 0 || this.#reg.handler(lane + 1) === undefined) continue;
      const p = engagementQ16(s, this.theta(i, lane, tick), this.#n);
      if (rand(ctx.seed, this.#key, tick, id, 1 + lane) >>> 16 < p) {
        this.#reg.setTask(i, lane + 1, 0, ctx);
        return;
      }
    }
  }

  /** A forager is back: quit with `forageQuitPerTripProb`, or when the stimulus is too low. */
  #afterTrip(i: number, ctx: TickContext | null): void {
    const c = this.#ants.cols;
    const col = c.colony[i] as number;
    if (c.taskState[i] === ForageState.UNLOAD) this.state.acc[col * ACC_N + A_DELIVERIES]!++;
    let quit = true;
    if (ctx !== null && this.#reg.allocationEnabled) {
      const id = this.#ants.idOf(i);
      const u = rand(ctx.seed, this.#key, ctx.tick, id, 10);
      quit =
        u >>> 16 < this.#ct.forageQuitQ16 ||
        this.stimulusOf(col, Lane.FORAGE) + this.#ct.hysteresisQ8 <
          this.theta(i, Lane.FORAGE, ctx.tick);
    }
    if (quit) this.#reg.setTask(i, TaskId.IDLE, IdleState.REST, ctx);
    else this.#reg.setTask(i, TaskId.FORAGE, ForageState.LEAVE, ctx);
  }

  /** End of a window: stimuli from the sums, one policy ramp step, sums reset. */
  #closeWindow(): void {
    const s = this.state;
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
        s.bufferNg[col] = (s.acc[base + A_WORKERS] as number) * this.#bufferPerWorkerNg;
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
    }
    const sugarNeed = storeNeed > cropNeed ? storeNeed : cropNeed;
    const hungry = a[base + A_HUNGRY] as number;
    let preyNeed = Math.floor((255 * hungry * 100_000) / (prey + 100_000));
    if (preyNeed > 255) preyNeed = 255;
    const need = sugarNeed > preyNeed ? sugarNeed : preyNeed;
    let recruit = (a[base + A_DELIVERIES] as number) * ct.recruitPerDeliveryQ8;
    if (recruit > 255) recruit = 255;
    recruit = Math.floor((recruit * need) / 255);
    out[at + Lane.FORAGE] = clamp255(need + recruit);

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

    // GUARD, DIG, STORE, SCOUT, FIGHT: nothing to respond to in M1
    for (let lane = Lane.GUARD; lane < LANE_COUNT; lane++) out[at + lane] = 0;
  }
}

function clamp255(v: number): number {
  return v > 255 ? 255 : v < 0 ? 0 : v;
}
