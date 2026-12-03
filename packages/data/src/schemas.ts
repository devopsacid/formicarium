/** The schema files, typed as schema documents. */
import bibliographySchema from '../schema/bibliography.schema.json';
import foodsSchema from '../schema/foods.schema.json';
import materialsSchema from '../schema/materials.schema.json';
import scenarioSchema from '../schema/scenario.schema.json';
import speciesSchema from '../schema/species.schema.json';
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

export const SCHEMAS = {
  species: SPECIES_SCHEMA,
  foods: FOODS_SCHEMA,
  tuning: TUNING_SCHEMA,
  scenario: SCENARIO_SCHEMA,
  war: WAR_SCHEMA,
  materials: MATERIALS_SCHEMA,
  bibliography: BIBLIOGRAPHY_SCHEMA,
} as const;
