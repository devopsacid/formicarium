/**
 * Validation of the data files: the schema interpreter plus the cross-field rules (ADR-005
 * section 2). Each function returns its argument, typed, or throws `Error("<path>: <message>")`.
 */
import type {
  BibliographyDef,
  FoodsDef,
  ScenarioDef,
  SpeciesDef,
  Tuning,
} from './generated/types.ts';
import {
  SCENARIO_RULES,
  SPECIES_RULES,
  TUNING_RULES,
  ruleFoodComposition,
  ruleMiddenDistance,
  ruleNestSizing,
  ruleScenarioReferences,
  ruleSources,
  type ScenarioContext,
} from './rules.ts';
import {
  BIBLIOGRAPHY_SCHEMA,
  FOODS_SCHEMA,
  SCENARIO_SCHEMA,
  SPECIES_SCHEMA,
  TUNING_SCHEMA,
} from './schemas.ts';
import { checkSchema } from './schema-check.ts';

export { UNIT_SUFFIXES } from './units.ts';
export { MAX_DIFFUSION_D, MAX_ENTRANCES, MAX_FOOD_PILES } from './limits.ts';
export type { ScenarioContext } from './rules.ts';

export function validateTuning(raw: unknown): Tuning {
  checkSchema(TUNING_SCHEMA, raw, 'tuning');
  const t = raw as Tuning;
  for (const rule of TUNING_RULES) rule(t);
  return t;
}

/**
 * Validate a scenario. With a context, the rules that need other files run too (the nest sizing
 * and midden distance against the tuning, the species the scenario names).
 */
export function validateScenario(raw: unknown, ctx: ScenarioContext = {}): ScenarioDef {
  const id = (raw as { id?: unknown } | null)?.id;
  checkSchema(SCENARIO_SCHEMA, raw, `scenario(${typeof id === 'string' ? id : '?'})`);
  const s = raw as ScenarioDef;
  for (const rule of SCENARIO_RULES) rule(s);
  if (ctx.tuning !== undefined) {
    ruleNestSizing(s, ctx.tuning);
    ruleMiddenDistance(s, ctx.tuning);
  }
  ruleScenarioReferences(s, ctx);
  return s;
}

export function validateBibliography(raw: unknown): BibliographyDef {
  checkSchema(BIBLIOGRAPHY_SCHEMA, raw, 'bibliography', { ascii: false });
  return raw as BibliographyDef;
}

export function validateSpecies(raw: unknown, bibliography: BibliographyDef): SpeciesDef {
  const id = (raw as { id?: unknown } | null)?.id;
  const label = `species(${typeof id === 'string' ? id : '?'})`;
  checkSchema(SPECIES_SCHEMA, raw, label);
  const sp = raw as SpeciesDef;
  for (const rule of SPECIES_RULES) rule(sp);
  ruleSources(SPECIES_SCHEMA, sp, bibliography, label);
  return sp;
}

export function validateFoods(raw: unknown, bibliography: BibliographyDef): FoodsDef {
  checkSchema(FOODS_SCHEMA, raw, 'foods');
  const f = raw as FoodsDef;
  ruleFoodComposition(f);
  ruleSources(FOODS_SCHEMA, f, bibliography, 'foods');
  return f;
}
