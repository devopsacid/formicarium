/**
 * A species converted once at load (ADR-005 section 5). Every field name carries its runtime
 * unit; `x-class` of the data field is in the comment. Nothing here is read from data inside a
 * tick.
 */
import type { SpeciesDef } from '@formicarium/data';
import {
  behaviourTicksOf,
  dailyRateNgPerTickQ8,
  lifeHistoryRateQ32,
  lifeHistoryTicksOf,
  lifeHistoryTotalNg,
  loadNg,
  q8,
  speedUnits,
  stockNg,
  toInt32,
  toTicks,
  toUint16,
  type TimeBasis,
} from './convert.ts';
import { FOOD_COUNT, FOOD_IDS, Nutrient, type RuntimeFoods } from './foods.ts';
import { Carried } from '../tasks.ts';

/** Activity classes of the metabolic cost, in `costQ12` order (ADR-008 a.2). */
export const Activity = { REST: 0, WALK: 1, CARRY: 2, FIGHT: 3 } as const;
/** Stage ids of `cannibalismOrder`. */
export const CannibalStage = { EGG: 0, LARVA_YOUNG: 1, LARVA_OLD: 2 } as const;

/**
 * The worker's activity factor in Q8 (256 = rest), ADR-008 a.2 as revised by D2.1: a moving ant
 * pays `walkQ8` plus the cost of the crop liquid and of what it lifts, never more than `capQ8`.
 */
export interface RuntimeActivity {
  walkQ8: number;
  /** Extra cost of a full crop, Q8 (scaled by the crop fill). */
  cropExtraQ8: number;
  /** Extra cost of an external load by `Carried` id (0..4), Q8. */
  loadExtraQ8: Int32Array;
  capQ8: number;
}

export interface RuntimeWorkerCaste {
  role: 'minor' | 'major';
  /** Body length in 0.05 mm (the `size` column). */
  size005Mm: number;
  /** Speed units, 1/4,096 cm per tick (class speed), Uint16. */
  speedUnits: number;
  /** Potential (age-only) lifespan in ticks (lifeHistory). */
  lifespanPotentialTicks: number;
  lifespanJitterQ8: number;
  /** Resting cost, ng per tick in Q8 (dailyRate). */
  restNgPerTickQ8: number;
  /** Crop and reserve capacities, ng (stock). */
  cropCapNg: number;
  reserveCapNg: number;
  /** Load per trip by food index, ng: real load x loadMultiplier[food] (load). */
  loadNg: Int32Array;
  /** The real load of the worker's nutrient, ng, before the multiplier (for k reports). */
  realSugarLoadNg: number;
  realPreyLoadNg: number;
  soloCarryMaxQ8: number;
  /** Per-tick probabilities, Q32 (lifeHistoryRate). */
  outsideHazardQ32: number;
  insideHazardQ32: number;
  callowTicks: number;
  nurseBiasEndTicks: number;
  forageBiasStartTicks: number;
  biteForceMn: number;
  armourQ8: number;
}

export interface RuntimeQueen {
  size005Mm: number;
  lifespanTicks: number;
  /** Resting cost, ng per tick Q8 (dailyRate). */
  restNgPerTickQ8: number;
  /** Laying rates per tick as Q32 (lifeHistoryRate): base + perWorker x workers, capped at max. */
  eggBasePerTickQ32: number;
  eggsPerWorkerPerTickQ32: number;
  eggMaxPerTickQ32: number;
  /** Protein per egg, ng (lifeHistoryTotal, x Y/365). */
  proteinPerEggNg: number;
}

export interface RuntimeBrood {
  eggTicks: number;
  larvaTicks: number;
  pupaTicks: number;
  stageJitterQ8: number;
  /** Protein to raise one worker, ng (lifeHistoryTotal): 76,712 at the defaults. */
  proteinPerWorkerNg: number;
  /** Sugar a larva receives over its growth, ng (lifeHistoryTotal): 38,356. */
  larvaSugarPerWorkerNg: number;
  larvaStallLimitTicks: number;
  /** A larva stalled this long is eaten whatever the store holds (triage, D2.2 c). */
  larvaTriageStallTicks: number;
  cannibalismRecoveryQ8: number;
  /** `CannibalStage` ids in eating order. */
  cannibalismOrder: Uint8Array;
}

export interface RuntimeSpecies {
  /** Index in `Runtime.species` (sorted by id). */
  index: number;
  id: string;
  maxColonySize: number;
  /** Activity cost ratios x 16 (rest 16, walk 48, carry 80, fight 128), indexed by `Activity`. */
  activityFactorQ4: Int32Array;
  /**
   * Metabolic cost of one physiology period of a worker per activity, Q12 ng:
   * `restNgPerTickQ8 x factorQ4 x physiologyPeriodTicks` (ADR-008 a.2). Below 2^31, checked.
   */
  workerCostQ12: Int32Array;
  /** The load-mass activity factor of a moving worker (D2.1). */
  activity: RuntimeActivity;
  /** Queen resting cost over one physiology period, Q12 ng. */
  queenRestCostQ12: number;
  worker: RuntimeWorkerCaste;
  queen: RuntimeQueen;
  brood: RuntimeBrood;
  /** Half-lives in ticks (behaviour): foodTrail, home, noEntry. */
  pheromoneHalfLifeTicks: { foodTrail: number; home: number; noEntry: number };
  /** Diet preference by food index, Q8. Sugar water takes the nectar preference (spec 13 has no entry). */
  dietQ8: Uint16Array;
  /** Species multiplier on the material ceiling spans, Q8 (ADR-006 9.1). */
  ceilingSpanQ8: number;
  /** The founding phase (ADR-006 8, numbers file 3). */
  founding: RuntimeFounding;
}

/** `foundingParams` in runtime units. Ratios are Q8 (256 = 1); stocks are Amount64 ng. */
export interface RuntimeFounding {
  shaftDepthCells: number;
  chamberWidthCells: number;
  chamberHeightCells: number;
  /** Sugar in the founding queen's reserve and dry-prey equivalent in her protein buffer (stock). */
  reserveNg: number;
  proteinNg: number;
  eggBatch: number;
  /** Life history: sealing to the first egg. */
  firstEggTicks: number;
  naniticCount: number;
  naniticSizeQ8: number;
  /** Size ratio cubed, Q16: the scale of nanitic crop, reserve, larval cost and rest metabolism. */
  naniticMassQ16: number;
  naniticLifespanQ8: number;
  naniticsToOpen: number;
  /** Speed units of 1/4,096 cm per tick. */
  queenWalkSpeedUnits: number;
  queenDigQ8: number;
  queenMetabolismQ8: number;
  broodDurationQ8: number;
}

function loadFounding(sp: SpeciesDef, basis: TimeBasis): RuntimeFounding {
  const f = sp.foundingParams;
  const where = (k: string): string => `species(${sp.id}).foundingParams.${k}`;
  return {
    shaftDepthCells: f.foundingShaftDepthCm,
    chamberWidthCells: f.foundingChamberWidthCm,
    chamberHeightCells: f.foundingChamberHeightCm,
    reserveNg: toInt32(where('foundingReserveUgSugar'), stockNg(f.foundingReserveUgSugar)),
    proteinNg: toInt32(where('foundingProteinUgPrey'), stockNg(f.foundingProteinUgPrey)),
    eggBatch: f.foundingEggBatchCount,
    firstEggTicks: toTicks(
      where('foundingFirstEggRealDays'),
      lifeHistoryTicksOf(f.foundingFirstEggRealDays, basis),
    ),
    naniticCount: f.naniticCountCount,
    naniticSizeQ8: q8(f.naniticSizeRatio),
    naniticMassQ16: Math.round(
      f.naniticSizeRatio * f.naniticSizeRatio * f.naniticSizeRatio * 65_536,
    ),
    naniticLifespanQ8: q8(f.naniticLifespanRatio),
    naniticsToOpen: f.naniticsToOpenCount,
    queenWalkSpeedUnits: speedUnits(f.queenWalkSpeedCmS, where('queenWalkSpeedCmS')),
    queenDigQ8: q8(f.queenDigRatio),
    queenMetabolismQ8: q8(f.foundingQueenMetabolismRatio),
    broodDurationQ8: q8(f.foundingBroodDurationRatio),
  };
}

export function loadSpecies(
  sp: SpeciesDef,
  index: number,
  basis: TimeBasis,
  foods: RuntimeFoods,
  loadMultiplier: Float32Array,
  physiologyPeriodTicks: number,
  preyFreshPerDryRatio: number,
  portionNg: number,
): RuntimeSpecies {
  const w = sp.castes.worker;
  const q = sp.castes.queen;
  const b = sp.brood;
  const where = (k: string): string => `species(${sp.id}).${k}`;
  const restNgPerTickQ8 = toInt32(
    where('castes.worker.metabolismRestUgSugarPerRealDay'),
    dailyRateNgPerTickQ8(w.metabolismRestUgSugarPerRealDay),
  );
  const factors = [
    sp.activityFactor.restRatio,
    sp.activityFactor.walkRatio,
    sp.activityFactor.carryRatio,
    sp.activityFactor.fightRatio,
  ];
  const activityFactorQ4 = Int32Array.from(factors, (r) => Math.round(r * 16));
  const workerCostQ12 = new Int32Array(4);
  activityFactorQ4.forEach((f, a) => {
    workerCostQ12[a] = toInt32(
      where(`activityFactor (cost over one physiology period, activity ${a})`),
      restNgPerTickQ8 * f * physiologyPeriodTicks,
    );
  });
  // D2.1: the factor of a moving worker by carried mass (Q8). Real fresh masses of the loads,
  // over the worker's own fresh mass: sugar travels in the crop, prey is dry mass x fresh/dry.
  const walkQ8 = Math.round(256 * sp.activityFactor.walkRatio);
  const massRatio = (freshMg: number): number =>
    Math.round((walkQ8 * sp.activityFactor.externalLoadCostRatio * freshMg) / w.freshMassMg);
  const loadExtraQ8 = new Int32Array(7); // one entry per Carried id: NONE, SUGAR_LOAD, PREY_LOAD, PREY_PORTION, CORPSE, BROOD, SOIL (a test covers every id)
  loadExtraQ8[2] = massRatio((w.preyLoadUgPrey / 1000) * preyFreshPerDryRatio);
  loadExtraQ8[3] = massRatio((portionNg / 1e6) * preyFreshPerDryRatio);
  loadExtraQ8[4] = massRatio(w.freshMassMg);
  // BROOD (5) carries no extra cost; SOIL (6) by the pellet's share of the worker's mass (numbers file 16.1)
  loadExtraQ8[6] = Math.round(
    walkQ8 * sp.activityFactor.externalLoadCostRatio * w.soilLoadMassFraction,
  );
  for (const id of Object.values(Carried))
    if (!Number.isInteger(loadExtraQ8[id]))
      throw new Error(`species(${sp.id}): loadExtraQ8 has no entry for Carried id ${id}`);
  const activity: RuntimeActivity = {
    walkQ8,
    cropExtraQ8: Math.round(
      walkQ8 * sp.activityFactor.internalLoadCostRatio * w.cropFullLiquidMassFraction,
    ),
    loadExtraQ8,
    capQ8: Math.round(256 * sp.activityFactor.carryRatio),
  };
  // ADR-005 loader assertion: a rest visit costs at least 16 ng (27.8 ng at N1.3 values).
  const restPeriodNg = (restNgPerTickQ8 * physiologyPeriodTicks) / 256;
  if (restPeriodNg < 16)
    throw new Error(
      where('castes.worker.metabolismRestUgSugarPerRealDay') +
        `: a resting worker costs ${restPeriodNg} ng per physiology period; at least 16 ng is needed`,
    );
  const queenRestNgQ8 = toInt32(
    where('castes.queen.metabolismRestUgSugarPerRealDay'),
    dailyRateNgPerTickQ8(q.metabolismRestUgSugarPerRealDay),
  );
  const realSugar = stockNg(w.sugarLoadUgSugar);
  const realPrey = stockNg(w.preyLoadUgPrey);
  const loads = new Int32Array(FOOD_COUNT);
  FOOD_IDS.forEach((id, i) => {
    const nutrient = foods.nutrient[i];
    const real = nutrient === Nutrient.SUGAR ? w.sugarLoadUgSugar : w.preyLoadUgPrey;
    const ng = loadNg(real, loadMultiplier[i] as number);
    const realNg = real * 1000;
    // ADR-005 loader assertion: every load lies within 1x and 120x of the real load.
    if (ng < realNg || ng > realNg * 120)
      throw new Error(where(`load of ${id}`) + `: ${ng} ng is outside 1x..120x of the real load`);
    loads[i] = toInt32(where(`load of ${id}`), ng);
  });
  const cropCapNg = toInt32(
    where('castes.worker.cropCapacityUgSugar'),
    stockNg(w.cropCapacityUgSugar),
  );
  const reserveCapNg = toInt32(
    where('castes.worker.reserveCapacityUgSugar'),
    stockNg(w.reserveCapacityUgSugar),
  );
  const order = Uint8Array.from(b.cannibalismOrder, (s) =>
    s === 'egg'
      ? CannibalStage.EGG
      : s === 'larvaYoung'
        ? CannibalStage.LARVA_YOUNG
        : CannibalStage.LARVA_OLD,
  );
  return {
    index,
    id: sp.id,
    maxColonySize: sp.maxColonySizeCount,
    activityFactorQ4,
    workerCostQ12,
    activity,
    queenRestCostQ12: toInt32(
      where('castes.queen.metabolism (cost over one physiology period)'),
      queenRestNgQ8 * (activityFactorQ4[Activity.REST] as number) * physiologyPeriodTicks,
    ),
    worker: {
      role: w.role,
      size005Mm: Math.round(w.bodyLengthMm * 20),
      speedUnits: speedUnits(w.speedCmS, where('castes.worker.speedCmS')),
      lifespanPotentialTicks: toTicks(
        where('castes.worker.lifespanPotentialRealDays'),
        lifeHistoryTicksOf(w.lifespanPotentialRealDays, basis),
      ),
      lifespanJitterQ8: q8(w.lifespanJitterFraction),
      restNgPerTickQ8,
      cropCapNg,
      reserveCapNg,
      loadNg: loads,
      realSugarLoadNg: toInt32(where('castes.worker.sugarLoadUgSugar'), realSugar),
      realPreyLoadNg: toInt32(where('castes.worker.preyLoadUgPrey'), realPrey),
      soloCarryMaxQ8: toUint16(
        where('castes.worker.soloCarryMaxFreshMassRatio'),
        q8(w.soloCarryMaxFreshMassRatio),
      ),
      outsideHazardQ32: lifeHistoryRateQ32(
        w.foragerHazardPerRealDay,
        basis,
        where('castes.worker.foragerHazardPerRealDay'),
      ),
      insideHazardQ32: lifeHistoryRateQ32(
        w.insideHazardPerRealDay,
        basis,
        where('castes.worker.insideHazardPerRealDay'),
      ),
      callowTicks: toTicks(
        where('castes.worker.callowRealDays'),
        lifeHistoryTicksOf(w.callowRealDays, basis),
      ),
      nurseBiasEndTicks: toTicks(
        where('castes.worker.nurseBiasEndRealDays'),
        lifeHistoryTicksOf(w.nurseBiasEndRealDays, basis),
      ),
      forageBiasStartTicks: toTicks(
        where('castes.worker.forageBiasStartRealDays'),
        lifeHistoryTicksOf(w.forageBiasStartRealDays, basis),
      ),
      biteForceMn: w.biteForceMn,
      armourQ8: q8(w.armourFraction),
    },
    queen: {
      size005Mm: Math.round(q.bodyLengthMm * 20),
      // years x 365 first
      lifespanTicks: toTicks(
        where('castes.queen.lifespanRealYears'),
        lifeHistoryTicksOf(q.lifespanRealYears * 365, basis),
      ),
      restNgPerTickQ8: queenRestNgQ8,
      eggBasePerTickQ32: lifeHistoryRateQ32(
        q.eggBaseRatePerRealDay,
        basis,
        where('castes.queen.eggBaseRatePerRealDay'),
      ),
      eggsPerWorkerPerTickQ32: lifeHistoryRateQ32(
        q.eggsPerWorkerPerRealDay,
        basis,
        where('castes.queen.eggsPerWorkerPerRealDay'),
      ),
      eggMaxPerTickQ32: lifeHistoryRateQ32(
        q.eggMaxRatePerRealDay,
        basis,
        where('castes.queen.eggMaxRatePerRealDay'),
      ),
      proteinPerEggNg: toInt32(
        where('castes.queen.proteinPerEggUgPrey'),
        lifeHistoryTotalNg(q.proteinPerEggUgPrey, basis),
      ),
    },
    brood: {
      eggTicks: toTicks(
        where('brood.eggDurationRealDays'),
        lifeHistoryTicksOf(b.eggDurationRealDays, basis),
      ),
      larvaTicks: toTicks(
        where('brood.larvaDurationRealDays'),
        lifeHistoryTicksOf(b.larvaDurationRealDays, basis),
      ),
      pupaTicks: toTicks(
        where('brood.pupaDurationRealDays'),
        lifeHistoryTicksOf(b.pupaDurationRealDays, basis),
      ),
      stageJitterQ8: q8(b.stageJitterFraction),
      proteinPerWorkerNg: toInt32(
        where('brood.proteinPerWorkerRaisedRealUgPrey'),
        lifeHistoryTotalNg(b.proteinPerWorkerRaisedRealUgPrey, basis),
      ),
      larvaSugarPerWorkerNg: toInt32(
        where('brood.larvaSugarPerWorkerRaisedRealUgSugar'),
        lifeHistoryTotalNg(b.larvaSugarPerWorkerRaisedRealUgSugar, basis),
      ),
      larvaStallLimitTicks: toTicks(
        where('brood.larvaStallLimitRealDays'),
        lifeHistoryTicksOf(b.larvaStallLimitRealDays, basis),
      ),
      larvaTriageStallTicks: toTicks(
        where('brood.larvaTriageStallRealDays'),
        lifeHistoryTicksOf(b.larvaTriageStallRealDays, basis),
      ),
      cannibalismRecoveryQ8: q8(b.cannibalismRecoveryFraction),
      cannibalismOrder: order,
    },
    pheromoneHalfLifeTicks: {
      foodTrail: behaviourTicksOf(
        where('pheromones.foodTrail.halfLifeS'),
        sp.pheromones.foodTrail.halfLifeS,
      ),
      home: behaviourTicksOf(where('pheromones.home.halfLifeS'), sp.pheromones.home.halfLifeS),
      noEntry: behaviourTicksOf(
        where('pheromones.noEntry.halfLifeS'),
        sp.pheromones.noEntry.halfLifeS,
      ),
    },
    dietQ8: Uint16Array.from(
      [
        sp.diet.honeydewRatio,
        sp.diet.nectarRatio,
        sp.diet.nectarRatio,
        sp.diet.preyRatio,
        sp.diet.seedsRatio,
        sp.diet.humanRatio,
      ],
      (r) => q8(r),
    ),
    ceilingSpanQ8: q8(sp.ceilingSpanRatio),
    founding: loadFounding(sp, basis),
  };
}
