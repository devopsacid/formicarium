import { describe, expect, it } from 'vitest';
import { BIOMES, getBiome } from '@formicarium/data';
import { Material } from '../soil.ts';
import { loadDefaultRuntime, loadRuntime } from './load.ts';
import { biomeTuning, pickSoilVariant, mmToHq } from './terrain.ts';
import { DATA_FILES, ENV_DATA_FILES } from '@formicarium/data';

describe('runtime terrain tables (ADR-012 2.1 to 2.4)', () => {
  const rt = loadDefaultRuntime('env-garden', { seed: 7 });
  const t = rt.terrain!;
  it('a biome scenario needs a seed, a legacy scenario ignores it', () => {
    expect(() => loadDefaultRuntime('env-garden')).toThrow(/seed/);
    expect(loadDefaultRuntime('m2-nest').terrain).toBeNull();
    expect(loadDefaultRuntime('m2-nest', { seed: 3 }).terrain).toBeNull();
  });
  it('walk Q8 of the kinds: BARE exactly 256, SHORT_GRASS 0.85, blocking kinds 0', () => {
    expect(t.walkQ8[0]).toBe(256);
    expect(t.walkQ8[1]).toBe(Math.round(0.85 * 256));
    expect(t.walkQ8[14]).toBe(0);
    expect(t.blocks[16]).toBe(1);
    expect(t.blocks[18]).toBe(1);
    expect(t.blocks[0]).toBe(0);
  });
  it('the slope table is 256 at flat, slower uphill, unchanged or slightly slower downhill', () => {
    const s = t.slopeSpeedQ8;
    expect(s).toHaveLength(256);
    expect(s[128]).toBe(256);
    expect(s[128 + 37]).toBe(Math.round(0.85 * 256));
    expect(s[128 + 64]).toBe(Math.round(0.7 * 256));
    expect(s[255]).toBeLessThan(s[128 + 64]!);
    expect(s[128 - 37]).toBe(256);
    expect(s[128 - 64]).toBe(Math.round(0.9 * 256));
    for (let g = 1; g < 128; g++) expect(s[128 + g]!).toBeLessThanOrEqual(s[128 + g - 1]!);
    for (let g = 1; g < 128; g++) expect(s[128 - g]!).toBeLessThanOrEqual(s[128 - g + 1]!);
  });
  it('heights are hq = round(mm x 4) and the water depths are in hq', () => {
    expect(mmToHq(2)).toBe(8);
    expect(t.waterBlockDepthHq).toBe(8);
    expect(t.entranceFloodDepthHq).toBe(8);
    expect(t.wadeQ8).toBe(Math.round(0.4 * 256));
    expect(t.flowQ8).toBe(128);
  });
  it('only FLOOR is roofed and the WALL cap is BEDROCK 100 cm', () => {
    for (let k = 0; k < 64; k++) expect(t.roofed[k]).toBe(k === 15 ? 1 : 0);
    expect(t.capMaterial[14]).toBe(Material.BEDROCK);
    expect(t.capDepthCm[14]).toBe(100);
    expect(t.capMaterial[6]).toBe(Material.STONE);
  });
  it('the evaporation and infiltration rates are split rates summing to the data per game hour', () => {
    // 0.3 mm per game hour = 1,200 milli-hq: q 0, r 1200
    expect(t.evapQ * 6000 + t.evapR).toBe(1200);
    expect(t.infilQ[1]! * 6000 + t.infilR[1]!).toBe(10 * 4000);
  });
});

describe('soil variant (G9) and tuning overrides (G6)', () => {
  const steppe = getBiome('steppe');
  it('the pick is a pure function of the seed and follows the 3:1 weights', () => {
    const picks = new Array<number>(2).fill(0);
    for (let seed = 0; seed < 400; seed++) {
      const a = pickSoilVariant(seed, steppe.soil);
      expect(pickSoilVariant(seed, steppe.soil)).toBe(a);
      picks[a] = (picks[a] ?? 0) + 1;
    }
    expect(picks[0]! + picks[1]!).toBe(400);
    expect(picks[0]!).toBeGreaterThan(picks[1]! * 2);
    expect(picks[1]!).toBeGreaterThan(50);
    expect(pickSoilVariant(5, getBiome('garden').soil)).toBe(-1);
  });
  it('the runtime of a seed carries its variant, soil block and overrides (variant wins)', () => {
    let loessSeed = -1;
    let sandSeed = -1;
    for (let s = 0; s < 64 && (loessSeed < 0 || sandSeed < 0); s++) {
      if (pickSoilVariant(s, steppe.soil) === 0) loessSeed = s;
      else sandSeed = s;
    }
    const a = loadDefaultRuntime('env-steppe', { seed: loessSeed });
    const b = loadDefaultRuntime('env-steppe', { seed: sandSeed });
    expect(a.terrain!.variantName).toBe('loess');
    expect(b.terrain!.variantName).toBe('sand');
    expect(a.tuning.nest.collapse.rainWetDepthCells).toBe(20);
    expect(b.tuning.nest.collapse.rainWetDepthCells).toBe(30);
    // both variants set the rain rise to 0 (no perched water table)
    expect(a.tuning.nest.water.rainGroundwaterRisePu).toBe(0);
    const bandIds = (r: typeof a) => r.scenario.nestM2!.soil.bands.flatMap((x) => x.ids ?? []);
    expect(bandIds(a)).toContain(10); // LOESS
    expect(bandIds(b)).not.toContain(10);
  });
  it('the biome overrides apply to a copy, the shipped tuning is untouched', () => {
    const forest = getBiome('forest_floor');
    const t = biomeTuning(DATA_FILES.tuning, forest, -1);
    expect(t.water.rainGroundwaterRiseCm).toBe(30);
    expect(t.climate.moundBonusC).toBe(6);
    expect(t.colony.m1TemperatureC).toBe(forest.climate.temperatureC);
    expect(DATA_FILES.tuning.water.rainGroundwaterRiseCm).not.toBe(30);
    expect(BIOMES.length).toBe(4);
  });
  it('THATCH, LOESS and GRAVEL are merged into the materials of a biome run only (G8)', () => {
    const env = loadDefaultRuntime('env-steppe', { seed: 1 });
    expect(env.materials.diggable[9]).toBe(1);
    expect(env.materials.diggable[10]).toBe(1);
    expect(env.materials.diggable[11]).toBe(1);
    const m2 = loadDefaultRuntime('m2-nest');
    for (const id of [9, 10, 11]) expect(m2.materials.diggable[id]).toBe(0);
  });
  it('loadRuntime over the ENV bundle matches the default loader', () => {
    const r = loadRuntime(ENV_DATA_FILES, 'env-urban', { seed: 9 });
    expect(r.terrain!.biome.id).toBe('urban');
    expect(r.scenario.events.length).toBe(4); // the biome default rain events
  });
});
