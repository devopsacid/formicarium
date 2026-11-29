/**
 * Aggregates layout 2: typed read and write of the colony panel block (ADR-008 section i.2 and
 * i.6). Word indices are the `Agg` constants in `snapshot-layout.ts`; this file adds the enums
 * those words use and a decoded `ColonyPanel` view so UI lanes never hard-code an index.
 *
 * The block describes the colony in word `Agg.PANEL_COLONY` (colony 0 in M1). All values are
 * Int32; "Ug" is micrograms; "Q8" is value x 256. Words the ADR marks reserved are 0.
 */
import { Agg } from './snapshot-layout.ts';

/** Nutrient ids on the wire (world objects piles, inspect `carriedType` aside). Fixed forever. */
export const Nutrient = { SUGAR: 0, PREY: 1 } as const;
export type Nutrient = (typeof Nutrient)[keyof typeof Nutrient];

/** `Agg.COLONY_FLAGS` bits. */
export const ColonyFlag = {
  LIVING_MODEL: 1,
  QUEEN_ALIVE: 2,
  FAMINE: 4,
  QUEEN_ABSENT: 8,
} as const;

/** `Agg.QUEEN_STATE` values. */
export const QueenState = { NONE: 0, ALIVE: 1, DEAD: 2 } as const;
export type QueenState = (typeof QueenState)[keyof typeof QueenState];

/** Task ids (ADR-008 section e.1), fixed forever. Index into `TASK_COUNT`. */
export const TaskId = {
  IDLE: 0,
  FORAGE: 1,
  NURSE: 2,
  UNDERTAKE: 3,
  GUARD: 4,
  DIG: 5,
  STORE: 6,
  SCOUT: 7,
  FIGHT: 8,
} as const;
export type TaskId = (typeof TaskId)[keyof typeof TaskId];
/** Words in `TASK_COUNT` (task ids 0..7; id 8 is reserved and has no counter in layout 2). */
export const TASK_COUNT_WORDS = 8;

/** Death cause ids (ADR-008 section f.1), fixed forever; index into the `DEATHS` words. */
export const DeathCause = {
  NONE: 0,
  STARVATION: 1,
  AGE: 2,
  PREDATION: 3,
  COMBAT: 4,
  DROWNING: 5,
  HEAT: 6,
  COLD: 7,
  DISEASE: 8,
  CANNIBALISED: 9,
  TOXIN: 10,
  REMOVED: 11,
  OUTSIDE: 12,
  /** Layout 4 (ADR-006 section 9.1): buried by a collapse. */
  BURIED: 13,
} as const;
export type DeathCause = (typeof DeathCause)[keyof typeof DeathCause];
export const DEATH_CAUSE_COUNT = 16;

export const AGE_BAND_COUNT = 4;
export const AGE_DECILE_COUNT = 10;
export const LANE_COUNT = 8;

export interface ColonyPanel {
  colony: number;
  flags: number;
  gameDay: number;
  workersOutside: number;
  workers: number;
  queens: number;
  brood: number;
  corpses: number;
  /** Workers by absolute age band: callow, nurse, middle, forager. */
  ageBands: [number, number, number, number];
  /** Workers per task id 0..7. */
  taskCount: number[];
  /** Workers per tenth of the potential lifespan. */
  ageDecile: number[];
  workersStarving: number;
  meanCropFillQ8: number;
  eggs: number;
  larvae: number;
  pupae: number;
  larvaeHungry: number;
  larvaeStalled: number;
  storeSugarUg: number;
  storePreyUg: number;
  cropsSugarUg: number;
  reservesSugarUg: number;
  carriedSugarUg: number;
  carriedPreyUg: number;
  broodPreyUg: number;
  queenPreyUg: number;
  targetSugarUg: number;
  targetPreyUg: number;
  eggsLaidCum: number;
  eclosedCum: number;
  adultDeathsCum: number;
  broodDeathsCum: number;
  deathsCum: number[];
  prevDay: { eggsLaid: number; eclosed: number; adultDeaths: number; broodDeaths: number };
  prevDayDeaths: number[];
  queen: {
    state: QueenState;
    reserveQ8: number;
    satietyQ8: number;
    layRatePerGameDay: number;
    ageGameDays: number;
  };
  stimulusQ8: number[];
  /** Policy targets by `PolicyKey` id 0..6. */
  policyTarget: number[];
  policyBiasEffQ8: number[];
  corpsesCue: number;
  corpsesMidden: number;
  corpsesSurface: number;
  starveDeathsSurfaceCum: number;
  loadsSugarCum: number;
  loadsPreyCum: number;
  loadMultiplierSugar: number;
  loadMultiplierPrey: number;
}

const range = (a: Int32Array, from: number, to: number): number[] =>
  Array.from(a.subarray(from, to + 1));

/** Decode the colony panel block of an aggregates array (offset 0 of `agg`). */
export function readColonyPanel(agg: Int32Array): ColonyPanel {
  const w = (i: number): number => agg[i] as number;
  return {
    colony: w(Agg.PANEL_COLONY),
    flags: w(Agg.COLONY_FLAGS),
    gameDay: w(Agg.GAME_DAY),
    workersOutside: w(Agg.WORKERS_OUTSIDE),
    workers: w(Agg.WORKERS),
    queens: w(Agg.QUEENS),
    brood: w(Agg.BROOD),
    corpses: w(Agg.CORPSES),
    ageBands: [w(Agg.AGE_CALLOW), w(Agg.AGE_NURSE), w(Agg.AGE_MIDDLE), w(Agg.AGE_FORAGER)],
    taskCount: range(agg, Agg.TASK_COUNT_FIRST, Agg.TASK_COUNT_LAST),
    ageDecile: range(agg, Agg.AGE_DECILE_FIRST, Agg.AGE_DECILE_LAST),
    workersStarving: w(Agg.WORKERS_STARVING),
    meanCropFillQ8: w(Agg.MEAN_CROP_FILL_Q8),
    eggs: w(Agg.EGGS),
    larvae: w(Agg.LARVAE),
    pupae: w(Agg.PUPAE),
    larvaeHungry: w(Agg.LARVAE_HUNGRY),
    larvaeStalled: w(Agg.LARVAE_STALLED),
    storeSugarUg: w(Agg.STORE_SUGAR_UG),
    storePreyUg: w(Agg.STORE_PREY_UG),
    cropsSugarUg: w(Agg.CROPS_SUGAR_UG),
    reservesSugarUg: w(Agg.RESERVES_SUGAR_UG),
    carriedSugarUg: w(Agg.CARRIED_SUGAR_UG),
    carriedPreyUg: w(Agg.CARRIED_PREY_UG),
    broodPreyUg: w(Agg.BROOD_PREY_UG),
    queenPreyUg: w(Agg.QUEEN_PREY_UG),
    targetSugarUg: w(Agg.TARGET_SUGAR_UG),
    targetPreyUg: w(Agg.TARGET_PREY_UG),
    eggsLaidCum: w(Agg.EGGS_LAID_CUM),
    eclosedCum: w(Agg.ECLOSED_CUM),
    adultDeathsCum: w(Agg.ADULT_DEATHS_CUM),
    broodDeathsCum: w(Agg.BROOD_DEATHS_CUM),
    deathsCum: range(agg, Agg.DEATHS_CUM_FIRST, Agg.DEATHS_CUM_LAST),
    prevDay: {
      eggsLaid: w(Agg.PREV_DAY_EGGS_LAID),
      eclosed: w(Agg.PREV_DAY_ECLOSED),
      adultDeaths: w(Agg.PREV_DAY_ADULT_DEATHS),
      broodDeaths: w(Agg.PREV_DAY_BROOD_DEATHS),
    },
    prevDayDeaths: range(agg, Agg.PREV_DAY_DEATHS_FIRST, Agg.PREV_DAY_DEATHS_LAST),
    queen: {
      state: w(Agg.QUEEN_STATE) as QueenState,
      reserveQ8: w(Agg.QUEEN_RESERVE_Q8),
      satietyQ8: w(Agg.QUEEN_SATIETY_Q8),
      layRatePerGameDay: w(Agg.QUEEN_LAY_RATE_PER_GAME_DAY),
      ageGameDays: w(Agg.QUEEN_AGE_GAME_DAYS),
    },
    stimulusQ8: range(agg, Agg.STIMULUS_Q8_FIRST, Agg.STIMULUS_Q8_LAST),
    policyTarget: range(agg, Agg.POLICY_TARGET_FIRST, Agg.POLICY_TARGET_LAST),
    policyBiasEffQ8: range(agg, Agg.POLICY_BIAS_EFF_Q8_FIRST, Agg.POLICY_BIAS_EFF_Q8_LAST),
    corpsesCue: w(Agg.CORPSES_CUE),
    corpsesMidden: w(Agg.CORPSES_MIDDEN),
    corpsesSurface: w(Agg.CORPSES_SURFACE),
    starveDeathsSurfaceCum: w(Agg.STARVE_DEATHS_SURFACE_CUM),
    loadsSugarCum: w(Agg.LOADS_SUGAR_CUM),
    loadsPreyCum: w(Agg.LOADS_PREY_CUM),
    loadMultiplierSugar: w(Agg.LOAD_MULTIPLIER_SUGAR),
    loadMultiplierPrey: w(Agg.LOAD_MULTIPLIER_PREY),
  };
}

function put(out: Int32Array, first: number, last: number, values: readonly number[]): void {
  const n = last - first + 1;
  for (let k = 0; k < n; k++) out[first + k] = values[k] ?? 0;
}

/**
 * Write a (partial) panel into `out` words 27..159; the other words are untouched. Used by stub
 * backends and fixtures; the real sim writes the words itself. Missing array entries write 0.
 */
export function writeColonyPanel(out: Int32Array, p: Partial<ColonyPanel>): void {
  const s = (i: number, v: number | undefined): void => {
    if (v !== undefined) out[i] = v | 0;
  };
  s(Agg.PANEL_COLONY, p.colony);
  s(Agg.COLONY_FLAGS, p.flags);
  s(Agg.GAME_DAY, p.gameDay);
  s(Agg.WORKERS_OUTSIDE, p.workersOutside);
  s(Agg.WORKERS, p.workers);
  s(Agg.QUEENS, p.queens);
  s(Agg.BROOD, p.brood);
  s(Agg.CORPSES, p.corpses);
  if (p.ageBands !== undefined) put(out, Agg.AGE_CALLOW, Agg.AGE_FORAGER, p.ageBands);
  if (p.taskCount !== undefined) put(out, Agg.TASK_COUNT_FIRST, Agg.TASK_COUNT_LAST, p.taskCount);
  if (p.ageDecile !== undefined) put(out, Agg.AGE_DECILE_FIRST, Agg.AGE_DECILE_LAST, p.ageDecile);
  s(Agg.WORKERS_STARVING, p.workersStarving);
  s(Agg.MEAN_CROP_FILL_Q8, p.meanCropFillQ8);
  s(Agg.EGGS, p.eggs);
  s(Agg.LARVAE, p.larvae);
  s(Agg.PUPAE, p.pupae);
  s(Agg.LARVAE_HUNGRY, p.larvaeHungry);
  s(Agg.LARVAE_STALLED, p.larvaeStalled);
  s(Agg.STORE_SUGAR_UG, p.storeSugarUg);
  s(Agg.STORE_PREY_UG, p.storePreyUg);
  s(Agg.CROPS_SUGAR_UG, p.cropsSugarUg);
  s(Agg.RESERVES_SUGAR_UG, p.reservesSugarUg);
  s(Agg.CARRIED_SUGAR_UG, p.carriedSugarUg);
  s(Agg.CARRIED_PREY_UG, p.carriedPreyUg);
  s(Agg.BROOD_PREY_UG, p.broodPreyUg);
  s(Agg.QUEEN_PREY_UG, p.queenPreyUg);
  s(Agg.TARGET_SUGAR_UG, p.targetSugarUg);
  s(Agg.TARGET_PREY_UG, p.targetPreyUg);
  s(Agg.EGGS_LAID_CUM, p.eggsLaidCum);
  s(Agg.ECLOSED_CUM, p.eclosedCum);
  s(Agg.ADULT_DEATHS_CUM, p.adultDeathsCum);
  s(Agg.BROOD_DEATHS_CUM, p.broodDeathsCum);
  if (p.deathsCum !== undefined) put(out, Agg.DEATHS_CUM_FIRST, Agg.DEATHS_CUM_LAST, p.deathsCum);
  if (p.prevDay !== undefined) {
    out[Agg.PREV_DAY_EGGS_LAID] = p.prevDay.eggsLaid;
    out[Agg.PREV_DAY_ECLOSED] = p.prevDay.eclosed;
    out[Agg.PREV_DAY_ADULT_DEATHS] = p.prevDay.adultDeaths;
    out[Agg.PREV_DAY_BROOD_DEATHS] = p.prevDay.broodDeaths;
  }
  if (p.prevDayDeaths !== undefined)
    put(out, Agg.PREV_DAY_DEATHS_FIRST, Agg.PREV_DAY_DEATHS_LAST, p.prevDayDeaths);
  if (p.queen !== undefined) {
    out[Agg.QUEEN_STATE] = p.queen.state;
    out[Agg.QUEEN_RESERVE_Q8] = p.queen.reserveQ8;
    out[Agg.QUEEN_SATIETY_Q8] = p.queen.satietyQ8;
    out[Agg.QUEEN_LAY_RATE_PER_GAME_DAY] = p.queen.layRatePerGameDay;
    out[Agg.QUEEN_AGE_GAME_DAYS] = p.queen.ageGameDays;
  }
  if (p.stimulusQ8 !== undefined)
    put(out, Agg.STIMULUS_Q8_FIRST, Agg.STIMULUS_Q8_LAST, p.stimulusQ8);
  if (p.policyTarget !== undefined)
    put(out, Agg.POLICY_TARGET_FIRST, Agg.POLICY_TARGET_LAST, p.policyTarget);
  if (p.policyBiasEffQ8 !== undefined)
    put(out, Agg.POLICY_BIAS_EFF_Q8_FIRST, Agg.POLICY_BIAS_EFF_Q8_LAST, p.policyBiasEffQ8);
  s(Agg.CORPSES_CUE, p.corpsesCue);
  s(Agg.CORPSES_MIDDEN, p.corpsesMidden);
  s(Agg.CORPSES_SURFACE, p.corpsesSurface);
  s(Agg.STARVE_DEATHS_SURFACE_CUM, p.starveDeathsSurfaceCum);
  s(Agg.LOADS_SUGAR_CUM, p.loadsSugarCum);
  s(Agg.LOADS_PREY_CUM, p.loadsPreyCum);
  s(Agg.LOAD_MULTIPLIER_SUGAR, p.loadMultiplierSugar);
  s(Agg.LOAD_MULTIPLIER_PREY, p.loadMultiplierPrey);
}
