/**
 * Cross-field rules of the ENV data (ADR-012 sections 2.3, 2.6, 3 and addendum G1 to G9): the
 * surface kinds, the environment materials, the biome files and the scenarios that name a biome.
 * Each rule throws `Error("<path>: <message>")` and has a test in `env-data.test.ts`.
 */
import type {
  BiomeBandDef,
  BiomeDef,
  BiomeSoilDef,
  BiomeTuningOverridesDef,
  MaterialsEnvDef,
  ScenarioDef,
  SurfacesDef,
} from './generated/types.ts';
import type { JsonSchema, SchemaDoc } from './schema-check.ts';
import { hasUnitSuffix } from './units.ts';

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

/** Surface kind names in id order (ADR-012 2.3). Ids 19 to 63 are reserved. */
export const SURFACE_KIND_NAMES = [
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
export type SurfaceKindName = (typeof SURFACE_KIND_NAMES)[number];

/** Kinds that block movement (ADR-012 2.3, G1). */
export const BLOCKING_KINDS: readonly SurfaceKindName[] = ['WALL', 'WATER', 'TRUNK'];

/** Highest material id that exists (ADR-006 3.1 and G8); 12 to 15 are reserved. */
const MAX_MATERIAL_ID = 11;

// -------------------------------------------------------------- surfaces

export function ruleSurfaces(s: SurfacesDef): void {
  SURFACE_KIND_NAMES.forEach((name, id) => {
    const k = s.kinds[name];
    const p = `surfaces.kinds.${name}`;
    if (k.kindId !== id) fail(`${p}.kindId`, `must be ${id} (ids are fixed forever)`);
    const blocks = BLOCKING_KINDS.includes(name);
    if (k.blocksFlag !== blocks) fail(`${p}.blocksFlag`, `must be ${String(blocks)}`);
    if (name === 'BARE' && k.walkSpeedFraction !== 1)
      fail(`${p}.walkSpeedFraction`, 'BARE is the reference and stays exactly 1');
    if (blocks) {
      if (k.walkSpeedFraction !== 0)
        fail(`${p}.walkSpeedFraction`, 'a kind that blocks is never walked on; use 0');
      if (k.nestSiteFlag) fail(`${p}.nestSiteFlag`, 'a kind that blocks is no nest site');
      // only WALL carries a cap: the foundation under a house wall (ADR-012 S-TER ruling 4)
      if (k.capMaterialId !== 0 && name !== 'WALL')
        fail(`${p}.capMaterialId`, 'a kind that blocks has no cap (except the WALL foundation)');
    } else if (!(k.walkSpeedFraction > 0)) {
      fail(`${p}.walkSpeedFraction`, 'a walkable kind needs a factor above 0');
    }
    if (k.roofedFlag !== (name === 'FLOOR'))
      fail(`${p}.roofedFlag`, `must be ${String(name === 'FLOOR')} (only FLOOR is roofed)`);
    if (name === 'TRUNK' && k.heightProfile !== 'none')
      fail(
        `${p}.heightProfile`,
        'TRUNK has no height in the sim plane (G1); the object list has it',
      );
    if (k.capMaterialId === 0) {
      if (k.capDepthCm !== 0) fail(`${p}.capDepthCm`, 'must be 0 without a cap material');
    } else {
      if (k.capMaterialId > MAX_MATERIAL_ID)
        fail(`${p}.capMaterialId`, `material ${k.capMaterialId} does not exist`);
      if (k.capDepthCm < 1) fail(`${p}.capDepthCm`, 'a cap material needs a depth of at least 1');
    }
  });
}

// ------------------------------------------------------------- materials

const ENV_MATERIAL_IDS = { thatch: 9, loess: 10, gravel: 11 } as const;

/** Ids fixed forever (G8); a diggable material has a dig time and spans, as in ruleMaterials. */
export function ruleMaterialsEnv(m: MaterialsEnvDef): void {
  for (const name of Object.keys(ENV_MATERIAL_IDS) as (keyof typeof ENV_MATERIAL_IDS)[]) {
    const x = m.materials[name];
    const p = `materialsEnv.materials.${name}`;
    if (x.materialId !== ENV_MATERIAL_IDS[name])
      fail(`${p}.materialId`, `must be ${ENV_MATERIAL_IDS[name]}`);
    if (x.anchorFlag && x.diggableFlag) fail(`${p}.diggableFlag`, 'an anchor cannot be dug');
    if (x.diggableFlag) {
      if (!(x.grainDigS > 0))
        fail(`${p}.grainDigS`, 'a diggable material needs a dig time above 0');
      for (const k of ['spanDryCm', 'spanMoistCm', 'spanWetCm'] as const)
        if (x[k] < 1) fail(`${p}.${k}`, 'a diggable material needs a span of at least 1 cell');
    }
  }
}

// ------------------------------------------------------------ overrides

/**
 * The closed allow-list of per-biome tuning keys (ADR-012 G6). It grows only by an ADR addendum.
 * The biome schema lists the same keys as properties, so an unlisted key is also unknown there.
 */
export const TUNING_OVERRIDE_ALLOWLIST = [
  'water.rainGroundwaterRiseCm',
  'collapse.rainWetDepthCm',
  'climate.moundBonusC',
] as const;

/**
 * Each override exists in the tuning schema with the same unit suffix, and its value lies inside
 * that key's tuning schema range (G6). `path` names the block in messages.
 */
export function ruleTuningOverrides(
  o: BiomeTuningOverridesDef | undefined,
  tuningSchema: SchemaDoc,
  path: string,
): void {
  if (o === undefined) return;
  for (const [section, block] of Object.entries(o) as [string, Record<string, number>][]) {
    for (const [key, value] of Object.entries(block)) {
      const full = `${section}.${key}`;
      if (!(TUNING_OVERRIDE_ALLOWLIST as readonly string[]).includes(full))
        fail(`${path}.${full}`, 'is not in the tuning override allow-list');
      const leaf = tuningSchema.properties?.[section]?.properties?.[key] as JsonSchema | undefined;
      if (leaf === undefined) fail(`${path}.${full}`, 'does not exist in the tuning schema');
      const unit = leaf['x-unit'];
      if (unit === undefined || !hasUnitSuffix(key, unit))
        fail(`${path}.${full}`, 'lost its unit suffix in the tuning schema');
      const lo = leaf.minimum ?? -Infinity;
      const hi = leaf.maximum ?? Infinity;
      if (value < lo || value > hi)
        fail(`${path}.${full}`, `must be in the tuning range ${lo}..${hi}, got ${value}`);
    }
  }
}

// ---------------------------------------------------------------- biomes

export interface BiomeRuleContext {
  surfaces: SurfacesDef;
  tuningSchema: SchemaDoc;
}

/** Diggable materials a soil band may mix (soil.materials plus G8). */
export const BIOME_SOIL_MATERIALS = [
  'topsoil',
  'clay',
  'sand',
  'loose',
  'thatch',
  'loess',
  'gravel',
] as const;

/** The Uint16 height plane holds 0 to 16,383.75 mm in quarter-mm units (ADR-012 2.1). */
const MAX_HEIGHT_MM = 16383;
const YEAR_GAME_DAYS = 28;

type RuleKey =
  | 'coverFraction'
  | 'perSquareMetreCount'
  | 'totalCount'
  | 'sizeMinCm'
  | 'sizeMaxCm'
  | 'lengthMinCm'
  | 'lengthMaxCm'
  | 'heightMinMm'
  | 'heightMaxMm'
  | 'jointSpacingCm'
  | 'gapCount'
  | 'gapWidthCm';

const MODE_KEYS: Record<string, readonly RuleKey[]> = {
  noise: ['coverFraction'],
  scatter: [
    'perSquareMetreCount',
    'totalCount',
    'sizeMinCm',
    'sizeMaxCm',
    'lengthMinCm',
    'lengthMaxCm',
    'heightMinMm',
    'heightMaxMm',
  ],
  rect: [],
  line: ['gapCount', 'gapWidthCm', 'heightMinMm', 'heightMaxMm'],
  joints: ['jointSpacingCm'],
};
const MODE_REQUIRED: Record<string, readonly RuleKey[]> = {
  noise: ['coverFraction'],
  scatter: ['sizeMinCm', 'sizeMaxCm'],
  rect: [],
  line: [],
  joints: ['jointSpacingCm'],
};
const ALL_RULE_KEYS: readonly RuleKey[] = [
  'coverFraction',
  'perSquareMetreCount',
  'totalCount',
  'sizeMinCm',
  'sizeMaxCm',
  'lengthMinCm',
  'lengthMaxCm',
  'heightMinMm',
  'heightMaxMm',
  'jointSpacingCm',
  'gapCount',
  'gapWidthCm',
];

function checkBands(bands: readonly BiomeBandDef[], path: string): void {
  bands.forEach((b, i) => {
    const p = `${path}.bands[${i}]`;
    const above = bands[i - 1];
    if (above !== undefined && b.toDepthCm <= above.toDepthCm)
      fail(`${p}.toDepthCm`, 'must be below the band above');
    let sum = 0;
    for (const [k, w] of Object.entries(b.materialWeights)) {
      if (!(BIOME_SOIL_MATERIALS as readonly string[]).includes(k))
        fail(`${p}.materialWeights.${k}`, `${k} is not a diggable soil material`);
      sum += w;
    }
    if (Math.abs(sum - 1) > 1e-6) fail(`${p}.materialWeights`, `weights must sum to 1, got ${sum}`);
  });
}

function checkBlock(
  b: {
    bands?: BiomeBandDef[];
    stones?: { radiusMinCm: number; radiusMaxCm: number };
    roots?: { lengthMinCm: number; lengthMaxCm: number };
  },
  path: string,
): void {
  const need = ['bands', 'stones', 'roots', 'groundwaterDepthCm', 'moistureBaseFraction'] as const;
  for (const k of need)
    if ((b as Record<string, unknown>)[k] === undefined)
      fail(
        `${path}.${k}`,
        'is required (a soil block needs bands, stones, roots, groundwater and moisture)',
      );
  checkBands(b.bands as BiomeBandDef[], path);
  const st = b.stones as { radiusMinCm: number; radiusMaxCm: number };
  if (st.radiusMinCm > st.radiusMaxCm)
    fail(`${path}.stones.radiusMinCm`, 'must not exceed radiusMaxCm');
  const ro = b.roots as { lengthMinCm: number; lengthMaxCm: number };
  if (ro.lengthMinCm > ro.lengthMaxCm)
    fail(`${path}.roots.lengthMinCm`, 'must not exceed lengthMaxCm');
}

/** Either one soil block or `variants` (G9), never both; the bands of every block reach 200 cm. */
export function ruleBiomeSoil(soil: BiomeSoilDef, tuningSchema: SchemaDoc, path = 'soil'): void {
  const blockKeys = [
    'bands',
    'stones',
    'roots',
    'groundwaterDepthCm',
    'moistureBaseFraction',
  ] as const;
  if (soil.variants !== undefined) {
    const k = blockKeys.find((x) => soil[x] !== undefined);
    if (k !== undefined)
      fail(
        `${path}.${k}`,
        'a soil with variants has no plain block (variants and a block are exclusive)',
      );
    const names = new Set<string>();
    soil.variants.forEach((v, i) => {
      const p = `${path}.variants[${i}]`;
      if (names.has(v.name)) fail(`${p}.name`, `duplicate variant ${v.name}`);
      names.add(v.name);
      checkBlock(v, p);
      ruleTuningOverrides(v.tuningOverrides, tuningSchema, `${p}.tuningOverrides`);
    });
    return;
  }
  checkBlock(soil, path);
}

function lastBandDepth(b: BiomeBandDef[] | undefined): number {
  return b === undefined ? 0 : (b[b.length - 1]?.toDepthCm ?? 0);
}

/** Depth (cm) that every soil block of the biome reaches. */
export function biomeSoilDepthCm(soil: BiomeSoilDef): number {
  if (soil.variants === undefined) return lastBandDepth(soil.bands);
  return Math.min(...soil.variants.map((v) => lastBandDepth(v.bands)));
}

export function ruleBiome(b: BiomeDef, ctx: BiomeRuleContext): void {
  const label = `biome(${b.id})`;
  const kinds = new Set<string>(SURFACE_KIND_NAMES);
  const known = (name: string, path: string, allowAll = false): void => {
    if (allowAll && name === 'ALL') return;
    if (!kinds.has(name) || ctx.surfaces.kinds[name as SurfaceKindName] === undefined)
      fail(path, `unknown surface kind ${name}`);
  };

  // regions
  const regionNames = new Set<string>();
  b.regions.forEach((r, i) => {
    const p = `${label}.regions[${i}]`;
    if (r.name === 'any') fail(`${p}.name`, 'any is reserved for the whole world');
    if (regionNames.has(r.name)) fail(`${p}.name`, `duplicate region ${r.name}`);
    regionNames.add(r.name);
    if (!(r.xMinFraction < r.xMaxFraction)) fail(`${p}.xMinFraction`, 'must be below xMaxFraction');
    if (!(r.yMinFraction < r.yMaxFraction)) fail(`${p}.yMinFraction`, 'must be below yMaxFraction');
  });
  const region = (name: string, path: string): void => {
    if (name !== 'any' && !regionNames.has(name)) fail(path, `unknown region ${name}`);
  };

  // terrain
  const t = b.terrain;
  const raise: number[] = [0];
  t.rules.forEach((r, i) => {
    const p = `${label}.terrain.rules[${i}]`;
    known(r.kind, `${p}.kind`);
    r.over.forEach((o, j) => known(o, `${p}.over[${j}]`, true));
    region(r.region, `${p}.region`);
    if (r.soilVariant !== undefined) {
      const names = b.soil.variants?.map((v) => v.name);
      if (names === undefined) fail(`${p}.soilVariant`, 'is allowed only when soil has variants');
      else if (!names.includes(r.soilVariant))
        fail(`${p}.soilVariant`, `names no soil variant (${names.join(', ')})`);
    }
    const allowed = MODE_KEYS[r.mode] ?? [];
    for (const k of ALL_RULE_KEYS)
      if (r[k] !== undefined && !allowed.includes(k))
        fail(`${p}.${k}`, `is not used by mode ${r.mode}`);
    for (const k of MODE_REQUIRED[r.mode] ?? [])
      if (r[k] === undefined) fail(`${p}.${k}`, `is required by mode ${r.mode}`);
    if (
      r.mode === 'scatter' &&
      (r.perSquareMetreCount === undefined) === (r.totalCount === undefined)
    )
      fail(
        `${p}.perSquareMetreCount`,
        'scatter needs exactly one of perSquareMetreCount and totalCount',
      );
    if (r.mode !== 'noise' && r.mode !== 'scatter' && r.region === 'any')
      fail(`${p}.region`, `mode ${r.mode} needs a named region`);
    if (r.mode === 'line' && (r.gapCount ?? 0) > 0 && r.gapWidthCm === undefined)
      fail(`${p}.gapWidthCm`, 'is required when the wall has gaps');
    const pair = (lo: RuleKey, hi: RuleKey): void => {
      const a = r[lo];
      const c = r[hi];
      if (a !== undefined && c !== undefined && a > c) fail(`${p}.${lo}`, `must not exceed ${hi}`);
      if ((a === undefined) !== (c === undefined)) fail(`${p}.${lo}`, `needs ${hi} as well`);
    };
    pair('sizeMinCm', 'sizeMaxCm');
    pair('lengthMinCm', 'lengthMaxCm');
    pair('heightMinMm', 'heightMaxMm');
    if (ctx.surfaces.kinds[r.kind as SurfaceKindName]?.heightProfile !== 'none')
      raise.push(r.heightMaxMm ?? 0);
  });

  const rl = t.relief;
  const amp = rl.octaves.reduce((a, o) => a + o.amplitudeMm, 0);
  const lowest = rl.baseMm - amp - t.basins.depthMm - t.pondDepthMm;
  if (lowest < 0)
    fail(`${label}.terrain.relief.baseMm`, `the lowest height goes below zero (${lowest} mm)`);
  const stepsMm = (rl.steps ?? []).reduce((a, s) => a + s.heightMm, 0);
  const highest = rl.baseMm + amp + stepsMm + Math.max(...raise);
  if (highest > MAX_HEIGHT_MM)
    fail(
      `${label}.terrain.relief.baseMm`,
      `the highest height exceeds the Uint16 plane (${highest} mm)`,
    );
  if (t.basins.radiusMinCm > t.basins.radiusMaxCm)
    fail(`${label}.terrain.basins.radiusMinCm`, 'must not exceed radiusMaxCm');

  // soil, overrides
  ruleBiomeSoil(b.soil, ctx.tuningSchema, `${label}.soil`);
  ruleTuningOverrides(b.tuningOverrides, ctx.tuningSchema, `${label}.tuningOverrides`);
  ruleTuningOverrides(b.soil.tuningOverrides, ctx.tuningSchema, `${label}.soil.tuningOverrides`);

  // climate
  const c = b.climate;
  c.monthlyAirHighC.forEach((hi, i) => {
    if (hi < (c.monthlyAirLowC[i] as number))
      fail(`${label}.climate.monthlyAirHighC[${i}]`, 'must not be below the monthly low');
  });
  if (c.dayLengthSummerHours < c.dayLengthWinterHours)
    fail(`${label}.climate.dayLengthSummerHours`, 'must not be below dayLengthWinterHours');

  // rain
  const ev = b.rain.defaultEvents;
  if (ev.length !== b.rain.rainDaysPerYearCount)
    fail(
      `${label}.rain.defaultEvents`,
      `needs rainDaysPerYearCount (${b.rain.rainDaysPerYearCount}) events`,
    );
  ev.forEach((e, i) => {
    const p = `${label}.rain.defaultEvents[${i}]`;
    const prev = ev[i - 1];
    if (prev !== undefined && e.atGameDays < prev.atGameDays + prev.durationGameDays)
      fail(`${p}.atGameDays`, 'events are in day order and do not overlap');
    if (e.atGameDays + e.durationGameDays > YEAR_GAME_DAYS)
      fail(`${p}.durationGameDays`, `the event ends after game day ${YEAR_GAME_DAYS}`);
  });

  // piles
  b.pileRules.forEach((r, i) => {
    const p = `${label}.pileRules[${i}]`;
    region(r.region, `${p}.region`);
    if (r.stockUg > r.capUg) fail(`${p}.capUg`, 'must not be below stockUg');
    if (r.nearKind !== undefined) {
      known(r.nearKind, `${p}.nearKind`);
      for (const k of ['pileCount', 'distanceMinCm', 'distanceMaxCm'] as const)
        if (r[k] !== undefined) fail(`${p}.${k}`, 'is not used with nearKind');
      if (r.perObjectCount === undefined) fail(`${p}.perObjectCount`, 'is required with nearKind');
    } else {
      for (const k of ['pileCount', 'distanceMinCm', 'distanceMaxCm'] as const)
        if (r[k] === undefined) fail(`${p}.${k}`, 'is required without nearKind');
      if (r.perObjectCount !== undefined) fail(`${p}.perObjectCount`, 'is only for nearKind');
      if ((r.distanceMinCm as number) > (r.distanceMaxCm as number))
        fail(`${p}.distanceMinCm`, 'must not exceed distanceMaxCm');
    }
  });
}

// ------------------------------------------------------------- scenarios

/** A scenario that names a biome matches it (ADR-012 2.5, 3.3). */
export function ruleBiomeScenario(s: ScenarioDef, biomes: readonly BiomeDef[]): void {
  if (s.biome === undefined) return;
  const at = (k: string): string => `scenario(${s.id}).${k}`;
  const b = biomes.find((x) => x.id === s.biome);
  if (b === undefined) fail(at('biome'), `unknown biome ${s.biome}`);
  if (s.worldWidthCm !== b.world.worldWidthCm)
    fail(at('worldWidthCm'), `must equal the biome width (${b.world.worldWidthCm})`);
  if (s.worldHeightCm !== b.world.worldHeightCm)
    fail(at('worldHeightCm'), `must equal the biome height (${b.world.worldHeightCm})`);
  const n = s.nest;
  if (n === undefined) return;
  if (n.mode === 'founding') {
    const ex = b.world.entrance.xFraction * b.world.worldWidthCm;
    const ey = b.world.entrance.yFraction * b.world.worldHeightCm;
    if (Math.abs((n.landingXCm ?? -1e9) - ex) > 1 || Math.abs((n.landingYCm ?? -1e9) - ey) > 1)
      fail(at('nest.landingXCm'), `the landing point must be the biome entrance (${ex}, ${ey})`);
  }
  const depth = n.sectionDepthCm;
  if (depth !== undefined && biomeSoilDepthCm(b.soil) < depth)
    fail(at('nest.sectionDepthCm'), `the biome soil bands do not reach ${depth} cm`);
}
