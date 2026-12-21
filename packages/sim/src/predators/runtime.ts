/**
 * The predator data converted once at load (ADR-015 section 4.3 and addendum E, ADR-005 section
 * 5): speeds in 1/4096 cm per tick, radii in pu, probabilities in Q16, times in ticks, surface
 * kind names in masks. No predator system reads a `@formicarium/data` object inside a tick.
 */
import type { BiomeDef, PredatorsDef, SurfacesDef } from '@formicarium/data';
import { TICKS_PER_DAY } from '../time.ts';
import { behaviourTicksOf, q16, speedUnits, toInt32 } from '../runtime/convert.ts';
import { SURFACE_NAMES } from '../runtime/terrain.ts';
import { fieldType, type RuntimeFieldType } from '../runtime/tuning.ts';

const PU_PER_CM = 256;
const cmPu = (cm: number): number => Math.round(cm * PU_PER_CM);
const TICKS_PER_YEAR = TICKS_PER_DAY * 28;

/** One animal profile of a run (a hunter or the bird); unused fields are 0. */
export interface RuntimeKind {
  readonly id: string;
  readonly kindId: number;
  readonly isBird: boolean;
  /** Spawn count of a hunter: `round(density x area)`. */
  readonly count: number;
  readonly walkSpeed: number;
  readonly walkSpeedFed: number;
  readonly sprintSpeed: number;
  readonly detectPu: number;
  readonly reachPu: number;
  readonly strikeQ16: number;
  readonly cooldownTicks: number;
  readonly handleTicks: number;
  readonly searchAfterKillTicks: number;
  readonly maxKillsPerDay: number;
  readonly ambushTicks: number;
  readonly relocMinPu: number;
  readonly relocMaxPu: number;
  readonly homeRangePu: number;
  /** Hunts at night (true) or by day. */
  readonly night: boolean;
  /** Season window in ticks of the 28-day year, `[from, to)`. */
  readonly seasonFromTick: number;
  readonly seasonToTick: number;
  /** The constant surface temperature is inside the kind's gates (inert until M3.1). */
  readonly tempOk: boolean;
  /** 1 per surface kind id where the anchor may sit (all 0 = anywhere walkable). */
  readonly habitat: Uint8Array;
  /** 1 per surface kind id the anchor must touch (jumping spider), or null. */
  readonly anchorNext: Uint8Array | null;
  /** Same for the beetle's shelter, or null. */
  readonly shelterNext: Uint8Array | null;
  // bird
  readonly radiusPu: number;
  readonly warningTicks: number;
  readonly visitTicks: number;
  readonly killQ16: number;
  readonly minEntrancePu: number;
  readonly minAnts: number;
  readonly topCells: number;
  readonly visitsQ16: number;
  readonly maxKillsPerVisit: number;
  /** Canopy shade limit, Q8 (256 = no limit). */
  readonly canopyMaxQ8: number;
}

export interface RuntimePredators {
  /** By `AnimalKind` id (0..15); undefined where the run has no such profile. */
  readonly byKind: readonly (RuntimeKind | undefined)[];
  /** Hunters then the bird, in the biome's order. */
  readonly kinds: readonly RuntimeKind[];
  readonly bird: RuntimeKind | null;
  readonly entranceSafePu: number;
  readonly entranceSafe2: number;
  readonly minWorkers: number;
  readonly perWorkerMilli: number;
  readonly budgetCapQ8: number;
  readonly overdrawCount: number;
  readonly killAlarmUnits: number;
  readonly missAlarmUnits: number;
  readonly avoidUnits: number;
  readonly avoidMaxUnits: number;
  readonly patchHalf: number;
  readonly strikeCheckTicks: number;
  readonly detectUnits: number;
  readonly hazardScaleQ16: number;
  readonly hideTicks: number;
  readonly maxPlaced: number;
  readonly lifetimeTicks: number;
  readonly birdCooldownTicks: number;
  /** First tick of daylight in the day, and one past the last (`7200 - dayStart`). */
  readonly dayStartTick: number;
  readonly dayEndTick: number;
  readonly trailFractionQ16: number;
  readonly trailSearchPu: number;
  readonly trailMinUnits: number;
  readonly anchorAttempts: number;
  readonly alarmField: RuntimeFieldType;
  readonly worldWidthPu: number;
  readonly worldHeightPu: number;
}

function mask(names: readonly string[] | undefined, path: string): Uint8Array | null {
  if (names === undefined) return null;
  const m = new Uint8Array(SURFACE_NAMES.length);
  for (const n of names) {
    const k = (SURFACE_NAMES as readonly string[]).indexOf(n);
    if (k < 0) throw new Error(`${path}: unknown surface kind ${n}`);
    m[k] = 1;
  }
  return m;
}

export function loadPredatorRuntime(
  data: PredatorsDef,
  biome: BiomeDef,
  _surfaces: SurfacesDef,
): RuntimePredators {
  const sh = data.shared;
  const area = (biome.world.worldWidthCm * biome.world.worldHeightCm) / 10_000;
  const tempC = biome.climate.temperatureC;
  const byKind: (RuntimeKind | undefined)[] = new Array<RuntimeKind | undefined>(16).fill(
    undefined,
  );
  const kinds: RuntimeKind[] = [];
  const empty = new Uint8Array(SURFACE_NAMES.length);
  biome.predators.animals.forEach((a, n) => {
    const k = data.kinds.find((x) => x.id === a.animal);
    if (k === undefined) throw new Error(`biome ${biome.id}.predators[${n}]: unknown ${a.animal}`);
    const path = `predators.${k.id}`;
    const isBird = k.role === 'areaEvent';
    const night = (a.light ?? k.light ?? 'day') === 'night';
    const dayTicks = (v: number): number => Math.round(v * TICKS_PER_DAY);
    const rk: RuntimeKind = {
      id: k.id,
      kindId: k.kindId,
      isBird,
      count: isBird ? 0 : Math.round((a.densityPerSquareMetreCount as number) * area),
      walkSpeed: isBird ? 0 : speedUnits(k.walkSpeedCmS as number, `${path}.walkSpeedCmS`),
      walkSpeedFed:
        k.walkSpeedFedCmS === undefined
          ? 0
          : speedUnits(k.walkSpeedFedCmS, `${path}.walkSpeedFedCmS`),
      sprintSpeed:
        k.sprintSpeedCmS === undefined ? 0 : speedUnits(k.sprintSpeedCmS, `${path}.sprintSpeedCmS`),
      detectPu: cmPu(k.detectRadiusCm ?? 0),
      reachPu: cmPu(k.strikeReachCm ?? 0),
      strikeQ16: q16(k.strikeSuccessFraction ?? 0),
      cooldownTicks: isBird
        ? 0
        : behaviourTicksOf(`${path}.strikeCooldownS`, k.strikeCooldownS as number),
      handleTicks: isBird ? 0 : behaviourTicksOf(`${path}.handlingS`, k.handlingS as number),
      searchAfterKillTicks:
        k.searchAfterKillS === undefined
          ? 0
          : behaviourTicksOf(`${path}.searchAfterKillS`, k.searchAfterKillS),
      maxKillsPerDay: k.maxKillsPerGameDay ?? 0,
      ambushTicks: k.ambushS === undefined ? 0 : behaviourTicksOf(`${path}.ambushS`, k.ambushS),
      relocMinPu: cmPu(k.relocateMinCm ?? 0),
      relocMaxPu: cmPu(k.relocateMaxCm ?? 0),
      homeRangePu: cmPu(k.homeRangeRadiusCm ?? 0),
      night,
      seasonFromTick: dayTicks(a.seasonFromGameDays),
      seasonToTick: dayTicks(a.seasonToGameDays),
      tempOk: isBird || (tempC >= (k.activeMinSurfaceC as number) && tempC <= sh.activeMaxSurfaceC),
      habitat: mask(k.habitatKinds, `${path}.habitatKinds`) ?? empty,
      anchorNext: mask(k.anchorNextToKinds, `${path}.anchorNextToKinds`),
      shelterNext: mask(k.shelterNextToKinds, `${path}.shelterNextToKinds`),
      radiusPu: cmPu(k.radiusCm ?? 0),
      warningTicks: k.warningS === undefined ? 0 : behaviourTicksOf(`${path}.warningS`, k.warningS),
      visitTicks: k.visitS === undefined ? 0 : behaviourTicksOf(`${path}.visitS`, k.visitS),
      killQ16: q16(k.killProbPerAntPerS ?? 0),
      minEntrancePu: cmPu(k.minEntranceDistanceCm ?? 0),
      minAnts: k.minAntsCount ?? 0,
      topCells: k.landingTopCellsCount ?? 0,
      visitsQ16: q16(a.visitsPerGameDay ?? 0),
      maxKillsPerVisit: a.maxKillsPerVisitCount ?? 0,
      canopyMaxQ8:
        a.maxCanopyShadeFraction === undefined ? 256 : Math.round(a.maxCanopyShadeFraction * 256),
    };
    kinds.push(rk);
    byKind[rk.kindId] = rk;
  });
  const dayStart = Math.round((TICKS_PER_DAY / 2) * biome.light.nightFraction);
  const safe = cmPu(sh.entranceSafeRadiusCm);
  return {
    byKind,
    kinds,
    bird: kinds.find((k) => k.isBird) ?? null,
    entranceSafePu: safe,
    entranceSafe2: safe * safe,
    minWorkers: sh.predationMinWorkersCount,
    perWorkerMilli: toInt32(
      'predators.perWorkerMilli',
      Math.round(biome.predators.killBudgetPerWorkerPerGameDay * 1000),
    ),
    budgetCapQ8: Math.round(sh.killBudgetMaxGameDays * 256),
    overdrawCount: sh.killBudgetOverdrawCount,
    killAlarmUnits: sh.killAlarmUnits,
    missAlarmUnits: sh.missAlarmUnits,
    avoidUnits: sh.avoidNoEntryUnits,
    avoidMaxUnits: sh.avoidSiteMaxUnits,
    patchHalf: (sh.avoidPatchCellsCount - 1) >> 1,
    strikeCheckTicks: sh.strikeCheckPeriodTicks,
    detectUnits: sh.alarm.detectUnits,
    hazardScaleQ16: q16(sh.outsideHazardScaleFraction),
    hideTicks: behaviourTicksOf('predators.hideS', sh.hideS),
    maxPlaced: sh.player.maxAliveCount,
    lifetimeTicks: Math.round(sh.player.lifetimeGameDays * TICKS_PER_DAY),
    birdCooldownTicks: behaviourTicksOf(
      'predators.birdCooldownS',
      Math.max(0.1, sh.player.birdCooldownS),
    ),
    dayStartTick: dayStart,
    dayEndTick: TICKS_PER_DAY - dayStart,
    trailFractionQ16: q16(sh.trailAnchorFraction),
    trailSearchPu: cmPu(sh.trailAnchorSearchCm),
    trailMinUnits: sh.trailAnchorMinUnits,
    anchorAttempts: sh.anchorAttemptsCount,
    alarmField: fieldType(sh.alarm.field),
    worldWidthPu: cmPu(biome.world.worldWidthCm),
    worldHeightPu: cmPu(biome.world.worldHeightCm),
  };
}

/** Ticks of the 28-day year at `tick`. */
export const tickOfYear = (tick: number): number => tick % TICKS_PER_YEAR;
