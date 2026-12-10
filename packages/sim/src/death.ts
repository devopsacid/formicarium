/**
 * Death and hygiene (ADR-008 section f): the single death path `die(i, cause)`, per-cause
 * counters (cumulative, current game day, previous game day, adults and brood), corpse cue and
 * decay. The undertaker task (undertaker.ts) removes the cue-active corpses.
 *
 * - Adult (worker, queen): becomes a corpse in place (`becomeCorpse` of physiology.ts), a carried
 *   load and the crop and reserve are lost and counted, a carried corpse is released.
 * - Brood: killed outright; dead brood is eaten, no corpse remains.
 * - Corpses are visited once per physiology period (staggered): a nest corpse turns cue-active
 *   (`taskState` CUE) `deathCueDelayTicks` after its death (W4: a property of the corpse, not a
 *   field), every corpse is freed `corpseDecayTicks` after its death, wherever it lies.
 * - The counters roll over at the end of each game day (`tick % 7200 = 7199`).
 *
 * The counters are state and hashed (`deathSection`); aggregates (S1-D) read them, they are not
 * written here.
 */
import { DeathCause } from '@formicarium/protocol';
import type { NestTable } from './nest.ts';
import { becomeCorpse } from './physiology.ts';
import { SystemId } from './rng.ts';
import { due, dueStart } from './scheduler.ts';
import type { System, TickContext } from './scheduler.ts';
import type { StateSection, WordSink, WordSource, World } from './sim.ts';
import { HashTag } from './sim.ts';
import { Flag, Kind, idIndex, type AntStore } from './store.ts';
import { Carried } from './tasks.ts';
import { amount64Read, amount64Words } from './world.ts';

/** Hash tag of the death counters (tags 1-7 are the kernel, 8 is the queen ledger of S1-C). */
export const DEATH_HASH_TAG: number = HashTag.EVENTS + 2;
/** Cause slots per colony (`DeathCause` is a Uint8; ids 0-15 are fixed, ADR-008 f.1). */
export const DEATH_CAUSES = 16;
const TICKS_PER_DAY = 7200;

/** `taskState` of a corpse (`Kind.CORPSE`). */
export const CorpseState = {
  /** Not yet noticed: inside the death-cue delay, or on the surface. */
  FRESH: 0,
  /** Cue-active in a nest: undertakers look for it until it is carried. */
  CUE: 1,
  /** Dropped on the midden. */
  MIDDEN: 2,
} as const;

/** Death counters per colony, indexed `colony * DEATH_CAUSES + cause`. Hashed. */
export class DeathCounters {
  readonly colonyCount: number;
  readonly adultCum: Uint32Array;
  readonly broodCum: Uint32Array;
  readonly adultDay: Uint32Array;
  readonly broodDay: Uint32Array;
  readonly adultPrev: Uint32Array;
  readonly broodPrev: Uint32Array;
  /** Starvation deaths of workers on the surface (for the S2 outside-hazard split). */
  readonly starveSurfaceCum: Uint32Array;
  /** Carried loads, crops and reserves lost in deaths, ng (exact integers, Amount64). */
  readonly foodLostNg: Float64Array;

  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    const n = colonyCount * DEATH_CAUSES;
    this.adultCum = new Uint32Array(n);
    this.broodCum = new Uint32Array(n);
    this.adultDay = new Uint32Array(n);
    this.broodDay = new Uint32Array(n);
    this.adultPrev = new Uint32Array(n);
    this.broodPrev = new Uint32Array(n);
    this.starveSurfaceCum = new Uint32Array(colonyCount);
    this.foodLostNg = new Float64Array(colonyCount);
  }

  /** Cumulative adult deaths of a colony, all causes. */
  adultDeaths(colony: number): number {
    return sumCauses(this.adultCum, colony);
  }

  /** Cumulative brood deaths of a colony, all causes. */
  brood(colony: number): number {
    return sumCauses(this.broodCum, colony);
  }

  /** End of a game day: today becomes yesterday. */
  rollDay(): void {
    this.adultPrev.set(this.adultDay);
    this.broodPrev.set(this.broodDay);
    this.adultDay.fill(0);
    this.broodDay.fill(0);
  }

  wordCount(): number {
    return 1 + this.colonyCount * (6 * DEATH_CAUSES + 3);
  }

  write(h: WordSink): void {
    h.word(this.colonyCount);
    for (const a of [
      this.adultCum,
      this.broodCum,
      this.adultDay,
      this.broodDay,
      this.adultPrev,
      this.broodPrev,
    ])
      for (let k = 0; k < a.length; k++) h.word(a[k] as number);
    for (let c = 0; c < this.colonyCount; c++) {
      h.word(this.starveSurfaceCum[c] as number);
      amount64Words(h, this.foodLostNg[c] as number);
    }
  }

  /** Restore what `write` wrote. */
  read(src: WordSource): void {
    if (src.word() !== this.colonyCount) throw new Error('save has another colony count');
    for (const a of [
      this.adultCum,
      this.broodCum,
      this.adultDay,
      this.broodDay,
      this.adultPrev,
      this.broodPrev,
    ])
      for (let k = 0; k < a.length; k++) a[k] = src.word();
    for (let c = 0; c < this.colonyCount; c++) {
      this.starveSurfaceCum[c] = src.word();
      this.foodLostNg[c] = amount64Read(src);
    }
  }
}

function sumCauses(a: Uint32Array, colony: number): number {
  let s = 0;
  for (let k = 0; k < DEATH_CAUSES; k++) s += a[colony * DEATH_CAUSES + k] as number;
  return s;
}

/** Hash section DEATH (tag 9): the counters. */
export function deathSection(counters: DeathCounters): StateSection {
  return {
    tag: DEATH_HASH_TAG,
    version: 1,
    wordCount: () => counters.wordCount(),
    write: (h) => counters.write(h),
    read: (src) => counters.read(src),
  };
}

export interface DeathOptions {
  ants: AntStore;
  nests: NestTable;
  /** Ticks from death to cue-active (`tuning.colony.deathCueDelayTicks`). */
  cueDelayTicks: number;
  /** Ticks from death to freed (`tuning.colony.corpseDecayTicks`). */
  decayTicks: number;
  /** Physiology period of the corpse visits. */
  periodTicks: number;
  /** The tick being run (`sim.nextTick` during a step). */
  clock: () => number;
  /** A queen died on nest row `row`: the QUEEN field reverts to its tag rule (ADR-006 M2-BAL3, rule S2). */
  onQueenDeath?: (row: number) => void;
}

export class DeathSystem implements System<World> {
  readonly id = SystemId.DEATH;
  readonly counters: DeathCounters;

  readonly #o: DeathOptions;

  constructor(o: DeathOptions, colonyCount: number) {
    this.#o = o;
    this.counters = new DeathCounters(colonyCount);
  }

  /**
   * The one death path (ADR-008 f.2). Returns false when `i` is not a living worker, queen or
   * brood (already a corpse, dying, free): nothing happens and nothing is counted.
   */
  die(i: number, cause: number): boolean {
    const ants = this.#o.ants;
    const c = ants.cols;
    if (((c.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) return false;
    const kind = c.kind[i] as number;
    const colony = c.colony[i] as number;
    const k = this.counters;
    const slot = colony * DEATH_CAUSES + (cause & (DEATH_CAUSES - 1));
    if (kind === Kind.BROOD) {
      k.broodCum[slot]!++;
      k.broodDay[slot]!++;
      c.deathCause[i] = cause; // readable until the slot is freed at the commit
      c.deathTick[i] = this.#o.clock();
      ants.kill(i);
      return true;
    }
    if (kind !== Kind.WORKER && kind !== Kind.QUEEN) return false;
    const carried = c.carriedType[i] as number;
    if (carried === Carried.CORPSE || carried === Carried.BROOD)
      this.#release(c.taskTarget[i] as number);
    else if (carried !== Carried.NONE) k.foodLostNg[colony]! += c.carriedAmount[i] as number;
    k.foodLostNg[colony]! += (c.crop[i] as number) + (c.reserve[i] as number);
    if (cause === DeathCause.STARVATION && c.layer[i] === 0) k.starveSurfaceCum[colony]!++;
    becomeCorpse(c, i, cause, this.#o.clock());
    c.taskTimer[i] = 0;
    if (kind === Kind.QUEEN && this.#o.onQueenDeath !== undefined) {
      const row = this.#o.nests.nestOfLayer(c.layer[i] as number);
      if (row >= 0) this.#o.onQueenDeath(row);
    }
    k.adultCum[slot]!++;
    k.adultDay[slot]!++;
    return true;
  }

  /** A carrier died: its corpse (or brood item) stays where it is, no longer carried. */
  #release(corpseId: number): void {
    const ants = this.#o.ants;
    const j = idIndex(corpseId);
    const c = ants.cols;
    if (!ants.isAlive(corpseId) || (c.kind[j] !== Kind.CORPSE && c.kind[j] !== Kind.BROOD)) return;
    if (c.kind[j] === Kind.BROOD) c.taskTarget[j] = 0;
    c.flags[j] = (c.flags[j] as number) & ~Flag.CARRIED;
  }

  run = (ctx: TickContext, w: World): void => {
    const ants = w.ants;
    const c = ants.cols;
    const { kind, flags, stepDt, deathTick, layer, taskState } = c;
    const tick = ctx.tick;
    const { cueDelayTicks, decayTicks, periodTicks, nests } = this.#o;
    const reduced = ctx.reducedDetail;
    const step = reduced ? 1 : periodTicks;
    for (let i = reduced ? 0 : dueStart(tick, periodTicks), hwm = ants.hwm; i < hwm; i += step) {
      if (kind[i] !== Kind.CORPSE) continue;
      if (((flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const dt = stepDt[i] as number;
      if (dt === 0 || !due(i, tick, dt, periodTicks)) continue;
      const age = (tick - (deathTick[i] as number)) >>> 0;
      if (age >= decayTicks) {
        if ((flags[i] as number) & Flag.CARRIED) continue; // never freed under its carrier
        ants.kill(i);
      } else if (
        taskState[i] === CorpseState.FRESH &&
        age >= cueDelayTicks &&
        nests.nestOfLayer(layer[i] as number) >= 0
      )
        taskState[i] = CorpseState.CUE;
    }
    if (tick % TICKS_PER_DAY === TICKS_PER_DAY - 1) this.counters.rollDay();
  };
}
