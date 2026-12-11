/**
 * A scenario converted once at load: positions in pu (1/256 cm), durations in ticks, piles in ng.
 * Toy scenarios keep their M0 shape in `def`; living scenarios add the nest, founders, events and
 * piles (ADR-008 b, k).
 */
import type { PileDef, ScenarioDef, SoilDef } from '@formicarium/data';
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
  general: ZoneKind.GENERAL,
  queen: ZoneKind.QUEEN,
  brood: ZoneKind.BROOD,
  store: ZoneKind.STORE,
  entry: ZoneKind.ENTRY,
  pupa: ZoneKind.PUPA,
  guard: ZoneKind.GUARD,
} as const;

export const EventKind = {
  CUT_NUTRIENT: 1,
  REMOVE_QUEEN: 2,
  ADD_PILE: 3,
  RAIN: 4,
  VIBRATION: 5,
} as const;

/** `nest.mode` of an M2 nest (ADR-006 section 8). */
export const NestMode = { PREBUILT: 0, FOUNDING: 1 } as const;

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
  /** rain: how long it rains, in ticks (design class). 0 for other kinds. */
  durationTicks?: number;
  /** rain: intensity, Q8 (256 = 1). 0 for other kinds. */
  intensityQ8?: number;
  /** vibration: the nest row. 0 for other kinds. */
  nest?: number;
}

/** A rectangle carved to air at load (cells of 1 cm, section frame). */
export interface RuntimeCarve {
  x: number;
  y: number;
  w: number;
  h: number;
  tag: number;
}

export interface RuntimeSoilBand {
  /** Bottom of the band in cells below the ground line. */
  toDepth: number;
  /** Cumulative weights, Q16, in the order of `ids`; the last is 65,536. */
  cumQ16: number[];
  /** Material ids in cumulative order; absent means topsoil, clay, sand, loose (1..4). A biome band lists its own, with THATCH 9, LOESS 10, GRAVEL 11. */
  ids?: number[];
}

/** The soil block in integers (ADR-006 section 3.3): draws compare against these thresholds. */
export interface RuntimeSoil {
  bands: RuntimeSoilBand[];
  stoneCount: number;
  stoneRadiusMinPu: number;
  stoneRadiusMaxPu: number;
  rootCount: number;
  rootLengthMin: number;
  rootLengthMax: number;
  rootMaxDepth: number;
  groundwaterDepth: number;
  moistureBaseQ8: number;
}

/** The M2 nest block (ADR-006 sections 2, 4.3, 8): a soil section, founded or prebuilt. */
export interface RuntimeNestM2 {
  mode: number;
  sectionW: number;
  sectionD: number;
  maxNests: number;
  /** Founding: where the queen lands, in pu. 0 for a prebuilt nest. */
  landingXPu: number;
  landingYPu: number;
  /** Prebuilt: surface point of the left end of the ground line, in pu. 0 when founding (the site). */
  anchorXPu: number;
  anchorYPu: number;
  axisBam: number;
  carve: RuntimeCarve[];
  entranceX: number[];
  soil: RuntimeSoil;
}

export interface RuntimeScenario {
  id: string;
  colonyModel: 'toy' | 'living';
  /** The scenario as written (cm, toy piles in food units). The toy loader reads this. */
  def: ScenarioDef;
  /** Index in `Runtime.species` of the scenario's species, or -1 for toy scenarios. */
  speciesIndex: number;
  nest: RuntimeNest | null;
  /** The M2 section (scenarios with a soil block), else null. A scenario has `nest` or `nestM2`, not both. */
  nestM2: RuntimeNestM2 | null;
  founders: RuntimeFounders | null;
  events: RuntimeEvent[];
  /** Living piles in file order; empty for toy scenarios. */
  piles: RuntimePile[];
}

export function pileOf(p: PileDef, foods: RuntimeFoods, where: string): RuntimePile {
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

const SOIL_ORDER = ['topsoil', 'clay', 'sand', 'loose'] as const;
/** Order of a biome band: the legacy four, then the ADR-012 G8 materials (ids 9, 10, 11). */
const BIOME_SOIL_ORDER = [...SOIL_ORDER, 'thatch', 'loess', 'gravel'] as const;
const SOIL_IDS: Readonly<Record<string, number>> = {
  topsoil: 1,
  clay: 2,
  sand: 3,
  loose: 4,
  thatch: 9,
  loess: 10,
  gravel: 11,
};

function soilOf(soil: SoilDef, sectionW: number, sectionD: number, biome: boolean): RuntimeSoil {
  return {
    bands: soil.bands.map((b) => {
      const cum: number[] = [];
      const ids: number[] = [];
      let acc = 0;
      for (const m of biome ? BIOME_SOIL_ORDER : SOIL_ORDER) {
        const w = b.materialWeights[m] ?? 0;
        if (biome && w === 0 && cum.length >= SOIL_ORDER.length) continue; // unused extra material
        acc += w;
        cum.push(Math.round(acc * 65_536));
        ids.push(SOIL_IDS[m] as number);
      }
      cum[cum.length - 1] = 65_536;
      return { toDepth: b.toDepthCm, cumQ16: cum, ids };
    }),
    stoneCount: Math.round((soil.stones.perSquareMetreCount * sectionW * sectionD) / 10_000),
    stoneRadiusMinPu: Math.round(soil.stones.radiusMinCm * PU_PER_CM),
    stoneRadiusMaxPu: Math.round(soil.stones.radiusMaxCm * PU_PER_CM),
    rootCount: Math.round((soil.roots.perMetreCount * sectionW) / 100),
    rootLengthMin: Math.round(soil.roots.lengthMinCm),
    rootLengthMax: Math.round(soil.roots.lengthMaxCm),
    rootMaxDepth: Math.round(soil.roots.maxDepthCm),
    groundwaterDepth: soil.groundwaterDepthCm,
    moistureBaseQ8: Math.round(soil.moistureBaseFraction * 256),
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
  const m2 = s.nest;
  const nestM2: RuntimeNestM2 | null =
    s.soil === undefined ||
    m2?.sectionWidthCm === undefined ||
    m2.sectionDepthCm === undefined ||
    m2.maxNestsCount === undefined
      ? null
      : {
          mode: m2.mode === 'founding' ? NestMode.FOUNDING : NestMode.PREBUILT,
          sectionW: m2.sectionWidthCm,
          sectionD: m2.sectionDepthCm,
          maxNests: m2.maxNestsCount,
          landingXPu: Math.round((m2.landingXCm ?? 0) * PU_PER_CM),
          landingYPu: Math.round((m2.landingYCm ?? 0) * PU_PER_CM),
          anchorXPu: Math.round((m2.anchorXCm ?? 0) * PU_PER_CM),
          anchorYPu: Math.round((m2.anchorYCm ?? 0) * PU_PER_CM),
          axisBam: m2.sectionAxisBam ?? 0,
          carve: (m2.carve ?? []).map((c) => ({
            x: c.xCm,
            y: c.yCm,
            w: c.widthCm,
            h: c.heightCm,
            tag: ZONE_BY_NAME[c.tag],
          })),
          entranceX: [...(m2.entranceXCm ?? [])],
          soil: soilOf(s.soil, m2.sectionWidthCm, m2.sectionDepthCm, s.biome !== undefined),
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
  const EVENT_BY_NAME = {
    cutNutrient: EventKind.CUT_NUTRIENT,
    removeQueen: EventKind.REMOVE_QUEEN,
    addPile: EventKind.ADD_PILE,
    rain: EventKind.RAIN,
    vibration: EventKind.VIBRATION,
  } as const;
  const events: RuntimeEvent[] = (s.events ?? []).map((e, i) => ({
    kind: EVENT_BY_NAME[e.kind],
    durationTicks:
      e.durationGameDays === undefined
        ? 0
        : designGameDaysTicks(e.durationGameDays, `${where}.events[${i}].durationGameDays`),
    intensityQ8: Math.round((e.intensityFraction ?? 0) * 256),
    nest: e.nest ?? 0,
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
    nestM2,
    founders,
    events,
    piles,
  };
}
