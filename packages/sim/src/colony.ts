/**
 * Colony bookkeeping, phase 9 (ADR-008 sections h, i.2 and j): per colony, every 10 ticks at the
 * window close (`tick % 10 === 9`) the census of the living entities, the famine flag and famine
 * cannibalism, the orphan flag, and at `tick % 7200 === 7199` the game-day rollover of the
 * laid / born / death windows. Aggregates (aggregates.ts) only copy what is kept here.
 *
 * - `ColonyBook` is the state: the census (Float64, integer-valued), the day windows, the orphan
 *   flag and the death counters. Together with the queen ledger (queen.ts), the stores' load
 *   counters and the M0 delivery stats it is the COLONY hash section (`livingColonySection`,
 *   tag 5); the old ledger section 8 is gone.
 * - Census: workers (by task, by absolute age band, by tenth of the potential lifespan, outside,
 *   starving, carrying, crop and reserve sums), the queen, brood by stage (hungry and stalled
 *   larvae), corpses (cue, midden, surface) and the protein held in larvae and by the queen. It
 *   is one pass over the store per window, so each entity is counted once per 10 ticks
 *   (ADR-008 h, window semantics).
 * - Deaths: the counter interface is `DeathCountersView` (what `DeathCounters` of death.ts, S2-C,
 *   exposes). Until that system is wired in, `FallbackDeaths` counts them: adults by their corpse
 *   (cause and tick are in the columns, once per window) and eaten brood through
 *   `BroodSystem.killBrood`. With the S2-C counters set as `book.deaths` the fallback and its
 *   scan switch off, and `die()` is the only counting point.
 * - Famine cannibalism moved here from the brood system: the same two calls, at the same tick,
 *   so the behaviour is unchanged (tested against `selfCannibalism`).
 */
import { CorpseState } from './death.ts';
import { DeathCause, QueenState } from '@formicarium/protocol';
import type { BroodSystem } from './brood.ts';
import type { NestTable } from './nest.ts';
import { SystemId } from './rng.ts';
import type { Runtime } from './runtime/load.ts';
import type { System, TickContext } from './scheduler.ts';
import type { StateSection, WordSink, WordSource, World } from './sim.ts';
import { HashTag } from './sim.ts';
import { Flag, Kind, type AntStore } from './store.ts';
import type { NestStores } from './stores.ts';
import { Carried } from './tasks.ts';
import { amount64Read, amount64Words } from './world.ts';
import type { ColonyLedger } from './queen.ts';
import {
  LEDGER_WORDS_PER_COLONY,
  emaStep,
  layBrakeQ16,
  sugarBrakeQ16,
  readLedger,
  writeLedger,
} from './queen.ts';
import { Nutrient } from './runtime/foods.ts';
import type { ColonyStats } from './world.ts';

/** The colony phase closes a window every this many ticks. */
export const WINDOW_TICKS = 10;
export const TICKS_PER_GAME_DAY = 7200;
/** Cause slots per colony in the death counters (ADR-008 f.1: ids 0-15). */
export const DEATH_CAUSES = 16;
const CORPSE_CUE = CorpseState.CUE;
const CORPSE_MIDDEN = CorpseState.MIDDEN;
const TASK_WORDS = 8;
const BANDS = 4;
const DECILES = 10;

/** Offsets in a colony's census row (`ColonyBook.census`, stride `CENSUS_STRIDE`). */
export const Census = {
  WORKERS: 0,
  QUEENS: 1,
  BROOD: 2,
  CORPSES: 3,
  WORKERS_OUTSIDE: 4,
  EGGS: 5,
  LARVAE: 6,
  PUPAE: 7,
  LARVAE_HUNGRY: 8,
  LARVAE_STALLED: 9,
  WORKERS_STARVING: 10,
  CARRYING: 11,
  /** Workers on a nest layer, and the sum of their crops, ng. */
  NEST_WORKERS: 12,
  NEST_CROP_NG: 13,
  CROP_NG: 14,
  RESERVE_NG: 15,
  CARRIED_SUGAR_NG: 16,
  CARRIED_PREY_NG: 17,
  /** Protein held by living larvae and by the queen, ng. */
  BROOD_FED_NG: 18,
  QUEEN_FED_NG: 19,
  QUEEN_RESERVE_NG: 20,
  QUEEN_AGE_TICKS: 21,
  CORPSES_CUE: 22,
  CORPSES_MIDDEN: 23,
  CORPSES_SURFACE: 24,
  /** Store level at which the forage need falls to 0 (storeBuffer x demand), ng. */
  TARGET_SUGAR_NG: 25,
  TARGET_PREY_NG: 26,
  TASK_FIRST: 27,
  BAND_FIRST: 27 + TASK_WORDS,
  DECILE_FIRST: 27 + TASK_WORDS + BANDS,
} as const;
export const CENSUS_STRIDE = 27 + TASK_WORDS + BANDS + DECILES;

/**
 * The death counters the aggregates read, indexed `colony * 16 + cause`. `DeathCounters` of
 * death.ts (S2-C) has these fields; `FallbackDeaths` is the stand-in.
 */
export interface DeathCountersView {
  readonly adultCum: Uint32Array;
  readonly broodCum: Uint32Array;
  readonly adultPrev: Uint32Array;
  readonly broodPrev: Uint32Array;
  readonly starveSurfaceCum: Uint32Array;
}

/** Death counters kept here until `die()` of S2-C counts them (same field names and meaning). */
export class FallbackDeaths implements DeathCountersView {
  readonly colonyCount: number;
  readonly adultCum: Uint32Array;
  readonly broodCum: Uint32Array;
  readonly adultDay: Uint32Array;
  readonly broodDay: Uint32Array;
  readonly adultPrev: Uint32Array;
  readonly broodPrev: Uint32Array;
  readonly starveSurfaceCum: Uint32Array;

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
  }

  recordAdult(colony: number, cause: number, surfaceStarvation: boolean): void {
    const k = colony * DEATH_CAUSES + (cause & (DEATH_CAUSES - 1));
    this.adultCum[k]!++;
    this.adultDay[k]!++;
    if (surfaceStarvation) this.starveSurfaceCum[colony]!++;
  }

  recordBrood(colony: number, cause: number): void {
    const k = colony * DEATH_CAUSES + (cause & (DEATH_CAUSES - 1));
    this.broodCum[k]!++;
    this.broodDay[k]!++;
  }

  /** End of a game day: today becomes yesterday. */
  rollDay(): void {
    this.adultPrev.set(this.adultDay);
    this.broodPrev.set(this.broodDay);
    this.adultDay.fill(0);
    this.broodDay.fill(0);
  }

  wordCount(): number {
    return 6 * this.colonyCount * DEATH_CAUSES + this.colonyCount;
  }

  write(h: WordSink): void {
    for (const a of [
      this.adultCum,
      this.broodCum,
      this.adultDay,
      this.broodDay,
      this.adultPrev,
      this.broodPrev,
      this.starveSurfaceCum,
    ])
      for (let k = 0; k < a.length; k++) h.word(a[k] as number);
  }

  read(src: WordSource): void {
    for (const a of [
      this.adultCum,
      this.broodCum,
      this.adultDay,
      this.broodDay,
      this.adultPrev,
      this.broodPrev,
      this.starveSurfaceCum,
    ])
      for (let k = 0; k < a.length; k++) a[k] = src.word();
  }
}

/**
 * The part of the allocation system (S2-C) the aggregates and the inspect words read, when it is
 * wired as `book.allocation` (`AllocationSystem` has these members).
 */
export interface AllocationView {
  readonly state: {
    /** Per `colony * 8 + lane`, Q8. */
    readonly stimulus: ArrayLike<number>;
    /** Per `colony * 8 + lane`, Q16. */
    readonly biasEffQ16: ArrayLike<number>;
    /** Per `colony * 7 + key`. */
    readonly policy: ArrayLike<number>;
  };
  /** Effective threshold of ant slot `i` for a lane, Q8. */
  theta(i: number, lane: number, tick: number): number;
  /** The sugar store level at which the forage need is 0, ng (the store target). */
  sugarBufferNg(colony: number): number;
}

/**
 * The trophallaxis counters the panel and `fm colony` read, when wired as `book.troph`
 * (`TrophCounters` of trophallaxis.ts has these members). Per colony; ng and exchange counts.
 */
export interface TrophallaxisView {
  readonly exchangesCum: ArrayLike<number>;
  readonly ngCum: ArrayLike<number>;
  readonly exchangesDay: ArrayLike<number>;
  readonly ngDay: ArrayLike<number>;
  readonly exchangesPrev: ArrayLike<number>;
  readonly ngPrev: ArrayLike<number>;
  /** End of a game day (called by the colony phase at the day rollover). */
  rollDay(): void;
}

/** Per-colony bookkeeping state (hashed in the COLONY section). */
export class ColonyBook {
  readonly colonyCount: number;
  /** Census rows, `colony * CENSUS_STRIDE + Census.X`. Integer-valued Float64 (sums in ng). */
  readonly census: Float64Array;
  /** Cumulative eggs laid and eclosions at the start of the current game day. */
  readonly dayLaid0: Uint32Array;
  readonly dayEclosed0: Uint32Array;
  /** Eggs laid and eclosions of the last completed game day. */
  readonly prevLaid: Uint32Array;
  readonly prevEclosed: Uint32Array;
  /** 1 once the queen has been gone for `orphanAfterSec` (tuning, Q4). */
  readonly orphan: Uint8Array;
  /** The counters the aggregates read; replace with the `die()` counters when S2-C is wired. */
  deaths: DeathCountersView;
  /** Non-null while `deaths` is the stand-in. */
  fallback: FallbackDeaths | null;
  /** Allocation state for the stimulus and policy words and `thetaEff`; null until wired. */
  allocation: AllocationView | null = null;
  /** Trophallaxis exchange counters (diagnostic, not hashed); null until wired. */
  troph: TrophallaxisView | null = null;

  constructor(colonyCount: number) {
    this.colonyCount = colonyCount;
    this.census = new Float64Array(colonyCount * CENSUS_STRIDE);
    this.dayLaid0 = new Uint32Array(colonyCount);
    this.dayEclosed0 = new Uint32Array(colonyCount);
    this.prevLaid = new Uint32Array(colonyCount);
    this.prevEclosed = new Uint32Array(colonyCount);
    this.orphan = new Uint8Array(colonyCount);
    this.fallback = new FallbackDeaths(colonyCount);
    this.deaths = this.fallback;
  }

  /** Census value `Census.X` of a colony. */
  get(colony: number, key: number): number {
    return this.census[colony * CENSUS_STRIDE + key] as number;
  }

  /** Switch to the counters of the death system (S2-C); the stand-in stops counting. */
  useDeathCounters(view: DeathCountersView): void {
    this.deaths = view;
    this.fallback = null;
  }
}

export interface ColonySystemOptions {
  ants: AntStore;
  rt: Runtime;
  nests: NestTable;
  stores: NestStores;
  ledger: ColonyLedger;
  book: ColonyBook;
  brood: BroodSystem;
}

export class ColonySystem implements System<World> {
  readonly id = SystemId.COLONY;
  /** Run the famine update and cannibalism at each window close (off only in a test). */
  famineInColonyPhase = true;

  readonly #o: ColonySystemOptions;
  readonly #potential: number;
  readonly #callow: number;
  readonly #nurseEnd: number;
  readonly #forageStart: number;
  readonly #rows: number;

  constructor(o: ColonySystemOptions) {
    this.#o = o;
    const sp = o.rt.species[o.rt.scenario.speciesIndex];
    if (sp === undefined) throw new Error('ColonySystem needs a living scenario with a species');
    this.#potential = sp.worker.lifespanPotentialTicks;
    this.#callow = sp.worker.callowTicks;
    this.#nurseEnd = sp.worker.nurseBiasEndTicks;
    this.#forageStart = sp.worker.forageBiasStartTicks;
    this.#rows = o.book.colonyCount;
  }

  run = (ctx: TickContext): void => {
    const tick = ctx.tick;
    if (tick % WINDOW_TICKS !== WINDOW_TICKS - 1) return;
    const o = this.#o;
    if (this.famineInColonyPhase) {
      for (let c = 0; c < this.#rows; c++) {
        o.brood.updateFamine(c, tick);
        o.brood.famineCannibalism(c, tick);
      }
    }
    this.#count(tick, o.book.fallback !== null);
    this.#queenAndOrphan(tick);
    this.#layBrake();
    if (tick % TICKS_PER_GAME_DAY === TICKS_PER_GAME_DAY - 1) this.#rollDay();
  };

  /**
   * Recount the census at `tick` without the death scan (a window close does this itself; tests
   * and hosts that edit the store by hand call it).
   */
  recount(tick: number): void {
    this.#count(tick, false);
    this.#queenAndOrphan(tick);
  }

  /**
   * D2.2 b: the laying brake of each colony, one EMA step per window close, from the census of
   * hungry larvae just taken and the sugar store against its target. The queen reads it at her
   * next evaluation. Also opens the next triage period.
   */
  #layBrake(): void {
    const { book, ledger, rt, nests, stores } = this.#o;
    const ct = rt.tuning.colony;
    for (let c = 0; c < this.#rows; c++) {
      ledger.triagePeriod[c] = 0;
      const nest = nests.nestOfColony(c);
      const bP = layBrakeQ16(
        book.get(c, Census.LARVAE_HUNGRY),
        book.get(c, Census.LARVAE),
        ct.layBrakeHungryStartQ16,
        ct.layBrakeHungryFullQ16,
        ct.layBrakeFloorQ16,
      );
      const buffer = book.allocation === null ? 0 : book.allocation.sugarBufferNg(c);
      const bS =
        nest < 0
          ? 65_536
          : sugarBrakeQ16(stores.amount(nest, Nutrient.SUGAR), buffer, ct.layBrakeSugarStoreQ16);
      ledger.brakeQ16[c] = emaStep(
        ledger.brakeQ16[c] as number,
        bP < bS ? bP : bS,
        WINDOW_TICKS,
        ct.queenLayingSatietyWindowTicks,
      );
    }
  }

  #rollDay(): void {
    const { book, ledger } = this.#o;
    for (let c = 0; c < this.#rows; c++) {
      book.prevLaid[c] = (ledger.eggsLaid[c] as number) - (book.dayLaid0[c] as number);
      book.prevEclosed[c] = (ledger.eclosed[c] as number) - (book.dayEclosed0[c] as number);
      book.dayLaid0[c] = ledger.eggsLaid[c] as number;
      book.dayEclosed0[c] = ledger.eclosed[c] as number;
    }
    book.fallback?.rollDay();
    book.troph?.rollDay();
  }

  #queenAndOrphan(tick: number): void {
    const { book, ledger, rt } = this.#o;
    const after = rt.tuning.colony.orphanAfterTicks;
    for (let c = 0; c < this.#rows; c++) {
      const lost =
        ledger.queenState[c] === QueenState.DEAD &&
        (tick - (ledger.queenLostTick[c] as number)) >>> 0 >= after;
      book.orphan[c] = lost ? 1 : 0;
    }
  }

  /** One pass over the store: the census of every colony, and (optionally) the death scan. */
  #count(tick: number, scanDeaths: boolean): void {
    const { ants, book, rt, brood } = this.#o;
    const cols = ants.cols;
    const { flags, kind, colony, layer, task, crop, reserve, carriedType, carriedAmount } = cols;
    const { birthTick, broodStage, broodFed, taskState, taskTimer, deathTick, deathCause } = cols;
    const rows = this.#rows;
    const census = book.census;
    census.fill(0);
    const stallLimit = rt.species[rt.scenario.speciesIndex]?.brood.larvaStallLimitTicks ?? 0;
    const fb = scanDeaths ? book.fallback : null;
    const windowStart = (tick - (WINDOW_TICKS - 1)) >>> 0;
    const potential = this.#potential;
    for (let i = 0, hwm = ants.hwm; i < hwm; i++) {
      const f = flags[i] as number;
      if ((f & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
      const c = colony[i] as number;
      if (c >= rows) continue;
      const base = c * CENSUS_STRIDE;
      const k = kind[i] as number;
      if (k === Kind.WORKER) {
        census[base + Census.WORKERS]!++;
        const nest = (layer[i] as number) !== 0;
        if (nest) {
          census[base + Census.NEST_WORKERS]!++;
          census[base + Census.NEST_CROP_NG]! += crop[i] as number;
        } else census[base + Census.WORKERS_OUTSIDE]!++;
        census[base + Census.CROP_NG]! += crop[i] as number;
        census[base + Census.RESERVE_NG]! += reserve[i] as number;
        if ((f & Flag.STARVING) !== 0) census[base + Census.WORKERS_STARVING]!++;
        const ct = carriedType[i] as number;
        if (ct !== Carried.NONE) {
          census[base + Census.CARRYING]!++;
          if (ct === Carried.SUGAR_LOAD)
            census[base + Census.CARRIED_SUGAR_NG]! += carriedAmount[i] as number;
          else if (ct === Carried.PREY_LOAD || ct === Carried.PREY_PORTION)
            census[base + Census.CARRIED_PREY_NG]! += carriedAmount[i] as number;
        }
        const t = task[i] as number;
        census[base + Census.TASK_FIRST + (t < TASK_WORDS ? t : 0)]!++;
        const age = (tick - (birthTick[i] as number)) >>> 0;
        const band =
          age < this.#callow ? 0 : age < this.#nurseEnd ? 1 : age < this.#forageStart ? 2 : 3;
        census[base + Census.BAND_FIRST + band]!++;
        const d = Math.floor((age * DECILES) / potential);
        census[base + Census.DECILE_FIRST + (d < DECILES ? d : DECILES - 1)]!++;
      } else if (k === Kind.BROOD) {
        census[base + Census.BROOD]!++;
        const s = broodStage[i] as number;
        if (s === 0) census[base + Census.EGGS]!++;
        else if (s === 1) {
          census[base + Census.LARVAE]!++;
          census[base + Census.BROOD_FED_NG]! += broodFed[i] as number;
          if (brood.hungry(i)) census[base + Census.LARVAE_HUNGRY]!++;
          if ((taskTimer[i] as number) >= stallLimit) census[base + Census.LARVAE_STALLED]!++;
        } else census[base + Census.PUPAE]!++;
      } else if (k === Kind.QUEEN) {
        census[base + Census.QUEENS]!++;
        census[base + Census.QUEEN_FED_NG]! += broodFed[i] as number;
        census[base + Census.QUEEN_RESERVE_NG]! += reserve[i] as number;
        census[base + Census.QUEEN_AGE_TICKS] = (tick - (birthTick[i] as number)) >>> 0;
      } else if (k === Kind.CORPSE) {
        census[base + Census.CORPSES]!++;
        const ts = taskState[i] as number;
        if (layer[i] === 0) census[base + Census.CORPSES_SURFACE]!++;
        else if (ts === CORPSE_CUE) census[base + Census.CORPSES_CUE]!++;
        else if (ts === CORPSE_MIDDEN) census[base + Census.CORPSES_MIDDEN]!++;
        if (fb !== null && ((deathTick[i] as number) - windowStart) >>> 0 < WINDOW_TICKS) {
          const cause = deathCause[i] as number;
          fb.recordAdult(c, cause, cause === DeathCause.STARVATION && layer[i] === 0);
        }
      }
    }
    this.#targets();
  }

  /** Store targets: `storeBufferTicks` of demand (ADR-008 a.4: indicative, for the panel). */
  #targets(): void {
    const { book, ledger, rt } = this.#o;
    const sp = rt.species[rt.scenario.speciesIndex];
    if (sp === undefined) return;
    const ct = rt.tuning.colony;
    const buffer = ct.storeBufferTicks;
    const day = TICKS_PER_GAME_DAY;
    const workerSugarDay = Math.floor((sp.worker.restNgPerTickQ8 * day) / 256);
    const queenSugarDay = Math.floor(
      (sp.queenRestCostQ12 * Math.floor(day / ct.physiologyPeriodTicks)) / 4096,
    );
    const larvaSugarDay = Math.floor((sp.brood.larvaSugarPerWorkerNg * day) / sp.brood.larvaTicks);
    const larvaPreyDay = Math.floor((sp.brood.proteinPerWorkerNg * day) / sp.brood.larvaTicks);
    for (let c = 0; c < this.#rows; c++) {
      const w = book.get(c, Census.WORKERS);
      const larvae = book.get(c, Census.LARVAE);
      const queens = book.get(c, Census.QUEENS);
      const sugarDay = w * workerSugarDay + queens * queenSugarDay + larvae * larvaSugarDay;
      const layPerDay = Math.floor(ledger.eggsPerGameDay(c));
      const preyDay = larvae * larvaPreyDay + layPerDay * sp.queen.proteinPerEggNg;
      book.census[c * CENSUS_STRIDE + Census.TARGET_SUGAR_NG] = Math.floor(
        (sugarDay * buffer) / day,
      );
      book.census[c * CENSUS_STRIDE + Census.TARGET_PREY_NG] = Math.floor((preyDay * buffer) / day);
    }
  }
}

/**
 * Hash section COLONY (tag 5) of a living colony: the M0 delivery stats first (the same words as
 * the toy section), then the queen ledger, the book and the stores' load counters.
 */
export function livingColonySection(
  stats: ColonyStats,
  ledger: ColonyLedger,
  book: ColonyBook,
  stores: NestStores,
): StateSection {
  return {
    tag: HashTag.COLONY,
    version: 1,
    wordCount: () =>
      1 +
      stats.colonyCount +
      LEDGER_WORDS_PER_COLONY * ledger.colonyCount +
      2 * book.census.length +
      5 * book.colonyCount +
      stores.loads.length +
      (book.fallback?.wordCount() ?? 0),
    write(h: WordSink) {
      h.word(stats.colonyCount);
      for (let c = 0; c < stats.colonyCount; c++) h.word(stats.foodDelivered[c] as number);
      writeLedger(ledger, h);
      for (let k = 0; k < book.census.length; k++) amount64Words(h, book.census[k] as number);
      for (let c = 0; c < book.colonyCount; c++) {
        h.word(book.dayLaid0[c] as number);
        h.word(book.dayEclosed0[c] as number);
        h.word(book.prevLaid[c] as number);
        h.word(book.prevEclosed[c] as number);
        h.word(book.orphan[c] as number);
      }
      for (let k = 0; k < stores.loads.length; k++) h.word(stores.loads[k] as number);
      book.fallback?.write(h);
    },
    read(src: WordSource) {
      if (src.word() !== stats.colonyCount) throw new Error('save has another colony count');
      for (let c = 0; c < stats.colonyCount; c++) stats.foodDelivered[c] = src.word() | 0;
      readLedger(ledger, src);
      for (let k = 0; k < book.census.length; k++) book.census[k] = amount64Read(src);
      for (let c = 0; c < book.colonyCount; c++) {
        book.dayLaid0[c] = src.word();
        book.dayEclosed0[c] = src.word();
        book.prevLaid[c] = src.word();
        book.prevEclosed[c] = src.word();
        book.orphan[c] = src.word();
      }
      for (let k = 0; k < stores.loads.length; k++) stores.loads[k] = src.word();
      book.fallback?.read(src);
    },
  };
}
