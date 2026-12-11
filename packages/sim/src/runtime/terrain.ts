/**
 * The terrain data converted once at load (ADR-012 2.1 to 2.4, G6, G8, G9; ADR-005 section 5):
 * per-kind byte tables, the 256-entry slope table, water depths in hq and the split per-cadence
 * rates. No terrain system reads a `@formicarium/data` object inside a tick.
 *
 * A biome scenario also resolves, from the seed, the soil variant (G9) and with it the tuning
 * overrides (G6), so the runtime of a biome scenario belongs to one seed.
 */
import type {
  BiomeDef,
  BiomeSoilDef,
  BiomeSoilVariantDef,
  BiomeTuningOverridesDef,
  DataFiles,
  EventDef,
  ScenarioDef,
  SoilDef,
  SurfaceKindDef,
  Tuning,
} from '@formicarium/data';
import { rand, systemKey, SystemId } from '../rng.ts';
import { STAGE_SPAN, TERRAIN_KEY, TerrainStage } from '../terrain/constants.ts';
import { FEATURE_SLOTS, MILLI_HQ_PER_MM } from '../terrain/constants.ts';
import { rateQ, rateR } from '../terrain/amount.ts';
import { dielHazardPerVisitQ32, toUint16 } from './convert.ts';

/** Soil material ids of the diggable names a biome band may mix (ADR-006 3.1, G8). */
export const BIOME_SOIL_IDS: Readonly<Record<string, number>> = {
  topsoil: 1,
  clay: 2,
  sand: 3,
  loose: 4,
  thatch: 9,
  loess: 10,
  gravel: 11,
};

/** Surface kind names in id order (ADR-012 2.3). */
export const SURFACE_NAMES = [
  'BARE',
  'SHORT_GRASS',
  'TALL_GRASS',
  'LEAF_LITTER',
  'NEEDLE_LITTER',
  'MOSS',
  'STONE',
  'GRAVEL',
  'SAND',
  'LOG',
  'ROOT',
  'PLANT',
  'PAVING',
  'CRACK',
  'WALL',
  'FLOOR',
  'WATER',
  'DRY_CRUST',
  'TRUNK',
] as const;

/** Height unit `hq` = a quarter of a mm (ADR-012 2.1): `round(mm x 4)`. */
export const mmToHq = (mm: number): number => Math.round(mm * 4);

/**
 * The soil variant of `seed` (G9): the WORLDGEN draw `TERRAIN_KEY + 7 x 2^24`, by the cumulative
 * integer weights. -1 when the soil has no variants.
 */
export function pickSoilVariant(seed: number, soil: BiomeSoilDef): number {
  const v = soil.variants;
  if (v === undefined) return -1;
  let total = 0;
  for (const x of v) total += x.weightCount;
  const u = rand(
    seed,
    systemKey(SystemId.WORLDGEN, 0),
    0,
    TERRAIN_KEY + TerrainStage.VARIANT * STAGE_SPAN,
    0,
  );
  const r = Math.floor((u * total) / 4_294_967_296);
  let acc = 0;
  for (let i = 0; i < v.length; i++) {
    acc += (v[i] as BiomeSoilVariantDef).weightCount;
    if (r < acc) return i;
  }
  return v.length - 1;
}

/** The soil block of a biome as the scenario `soil` shape: the plain block, or the picked variant. */
export function biomeSoilBlock(biome: BiomeDef, variant: number): SoilDef {
  const src: BiomeSoilDef =
    variant < 0 ? biome.soil : (biome.soil.variants as BiomeSoilVariantDef[])[variant]!;
  return {
    bands: src.bands as NonNullable<typeof src.bands>,
    stones: src.stones as NonNullable<typeof src.stones>,
    roots: src.roots as NonNullable<typeof src.roots>,
    groundwaterDepthCm: src.groundwaterDepthCm as number,
    moistureBaseFraction: src.moistureBaseFraction as number,
  };
}

/** Apply allow-listed overrides (G6) to a copy of the tuning; later arguments win. */
export function applyTuningOverrides(
  t: Tuning,
  ...overrides: (BiomeTuningOverridesDef | undefined)[]
): Tuning {
  let water = t.water;
  let collapse = t.collapse;
  let climate = t.climate;
  for (const o of overrides) {
    if (o === undefined) continue;
    if (o.water !== undefined) water = { ...water, ...o.water };
    if (o.collapse !== undefined) collapse = { ...collapse, ...o.collapse };
    if (o.climate !== undefined) climate = { ...climate, ...o.climate };
  }
  return { ...t, water, collapse, climate };
}

/**
 * The tuning a biome scenario runs on: the data tuning with the biome's overrides, then the soil
 * variant's (which win), and the biome's constant temperature in place of `m1TemperatureC`.
 */
export function biomeTuning(t: Tuning, biome: BiomeDef, variant: number): Tuning {
  const v = variant < 0 ? undefined : biome.soil.variants?.[variant];
  const o = applyTuningOverrides(t, biome.tuningOverrides, v?.tuningOverrides);
  return { ...o, colony: { ...o.colony, m1TemperatureC: biome.climate.temperatureC } };
}

/**
 * The scenario a biome run loads: the biome's soil (variant picked) in place of a soil block, and
 * the biome's default rain events unless the scenario lists a rain event of its own.
 */
export function biomeScenario(s: ScenarioDef, biome: BiomeDef, variant: number): ScenarioDef {
  const own = s.events ?? [];
  const events: EventDef[] = own.some((e) => e.kind === 'rain')
    ? own
    : [...(biome.rain.defaultEvents as EventDef[]), ...own];
  return { ...s, soil: biomeSoilBlock(biome, variant), events };
}

/** Tables and constants of the terrain systems, in sim units. */
export interface RuntimeTerrain {
  readonly biome: BiomeDef;
  readonly seed: number;
  /** Index of the picked soil variant, or -1. */
  readonly variantIndex: number;
  readonly variantName: string;
  // per surface kind (64 slots)
  /** Walk speed factor, Q8 (at most 320). */
  readonly walkQ8: Uint16Array;
  readonly blocks: Uint8Array;
  readonly nestSite: Uint8Array;
  readonly roofed: Uint8Array;
  readonly capMaterial: Uint8Array;
  readonly capDepthCm: Uint8Array;
  /** 0..255 share of sun blocked at ground level. */
  readonly coverQ8: Uint8Array;
  /** Surface heat offset in 1/8 C. */
  readonly heatQ8: Uint8Array;
  /** 0 none, 1 dome, 2 cylinder. */
  readonly heightProfile: Uint8Array;
  /** Infiltration in milli-hq per game hour, split (q, r). */
  readonly infilQ: Int32Array;
  readonly infilR: Int32Array;
  /** `slopeSpeedQ8[clamp(g + 128, 0, 255)]`, g = gradQ6 along the heading. */
  readonly slopeSpeedQ8: Uint16Array;
  readonly waterBlockDepthHq: number;
  readonly wadeQ8: number;
  readonly entranceFloodDepthHq: number;
  /** Surface drowning hazard of one physiology visit, Q32. */
  readonly drownPerVisitQ32: number;
  /** Evaporation, milli-hq per game hour, split. */
  readonly evapQ: number;
  readonly evapR: number;
  /** Rain at full intensity, milli-hq per game hour. */
  readonly rainFullA: number;
  readonly flowQ8: number;
  readonly edgeDrainFlag: boolean;
  /** Spacing of the noise-rule lattice in terrain cells (`tuning.terrain.noiseLatticeCm / 2`). */
  readonly noiseLatticeCells: number;
}

function curve(
  up: readonly { gradeRatio: number; speedFraction: number }[],
  down: readonly { gradeRatio: number; speedFraction: number }[],
): Uint16Array {
  const out = new Uint16Array(256);
  // gradQ6 g -> ratio g / 64; linear between breakpoints in Q16, then Q8
  const eval1 = (
    pts: readonly { gradeRatio: number; speedFraction: number }[],
    g: number,
  ): number => {
    const x = g * 4; // gradeRatio in 1/256 (g/64 = g*4/256)
    let prev = pts[0] as { gradeRatio: number; speedFraction: number };
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i] as { gradeRatio: number; speedFraction: number };
      const x0 = Math.round(prev.gradeRatio * 256);
      const x1 = Math.round(p.gradeRatio * 256);
      if (x <= x1 || i === pts.length - 1) {
        const y0 = Math.round(prev.speedFraction * 256);
        const y1 = Math.round(p.speedFraction * 256);
        if (x1 === x0) return y1;
        const xc = x > x1 ? x1 : x;
        return y0 + Math.floor(((y1 - y0) * (xc - x0) * 2 + (x1 - x0)) / ((x1 - x0) * 2));
      }
      prev = p;
    }
    return Math.round((prev.speedFraction as number) * 256);
  };
  for (let k = 0; k < 256; k++) {
    const g = k - 128; // uphill positive
    out[k] = g <= 0 ? eval1(down, -g) : eval1(up, g);
  }
  return out;
}

/** Convert the surface kinds, the terrain tuning and the biome for one run. */
export function loadTerrainRuntime(
  bundle: DataFiles,
  tuning: Tuning,
  biome: BiomeDef,
  seed: number,
  variantIndex: number,
  physiologyPeriodTicks: number,
): RuntimeTerrain {
  const t = tuning.terrain;
  if (t.noiseLatticeCm % 2 !== 0)
    throw new Error(
      `tuning.terrain.noiseLatticeCm: ${t.noiseLatticeCm} is not a whole number of 2 cm cells`,
    );
  const walkQ8 = new Uint16Array(FEATURE_SLOTS);
  const blocks = new Uint8Array(FEATURE_SLOTS);
  const nestSite = new Uint8Array(FEATURE_SLOTS);
  const roofed = new Uint8Array(FEATURE_SLOTS);
  const capMaterial = new Uint8Array(FEATURE_SLOTS);
  const capDepthCm = new Uint8Array(FEATURE_SLOTS);
  const coverQ8 = new Uint8Array(FEATURE_SLOTS);
  const heatQ8 = new Uint8Array(FEATURE_SLOTS);
  const heightProfile = new Uint8Array(FEATURE_SLOTS);
  const infilQ = new Int32Array(FEATURE_SLOTS);
  const infilR = new Int32Array(FEATURE_SLOTS);
  for (const name of SURFACE_NAMES) {
    const k: SurfaceKindDef = bundle.surfaces.kinds[name];
    const id = k.kindId;
    const where = `surfaces.kinds.${name}`;
    walkQ8[id] = toUint16(`${where}.walkSpeedFraction`, Math.round(k.walkSpeedFraction * 256));
    blocks[id] = k.blocksFlag ? 1 : 0;
    nestSite[id] = k.nestSiteFlag ? 1 : 0;
    roofed[id] = k.roofedFlag ? 1 : 0;
    capMaterial[id] = k.capMaterialId;
    capDepthCm[id] = k.capDepthCm;
    coverQ8[id] = Math.min(255, Math.round(k.coverFraction * 256));
    heatQ8[id] = Math.min(255, Math.max(0, Math.round(k.heatOffsetC * 8)));
    heightProfile[id] = k.heightProfile === 'dome' ? 1 : k.heightProfile === 'cylinder' ? 2 : 0;
    const a = Math.round(k.infiltrationMmPerGameHour * MILLI_HQ_PER_MM);
    infilQ[id] = rateQ(a);
    infilR[id] = rateR(a);
  }
  const evap = Math.round(t.evapMmPerGameHour * MILLI_HQ_PER_MM);
  const variant =
    variantIndex < 0 ? undefined : (biome.soil.variants as BiomeSoilVariantDef[])[variantIndex];
  return {
    biome,
    seed,
    variantIndex,
    variantName: variant === undefined ? '' : variant.name,
    walkQ8,
    blocks,
    nestSite,
    roofed,
    capMaterial,
    capDepthCm,
    coverQ8,
    heatQ8,
    heightProfile,
    infilQ,
    infilR,
    slopeSpeedQ8: curve(t.slopeSpeedUphill, t.slopeSpeedDownhill),
    waterBlockDepthHq: mmToHq(t.waterBlockDepthMm),
    wadeQ8: Math.round(t.wadeSpeedFraction * 256),
    entranceFloodDepthHq: mmToHq(t.entranceFloodDepthMm),
    drownPerVisitQ32: dielHazardPerVisitQ32(
      t.surfaceDrownHazardPerGameHour,
      physiologyPeriodTicks,
      'terrain.surfaceDrownHazardPerGameHour',
    ),
    evapQ: rateQ(evap),
    evapR: rateR(evap),
    rainFullA: Math.round(biome.rain.fullIntensityMmPerGameHour * MILLI_HQ_PER_MM),
    flowQ8: Math.round(t.runoffFlowFraction * 256),
    edgeDrainFlag: biome.rain.edgeDrainFlag,
    noiseLatticeCells: t.noiseLatticeCm / 2,
  };
}
