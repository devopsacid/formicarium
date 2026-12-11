/**
 * Runtime tuning: the data file converted once at load to integers (ticks, pu, BAM, Q16) and
 * float32 values (ADR-001 and ADR-002). No conversion happens inside a tick.
 */
import { TUNING, type Tuning } from '@formicarium/data';
import { buildEvaporation, type EvaporationTable } from '../detmath/evap.ts';
import { behaviourTicks } from '../time.ts';
import type { TimeBasis } from './convert.ts';
import { loadColonyTuning, type RuntimeColonyTuning } from './colony-tuning.ts';
import { loadNestTuning, type RuntimeNestTuning } from './nest-tuning.ts';

const PU_PER_CM = 256;

export interface RuntimeFieldType {
  typeId: number;
  halfLifeTicks: number;
  evap: EvaporationTable;
  diffusionD: number;
  floor: number;
  chunkFreeSum: number;
  max: number;
  brushMax: number;
  /** A border cell at or above this value spreads at least `floor` into the next chunk. */
  borderAllocMin: number;
}

export interface RuntimeAnt {
  speedUnits: number;
  /** Antenna reach as a "speed" argument of `dispX`/`dispY` (1/4096 cm). */
  antennaReachUnits: number;
  searchTurnNoiseBam: number;
  searchMaxTicks: number;
  followTurnBam: number;
  followGain: number;
  followNoiseBam: number;
  followHomewardLimitBam: number;
  followDetect: number;
  trailLossBaseQ16: number;
  trailLossHalf: number;
  foodDeposit: number;
  foodDepositFadeTicks: number;
  foodDepositMinQ8: number;
  homeDeposit: number;
  /** Squared range in pu^2 within which the home marker is laid. */
  homeDepositRangeSq: number;
  returnTurnMaxBam: number;
  returnNoiseBam: number;
  /** Straight walkers re-steer every this many ticks (1 = every tick); dt-scaled when they do. */
  walkerSteerCadenceTicks: number;
  returnMarkerTurnBam: number;
  homeMarkerMin: number;
  entranceRadiusPu: number;
  nestReenterAfterTicks: number;
  loadUnits: number;
  /**
   * Food trail only for a load of at least this Q8 share of a full one (numbers file 20.2). The
   * M2 value of `nest.climate`; `loadRuntime` sets 0 (off) for a scenario outside the M2 bundle.
   */
  forageTrailMinLoadQ8: number;
  /** LEAVE/UNLOAD field-steer cadence in a nest with several rooms; `loadRuntime` sets 1 outside the M2 bundle. */
  nestFieldSteerCadenceTicks: number;
  noEntryTurnBam: number;
  noEntryMin: number;
  emptyPileNoEntry: number;
  idleLeaveQ16: number;
  recruitLeaveQ16: number;
  recruitSenseRadiusPu: number;
  recruitMin: number;
  crowdThresholdAnts: number;
  crowdSpeedQ8: number;
  /** `sqrtDtQ8[dt] = round(256 * sqrt(dt))`, dt 0..5: noise scale for multi-tick steps. */
  sqrtDtQ8: Int32Array;
}

export interface RuntimeTuning {
  chunkCap: number;
  diffusionPeriodTicks: number;
  /** Protocol type ids of the configured field types, ascending. */
  fieldTypeIds: readonly number[];
  fields: { foodTrail: RuntimeFieldType; home: RuntimeFieldType; noEntry: RuntimeFieldType };
  ant: RuntimeAnt;
  /** The living-colony parameters (ADR-008); unused by toy scenarios. */
  colony: RuntimeColonyTuning;
  /** The M2 nest sections (ADR-006); unused by scenarios without a soil block. */
  nest: RuntimeNestTuning;
}

const q16 = (p: number): number => Math.round(p * 65536);

export function fieldType(t: Tuning['fields']['types']['foodTrail']): RuntimeFieldType {
  const diffusionD = Math.fround(t.diffusionD);
  const floor = Math.fround(t.floorUnits);
  const halfLifeTicks = behaviourTicks(t.halfLifeS);
  return {
    typeId: t.typeId,
    halfLifeTicks,
    evap: buildEvaporation(halfLifeTicks),
    diffusionD,
    floor,
    chunkFreeSum: Math.fround(t.chunkFreeSumUnits),
    max: Math.fround(t.maxUnits),
    brushMax: Math.fround(t.brushMaxDepositUnits),
    borderAllocMin: diffusionD > 0 ? Math.fround(floor / diffusionD) : 3.4e38,
  };
}

export function loadTuning(t: Tuning = TUNING, basis?: TimeBasis): RuntimeTuning {
  const a = t.ant;
  const f = t.fields.types;
  const sqrtDtQ8 = new Int32Array(6);
  for (let dt = 0; dt < 6; dt++) {
    // round(256 * sqrt(dt)) = round(sqrt(dt * 65536)), integer square root with rounding
    const n = dt * 65536;
    let r = Math.floor(Math.sqrt(n));
    if (r * r > n) r--;
    if ((r + 1) * (r + 1) - n <= n - r * r) r++;
    sqrtDtQ8[dt] = r;
  }
  return {
    chunkCap: t.fields.chunkCap,
    diffusionPeriodTicks: t.fields.diffusionPeriodTicks,
    fieldTypeIds: [f.foodTrail.typeId, f.home.typeId, f.noEntry.typeId].sort((x, y) => x - y),
    fields: {
      foodTrail: fieldType(f.foodTrail),
      home: fieldType(f.home),
      noEntry: fieldType(f.noEntry),
    },
    ant: {
      speedUnits: Math.round((a.speedCmS * 4096) / 10),
      antennaReachUnits: Math.round(a.antennaReachCm * 4096),
      searchTurnNoiseBam: a.searchTurnNoiseBam,
      searchMaxTicks: behaviourTicks(a.searchMaxS),
      followTurnBam: a.followTurnBam,
      followGain: a.followGain,
      followNoiseBam: a.followNoiseBam,
      followHomewardLimitBam: a.followHomewardLimitBam,
      followDetect: a.followDetectUnits,
      trailLossBaseQ16: q16(a.trailLossBaseProb),
      trailLossHalf: a.trailLossHalfUnits,
      foodDeposit: a.foodDepositUnits,
      foodDepositFadeTicks: behaviourTicks(a.foodDepositFadeS),
      foodDepositMinQ8: Math.round(a.foodDepositMinFraction * 256),
      homeDeposit: a.homeDepositUnits,
      homeDepositRangeSq: a.homeDepositRangeCm * PU_PER_CM * (a.homeDepositRangeCm * PU_PER_CM),
      returnTurnMaxBam: a.returnTurnMaxBam,
      returnNoiseBam: a.returnNoiseBam,
      walkerSteerCadenceTicks: a.walkerSteerCadenceTicks,
      returnMarkerTurnBam: a.returnMarkerTurnBam,
      homeMarkerMin: a.homeMarkerMinUnits,
      entranceRadiusPu: Math.round(a.entranceRadiusCm * PU_PER_CM),
      nestReenterAfterTicks: behaviourTicks(a.nestReenterAfterS),
      loadUnits: a.loadUnits,
      forageTrailMinLoadQ8: Math.round(t.climate.forageTrailMinLoadFraction * 256),
      nestFieldSteerCadenceTicks: t.climate.nestFieldSteerCadenceTicks,
      noEntryTurnBam: a.noEntryTurnBam,
      noEntryMin: a.noEntryMinUnits,
      emptyPileNoEntry: a.emptyPileNoEntryUnits,
      idleLeaveQ16: q16(a.idleLeaveProb),
      recruitLeaveQ16: q16(a.recruitLeaveProb),
      recruitSenseRadiusPu: Math.round(a.recruitSenseRadiusCm * PU_PER_CM),
      recruitMin: a.recruitMinUnits,
      crowdThresholdAnts: a.crowdThresholdAnts,
      crowdSpeedQ8: Math.round(a.crowdSpeedFraction * 256),
      sqrtDtQ8,
    },
    colony: loadColonyTuning(t),
    nest: loadNestTuning(t, basis),
  };
}
