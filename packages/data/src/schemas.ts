/** The schema files, typed as schema documents. */
import bibliographySchema from '../schema/bibliography.schema.json';
import biomeSchema from '../schema/biome.schema.json';
import predatorsSchema from '../schema/predators.schema.json';
import foodsSchema from '../schema/foods.schema.json';
import materialsSchema from '../schema/materials.schema.json';
import materialsEnvSchema from '../schema/materials-env.schema.json';
import scenarioSchema from '../schema/scenario.schema.json';
import speciesSchema from '../schema/species.schema.json';
import surfacesSchema from '../schema/surfaces.schema.json';
import tuningSchema from '../schema/tuning.schema.json';
import warSchema from '../schema/war.schema.json';
import type { SchemaDoc } from './schema-check.ts';

export const SPECIES_SCHEMA = speciesSchema as unknown as SchemaDoc;
export const FOODS_SCHEMA = foodsSchema as unknown as SchemaDoc;
export const TUNING_SCHEMA = tuningSchema as unknown as SchemaDoc;
export const SCENARIO_SCHEMA = scenarioSchema as unknown as SchemaDoc;
export const WAR_SCHEMA = warSchema as unknown as SchemaDoc;
export const MATERIALS_SCHEMA = materialsSchema as unknown as SchemaDoc;
export const BIBLIOGRAPHY_SCHEMA = bibliographySchema as unknown as SchemaDoc;

export const SURFACES_SCHEMA = surfacesSchema as unknown as SchemaDoc;
export const MATERIALS_ENV_SCHEMA = materialsEnvSchema as unknown as SchemaDoc;
export const BIOME_SCHEMA = biomeSchema as unknown as SchemaDoc;
export const PREDATORS_SCHEMA = predatorsSchema as unknown as SchemaDoc;

export const SCHEMAS = {
  species: SPECIES_SCHEMA,
  foods: FOODS_SCHEMA,
  tuning: TUNING_SCHEMA,
  scenario: SCENARIO_SCHEMA,
  war: WAR_SCHEMA,
  materials: MATERIALS_SCHEMA,
  bibliography: BIBLIOGRAPHY_SCHEMA,
} as const;

/**
 * The ENV schemas (ADR-012, lane D-ENV). They are kept out of `SCHEMAS` because the sim's
 * loader-coverage test counts that map (seven files) and sim is outside this lane.
 */
export const ENV_SCHEMAS = {
  surfaces: SURFACES_SCHEMA,
  materialsEnv: MATERIALS_ENV_SCHEMA,
  biome: BIOME_SCHEMA,
  predators: PREDATORS_SCHEMA,
} as const;
