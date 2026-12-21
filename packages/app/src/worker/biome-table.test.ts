import { BIOME_IDS } from '@formicarium/protocol';
import { BIOMES, ENV_SCENARIOS } from '@formicarium/data';
import { describe, expect, it } from 'vitest';
import { BIOME_TABLE, biomeOfScenario } from '../client/biome-table.ts';

describe('biome table (main thread copy of data facts)', () => {
  it('lists the biomes in the protocol order, as the data package has them', () => {
    expect(BIOME_TABLE.map((b) => b.id)).toEqual([...BIOME_IDS]);
    expect(BIOME_TABLE.map((b) => b.id)).toEqual(BIOMES.map((b) => b.id));
  });
  it('names the playable scenario of each biome as the data package does', () => {
    for (const row of BIOME_TABLE) {
      const s = ENV_SCENARIOS.find((x) => x.id === row.scenario);
      expect(s?.biome, row.id).toBe(row.id);
    }
  });
  it('has the night fraction of the data (the client computes daylight from it)', () => {
    for (const row of BIOME_TABLE) {
      const b = BIOMES.find((x) => x.id === row.id);
      expect(row.nightFraction, row.id).toBe(b?.light.nightFraction);
    }
  });
  it('finds the biome of a scenario, null for a world without one', () => {
    expect(biomeOfScenario('env-forest')).toBe('forest_floor');
    expect(biomeOfScenario('bench-20k-terrain')).toBe('garden');
    expect(biomeOfScenario('env-golden')).toBe('garden');
    expect(biomeOfScenario('trail-toy')).toBeNull();
    expect(biomeOfScenario('stub:200')).toBeNull();
  });
});
