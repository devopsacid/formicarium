/**
 * A scenario converted once at load: positions in pu (1/256 cm), durations in ticks, piles in ng.
 * Toy scenarios keep their M0 shape in `def`; living scenarios add the nest, founders, events and
 * piles (ADR-008 b, k).
 */
import type { PileDef, ScenarioDef } from '@formicarium/data';
import {
  designGameDaysTicks,
  designPerGameDayNgPerTickQ8,
  lifeHistoryTicksOf,
  stockNg,
  toInt32,
  type TimeBasis,
} from './convert.ts';
import { Nutrient, foodIndex, type NutrientId, type RuntimeFoods } from './foods.ts';

const PU_PER_CM = 256;

/** Zone kinds (ADR-008 b.1); 4 is the midden, which is a surface point and not a zone. */
export const ZoneKind = {
  GENERAL: 0,
  QUEEN: 1,
  BROOD: 2,
  STORE: 3,
  MIDDEN: 4,
  ENTRY: 5,
  PUPA: 6,
  GUARD: 7,
} as const;
const ZONE_BY_NAME = {
  queen: ZoneKind.QUEEN,
  brood: ZoneKind.BROOD,
  store: ZoneKind.STORE,
  entry: ZoneKind.ENTRY,
  pupa: ZoneKind.PUPA,
  guard: ZoneKind.GUARD,
} as const;

export const EventKind = { CUT_NUTRIENT: 1, REMOVE_QUEEN: 2, ADD_PILE: 3 } as const;

export interface RuntimeZone {
  kind: number;
  xPu: number;
  yPu: number;
  wPu: number;
  hPu: number;
}

export interface RuntimeNest {
  wPu: number;
  hPu: number;
  /** Portal x on the top edge (y = 0). */
  portalXPu: number;
  middenOffsetXPu: number;
  middenOffsetYPu: number;
  zones: RuntimeZone[];
}

export interface RuntimeFounders {
  queens: number;
  workers: number;
  /** Founder worker ages are spread evenly between these (lifeHistory ticks). */
  workerAgeMinTicks: number;
  workerAgeMaxTicks: number;
  eggs: number;
  larvae: number;
  pupae: number;
}

export interface RuntimePile {
  xPu: number;
  yPu: number;
  radiusPu: number;
  /** Food type index and its nutrient. */
  food: number;
  nutrient: NutrientId;
  /** Amount64 values, ng (stock class). */
  stockNg: number;
  capNg: number;
  /** ng per tick in Q8 (design class); 0 when the pile does not renew. */
  renewNgPerTickQ8: number;
  qualityQ8: number;
}

export interface RuntimeEvent {
  kind: number;
  /** Trigger tick (design class), or -1. */
  atTick: number;
  /** Trigger worker count, or 0. */
  whenWorkersAtLeast: number;
  nutrient: NutrientId;
  colony: number;
  pile: RuntimePile | null;
}

export interface RuntimeScenario {
  id: string;
  colonyModel: 'toy' | 'living';
  /** The scenario as written (cm, toy piles in food units). The toy loader reads this. */
  def: ScenarioDef;
  /** Index in `Runtime.species` of the scenario's species, or -1 for toy scenarios. */
  speciesIndex: number;
  nest: RuntimeNest | null;
  founders: RuntimeFounders | null;
  events: RuntimeEvent[];
  /** Living piles in file order; empty for toy scenarios. */
  piles: RuntimePile[];
}

function pileOf(p: PileDef, foods: RuntimeFoods, where: string): RuntimePile {
  const food = foodIndex(p.food);
  const cap = p.capUg === undefined ? p.stockUg : p.capUg;
  return {
    xPu: Math.round(p.xCm * PU_PER_CM),
    yPu: Math.round(p.yCm * PU_PER_CM),
    radiusPu: Math.round(p.radiusCm * PU_PER_CM),
    food,
    nutrient: foods.nutrient[food] === Nutrient.SUGAR ? Nutrient.SUGAR : Nutrient.PREY,
    stockNg: stockNg(p.stockUg),
    capNg: stockNg(cap),
    renewNgPerTickQ8:
      p.renewUgPerGameDay === undefined || p.renewUgPerGameDay === 0
        ? 0
        : designPerGameDayNgPerTickQ8(p.renewUgPerGameDay, `${where}.renewUgPerGameDay`),
    qualityQ8: p.qualityQ8,
  };
}

export function convertScenario(
  s: ScenarioDef,
  speciesIndex: number,
  foods: RuntimeFoods,
  basis: TimeBasis,
): RuntimeScenario {
  const living = (s.colonyModel ?? 'toy') === 'living';
  const where = `scenario(${s.id})`;
  // The legacy chamber (ADR-008 b.1); an M2 nest has no chamber keys (ADR-006 section 4.3).
  const legacy = s.nest;
  const nest: RuntimeNest | null =
    legacy?.chamberWidthCm === undefined ||
    legacy.chamberHeightCm === undefined ||
    legacy.portalXCm === undefined ||
    legacy.zones === undefined
      ? null
      : {
          wPu: Math.round(legacy.chamberWidthCm * PU_PER_CM),
          hPu: Math.round(legacy.chamberHeightCm * PU_PER_CM),
          portalXPu: Math.round(legacy.portalXCm * PU_PER_CM),
          middenOffsetXPu: Math.round(legacy.middenOffsetXCm * PU_PER_CM),
          middenOffsetYPu: Math.round(legacy.middenOffsetYCm * PU_PER_CM),
          zones: legacy.zones.map((z) => ({
            kind: ZONE_BY_NAME[z.kind],
            xPu: Math.round(z.xCm * PU_PER_CM),
            yPu: Math.round(z.yCm * PU_PER_CM),
            wPu: Math.round(z.widthCm * PU_PER_CM),
            hPu: Math.round(z.heightCm * PU_PER_CM),
          })),
        };
  const f = s.founders;
  const founders: RuntimeFounders | null =
    f === undefined
      ? null
      : {
          queens: f.queenCount,
          workers: f.workerCount,
          workerAgeMinTicks: lifeHistoryTicksOf(f.workerAgeMinRealDays, basis),
          workerAgeMaxTicks: lifeHistoryTicksOf(f.workerAgeMaxRealDays, basis),
          eggs: f.eggCount,
          larvae: f.larvaCount,
          pupae: f.pupaCount,
        };
  const piles = (s.piles ?? []).map((p, i) => pileOf(p, foods, `${where}.piles[${i}]`));
  const events: RuntimeEvent[] = (s.events ?? []).map((e, i) => ({
    kind: EventKind[
      e.kind === 'cutNutrient'
        ? 'CUT_NUTRIENT'
        : e.kind === 'removeQueen'
          ? 'REMOVE_QUEEN'
          : 'ADD_PILE'
    ],
    atTick:
      e.atGameDays === undefined
        ? -1
        : toInt32(
            `${where}.events[${i}].atGameDays`,
            designGameDaysTicks(e.atGameDays, `${where}.events[${i}].atGameDays`),
          ),
    whenWorkersAtLeast: e.whenWorkersAtLeastCount ?? 0,
    nutrient: e.nutrient === 'prey' ? Nutrient.PREY : Nutrient.SUGAR,
    colony: e.colony ?? 0,
    pile: e.pile === undefined ? null : pileOf(e.pile, foods, `${where}.events[${i}].pile`),
  }));
  return {
    id: s.id,
    colonyModel: living ? 'living' : 'toy',
    def: s,
    speciesIndex,
    nest,
    founders,
    events,
    piles,
  };
}
