/**
 * Aggregates layout 3 (ADR-009 section 8.1): the words layout 3 adds to the colony block
 * (seeds and processing 160..167, nest and caste words 168..189, the EXPANSION policy target at
 * 143) and the per-nest block at words 256..447 (16 rows of 12 words). Word indices of the
 * colony block are the `Agg` constants; the per-nest rows are addressed through `NestRowWord`.
 * Words 0..199 keep their layout 2 meaning (see `aggregates-v2.ts`); with several nests they are
 * sums over the colony's active nests.
 *
 * Decisions (ADR silent): the EXPANSION policy target goes to word 143, the unused word between
 * the target block (136..142) and the effective-bias block (144..151); a row with `LAYER` 0 is an
 * unused row, and rows are indexed by nest row, not packed, so a nest keeps its row for life.
 */
import { Agg } from './snapshot-layout.ts';
import { MAX_NESTS } from './world-objects.ts';

/** Words per per-nest row. */
export const NEST_ROW_WORDS = 12;
/** First word of the per-nest block. */
export const NEST_BLOCK_OFFSET = Agg.NEST_BLOCK_FIRST;
/** Rows in the block (equals `MAX_NESTS`). */
export const NEST_BLOCK_ROWS = MAX_NESTS;

/** Offsets inside one row. */
export const NestRowWord = {
  /** 0 = unused row, else the nest's layer id. */
  LAYER: 0,
  FLAGS: 1,
  WORKERS_INSIDE: 2,
  QUEENS: 3,
  BROOD: 4,
  STORE_SUGAR_UG: 5,
  STORE_PREY_UG: 6,
  STORE_SEED_UG: 7,
  TARGET_SUGAR_UG: 8,
  TARGET_PREY_UG: 9,
  TARGET_SEED_UG: 10,
  CORPSES_CUE: 11,
} as const;

/** `NestRowWord.FLAGS` bits. */
export const NestRowFlag = { ACTIVE: 1, QUEEN_PRESENT: 2, FOUNDING: 4, ORPHAN: 8 } as const;

export interface NestRow {
  /** Nest row index 0..15. */
  index: number;
  layer: number;
  flags: number;
  workersInside: number;
  queens: number;
  brood: number;
  storeSugarUg: number;
  storePreyUg: number;
  storeSeedUg: number;
  targetSugarUg: number;
  targetPreyUg: number;
  targetSeedUg: number;
  corpsesCue: number;
}

/** First word of nest row `index`. */
export function nestRowOffset(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= NEST_BLOCK_ROWS)
    throw new Error(`nest row ${index} out of range`);
  return NEST_BLOCK_OFFSET + index * NEST_ROW_WORDS;
}

export function readNestRow(agg: Int32Array, index: number): NestRow {
  const at = nestRowOffset(index);
  const w = (k: number): number => agg[at + k] as number;
  return {
    index,
    layer: w(NestRowWord.LAYER),
    flags: w(NestRowWord.FLAGS),
    workersInside: w(NestRowWord.WORKERS_INSIDE),
    queens: w(NestRowWord.QUEENS),
    brood: w(NestRowWord.BROOD),
    storeSugarUg: w(NestRowWord.STORE_SUGAR_UG),
    storePreyUg: w(NestRowWord.STORE_PREY_UG),
    storeSeedUg: w(NestRowWord.STORE_SEED_UG),
    targetSugarUg: w(NestRowWord.TARGET_SUGAR_UG),
    targetPreyUg: w(NestRowWord.TARGET_PREY_UG),
    targetSeedUg: w(NestRowWord.TARGET_SEED_UG),
    corpsesCue: w(NestRowWord.CORPSES_CUE),
  };
}

/** Write a row (all 12 words; `row.index` selects the row). */
export function writeNestRow(agg: Int32Array, row: NestRow): void {
  const at = nestRowOffset(row.index);
  agg[at + NestRowWord.LAYER] = row.layer;
  agg[at + NestRowWord.FLAGS] = row.flags;
  agg[at + NestRowWord.WORKERS_INSIDE] = row.workersInside;
  agg[at + NestRowWord.QUEENS] = row.queens;
  agg[at + NestRowWord.BROOD] = row.brood;
  agg[at + NestRowWord.STORE_SUGAR_UG] = row.storeSugarUg;
  agg[at + NestRowWord.STORE_PREY_UG] = row.storePreyUg;
  agg[at + NestRowWord.STORE_SEED_UG] = row.storeSeedUg;
  agg[at + NestRowWord.TARGET_SUGAR_UG] = row.targetSugarUg;
  agg[at + NestRowWord.TARGET_PREY_UG] = row.targetPreyUg;
  agg[at + NestRowWord.TARGET_SEED_UG] = row.targetSeedUg;
  agg[at + NestRowWord.CORPSES_CUE] = row.corpsesCue;
}

/** Zero one row (the row becomes unused). */
export function clearNestRow(agg: Int32Array, index: number): void {
  const at = nestRowOffset(index);
  agg.fill(0, at, at + NEST_ROW_WORDS);
}

/** All used rows (`LAYER` not 0), in row order. */
export function readNestBlock(agg: Int32Array): NestRow[] {
  const out: NestRow[] = [];
  for (let i = 0; i < NEST_BLOCK_ROWS; i++) {
    if (agg[NEST_BLOCK_OFFSET + i * NEST_ROW_WORDS + NestRowWord.LAYER] !== 0)
      out.push(readNestRow(agg, i));
  }
  return out;
}

/** Layout 3 additions to the colony block (words 143 and 160..189). */
export interface ColonyPanelV3 {
  storeSeedUg: number;
  targetSeedUg: number;
  carriedSeedUg: number;
  loadsSeedCum: number;
  loadMultiplierSeed: number;
  seedOpenedUgCum: number;
  processYieldSugarUgCum: number;
  processYieldPreyUgCum: number;
  nestCount: number;
  nestsFoundedCum: number;
  nestsAbandonedCum: number;
  workersRelocating: number;
  queensRearedCum: number;
  /** Biome temperature x 256. */
  temperatureCQ8: number;
  /** Policy target of `PolicyKey.EXPANSION` (word 143). */
  policyTargetExpansion: number;
  /** Workers per caste index 0..7. */
  workersByCaste: number[];
  /** Larvae and pupae per destined caste index 0..7. */
  broodDestinedByCaste: number[];
}

const span = (a: Int32Array, from: number, to: number): number[] =>
  Array.from(a.subarray(from, to + 1));

export function readColonyPanelV3(agg: Int32Array): ColonyPanelV3 {
  const w = (i: number): number => agg[i] as number;
  return {
    storeSeedUg: w(Agg.STORE_SEED_UG),
    targetSeedUg: w(Agg.TARGET_SEED_UG),
    carriedSeedUg: w(Agg.CARRIED_SEED_UG),
    loadsSeedCum: w(Agg.LOADS_SEED_CUM),
    loadMultiplierSeed: w(Agg.LOAD_MULTIPLIER_SEED),
    seedOpenedUgCum: w(Agg.SEED_OPENED_UG_CUM),
    processYieldSugarUgCum: w(Agg.PROCESS_YIELD_SUGAR_UG_CUM),
    processYieldPreyUgCum: w(Agg.PROCESS_YIELD_PREY_UG_CUM),
    nestCount: w(Agg.NEST_COUNT),
    nestsFoundedCum: w(Agg.NESTS_FOUNDED_CUM),
    nestsAbandonedCum: w(Agg.NESTS_ABANDONED_CUM),
    workersRelocating: w(Agg.WORKERS_RELOCATING),
    queensRearedCum: w(Agg.QUEENS_REARED_CUM),
    temperatureCQ8: w(Agg.TEMPERATURE_CQ8),
    policyTargetExpansion: w(Agg.POLICY_TARGET_EXPANSION),
    workersByCaste: span(agg, Agg.WORKERS_BY_CASTE_FIRST, Agg.WORKERS_BY_CASTE_LAST),
    broodDestinedByCaste: span(
      agg,
      Agg.BROOD_DESTINED_BY_CASTE_FIRST,
      Agg.BROOD_DESTINED_BY_CASTE_LAST,
    ),
  };
}

/** Write a (partial) layout 3 panel; other words are untouched, missing array entries write 0. */
export function writeColonyPanelV3(out: Int32Array, p: Partial<ColonyPanelV3>): void {
  const s = (i: number, v: number | undefined): void => {
    if (v !== undefined) out[i] = v | 0;
  };
  s(Agg.STORE_SEED_UG, p.storeSeedUg);
  s(Agg.TARGET_SEED_UG, p.targetSeedUg);
  s(Agg.CARRIED_SEED_UG, p.carriedSeedUg);
  s(Agg.LOADS_SEED_CUM, p.loadsSeedCum);
  s(Agg.LOAD_MULTIPLIER_SEED, p.loadMultiplierSeed);
  s(Agg.SEED_OPENED_UG_CUM, p.seedOpenedUgCum);
  s(Agg.PROCESS_YIELD_SUGAR_UG_CUM, p.processYieldSugarUgCum);
  s(Agg.PROCESS_YIELD_PREY_UG_CUM, p.processYieldPreyUgCum);
  s(Agg.NEST_COUNT, p.nestCount);
  s(Agg.NESTS_FOUNDED_CUM, p.nestsFoundedCum);
  s(Agg.NESTS_ABANDONED_CUM, p.nestsAbandonedCum);
  s(Agg.WORKERS_RELOCATING, p.workersRelocating);
  s(Agg.QUEENS_REARED_CUM, p.queensRearedCum);
  s(Agg.TEMPERATURE_CQ8, p.temperatureCQ8);
  s(Agg.POLICY_TARGET_EXPANSION, p.policyTargetExpansion);
  if (p.workersByCaste !== undefined)
    for (let k = 0; k < 8; k++) out[Agg.WORKERS_BY_CASTE_FIRST + k] = p.workersByCaste[k] ?? 0;
  if (p.broodDestinedByCaste !== undefined)
    for (let k = 0; k < 8; k++)
      out[Agg.BROOD_DESTINED_BY_CASTE_FIRST + k] = p.broodDestinedByCaste[k] ?? 0;
}
