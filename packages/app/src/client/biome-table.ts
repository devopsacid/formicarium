import type { BiomeId } from '@formicarium/protocol';

/**
 * What the main thread must know about the biomes without importing `@formicarium/data` (import
 * boundary, ADR-004 section 1): the playable scenario of each biome. Ids and order are the
 * protocol's `BIOME_IDS`; `biome-table.test.ts` (in the worker folder, which may read the data)
 * fails when this drifts from the data. `nightFraction` is the biome's `light.nightFraction`:
 * the client derives daylight from it (the bird button is disabled at night, ADR-015 addendum I).
 */
export const BIOME_TABLE = [
  { id: 'garden', scenario: 'env-garden', nightFraction: 0.49 },
  { id: 'forest_floor', scenario: 'env-forest', nightFraction: 0.49 },
  { id: 'steppe', scenario: 'env-steppe', nightFraction: 0.49 },
  { id: 'urban', scenario: 'env-urban', nightFraction: 0.49 },
] as const satisfies readonly { id: BiomeId; scenario: string; nightFraction: number }[];

/** Scenarios with a biome besides the four playable ones (tools and the golden). */
const OTHER_BIOME_SCENARIOS: Readonly<Record<string, BiomeId>> = {
  'bench-20k-terrain': 'garden',
  'env-golden': 'garden',
};

/** The biome a scenario plays on, or null for the worlds without terrain. */
export function biomeOfScenario(scenario: string): BiomeId | null {
  return (
    BIOME_TABLE.find((b) => b.scenario === scenario)?.id ?? OTHER_BIOME_SCENARIOS[scenario] ?? null
  );
}

/** Night fraction of the biome a scenario plays on (the `light.nightFraction` of its biome file); 0.49 without one. */
export function nightFractionOf(scenario: string): number {
  const biome = biomeOfScenario(scenario);
  return BIOME_TABLE.find((b) => b.id === biome)?.nightFraction ?? 0.49;
}
