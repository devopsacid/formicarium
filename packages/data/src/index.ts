export const PACKAGE_NAME = '@formicarium/data';
export * from './types.ts';
export * from './validate.ts';
export * from './schema-check.ts';
export * from './schemas.ts';
export * from './rules.ts';
export * from './canonical.ts';
export * from './env-rules.ts';
export * from './predator-rules.ts';
export { UNIT_SUFFIXES } from './units.ts';

import bibliographyJson from './bibliography.json';
import biomeGardenJson from './biomes/garden.json';
import biomeForestFloorJson from './biomes/forest_floor.json';
import biomeSteppeJson from './biomes/steppe.json';
import biomeUrbanJson from './biomes/urban.json';
import foodsJson from './foods.json';
import predatorsJson from './predators.json';
import predatorScenariosJson from './scenarios-predators.json';
import materialsJson from './materials.json';
import materialsEnvJson from './materials-env.json';
import surfacesJson from './surfaces.json';
import envScenariosJson from './scenarios-env.json';
import lasiusNigerJson from './species/lasius_niger.json';
import scenariosJson from './scenarios.json';
import livingScenariosJson from './scenarios-living.json';
import nestScenariosJson from './scenarios-nest.json';
import tuningJson from './tuning.json';
import warJson from './war.json';
import warScenariosJson from './scenarios-war.json';
import { asciiBytes, canonicalDataFor, type DataFiles, type DataHashOptions } from './canonical.ts';
import type {
  BibliographyDef,
  BiomeDef,
  FoodsDef,
  MaterialsDef,
  MaterialsEnvDef,
  PredatorsDef,
  ScenarioDef,
  SpeciesDef,
  SurfacesDef,
  Tuning,
  WarDef,
} from './types.ts';
import {
  validateBibliography,
  validateBiome,
  validateFoods,
  validateMaterials,
  validateMaterialsEnv,
  validatePredators,
  validateScenario,
  validateSpecies,
  validateSurfaces,
  validateTuning,
  validateWar,
} from './validate.ts';

/** Validated bibliography (not hashed). */
export const BIBLIOGRAPHY: BibliographyDef = validateBibliography(bibliographyJson);

/** Validated soil materials (`materials.json`, ADR-006 section 3.1). */
export const MATERIALS: MaterialsDef = validateMaterials(materialsJson, BIBLIOGRAPHY);

/** Validated environment materials (`materials-env.json`, ADR-012 G8): THATCH 9, LOESS 10, GRAVEL 11. */
export const MATERIALS_ENV: MaterialsEnvDef = validateMaterialsEnv(materialsEnvJson, BIBLIOGRAPHY);

/** Validated surface feature kinds (`surfaces.json`, ADR-012 2.3). */
export const SURFACES: SurfacesDef = validateSurfaces(surfacesJson, BIBLIOGRAPHY);

/** Validated gameplay tunables. */
export const TUNING: Tuning = validateTuning(tuningJson);

/** Validated food types. */
export const FOODS: FoodsDef = validateFoods(foodsJson, BIBLIOGRAPHY);

/** Species files by id (`species/<id>.json`). */
const SPECIES_FILES: readonly (readonly [string, unknown])[] = [['lasius_niger', lasiusNigerJson]];

export const SPECIES: readonly SpeciesDef[] = SPECIES_FILES.map(([fileId, raw]) => {
  const sp = validateSpecies(raw, BIBLIOGRAPHY);
  if (sp.id !== fileId) throw new Error(`species/${fileId}.json: id is ${sp.id}`);
  return sp;
});

/** Validated war data (`war.json`, ADR-011 section 2.1). */
export const WAR: WarDef = validateWar(warJson, BIBLIOGRAPHY, SPECIES);

/** Validated predator profiles and shared rules (`predators.json`, ADR-015). */
export const PREDATORS: PredatorsDef = validatePredators(predatorsJson, BIBLIOGRAPHY, WAR);

/** Biome files by id (`biomes/<id>.json`, ADR-012 3.1). `garden_warm` does not exist (E5). */
const BIOME_FILES: readonly (readonly [string, unknown])[] = [
  ['garden', biomeGardenJson],
  ['forest_floor', biomeForestFloorJson],
  ['steppe', biomeSteppeJson],
  ['urban', biomeUrbanJson],
];

export const BIOMES: readonly BiomeDef[] = BIOME_FILES.map(([fileId, raw]) => {
  const b = validateBiome(raw, {
    bibliography: BIBLIOGRAPHY,
    surfaces: SURFACES,
    tuning: TUNING,
    predators: PREDATORS,
  });
  if (b.id !== fileId) throw new Error(`biomes/${fileId}.json: id is ${b.id}`);
  return b;
});

export function getBiome(id: string): BiomeDef {
  const b = BIOMES.find((x) => x.id === id);
  if (b === undefined) throw new Error(`unknown biome ${id}`);
  return b;
}

const context = { tuning: TUNING, foods: FOODS, species: SPECIES, war: WAR, biomes: BIOMES };

/**
 * Validated toy scenarios (`scenarios.json`): the ones the app lists. Living scenarios are in
 * `LIVING_SCENARIOS` until the client lists them; `ALL_SCENARIOS` has both.
 */
export const SCENARIOS: readonly ScenarioDef[] = (scenariosJson as unknown[]).map((s) =>
  validateScenario(s, context),
);

/** Validated living-colony scenarios (`scenarios-living.json`, ADR-008 k). */
export const LIVING_SCENARIOS: readonly ScenarioDef[] = (livingScenariosJson as unknown[]).map(
  (s) => validateScenario(s, context),
);

/** Validated two-colony war scenarios (`scenarios-war.json`, ADR-011 section 2.2). */
export const WAR_SCENARIOS: readonly ScenarioDef[] = (warScenariosJson as unknown[]).map((s) =>
  validateScenario(s, context),
);

/**
 * Validated M2 nest scenarios (`scenarios-nest.json`, ADR-006 section 15). Not in `ALL_SCENARIOS`
 * and not in any client or bench table until the M2 sim can run them (M2-K onward): the app's
 * scenario-table test and `fm budget` iterate `ALL_SCENARIOS`. `M2_DATA_FILES` carries them.
 */
export const NEST_SCENARIOS: readonly ScenarioDef[] = (nestScenariosJson as unknown[]).map((s) =>
  validateScenario(s, context),
);

/**
 * Validated ENV scenarios (`scenarios-env.json`, ADR-012 3.3): each names a biome. Like the nest
 * scenarios they are in no client or bench table until S-TER can run them; `ENV_DATA_FILES`
 * carries them.
 */
export const ENV_SCENARIOS: readonly ScenarioDef[] = (envScenariosJson as unknown[]).map((s) =>
  validateScenario(s, context),
);

/**
 * Tools scenarios of the predators lane (`scenarios-predators.json`, ADR-015 7): `env-predators`,
 * the golden and report world. Kept out of `ENV_SCENARIOS`, whose list the client tables mirror.
 */
export const PREDATOR_SCENARIOS: readonly ScenarioDef[] = (predatorScenariosJson as unknown[]).map(
  (s) => validateScenario(s, context),
);

export const ALL_SCENARIOS: readonly ScenarioDef[] = [
  ...SCENARIOS,
  ...LIVING_SCENARIOS,
  ...WAR_SCENARIOS,
];

(() => {
  const ids = new Set<string>();
  for (const s of [...ALL_SCENARIOS, ...NEST_SCENARIOS, ...ENV_SCENARIOS, ...PREDATOR_SCENARIOS]) {
    if (ids.has(s.id)) throw new Error(`duplicate scenario id ${s.id}`);
    ids.add(s.id);
  }
})();

export function getScenario(id: string): ScenarioDef {
  const s =
    ALL_SCENARIOS.find((x) => x.id === id) ??
    NEST_SCENARIOS.find((x) => x.id === id) ??
    ENV_SCENARIOS.find((x) => x.id === id) ??
    PREDATOR_SCENARIOS.find((x) => x.id === id);
  if (s === undefined) throw new Error(`unknown scenario ${id}`);
  return s;
}

export function getSpecies(id: string): SpeciesDef {
  const s = SPECIES.find((x) => x.id === id);
  if (s === undefined) throw new Error(`unknown species ${id}`);
  return s;
}

/** Everything the loader needs: all validated files. */
export const DATA_FILES: DataFiles = {
  tuning: TUNING,
  foods: FOODS,
  species: SPECIES,
  scenarios: ALL_SCENARIOS,
  war: WAR,
  materials: MATERIALS,
  biomes: BIOMES,
  surfaces: SURFACES,
  materialsEnv: MATERIALS_ENV,
  predators: PREDATORS,
};

/** `DATA_FILES` plus the M2 nest scenarios; what a run of an M2 scenario loads. */
export const M2_DATA_FILES: DataFiles = {
  ...DATA_FILES,
  scenarios: [...ALL_SCENARIOS, ...NEST_SCENARIOS],
};

/** `DATA_FILES` plus the ENV scenarios; what a run of a biome scenario loads (ADR-012 3.3). */
export const ENV_DATA_FILES: DataFiles = {
  ...DATA_FILES,
  scenarios: [...ALL_SCENARIOS, ...ENV_SCENARIOS],
};

/** `ENV_DATA_FILES` plus the predators lane's tools scenarios. */
export const PREDATOR_DATA_FILES: DataFiles = {
  ...DATA_FILES,
  scenarios: [...ALL_SCENARIOS, ...ENV_SCENARIOS, ...PREDATOR_SCENARIOS],
};

/** Canonical data bytes of a run of `scenarioId` (ADR-005 section 8); the sim hashes them. */
export function dataBytesFor(
  scenarioId: string,
  files: DataFiles = dataFilesFor(scenarioId),
  opts: DataHashOptions = {},
): Uint8Array {
  return asciiBytes(canonicalDataFor(files, scenarioId, opts));
}

/** The shipped bundle that holds `scenarioId` (the M2 bundle for nest, the ENV bundle for biomes). */
export function dataFilesFor(scenarioId: string): DataFiles {
  if (PREDATOR_SCENARIOS.some((s) => s.id === scenarioId)) return PREDATOR_DATA_FILES;
  if (ENV_SCENARIOS.some((s) => s.id === scenarioId)) return ENV_DATA_FILES;
  return NEST_SCENARIOS.some((s) => s.id === scenarioId) ? M2_DATA_FILES : DATA_FILES;
}

/**
 * The data bytes of the golden scenario (`trail-toy`). The M0 sim hashes these into one
 * `DATA_HASH` for every run; per-run hashes are `dataHashFor(scenarioId)` in the sim package.
 * Adding or editing another scenario, or the living-model data, does not change these bytes.
 */
export const DATA_BUNDLE_BYTES: Uint8Array = dataBytesFor('trail-toy');
