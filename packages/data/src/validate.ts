/**
 * Validation of the data files: the schema interpreter plus the cross-field rules (ADR-005
 * section 2). Each function returns its argument, typed, or throws `Error("<path>: <message>")`.
 */
import type {
  BibliographyDef,
  FoodsDef,
  MaterialsDef,
  ScenarioDef,
  SpeciesDef,
  Tuning,
  WarDef,
} from './generated/types.ts';
import {
  SCENARIO_RULES,
  SPECIES_RULES,
  TUNING_RULES,
  ruleMaterials,
  WAR_RULES,
  ruleWarProfilesMatchSpecies,
  ruleWarScenario,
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
  MATERIALS_SCHEMA,
  SCENARIO_SCHEMA,
  SPECIES_SCHEMA,
  TUNING_SCHEMA,
  WAR_SCHEMA,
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
  ruleWarScenario(s, ctx);
  return s;
}

/** Validate `war.json`; with `species`, a profile that names a species file must equal it. */
export function validateWar(
  raw: unknown,
  bibliography: BibliographyDef,
  species: readonly SpeciesDef[] = [],
): WarDef {
  checkSchema(WAR_SCHEMA, raw, 'war');
  const w = raw as WarDef;
  for (const rule of WAR_RULES) rule(w);
  ruleWarProfilesMatchSpecies(w, species);
  ruleSourcesOf(w, bibliography);
  return w;
}

function ruleSourcesOf(w: WarDef, bibliography: BibliographyDef): void {
  w.profiles.forEach((p, i) => {
    for (const [ptr, rec] of Object.entries(p.sources)) {
      if (!ptr.startsWith(`/profiles/${i}/`))
        throw new Error(`war.profiles[${i}].sources: ${ptr} is not inside this profile`);
      for (const key of rec.keys)
        if (bibliography.entries[key] === undefined)
          throw new Error(`war.profiles[${i}].sources: unknown bibliography key ${key}`);
    }
  });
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

/** Validate `materials.json` (ADR-006 3.1): schema, fixed ids, dig times and spans, sources. */
export function validateMaterials(raw: unknown, bibliography: BibliographyDef): MaterialsDef {
  checkSchema(MATERIALS_SCHEMA, raw, 'materials');
  const m = raw as MaterialsDef;
  ruleMaterials(m);
  ruleSources(MATERIALS_SCHEMA, m, bibliography, 'materials');
  return m;
}
