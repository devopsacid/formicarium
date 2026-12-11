import { describe, expect, it } from 'vitest';
import { loadDefaultRuntime } from '../runtime/load.ts';
import { Feature, MAX_TERRAIN_OBJECTS, OBJECT_WORDS } from './constants.ts';
import { generateTerrain } from './generate.ts';
import { placePiles } from './piles.ts';
import { BIOME_SCENARIOS, terrainRuntime } from './test-util.ts';
import digests from './terrain-digests.json';

const hexOf = (a: number, b: number): string =>
  (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');

describe('generator determinism (ADR-012 8)', () => {
  for (const sc of BIOME_SCENARIOS) {
    it(`${sc}: the same seed gives the same digest and planes, another seed a different digest`, () => {
      const a = generateTerrain(terrainRuntime(sc, 7));
      const b = generateTerrain(terrainRuntime(sc, 7));
      const c = generateTerrain(terrainRuntime(sc, 8));
      expect([a.digestA, a.digestB]).toEqual([b.digestA, b.digestB]);
      expect(Array.from(a.heightHq)).toEqual(Array.from(b.heightHq));
      expect(Array.from(a.feature)).toEqual(Array.from(b.feature));
      expect([a.digestA, a.digestB]).not.toEqual([c.digestA, c.digestB]);
    });
    it(`${sc}: the digest of seed 7 is pinned in the sidecar`, () => {
      const p = generateTerrain(terrainRuntime(sc, 7));
      expect(hexOf(p.digestA, p.digestB)).toBe((digests as Record<string, string>)[sc]);
    });
  }
});

describe('generator bounds (ADR-012 8)', () => {
  for (const sc of BIOME_SCENARIOS) {
    it(`${sc}: heights in range, kinds known, objects within the cap, planes sized`, () => {
      const rt = terrainRuntime(sc, 3);
      const p = generateTerrain(rt);
      const w = rt.biome.world;
      expect(p.tw).toBe(Math.ceil(w.worldWidthCm / 2));
      expect(p.th).toBe(Math.ceil(w.worldHeightCm / 2));
      expect(p.ew).toBe(Math.ceil(p.tw / 8));
      for (const f of p.feature) expect(f).toBeLessThanOrEqual(Feature.TRUNK);
      let lo = 65_535;
      let hi = 0;
      for (const h of p.heightHq) {
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      expect(lo).toBeGreaterThan(0);
      expect(hi).toBeLessThan(65_535);
      expect(p.objectCount).toBeLessThanOrEqual(MAX_TERRAIN_OBJECTS);
      expect(p.objectCount).toBeGreaterThan(0);
      for (let o = 0; o < p.objectCount; o++) {
        const kind = p.objects[o * OBJECT_WORDS] as number;
        expect(kind).toBeLessThanOrEqual(Feature.TRUNK);
        expect(p.objects[o * OBJECT_WORDS + 7]).toBeGreaterThanOrEqual(0);
        expect(p.objects[o * OBJECT_WORDS + 7]).toBeLessThan(256);
      }
    });
    it(`${sc}: piles are on free cells, not on water or a blocking kind`, () => {
      const rt = terrainRuntime(sc, 5);
      const p = generateTerrain(rt);
      const e = rt.biome.world.entrance;
      const ex = Math.round(e.xFraction * rt.biome.world.worldWidthCm * 256);
      const ey = Math.round(e.yFraction * rt.biome.world.worldHeightCm * 256);
      const piles = placePiles(rt, p, ex, ey);
      expect(piles.length).toBeGreaterThan(0);
      for (const pile of piles) {
        const tx = Math.floor((pile.xCm * 256) / 512);
        const ty = Math.floor((pile.yCm * 256) / 512);
        const k = p.feature[ty * p.tw + tx] as number;
        expect(rt.blocks[k]).toBe(0);
        expect(k).not.toBe(Feature.WATER);
      }
    });
    it(`${sc}: the entrance cell is a valid nest site`, () => {
      const rt = terrainRuntime(sc, 3);
      const p = generateTerrain(rt);
      const e = rt.biome.world.entrance;
      const tx = Math.floor((e.xFraction * rt.biome.world.worldWidthCm) / 2);
      const ty = Math.floor((e.yFraction * rt.biome.world.worldHeightCm) / 2);
      expect(rt.nestSite[p.feature[ty * p.tw + tx] as number]).toBe(1);
    });
  }
  it('garden: the pond starts filled to the rim and is booked as water in', () => {
    const p = generateTerrain(terrainRuntime('env-garden', 7));
    let wet = 0;
    for (const w of p.waterHq) if (w > 0) wet++;
    expect(wet).toBeGreaterThan(10);
    // the pond bed is lowered by pondDepthMm (200 mm = 800 hq) below its rim
    const pondCell = p.waterHq.reduce((m, w) => Math.max(m, w), 0);
    expect(pondCell).toBeGreaterThan(600);
    expect(pondCell).toBeLessThanOrEqual(1000); // the rim is the highest pre-lowering height of the cell
  });
  it('a biome without water starts dry', () => {
    for (const sc of ['env-forest', 'env-steppe', 'env-urban']) {
      const p = generateTerrain(terrainRuntime(sc, 7));
      expect(p.waterHq.every((w) => w === 0)).toBe(true);
    }
  });
});

describe('step relief (G3, G4), TRUNK (G1), canopy (G2), soilVariant (ruling 5)', () => {
  it('urban: the kerb is a 12 cm step over one or two cells, the street on the low side', () => {
    const p = generateTerrain(terrainRuntime('env-urban', 7));
    const x = 40;
    // the street is below the kerb line at fraction 0.9 of the height (y = 270 cells)
    const above = p.heightHq[100 * p.tw + x] as number; // courtyard
    const below = p.heightHq[290 * p.tw + x] as number; // street
    const rise = 12 * 10 * 4; // 12 cm in hq
    expect(Math.abs(above - below - rise)).toBeLessThan(80);
    // narrow step: within 3 cells most of the rise happens
    const col = (y: number): number => p.heightHq[y * p.tw + x] as number;
    expect(Math.abs(col(272) - col(267))).toBeGreaterThanOrEqual(rise - 30);
  });
  it('steppe: the loess bank is a 30 cm step, 16 cm wide, with a wobbled line', () => {
    const p = generateTerrain(terrainRuntime('env-steppe', 7));
    const column = (x: number): number[] => {
      const out: number[] = [];
      for (let y = 0; y < p.th; y++) out.push(p.heightHq[y * p.tw + x] as number);
      return out;
    };
    const rise = 30 * 10 * 4; // 30 cm in hq
    const c = column(250);
    const lowPart = c.slice(260, 280).reduce((a, b) => a + b, 0) / 20;
    const highPart = c.slice(120, 140).reduce((a, b) => a + b, 0) / 20;
    expect(Math.abs(lowPart - highPart)).toBeGreaterThan(rise * 0.7);
    // the wobble moves the line between columns
    const edge = (x: number): number => {
      const col = column(x);
      let best = 0;
      let at = 0;
      for (let y = 150; y < 260; y++) {
        const d = Math.abs((col[y + 2] as number) - (col[y - 2] as number));
        if (d > best) {
          best = d;
          at = y;
        }
      }
      return at;
    };
    const positions = new Set([20, 120, 220, 320, 420].map(edge));
    expect(positions.size).toBeGreaterThan(1);
  });
  it('TRUNK: no sim height (a trunk cell has the ground height of its neighbours), visual height in the object', () => {
    const rt = terrainRuntime('env-forest', 7);
    const p = generateTerrain(rt);
    let trunks = 0;
    for (let o = 0; o < p.objectCount; o++) {
      if (p.objects[o * OBJECT_WORDS] !== Feature.TRUNK) continue;
      trunks++;
      const heightHq = p.objects[o * OBJECT_WORDS + 6] as number;
      expect(heightHq).toBeGreaterThanOrEqual(3000 * 4);
      expect(heightHq).toBeLessThanOrEqual(4000 * 4);
      expect(p.objects[o * OBJECT_WORDS + 3]).toBe(p.objects[o * OBJECT_WORDS + 1]); // a disc
    }
    expect(trunks).toBeGreaterThan(0);
    // the height plane stays within the relief band (trunks add nothing: 3 m would be 12,000 hq)
    let hi = 0;
    for (const h of p.heightHq) hi = Math.max(hi, h);
    expect(hi).toBeLessThan(8000);
  });
  it('piles at trunks: one honeydew pile next to every trunk, found on rings, in object order', () => {
    const rt = terrainRuntime('env-forest', 7);
    const p = generateTerrain(rt);
    const trunks: number[] = [];
    for (let o = 0; o < p.objectCount; o++)
      if (p.objects[o * OBJECT_WORDS] === Feature.TRUNK) trunks.push(o);
    const piles = placePiles(rt, p, 0, 0).filter((x) => x.food === 'honeydew');
    expect(piles).toHaveLength(trunks.length);
    trunks.forEach((o, k) => {
      const dx = (piles[k]!.xCm * 256 - (p.objects[o * OBJECT_WORDS + 1] as number)) / 256;
      const dy = (piles[k]!.yCm * 256 - (p.objects[o * OBJECT_WORDS + 2] as number)) / 256;
      const r = (p.objects[o * OBJECT_WORDS + 5] as number) / 256;
      const d = Math.sqrt(dx * dx + dy * dy);
      expect(d).toBeGreaterThanOrEqual(r);
      expect(d).toBeLessThan(r + 80);
    });
    // no extra draws: the placement is a pure function of the terrain
    expect(placePiles(rt, p, 0, 0)).toEqual(placePiles(rt, p, 0, 0));
  });
  it('canopyQ8: the forest clearing override is 0, the rest carries the biome canopy (G2)', () => {
    const rt = terrainRuntime('env-forest', 7);
    const p = generateTerrain(rt);
    const e = (cx: number, cy: number): number =>
      p.canopyQ8[(cy >> 3) * p.ew + (cx >> 3)] as number;
    expect(e(200, 250)).toBe(0); // clearing centre (0.4, 0.5 of 500 cells)
    expect(e(10, 10)).toBe(Math.min(255, Math.round(rt.biome.light.canopyShadeFraction * 256)));
    const garden = generateTerrain(terrainRuntime('env-garden', 7));
    expect(garden.canopyQ8.every((v) => v === garden.canopyQ8[0])).toBe(true);
  });
  it('soilVariant: the steppe sand rule runs only on the sand variant', () => {
    const sandCount = (seed: number): { name: string; n: number } => {
      const rt = loadDefaultRuntime('env-steppe', { seed }).terrain!;
      const p = generateTerrain(rt);
      let n = 0;
      for (const f of p.feature) if (f === Feature.SAND) n++;
      return { name: rt.variantName, n };
    };
    const seen = new Map<string, number>();
    for (let s = 1; s < 40 && seen.size < 2; s++) {
      const r = sandCount(s);
      seen.set(r.name, r.n);
    }
    expect(seen.get('loess')!).toBeLessThan(seen.get('sand')! / 3);
  });
});
