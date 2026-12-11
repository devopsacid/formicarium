/**
 * What a run hashes (ADR-005 section 8): the canonical JSON of the data the run loads.
 *
 * `{ foods, scenario, species: [sorted by id], tuning }` with the `x-nohash` keys removed. A toy
 * scenario loads no species and no foods and reads only the M0 tuning blocks (`fields`, `ant`),
 * so those are `[]`, `null` and the tuning without `colony`: editing living-model data never
 * invalidates a toy golden replay. Adding a scenario never changes another scenario's hash.
 */
import type {
  BiomeDef,
  FoodsDef,
  MaterialsDef,
  MaterialsEnvDef,
  ScenarioDef,
  SpeciesDef,
  SurfacesDef,
  Tuning,
  WarDef,
} from './generated/types.ts';
import {
  BIOME_SCHEMA,
  FOODS_SCHEMA,
  MATERIALS_ENV_SCHEMA,
  MATERIALS_SCHEMA,
  SCENARIO_SCHEMA,
  SPECIES_SCHEMA,
  SURFACES_SCHEMA,
  TUNING_SCHEMA,
  WAR_SCHEMA,
} from './schemas.ts';
import { canonicalJson, stripNoHash } from './schema-check.ts';

export interface DataFiles {
  tuning: Tuning;
  foods: FoodsDef;
  species: readonly SpeciesDef[];
  scenarios: readonly ScenarioDef[];
  war: WarDef;
  /** Hashed only by M2 scenarios (those with a `soil` block). */
  materials: MaterialsDef;
  /** Hashed only by scenarios that name a biome (ADR-012 3.3). */
  biomes: readonly BiomeDef[];
  surfaces: SurfacesDef;
  /** THATCH, LOESS and GRAVEL (ADR-012 G8); hashed only by biome scenarios. */
  materialsEnv: MaterialsEnvDef;
}

/** Tuning sections that only M2 scenarios hash (ADR-006 section 15); legacy bytes stay as they were. */
export const M2_TUNING_SECTIONS = [
  'soil',
  'dig',
  'collapse',
  'water',
  'climate',
  'founding',
  'tunnel',
  'disease',
] as const;
/** Tuning sections that only biome scenarios hash (ADR-012 3.3); every other scenario's bytes stay. */
export const ENV_TUNING_SECTIONS = ['terrain'] as const;

/** Species keys that only M2 scenarios hash. `founding` (the mode) is older and always hashed. */
export const M2_SPECIES_KEYS = ['foundingParams', 'ceilingSpanRatio'] as const;

/** `castes.worker` keys that only M2 scenarios hash (M2-E: the soil pellet of a digger). */
export const M2_WORKER_KEYS = ['soilLoadMassFraction'] as const;

/** A species as a legacy scenario hashes it: no M2 keys at the top, none in `castes.worker`. */
function legacySpecies(sp: SpeciesDef): Record<string, unknown> {
  const top = without(sp, M2_SPECIES_KEYS);
  const castes = top['castes'] as Record<string, unknown> | undefined;
  if (castes === undefined) return top;
  return {
    ...top,
    castes: { ...castes, worker: without(castes['worker'] as object, M2_WORKER_KEYS) },
  };
}

function without(o: object, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o)) if (!keys.includes(k)) out[k] = (o as Record<string, unknown>)[k];
  return out;
}

export function hashedDataFor(files: DataFiles, scenarioId: string): unknown {
  const scenario = files.scenarios.find((s) => s.id === scenarioId);
  if (scenario === undefined) throw new Error(`unknown scenario ${scenarioId}`);
  const living = (scenario.colonyModel ?? 'toy') === 'living';
  const biome = scenario.biome;
  // A biome scenario gets its soil from the biome file, so it hashes the M2 data as well.
  const m2 = scenario.soil !== undefined || biome !== undefined;
  let species: SpeciesDef[] = [];
  if (living) {
    const sp = files.species.find((x) => x.id === scenario.species);
    if (sp === undefined) throw new Error(`scenario ${scenarioId}: unknown species`);
    species = [sp];
  }
  const tuning: unknown = living
    ? m2
      ? biome !== undefined
        ? files.tuning
        : without(files.tuning, ENV_TUNING_SECTIONS)
      : without(files.tuning, [...M2_TUNING_SECTIONS, ...ENV_TUNING_SECTIONS])
    : {
        schemaVersion: files.tuning.schemaVersion,
        fields: files.tuning.fields,
        ant: files.tuning.ant,
      };
  const base = {
    foods: living ? stripNoHash(FOODS_SCHEMA, files.foods) : null,
    scenario: stripNoHash(SCENARIO_SCHEMA, scenario),
    species: species.map((sp) => stripNoHash(SPECIES_SCHEMA, m2 ? sp : legacySpecies(sp))),
    tuning: stripNoHash(TUNING_SCHEMA, tuning),
  };
  // ADR-011 section 2.3: war data is hashed only by scenarios that have a war block, so every
  // other scenario keeps its bytes.
  const withWar =
    scenario.war === undefined ? base : { ...base, war: stripNoHash(WAR_SCHEMA, files.war) };
  // ADR-006 section 15: materials are hashed only by scenarios with a soil block.
  const withMaterials = m2
    ? { ...withWar, materials: stripNoHash(MATERIALS_SCHEMA, files.materials) }
    : withWar;
  if (biome === undefined) return withMaterials;
  // ADR-012 3.3 and G8: the biome, the surfaces and the environment materials are hashed only by
  // scenarios that name a biome, so no legacy or M2 hash moves.
  const biomeFile = files.biomes.find((b) => b.id === biome);
  if (biomeFile === undefined) throw new Error(`scenario ${scenarioId}: unknown biome ${biome}`);
  return {
    ...withMaterials,
    biome: stripNoHash(BIOME_SCHEMA, biomeFile),
    surfaces: stripNoHash(SURFACES_SCHEMA, files.surfaces),
    materialsEnv: stripNoHash(MATERIALS_ENV_SCHEMA, files.materialsEnv),
  };
}

export function canonicalDataFor(files: DataFiles, scenarioId: string): string {
  return canonicalJson(hashedDataFor(files, scenarioId));
}

/** ASCII bytes of a string; throws on any other character (the bundle is ASCII, ADR-005). */
export function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 127) throw new Error('data bundle must be ASCII');
    out[i] = c;
  }
  return out;
}
