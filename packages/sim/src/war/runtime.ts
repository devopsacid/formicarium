/**
 * War runtime (ADR-011 section 2.1): `war.json` and the scenario's `war` block converted once at
 * load to ticks, pu, Q8 and Q16. Nothing is converted inside a tick.
 */
import type { ScenarioDef, WarDef } from '@formicarium/data';
import { isqrt } from '../detmath/fixed.ts';
import { behaviourTicks } from '../time.ts';
import { fieldType, type RuntimeFieldType } from '../runtime/tuning.ts';
import { NO_COLONY, WarControlCode } from './tasks.ts';

const PU_PER_CM = 256;
const q8 = (x: number): number => Math.round(x * 256);
const q16 = (x: number): number => Math.round(x * 65536);
const pu = (cm: number): number => Math.round(cm * PU_PER_CM);

/**
 * Local advantage in Q8, `(own / enemy)^(1/root)` clamped to `[minQ8, maxQ8]` (ADR-011 section
 * 3.2; the root is WAR-D's addition, `combat.localAdvantageRoot`: 0 off, 1 plain ratio, 2, 4).
 * Integer square roots only.
 */
export function localAdvantageQ8(
  own: number,
  enemy: number,
  minQ8: number,
  maxQ8: number,
  root = 1,
): number {
  const e = enemy < 1 ? 1 : enemy;
  let v: number;
  if (root === 0) v = 256;
  else if (root === 1) v = Math.floor((own * 256) / e);
  else if (root === 2) v = isqrt(Math.floor((own * 65_536) / e));
  else v = isqrt(isqrt(Math.floor((own * 4_294_967_296) / e)));
  return v < minQ8 ? minQ8 : v > maxQ8 ? maxQ8 : v;
}

export interface WarRuntime {
  readonly colonyCount: number;
  /** Colony the player controls; 255 = observer. */
  readonly playerColony: number;
  readonly control: Uint8Array;
  readonly arena: boolean;
  /** Workers at tick 0 per colony. */
  readonly colonyAnts: Int32Array;
  /** Profile row (index into the profile arrays) per colony. */
  readonly colonyProfile: Uint8Array;
  readonly profileIds: Uint8Array;
  readonly profile: {
    readonly hp: Int32Array;
    /** Damage per tick in Q8 hit points, before armour and local advantage. */
    readonly atkQ8: Int32Array;
    readonly armourQ8: Int32Array;
    /** `speed` column units (1/4096 cm per tick). */
    readonly speedUnits: Int32Array;
    readonly neutralQ8: Int32Array;
    readonly homeQ8: Int32Array;
    readonly raidSizeQ8: Int32Array;
  };
  readonly combat: {
    readonly contactRadiusPu: number;
    readonly contactR2: number;
    /** Distance within which a fight target is still held: twice the contact radius, squared. */
    readonly reachR2: number;
    readonly checkPeriod: number;
    readonly holdersMax: number;
    readonly heldNoFlee: number;
    readonly heldOutputQ8: number;
    readonly laRadiusPu: number;
    readonly laR2: number;
    readonly laMaxQ8: number;
    readonly laMinQ8: number;
    readonly scanMax: number;
    /** `laDim * laDim` factors in Q8, indexed `own * laDim + enemy`. */
    readonly laTable: Int32Array;
    readonly laDim: number;
    readonly injuredBelowQ8: number;
    readonly injuredSpeedQ8: number;
    readonly fleeQ16: number;
    readonly fleePeriod: number;
    readonly carrierEngageQ8: number;
    readonly homeGroundMin: number;
  };
  readonly corpses: {
    readonly foodUnits: number;
    readonly pickupR2: number;
    readonly decayTicks: number;
  };
  readonly alarm: {
    readonly fieldType: RuntimeFieldType;
    /** Deposit per tick (float32 value), per fighting ant. */
    readonly depositPerTick: number;
    readonly burst: number;
    readonly detect: number;
    readonly recruitQ16: number;
    readonly checkPeriod: number;
    readonly giveUpTicks: number;
    readonly respondQ8: number;
    readonly sortieCount: number;
  };
  readonly raid: {
    readonly radiusPu: number;
    readonly r2: number;
    readonly minAttackers: number;
    readonly dominanceQ8: number;
    readonly breach: number;
    readonly decayQ8: number;
    readonly holdTicks: number;
    readonly loot: number;
  };
  readonly economy: { readonly reinforceUnits: number; readonly reinforceMax: number };
  readonly outcome: { readonly maxTicks: number; readonly winRatioQ8: number };
  readonly ai: {
    readonly periodTicks: number;
    readonly windowTicks: number;
    readonly maxStrokes: number;
    readonly strength: number;
    readonly radiusCells: number;
    readonly defendR2: number;
    readonly raidKillQ8: number;
    readonly raidMin: number;
    readonly retreatQ8: number;
    /** Length of one raid path segment in pu, and the periods it holds at the target. */
    readonly segmentPu: number;
    readonly holdPeriods: number;
  };
}

/** Convert `war.json` for a scenario with a `war` block. `antCount` rescales the colonies (benchmarks). */
export function loadWarRuntime(war: WarDef, scenario: ScenarioDef, antCount?: number): WarRuntime {
  const block = scenario.war;
  if (block === undefined) throw new Error(`scenario ${scenario.id} has no war block`);
  const n = scenario.colonyCount;
  const control = new Uint8Array(n);
  let player = NO_COLONY;
  for (let c = 0; c < n; c++) {
    const kind = block.control[c];
    control[c] = kind === 'player' ? WarControlCode.PLAYER : WarControlCode.AI;
    if (kind === 'player') player = c;
  }
  const colonyAnts = new Int32Array(n);
  const total = scenario.antCount;
  const want = antCount ?? total;
  let given = 0;
  for (let c = 0; c < n; c++) {
    const base = (block.colonies[c] as { ants: number }).ants;
    colonyAnts[c] = want === total ? base : Math.floor((base * want) / total);
    given += colonyAnts[c] as number;
  }
  colonyAnts[0] = (colonyAnts[0] as number) + (want - given);
  const profiles = war.profiles;
  const pn = profiles.length;
  const profile = {
    hp: new Int32Array(pn),
    atkQ8: new Int32Array(pn),
    armourQ8: new Int32Array(pn),
    speedUnits: new Int32Array(pn),
    neutralQ8: new Int32Array(pn),
    homeQ8: new Int32Array(pn),
    raidSizeQ8: new Int32Array(pn),
  };
  const profileIds = new Uint8Array(pn);
  const perSecondToTick = (x: number): number => x / 10;
  profiles.forEach((p, k) => {
    profileIds[k] = p.profileId;
    profile.hp[k] = p.hpUnits;
    profile.atkQ8[k] = Math.round(
      perSecondToTick(p.biteForceMn * war.combat.damagePerMnPerSecondUnits) * 256,
    );
    profile.armourQ8[k] = q8(p.armourFraction);
    profile.speedUnits[k] = Math.round((p.speedCmS * 4096) / 10);
    profile.neutralQ8[k] = q8(p.neutralGroundFraction);
    profile.homeQ8[k] = q8(p.homeGroundFraction);
    profile.raidSizeQ8[k] = q8(p.raidSizeRatio);
  });
  const colonyProfile = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const id = (block.colonies[c] as { profile: string }).profile;
    const k = profiles.findIndex((p) => p.id === id);
    if (k < 0) throw new Error(`scenario ${scenario.id}: unknown war profile ${id}`);
    colonyProfile[c] = k;
  }
  const cb = war.combat;
  const cr = pu(cb.contactRadiusCm);
  const la = pu(cb.localAdvantageRadiusCm);
  const pick = pu(war.corpses.corpsePickupRadiusCm);
  const laDim = cb.localAdvantageScanMaxCount + 2;
  const laTable = new Int32Array(laDim * laDim);
  for (let o = 0; o < laDim; o++)
    for (let f = 0; f < laDim; f++)
      laTable[o * laDim + f] = localAdvantageQ8(
        o,
        f,
        q8(cb.localAdvantageMinRatio),
        q8(cb.localAdvantageMaxRatio),
        cb.localAdvantageRoot,
      );
  const rr = pu(war.raid.radiusCm);
  const ar = pu(war.ai.defendRadiusCm);
  return {
    colonyCount: n,
    playerColony: player,
    control,
    arena: block.arena,
    colonyAnts,
    colonyProfile,
    profileIds,
    profile,
    combat: {
      contactRadiusPu: cr,
      contactR2: cr * cr,
      reachR2: 4 * cr * cr,
      checkPeriod: cb.contactCheckPeriodTicks,
      holdersMax: cb.holdersMaxCount,
      heldNoFlee: cb.heldNoFleeCount,
      heldOutputQ8: q8(cb.heldOutputFraction),
      laRadiusPu: la,
      laR2: la * la,
      laMaxQ8: q8(cb.localAdvantageMaxRatio),
      laMinQ8: q8(cb.localAdvantageMinRatio),
      scanMax: cb.localAdvantageScanMaxCount,
      laTable,
      laDim,
      injuredBelowQ8: q8(cb.injuredBelowFraction),
      injuredSpeedQ8: q8(cb.injuredSpeedFraction),
      fleeQ16: q16(cb.fleeProb),
      fleePeriod: cb.fleeCheckPeriodTicks,
      carrierEngageQ8: q8(cb.carrierEngageFraction),
      homeGroundMin: Math.fround(cb.homeGroundMinUnits),
    },
    corpses: {
      foodUnits: war.corpses.corpseFoodUnits,
      pickupR2: pick * pick,
      decayTicks: behaviourTicks(war.corpses.corpseDecayS),
    },
    alarm: {
      fieldType: fieldType(war.alarm.field),
      depositPerTick: Math.fround(war.alarm.depositUnits / 10),
      burst: Math.fround(war.alarm.burstUnits),
      detect: Math.fround(war.alarm.detectUnits),
      recruitQ16: q16(war.alarm.recruitProb),
      checkPeriod: war.alarm.checkPeriodTicks,
      giveUpTicks: behaviourTicks(war.alarm.giveUpS),
      respondQ8: q8(war.alarm.respondAggressionFraction),
      sortieCount: war.alarm.nestSortieCount,
    },
    raid: {
      radiusPu: rr,
      r2: rr * rr,
      minAttackers: war.raid.minAttackersCount,
      dominanceQ8: q8(war.raid.dominanceRatio),
      breach: Math.round(war.raid.breachUnits),
      decayQ8: q8(war.raid.pressureDecayFraction),
      holdTicks: behaviourTicks(war.raid.holdS),
      loot: war.raid.lootUnits,
    },
    economy: {
      reinforceUnits: war.economy.reinforceFoodPerAntUnits,
      reinforceMax: war.economy.reinforceMaxCount,
    },
    outcome: {
      maxTicks: behaviourTicks(war.outcome.maxDurationS),
      winRatioQ8: q8(war.outcome.timeoutWinRatio),
    },
    ai: {
      periodTicks: behaviourTicks(war.ai.periodS),
      windowTicks: behaviourTicks(war.ai.windowS),
      maxStrokes: war.ai.maxStrokesPerPeriodCount,
      strength: war.ai.strokeStrengthQ8,
      radiusCells: war.ai.strokeRadiusCount,
      defendR2: ar * ar,
      raidKillQ8: q8(war.ai.raidKillRatio),
      raidMin: war.ai.raidMinAntsCount,
      retreatQ8: q8(war.ai.retreatLossRatio),
      segmentPu: pu(war.ai.raidSegmentCm),
      holdPeriods: war.ai.raidHoldPeriodsCount,
    },
  };
}
