import { describe, expect, it } from 'vitest';
import { BIOMES, ENV_SCENARIOS } from '@formicarium/data';
import { BIOME_IDS, FEATURE_KIND_COUNT, FeatureKind, biomeIndexOf } from '@formicarium/protocol';
import { Feature } from './constants.ts';
import { SURFACE_NAMES } from '../runtime/terrain.ts';

describe('the protocol lists against the data (P3 deferred this drift test to S-TER)', () => {
  it('BIOME_IDS equals the biome files, in index order, and indices are fixed', () => {
    expect([...BIOME_IDS]).toEqual(['garden', 'forest_floor', 'steppe', 'urban']);
    expect(BIOMES.map((b) => b.id)).toEqual([...BIOME_IDS]);
    BIOMES.forEach((b, i) => expect(biomeIndexOf(b.id)).toBe(i));
  });
  it('every ENV scenario names a biome the protocol knows', () => {
    for (const s of ENV_SCENARIOS)
      expect(biomeIndexOf(s.biome as string)).toBeGreaterThanOrEqual(0);
  });
  it('FeatureKind equals the surface kinds and the sim Feature table, id for id', () => {
    expect(FEATURE_KIND_COUNT).toBe(SURFACE_NAMES.length);
    SURFACE_NAMES.forEach((name, id) => {
      expect((FeatureKind as Record<string, number>)[name]).toBe(id);
      expect((Feature as Record<string, number>)[name]).toBe(id);
    });
  });
});
