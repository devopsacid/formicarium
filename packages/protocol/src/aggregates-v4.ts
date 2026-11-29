/**
 * Aggregates layout 4 (ADR-006 section 11.4): the nest-building words 448..470 (player colony,
 * summed over its nests; `Agg.CELLS_DUG_CUM` and following) with a panel reader and writer, and
 * the founding states of ADR-006 section 8 that word 463 carries. Words 471..511 are reserved.
 */
import { Agg } from './snapshot-layout.ts';

/** Queen founding state, word `Agg.FOUNDING_STATE` (ADR-006 section 8). 6 = the run has ended. */
export const FoundingState = {
  LANDED: 0,
  WALKING: 1,
  DIGGING: 2,
  SEALED: 3,
  NANITICS: 4,
  OPEN: 5,
  ENDED: 6,
} as const;
export type FoundingState = (typeof FoundingState)[keyof typeof FoundingState];

/** First and last word of the layout 4 block. */
export const NEST_BUILD_WORD_FIRST = Agg.CELLS_DUG_CUM;
export const NEST_BUILD_WORD_LAST = Agg.INFECTED_COUNT;
export const NEST_BUILD_WORDS = NEST_BUILD_WORD_LAST - NEST_BUILD_WORD_FIRST + 1; // 23

export interface NestBuildPanel {
  cellsDugCum: number;
  grainsDugCum: number;
  grainsOnMound: number;
  digMarkedCells: number;
  /** Nest area, cm2. */
  airCells: number;
  roomCount: number;
  entrancesOpen: number;
  entrancesSealed: number;
  deepestCm: number;
  collapsesCum: number;
  cellsCollapsedCum: number;
  buriedCum: number;
  floodedCells: number;
  groundwaterDepthCm: number;
  rainActive: number;
  foundingState: number;
  runEndCause: number;
  naniticsEclosed: number;
  co2MaxQ8: number;
  broodRoomTemperatureCQ8: number;
  soilCarriers: number;
  broodCarried: number;
  infectedCount: number;
}

export function readNestBuildPanel(agg: Int32Array): NestBuildPanel {
  const w = (i: number): number => agg[i] as number;
  return {
    cellsDugCum: w(Agg.CELLS_DUG_CUM),
    grainsDugCum: w(Agg.GRAINS_DUG_CUM),
    grainsOnMound: w(Agg.GRAINS_ON_MOUND),
    digMarkedCells: w(Agg.DIG_MARKED_CELLS),
    airCells: w(Agg.AIR_CELLS),
    roomCount: w(Agg.ROOM_COUNT),
    entrancesOpen: w(Agg.ENTRANCES_OPEN),
    entrancesSealed: w(Agg.ENTRANCES_SEALED),
    deepestCm: w(Agg.DEEPEST_CM),
    collapsesCum: w(Agg.COLLAPSES_CUM),
    cellsCollapsedCum: w(Agg.CELLS_COLLAPSED_CUM),
    buriedCum: w(Agg.BURIED_CUM),
    floodedCells: w(Agg.FLOODED_CELLS),
    groundwaterDepthCm: w(Agg.GROUNDWATER_DEPTH_CM),
    rainActive: w(Agg.RAIN_ACTIVE),
    foundingState: w(Agg.FOUNDING_STATE),
    runEndCause: w(Agg.RUN_END_CAUSE),
    naniticsEclosed: w(Agg.NANITICS_ECLOSED),
    co2MaxQ8: w(Agg.CO2_MAX_Q8),
    broodRoomTemperatureCQ8: w(Agg.BROOD_ROOM_TEMPERATURE_CQ8),
    soilCarriers: w(Agg.SOIL_CARRIERS),
    broodCarried: w(Agg.BROOD_CARRIED),
    infectedCount: w(Agg.INFECTED_COUNT),
  };
}

/** Write a (partial) panel; absent fields leave their word untouched. */
export function writeNestBuildPanel(out: Int32Array, p: Partial<NestBuildPanel>): void {
  const s = (i: number, v: number | undefined): void => {
    if (v !== undefined) out[i] = v | 0;
  };
  s(Agg.CELLS_DUG_CUM, p.cellsDugCum);
  s(Agg.GRAINS_DUG_CUM, p.grainsDugCum);
  s(Agg.GRAINS_ON_MOUND, p.grainsOnMound);
  s(Agg.DIG_MARKED_CELLS, p.digMarkedCells);
  s(Agg.AIR_CELLS, p.airCells);
  s(Agg.ROOM_COUNT, p.roomCount);
  s(Agg.ENTRANCES_OPEN, p.entrancesOpen);
  s(Agg.ENTRANCES_SEALED, p.entrancesSealed);
  s(Agg.DEEPEST_CM, p.deepestCm);
  s(Agg.COLLAPSES_CUM, p.collapsesCum);
  s(Agg.CELLS_COLLAPSED_CUM, p.cellsCollapsedCum);
  s(Agg.BURIED_CUM, p.buriedCum);
  s(Agg.FLOODED_CELLS, p.floodedCells);
  s(Agg.GROUNDWATER_DEPTH_CM, p.groundwaterDepthCm);
  s(Agg.RAIN_ACTIVE, p.rainActive);
  s(Agg.FOUNDING_STATE, p.foundingState);
  s(Agg.RUN_END_CAUSE, p.runEndCause);
  s(Agg.NANITICS_ECLOSED, p.naniticsEclosed);
  s(Agg.CO2_MAX_Q8, p.co2MaxQ8);
  s(Agg.BROOD_ROOM_TEMPERATURE_CQ8, p.broodRoomTemperatureCQ8);
  s(Agg.SOIL_CARRIERS, p.soilCarriers);
  s(Agg.BROOD_CARRIED, p.broodCarried);
  s(Agg.INFECTED_COUNT, p.infectedCount);
}

/** True while a founding queen's nest is in states 1..4 (the nest row `FOUNDING` flag, ADR-006 section 11.4). */
export function isFoundingStateActive(state: number): boolean {
  return state >= FoundingState.WALKING && state <= FoundingState.NANITICS;
}
