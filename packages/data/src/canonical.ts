/**
 * What a run hashes (ADR-005 section 8): the canonical JSON of the data the run loads.
 *
 * `{ foods, scenario, species: [sorted by id], tuning }` with the `x-nohash` keys removed. A toy
 * scenario loads no species and no foods and reads only the M0 tuning blocks (`fields`, `ant`),
 * so those are `[]`, `null` and the tuning without `colony`: editing living-model data never
 * invalidates a toy golden replay. Adding a scenario never changes another scenario's hash.
 */
import type { FoodsDef, ScenarioDef, SpeciesDef, Tuning, WarDef } from './generated/types.ts';
import {
  FOODS_SCHEMA,
  SCENARIO_SCHEMA,
  SPECIES_SCHEMA,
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
}

export function hashedDataFor(files: DataFiles, scenarioId: string): unknown {
  const scenario = files.scenarios.find((s) => s.id === scenarioId);
  if (scenario === undefined) throw new Error(`unknown scenario ${scenarioId}`);
  const living = (scenario.colonyModel ?? 'toy') === 'living';
  let species: SpeciesDef[] = [];
  if (living) {
    const sp = files.species.find((x) => x.id === scenario.species);
    if (sp === undefined) throw new Error(`scenario ${scenarioId}: unknown species`);
    species = [sp];
  }
  const tuning: unknown = living
    ? files.tuning
    : {
        schemaVersion: files.tuning.schemaVersion,
        fields: files.tuning.fields,
        ant: files.tuning.ant,
      };
  const base = {
    foods: living ? stripNoHash(FOODS_SCHEMA, files.foods) : null,
    scenario: stripNoHash(SCENARIO_SCHEMA, scenario),
    species: species.map((sp) => stripNoHash(SPECIES_SCHEMA, sp)),
    tuning: stripNoHash(TUNING_SCHEMA, tuning),
  };
  // ADR-011 section 2.3: war data is hashed only by scenarios that have a war block, so every
  // other scenario keeps its bytes.
  return scenario.war === undefined ? base : { ...base, war: stripNoHash(WAR_SCHEMA, files.war) };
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
