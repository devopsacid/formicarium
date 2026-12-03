export const PACKAGE_NAME = '@formicarium/data';
export * from './types.ts';
export * from './validate.ts';
export * from './schema-check.ts';
export * from './schemas.ts';
export * from './rules.ts';
export * from './canonical.ts';
export { UNIT_SUFFIXES } from './units.ts';

import bibliographyJson from './bibliography.json';
import foodsJson from './foods.json';
import materialsJson from './materials.json';
import lasiusNigerJson from './species/lasius_niger.json';
import scenariosJson from './scenarios.json';
import livingScenariosJson from './scenarios-living.json';
import nestScenariosJson from './scenarios-nest.json';
import tuningJson from './tuning.json';
import warJson from './war.json';
import warScenariosJson from './scenarios-war.json';
import { asciiBytes, canonicalDataFor, type DataFiles } from './canonical.ts';
import type {
  BibliographyDef,
  FoodsDef,
  MaterialsDef,
  ScenarioDef,
  SpeciesDef,
  Tuning,
  WarDef,
} from './types.ts';
import {
  validateBibliography,
  validateFoods,
  validateMaterials,
  validateScenario,
  validateSpecies,
  validateTuning,
  validateWar,
} from './validate.ts';

/** Validated bibliography (not hashed). */
export const BIBLIOGRAPHY: BibliographyDef = validateBibliography(bibliographyJson);

/** Validated soil materials (`materials.json`, ADR-006 section 3.1). */
export const MATERIALS: MaterialsDef = validateMaterials(materialsJson, BIBLIOGRAPHY);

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

const context = { tuning: TUNING, foods: FOODS, species: SPECIES, war: WAR };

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

export const ALL_SCENARIOS: readonly ScenarioDef[] = [
  ...SCENARIOS,
  ...LIVING_SCENARIOS,
  ...WAR_SCENARIOS,
];

(() => {
  const ids = new Set<string>();
  for (const s of [...ALL_SCENARIOS, ...NEST_SCENARIOS]) {
    if (ids.has(s.id)) throw new Error(`duplicate scenario id ${s.id}`);
    ids.add(s.id);
  }
})();

export function getScenario(id: string): ScenarioDef {
  const s = ALL_SCENARIOS.find((x) => x.id === id) ?? NEST_SCENARIOS.find((x) => x.id === id);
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
};

/** `DATA_FILES` plus the M2 nest scenarios; what a run of an M2 scenario loads. */
export const M2_DATA_FILES: DataFiles = {
  ...DATA_FILES,
  scenarios: [...ALL_SCENARIOS, ...NEST_SCENARIOS],
};

/** Canonical data bytes of a run of `scenarioId` (ADR-005 section 8); the sim hashes them. */
export function dataBytesFor(
  scenarioId: string,
  files: DataFiles = dataFilesFor(scenarioId),
): Uint8Array {
  return asciiBytes(canonicalDataFor(files, scenarioId));
}

/** The shipped bundle that holds `scenarioId` (the M2 bundle for the nest scenarios). */
export function dataFilesFor(scenarioId: string): DataFiles {
  return NEST_SCENARIOS.some((s) => s.id === scenarioId) ? M2_DATA_FILES : DATA_FILES;
}

/**
 * The data bytes of the golden scenario (`trail-toy`). The M0 sim hashes these into one
 * `DATA_HASH` for every run; per-run hashes are `dataHashFor(scenarioId)` in the sim package.
 * Adding or editing another scenario, or the living-model data, does not change these bytes.
 */
export const DATA_BUNDLE_BYTES: Uint8Array = dataBytesFor('trail-toy');
