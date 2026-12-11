/**
 * The M2 tuning sections converted once at load (ADR-005 section 5, ADR-006 section 15): `soil`,
 * `dig`, `collapse`, `water`, `climate`, `founding`, `tunnel`. Names carry the runtime unit:
 * `...Cells` (1 cm), `...Pu`, `...Ticks`, `...Q8` (1.0 = 256), `...Q16`, `...Q32`. Diel hazards
 * are per physiology visit, diel rates per climate update.
 */
import type { Tuning } from '@formicarium/data';
import {
  behaviourTicksOf,
  designGameDaysTicks,
  dielHazardPerVisitQ32,
  dielPerUpdate,
  lifeHistoryRateQ32,
  lifeHistoryTicksOf,
  q16,
  q32,
  timeBasis,
  type TimeBasis,
  q8,
  toTicks,
  TICKS_PER_GAME_HOUR,
} from './convert.ts';

const PU_PER_CM = 256;
const cm = (v: number): number => Math.round(v * PU_PER_CM);

export interface RuntimeNestTuning {
  soil: {
    grainsPerCell: number;
    entranceMinSpacingCells: number;
    moundHalfWidthCells: number;
    roomMinWidthCells: number;
    roomMinCells: number;
  };
  dig: {
    /** Reference worker size in 0.1 mm (the `size` column unit). */
    refSizeTenthMm: number;
    sizeExponentQ8: number;
    sizeFactorMinQ8: number;
    sizeFactorMaxQ8: number;
    cellsPerDigger: number;
    foragerBiasQ8: number;
    moundRadiusPu: number;
    autoMarkCellsPerWindow: number;
    autoMarkCellsMax: number;
    autoTunnelCells: number;
    autoRoomBlockWidthCells: number;
    autoRoomBlockHeightCells: number;
    autoRoomMaxCells: number;
    autoRoomGapCells: number;
    expandAboveQ16: number;
  };
  collapse: {
    moistThresholdQ8: number;
    rainWetDepthCells: number;
    rainCheckTicks: number;
    vibrationSpanQ8: number;
  };
  water: {
    rainGroundwaterRisePu: number;
    groundwaterRisePuPerUpdate: number;
    /** Rows of perched water per climate update, Q16. */
    clayPondRowsPerUpdateQ16: number;
    drownPerVisitQ32: number;
    broodDrownPerVisitQ32: number;
  };
  climate: {
    environmentPeriodTicks: number;
    dailyDampingDepthCm: number;
    /** Temperatures are degrees C x 256. */
    deepCoolingCQ8: number;
    moundBonusCQ8: number;
    moundRefCells: number;
    stoneBonusCQ8: number;
    stoneNearCeilingCells: number;
    stoneReachDepthCells: number;
    broodOptimumCQ8: number;
    pupaPreferredCQ8: number;
    /** Humidity at the surface row: dry, moist, wet (255 = 100 %). */
    humidityBaseQ8: readonly [number, number, number];
    /** Humidity units per cm of depth, itself in Q8 (256 = 1 unit per cm). */
    humidityDepthGainQ8: number;
    humidityGroundwaterGainQ8: number;
    humidityEntranceDryingQ8: number;
    broodHumidityMinQ8: number;
    airCellsPerEntranceCm2: number;
    /** CO2 index per unit of ventilation load, in Q8 (256 = 1). */
    co2LoadGainQ8: number;
    /** CO2 index per cm of path to an open entrance, in Q8 (256 = 1). */
    co2ExitGainQ8: number;
    co2OnsetQ8: number;
    co2MinSpeedQ8: number;
    /** Chance per search that a nurse takes up misplaced brood, Q16 (ADR-006 10.3). */
    broodMoveQ16: number;
    /** Ticks a queen of a nest with several rooms stays in a room before she walks to the BROOD room. */
    queenMinStayTicks: number;
    /** A walk that lasts this many ticks is aborted. */
    queenWalkTimeoutTicks: number;
    /** In a nest with several rooms the queen is hungry under this share of her cap, Q8 (numbers file 18.2). */
    queenHungryQ8: number;
    /** Nurses commit to her only for the protein she lays over this many ticks (numbers file 18.2). */
    queenFeedHorizonTicks: number;
    /**
     * A forager lays food trail only when `carried x 256 >= full load x` this, Q8 (numbers file
     * 20.2). 0 = rule off: `loadRuntime` sets it for scenarios outside the M2 bundle.
     */
    forageTrailMinLoadQ8: number;
    /** LEAVE/UNLOAD field-steer cadence in a nest with several rooms (M3-SPEED-B); `ant` holds the legacy-adjusted copy. */
    nestFieldSteerCadenceTicks: number;
  };
  founding: {
    pickTimeoutTicks: number;
    hazardPerVisitQ32: number;
    sealCells: number;
  };
  tunnel: {
    antsPerCmWidth: number;
  };
  /**
   * Disease (M2.7, numbers file section 7). Durations in ticks (life-history class), rates as Q32
   * probabilities per tick, fractions as Q32 probabilities per event (a draw is `r < q`).
   */
  disease: RuntimeDisease;
}

export interface RuntimeDisease {
  corpseInfectiousTicks: number;
  /** Per tick, per infectious corpse in the room. */
  roomExposurePerCorpsePerTickQ32: number;
  contactTransmissionQ32: number;
  contactKillQ32: number;
  groomClearQ32: number;
  /** Per tick. */
  selfGroomPerTickQ32: number;
  /** Per tick: proximity allogrooming contacts of an exposed ant (0 = off). */
  allogroomContactsPerTickQ32: number;
  nurseBroodGroomClearQ32: number;
  exposedCarryTicks: number;
  infectionLethalTicks: number;
  killQ32: number;
}

export function loadNestTuning(t: Tuning, basis: TimeBasis = timeBasis()): RuntimeNestTuning {
  const visit = t.colony.physiologyPeriodTicks;
  const env = t.climate.environmentPeriodTicks;
  const p = (k: string): string => `tuning.${k}`;
  const c = t.climate;
  const horizon = designGameDaysTicks(
    c.queenFeedHorizonGameDays,
    p('climate.queenFeedHorizonGameDays'),
  );
  if (!(c.forageTrailMinLoadFraction >= 0.5 && c.forageTrailMinLoadFraction <= 1))
    throw new Error('tuning.climate.forageTrailMinLoadFraction must be within 0.5 and 1');
  if (!(c.queenHungryCapFraction >= 0.5 && c.queenHungryCapFraction <= 0.95))
    throw new Error('tuning.climate.queenHungryCapFraction must be within 0.5 and 0.95');
  if (horizon < t.colony.nurseFindPeriodTicks)
    throw new Error(
      `tuning.climate.queenFeedHorizonGameDays: ${horizon} ticks is under one nurse search period`,
    );
  return {
    soil: {
      grainsPerCell: t.soil.grainsPerCellCount,
      entranceMinSpacingCells: t.soil.entranceMinSpacingCm,
      moundHalfWidthCells: t.soil.moundHalfWidthCm,
      roomMinWidthCells: t.soil.roomMinWidthCount,
      roomMinCells: t.soil.roomMinCellsCount,
    },
    dig: {
      refSizeTenthMm: Math.round(t.dig.refSizeMm * 10),
      sizeExponentQ8: q8(t.dig.digSizeExponentRatio),
      sizeFactorMinQ8: q8(t.dig.digSizeFactorMinRatio),
      sizeFactorMaxQ8: q8(t.dig.digSizeFactorMaxRatio),
      cellsPerDigger: t.dig.cellsPerDiggerCount,
      foragerBiasQ8: q8(t.dig.digForagerBiasFraction),
      moundRadiusPu: cm(t.dig.moundRadiusCm),
      autoMarkCellsPerWindow: t.dig.autoMarkCellsPerWindowCount,
      autoMarkCellsMax: t.dig.autoMarkCellsMaxCount,
      autoTunnelCells: t.dig.autoTunnelCm,
      autoRoomBlockWidthCells: t.dig.autoRoomBlockWidthCm,
      autoRoomBlockHeightCells: t.dig.autoRoomBlockHeightCm,
      autoRoomMaxCells: t.dig.autoRoomMaxCellsCount,
      autoRoomGapCells: t.dig.autoRoomGapCm,
      expandAboveQ16: q16(t.dig.expandAboveRatio),
    },
    collapse: {
      moistThresholdQ8: q8(t.collapse.moistThresholdFraction),
      rainWetDepthCells: t.collapse.rainWetDepthCm,
      rainCheckTicks: toTicks(
        p('collapse.rainCollapseCheckTicks'),
        t.collapse.rainCollapseCheckTicks,
      ),
      vibrationSpanQ8: q8(t.collapse.vibrationSpanRatio),
    },
    water: {
      rainGroundwaterRisePu: cm(t.water.rainGroundwaterRiseCm),
      groundwaterRisePuPerUpdate: dielPerUpdate(
        t.water.groundwaterRiseCmPerGameHour,
        PU_PER_CM,
        env,
      ),
      clayPondRowsPerUpdateQ16: Math.round(
        (t.water.clayPondRowsPerGameHour * env * 65_536) / TICKS_PER_GAME_HOUR,
      ),
      drownPerVisitQ32: dielHazardPerVisitQ32(
        t.water.drownHazardPerGameHour,
        visit,
        p('water.drownHazardPerGameHour'),
      ),
      broodDrownPerVisitQ32: dielHazardPerVisitQ32(
        t.water.broodDrownHazardPerGameHour,
        visit,
        p('water.broodDrownHazardPerGameHour'),
      ),
    },
    climate: {
      environmentPeriodTicks: toTicks(p('climate.environmentPeriodTicks'), env),
      dailyDampingDepthCm: c.dailyDampingDepthCm,
      deepCoolingCQ8: q8(c.deepCoolingC),
      moundBonusCQ8: q8(c.moundBonusC),
      moundRefCells: c.moundRefCm,
      stoneBonusCQ8: q8(c.stoneBonusC),
      stoneNearCeilingCells: c.stoneNearCeilingCm,
      stoneReachDepthCells: c.stoneReachDepthCm,
      broodOptimumCQ8: q8(c.broodOptimumC),
      pupaPreferredCQ8: q8(c.pupaPreferredC),
      humidityBaseQ8: [c.humidityBaseDryQ8, c.humidityBaseMoistQ8, c.humidityBaseWetQ8],
      humidityDepthGainQ8: q8(c.humidityDepthGain),
      humidityGroundwaterGainQ8: c.humidityGroundwaterGainQ8,
      humidityEntranceDryingQ8: c.humidityEntranceDryingQ8,
      broodHumidityMinQ8: c.broodHumidityMinQ8,
      airCellsPerEntranceCm2: c.airCellsPerEntranceCm2,
      co2LoadGainQ8: q8(c.co2LoadGain),
      co2ExitGainQ8: q8(c.co2ExitGain),
      co2OnsetQ8: c.co2OnsetQ8,
      co2MinSpeedQ8: c.co2MinSpeedQ8,
      broodMoveQ16: q16(c.broodMoveProb),
      queenMinStayTicks: designGameDaysTicks(
        c.queenMinStayGameDays,
        p('climate.queenMinStayGameDays'),
      ),
      queenWalkTimeoutTicks: behaviourTicksOf(p('climate.queenWalkTimeoutS'), c.queenWalkTimeoutS),
      queenHungryQ8: q8(c.queenHungryCapFraction),
      queenFeedHorizonTicks: horizon,
      forageTrailMinLoadQ8: q8(c.forageTrailMinLoadFraction),
      nestFieldSteerCadenceTicks: c.nestFieldSteerCadenceTicks,
    },
    founding: {
      pickTimeoutTicks: behaviourTicksOf(
        p('founding.foundingPickTimeoutS'),
        t.founding.foundingPickTimeoutS,
      ),
      hazardPerVisitQ32: dielHazardPerVisitQ32(
        t.founding.foundingHazardPerGameHour,
        visit,
        p('founding.foundingHazardPerGameHour'),
      ),
      sealCells: t.founding.foundingSealCellsCount,
    },
    tunnel: { antsPerCmWidth: t.tunnel.tunnelAntsPerCmWidthCount },
    disease: {
      corpseInfectiousTicks: lifeHistoryTicksOf(t.disease.corpseInfectiousAfterRealDays, basis),
      roomExposurePerCorpsePerTickQ32: lifeHistoryRateQ32(
        t.disease.roomExposurePerCorpsePerRealDay,
        basis,
        p('disease.roomExposurePerCorpsePerRealDay'),
      ),
      contactTransmissionQ32: q32(
        t.disease.contactTransmissionFraction,
        p('disease.contactTransmissionFraction'),
      ),
      contactKillQ32: q32(
        t.disease.contactInfectionKillFraction,
        p('disease.contactInfectionKillFraction'),
      ),
      groomClearQ32: q32(t.disease.groomingClearFraction, p('disease.groomingClearFraction')),
      selfGroomPerTickQ32: lifeHistoryRateQ32(
        t.disease.selfGroomClearPerRealDay,
        basis,
        p('disease.selfGroomClearPerRealDay'),
      ),
      allogroomContactsPerTickQ32: lifeHistoryRateQ32(
        t.disease.allogroomContactsPerRealDay,
        basis,
        p('disease.allogroomContactsPerRealDay'),
      ),
      nurseBroodGroomClearQ32: q32(
        t.disease.nurseBroodGroomClearFraction,
        p('disease.nurseBroodGroomClearFraction'),
      ),
      exposedCarryTicks: lifeHistoryTicksOf(t.disease.exposedCarryRealDays, basis),
      infectionLethalTicks: lifeHistoryTicksOf(t.disease.infectionLethalRealDays, basis),
      killQ32: q32(t.disease.infectionKillFraction, p('disease.infectionKillFraction')),
    },
  };
}
