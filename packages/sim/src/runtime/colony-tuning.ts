/**
 * `tuning.colony` converted once at load (ADR-005 section 5, ADR-008). Names carry the runtime
 * unit: `...Ticks`, `...Ng`, `...Q8` (1.0 = 256), `...Q16`, `...Pu`.
 */
import type { Tuning } from '@formicarium/data';
import {
  behaviourTicksOf,
  designGameDaysTicks,
  designSecTicks,
  q16,
  q8,
  stockNg,
  toInt32,
  toTicks,
} from './convert.ts';
import { FOOD_COUNT } from './foods.ts';

const PU_PER_CM = 256;

export interface RuntimeColonyTuning {
  physiologyPeriodTicks: number;
  m1TemperatureC: number;
  outsideHazardEnabled: boolean;
  /** Speed factor of a starving worker, Q8 (255 = about 1). */
  starveSpeedQ8: number;
  reserveRefillThresholdQ8: number;
  slowBelowReserveQ8: number;
  queenCropCapNg: number;
  queenReserveCapNg: number;
  larvaFeedPortionNg: number;
  larvaSugarPortionNg: number;
  larvaFeedBoutTicks: number;
  sourceFeedTicks: number;
  cannibalismStartStoreNg: number;
  cannibalPerEval: number;
  trophallaxisBoutTicks: number;
  trophallaxisTransferQ8: number;
  trophallaxisSolicitBelowQ8: number;
  trophallaxisOfferAboveQ8: number;
  trophallaxisMinTransferNg: number;
  contactRadiusPu: number;
  contactRadiusSqPu: number;
  thresholdBaseQ8: number;
  thresholdExponent: number;
  thresholdIndividualSpreadQ8: number;
  thresholdAgeBiasQ8: number;
  callowExtraBiasQ8: number;
  hysteresisQ8: number;
  taskEvaluationPeriodTicks: number;
  taskQuitQ16: number;
  forageQuitQ16: number;
  forageEmptyQuitQ16: number;
  forageTripProductiveQ8: number;
  forageGiveUpFloorQ8: number;
  forageTripWindowTicks: number;
  policyMaxShiftQ8: number;
  policyRampTicks: number;
  forageSearchMaxTicks: number;
  scoutQ16: number;
  scoutIgnoreTicks: number;
  millQ16: number;
  millStopQ16: number;
  millSpeedQ8: number;
  idleFeedBelowQ8: number;
  storeReachPu: number;
  larvaePerNurse: number;
  queenCareWeight: number;
  corpsesPerUndertaker: number;
  recruitPerDeliveryQ8: number;
  preyNeedHungryPerWorkerQ8: number;
  preyStorePortionsPerLarva: number;
  famineClearPortions: number;
  /** A famine clears after this many ticks even with no income (floor under the income rule). */
  famineMaxDurationTicks: number;
  /** In a famine nurses feed only larvae at or past this larval progress, Q16 (D3.3). */
  famineFeedMinProgressQ16: number;
  orphanAfterTicks: number;
  larvaSugarDemandQ8: number;
  forageShareFloorQ8: number;
  forageShareCapQ8: number;
  trailNeedFloorQ8: number;
  storeBufferTicks: number;
  deathCueDelayTicks: number;
  undertakerPickupTicks: number;
  corpseDecayTicks: number;
  queenLayingSatietyWindowTicks: number;
  middenMinDistancePu: number;
  nestCrowdSlowdown: boolean;
  queryScanMax: number;
  spawnReserve: number;
  /** Laying brake (D2.2 b), Q16: full up to h0, the floor from h1; the sugar store fraction. */
  layBrakeHungryStartQ16: number;
  layBrakeHungryFullQ16: number;
  layBrakeFloorQ16: number;
  layBrakeSugarStoreQ16: number;
  nurseSeekTimeoutTicks: number;
  nurseWaypointTicks: number;
  nurseFindPeriodTicks: number;
  /** Feeding reach of a nurse in contact radii. */
  nurseFeedRadiusContacts: number;
  nursePortionsPerTrip: number;
  /** A nurse gives larval sugar only from a crop above this fill, Q8. */
  nurseLarvaSugarAboveQ8: number;
  /** Fresh mass of prey per dry mass (activity factor of a prey load). */
  preyFreshPerDryRatio: number;
  /** Colony-average sugar need per worker, ng per real day (N1.3 step 5, D2.1). */
  avgMetabolismNg: number;
  /** Load multiplier k per food index (ADR-005 6.3), 1..120. */
  loadMultiplier: Float32Array;
}

export function loadColonyTuning(t: Tuning): RuntimeColonyTuning {
  const c = t.colony;
  const p = (k: string): string => `tuning.colony.${k}`;
  const m = c.loadMultiplier;
  const loadMultiplier = new Float32Array(FOOD_COUNT);
  // Food order is fixed (foods.ts FOOD_IDS).
  const ks = [
    ['honeydewRatio', m.honeydewRatio],
    ['nectarRatio', m.nectarRatio],
    ['sugarRatio', m.sugarRatio],
    ['preyRatio', m.preyRatio],
    ['seedsRatio', m.seedsRatio],
    ['humanRatio', m.humanRatio],
  ] as const;
  ks.forEach(([key, v], i) => {
    if (v < 1 || v > 120) throw new Error(`${p(`loadMultiplier.${key}`)}: ${v} is outside 1..120`);
    loadMultiplier[i] = v;
  });
  // ADR-005 loader assertion: the per-feeding larval portion is at least 1,000 ng.
  if (stockNg(c.larvaFeedPortionUgPrey) < 1000)
    throw new Error(
      `${p('larvaFeedPortionUgPrey')}: ${stockNg(c.larvaFeedPortionUgPrey)} ng; at least 1,000 ng per feeding is needed`,
    );
  if (!Number.isInteger(c.famineClearPortionsCount) || c.famineClearPortionsCount < 1)
    throw new Error(`${p('famineClearPortionsCount')}: at least 1 portion is needed`);
  const radiusPu = Math.round(c.contactRadiusCm * PU_PER_CM);
  return {
    physiologyPeriodTicks: toTicks(p('physiologyPeriodTicks'), c.physiologyPeriodTicks),
    m1TemperatureC: c.m1TemperatureC,
    outsideHazardEnabled: c.outsideHazardEnabled,
    starveSpeedQ8: c.starveSpeedQ8,
    reserveRefillThresholdQ8: q8(c.reserveRefillThresholdFraction),
    slowBelowReserveQ8: q8(c.slowBelowReserveFraction),
    queenCropCapNg: toInt32(p('queenCropCapacityUgSugar'), stockNg(c.queenCropCapacityUgSugar)),
    queenReserveCapNg: toInt32(
      p('queenReserveCapacityUgSugar'),
      stockNg(c.queenReserveCapacityUgSugar),
    ),
    larvaFeedPortionNg: toInt32(p('larvaFeedPortionUgPrey'), stockNg(c.larvaFeedPortionUgPrey)),
    larvaSugarPortionNg: toInt32(
      p('larvaSugarPortionUgSugar'),
      stockNg(c.larvaSugarPortionUgSugar),
    ),
    larvaFeedBoutTicks: behaviourTicksOf(p('larvaFeedBoutS'), c.larvaFeedBoutS),
    sourceFeedTicks: behaviourTicksOf(p('sourceFeedS'), c.sourceFeedS),
    cannibalismStartStoreNg: toInt32(
      p('cannibalismStartStoreUgPrey'),
      stockNg(c.cannibalismStartStoreUgPrey),
    ),
    cannibalPerEval: c.cannibalPerEvalCount,
    trophallaxisBoutTicks: behaviourTicksOf(p('trophallaxisBoutS'), c.trophallaxisBoutS),
    trophallaxisTransferQ8: q8(c.trophallaxisTransferFraction),
    trophallaxisSolicitBelowQ8: q8(c.trophallaxisSolicitBelowFillFraction),
    trophallaxisOfferAboveQ8: q8(c.trophallaxisOfferAboveFillFraction),
    trophallaxisMinTransferNg: toInt32(
      p('trophallaxisMinTransferUgSugar'),
      stockNg(c.trophallaxisMinTransferUgSugar),
    ),
    contactRadiusPu: radiusPu,
    contactRadiusSqPu: radiusPu * radiusPu,
    thresholdBaseQ8: c.thresholdBaseQ8,
    thresholdExponent: c.thresholdExponentCount,
    thresholdIndividualSpreadQ8: c.thresholdIndividualSpreadQ8,
    thresholdAgeBiasQ8: c.thresholdAgeBiasQ8,
    callowExtraBiasQ8: c.callowExtraBiasQ8,
    hysteresisQ8: c.hysteresisQ8,
    taskEvaluationPeriodTicks: toTicks(p('taskEvaluationPeriodTicks'), c.taskEvaluationPeriodTicks),
    taskQuitQ16: q16(c.taskQuitPerEvaluationProb),
    forageQuitQ16: q16(c.forageQuitPerTripProb),
    forageEmptyQuitQ16: q16(c.forageEmptyQuitProb),
    forageTripProductiveQ8: c.forageTripProductiveFractionQ8,
    forageGiveUpFloorQ8: c.forageGiveUpFloorQ8,
    forageTripWindowTicks: designGameDaysTicks(
      c.forageTripWindowGameDays,
      p('forageTripWindowGameDays'),
    ),
    policyMaxShiftQ8: c.policyTaskBiasMaxShiftQ8,
    policyRampTicks: designGameDaysTicks(c.policyRampGameDays, p('policyRampGameDays')),
    forageSearchMaxTicks: behaviourTicksOf(p('forageSearchMaxS'), c.forageSearchMaxS),
    scoutQ16: q16(c.scoutExitProb),
    scoutIgnoreTicks: behaviourTicksOf(p('scoutIgnoreTrailS'), c.scoutIgnoreTrailS),
    millQ16: q16(c.millProb),
    millStopQ16: q16(c.millStopProb),
    millSpeedQ8: q8(c.millSpeedFraction),
    idleFeedBelowQ8: q8(c.idleFeedBelowFillFraction),
    storeReachPu: Math.round(c.storeReachCm * PU_PER_CM),
    larvaePerNurse: c.larvaePerNurseCount,
    queenCareWeight: c.queenCareWeightCount,
    corpsesPerUndertaker: c.corpsesPerUndertakerCount,
    recruitPerDeliveryQ8: c.recruitPerDeliveryQ8,
    preyNeedHungryPerWorkerQ8: c.preyNeedHungryPerWorkerQ8,
    preyStorePortionsPerLarva: c.preyStorePortionsPerLarvaCount,
    famineClearPortions: c.famineClearPortionsCount,
    famineMaxDurationTicks: designGameDaysTicks(
      c.famineMaxDurationGameDays,
      p('famineMaxDurationGameDays'),
    ),
    famineFeedMinProgressQ16: q16(c.famineFeedMinLarvaProgressFraction),
    orphanAfterTicks: designSecTicks(c.orphanAfterSec, p('orphanAfterSec')),
    larvaSugarDemandQ8: c.larvaSugarDemandQ8,
    forageShareFloorQ8: c.forageShareFloorQ8,
    forageShareCapQ8: c.forageShareCapQ8,
    trailNeedFloorQ8: c.trailNeedFloorQ8,
    storeBufferTicks: Math.round(c.storeBufferGameDays * 7200),
    deathCueDelayTicks: designSecTicks(c.deathCueDelaySec, p('deathCueDelaySec')),
    undertakerPickupTicks: behaviourTicksOf(p('undertakerPickupS'), c.undertakerPickupS),
    corpseDecayTicks: designGameDaysTicks(
      c.corpseDecayToGoneGameDays,
      p('corpseDecayToGoneGameDays'),
    ),
    queenLayingSatietyWindowTicks: designGameDaysTicks(
      c.queenLayingSatietyWindowGameDays,
      p('queenLayingSatietyWindowGameDays'),
    ),
    middenMinDistancePu: Math.round(c.middenMinDistanceFromEntranceCm * PU_PER_CM),
    nestCrowdSlowdown: c.nestCrowdSlowdown,
    queryScanMax: c.queryScanMaxCount,
    spawnReserve: c.spawnReserveCount,
    layBrakeHungryStartQ16: q16(c.layBrakeHungryShareStartFraction),
    layBrakeHungryFullQ16: q16(c.layBrakeHungryShareFullFraction),
    layBrakeFloorQ16: q16(c.layBrakeFloorFraction),
    layBrakeSugarStoreQ16: q16(c.layBrakeSugarStoreFraction),
    nurseSeekTimeoutTicks: behaviourTicksOf(p('nurseSeekTimeoutS'), c.nurseSeekTimeoutS),
    nurseWaypointTicks: behaviourTicksOf(p('nurseWaypointS'), c.nurseWaypointS),
    nurseFindPeriodTicks: toTicks(p('nurseFindPeriodTicks'), c.nurseFindPeriodTicks),
    nurseFeedRadiusContacts: c.nurseFeedRadiusContactCount,
    nursePortionsPerTrip: c.nursePortionsPerTripCount,
    nurseLarvaSugarAboveQ8: q8(c.nurseLarvaSugarAboveFillFraction),
    preyFreshPerDryRatio: c.preyFreshPerDryRatio,
    avgMetabolismNg: toInt32(
      'tuning.colony.budget.avgMetabolismUgSugarPerRealDay',
      stockNg(c.budget.avgMetabolismUgSugarPerRealDay),
    ),
    loadMultiplier,
  };
}
