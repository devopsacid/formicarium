import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import {
  SOIL_CHUNK_CELLS,
  Mark,
  Material,
  SOIL_HEADROOM,
  SoilGrid,
  grainsOf,
  markByte,
  materialOf,
  soilByte,
  soilSection,
  tagOf,
} from './soil.ts';
import type { RuntimeSoil } from './runtime/scenario.ts';

const SOIL: RuntimeSoil = {
  bands: [
    { toDepth: 10, cumQ16: [65_536, 65_536, 65_536, 65_536] }, // topsoil only
    { toDepth: 30, cumQ16: [0, 65_536, 65_536, 65_536] }, // clay only
  ],
  stoneCount: 12,
  stoneRadiusMinPu: 256,
  stoneRadiusMaxPu: 3 * 256,
  rootCount: 6,
  rootLengthMin: 4,
  rootLengthMax: 9,
  rootMaxDepth: 20,
  groundwaterDepth: 100,
  moistureBaseQ8: 150,
};

describe('cell packing', () => {
  it('puts the material in the high nibble and the grains in the low one', () => {
    const b = soilByte(Material.CLAY, 8);
    expect(b).toBe(0x28);
    expect(materialOf(b)).toBe(Material.CLAY);
    expect(grainsOf(b)).toBe(8);
    expect(soilByte(Material.AIR, 0)).toBe(0);
  });

  it('puts the tag in the high nibble of the mark and the bits in the low one', () => {
    const m = markByte(5, Mark.DIG | Mark.WET);
    expect(tagOf(m)).toBe(5);
    expect(m & Mark.DIG).toBe(Mark.DIG);
    expect(m & Mark.FILL).toBe(0);
  });
});

describe('SoilGrid allocation', () => {
  it('rounds the allocation up to whole 64 cell chunks and keeps 32 rows of headroom', () => {
    const g = new SoilGrid(2, 200, 100);
    expect(g.stride).toBe(256);
    expect(g.rowsAllocated).toBe(192); // (32 + 100) rounded up to 64
    expect(g.soil(0).length).toBe(256 * 192);
    expect(g.mark(1).length).toBe(256 * 192);
    expect(SOIL_CHUNK_CELLS).toBe(64);
    expect(SOIL_HEADROOM).toBe(32);
  });

  it('starts with every row inactive and refuses a section larger than the allocation', () => {
    const g = new SoilGrid(2, 128, 64);
    expect(g.isFilled(0)).toBe(false);
    expect(() => g.beginSection(0, 129, 64)).toThrow(/larger/);
    expect(() => g.beginSection(2, 64, 64)).toThrow(/row/);
  });

  it('a new section is bedrock outside, air in the headroom, and cells index as (cy + 32) * stride + cx', () => {
    const g = new SoilGrid(1, 100, 50);
    g.beginSection(0, 100, 50);
    g.fillMaterial(0, Material.TOPSOIL);
    expect(g.width(0)).toBe(100);
    expect(g.depth(0)).toBe(50);
    expect(g.getSoil(0, 5, 0)).toBe(soilByte(Material.TOPSOIL, 8));
    expect(g.getSoil(0, 5, -1)).toBe(0);
    expect(g.getSoil(0, 5, -32)).toBe(0);
    expect(g.getSoil(0, 100, 0)).toBe(soilByte(Material.BEDROCK, 8)); // padding column
    expect(g.getSoil(0, 5, 50)).toBe(soilByte(Material.BEDROCK, 8)); // below the section
    expect(g.soil(0)[(0 + 32) * g.stride + 7]).toBe(soilByte(Material.TOPSOIL, 8));
  });

  it('passable is true only for air cells inside the section soil rows', () => {
    const g = new SoilGrid(1, 100, 50);
    g.beginSection(0, 100, 50);
    g.fillMaterial(0, Material.TOPSOIL);
    g.carve(0, 10, 0, 5, 5, 3);
    expect(g.passable(0, 12, 2)).toBe(true);
    expect(g.passable(0, 15, 2)).toBe(false); // solid
    expect(g.passable(0, 12, -1)).toBe(false); // headroom: ants never stand there
    expect(g.passable(0, -1, 0)).toBe(false);
    expect(g.passable(0, 100, 0)).toBe(false);
    expect(g.passable(0, 12, 50)).toBe(false);
    expect(tagOf(g.getMark(0, 12, 2))).toBe(3);
  });
});

describe('dirty chunks and the topology flag', () => {
  it('marks the 64 x 64 chunk of a changed cell, counted from the top of the headroom', () => {
    const g = new SoilGrid(1, 256, 200);
    g.beginSection(0, 256, 200);
    g.fillMaterial(0, Material.TOPSOIL);
    g.clearDirty(0);
    expect(g.anyDirty(0)).toBe(false);
    g.setSoil(0, 70, 40, 0); // cy + 32 = 72 -> chunk row 1; cx 70 -> chunk column 1
    expect(g.anyDirty(0)).toBe(true);
    expect(g.chunkDirty(0, 1, 1)).toBe(true);
    expect(g.chunkDirty(0, 0, 0)).toBe(false);
    expect(g.chunksAcross).toBe(4);
    expect(g.chunksDown).toBe(4); // 232 rounded up to 256
    g.clearDirty(0);
    expect(g.anyDirty(0)).toBe(false);
  });

  it('flags the row for a topology commit when a cell changes and clears it on commit', () => {
    const g = new SoilGrid(2, 64, 64);
    g.beginSection(0, 64, 64);
    g.fillMaterial(0, Material.TOPSOIL);
    const rows: number[] = [];
    g.onTopologyCommit((r) => void rows.push(r));
    g.commitTopology();
    expect(rows).toEqual([0]); // a new section is a change
    rows.length = 0;
    g.commitTopology();
    expect(rows).toEqual([]);
    g.setMark(0, 3, 3, markByte(2, 0));
    g.setSoil(0, 4, 4, 0);
    g.commitTopology();
    expect(rows).toEqual([0]);
  });
});

describe('generator', () => {
  const gen = (seed: number, row = 0) => {
    const g = new SoilGrid(2, 100, 64);
    g.generate(row, 100, 64, SOIL, seed);
    return g;
  };

  it('is a pure function of the seed, the row and the soil block', () => {
    expect(gen(7).soil(0)).toEqual(gen(7).soil(0));
    expect(gen(7).soil(0)).not.toEqual(gen(8).soil(0));
    expect(gen(7, 1).soil(1)).not.toEqual(gen(7, 0).soil(0));
  });

  it('draws materials from the bands, 8 grains per cell, and places stones and roots', () => {
    const g = gen(3);
    const counts = new Map<number, number>();
    for (let cy = 0; cy < 64; cy++)
      for (let cx = 0; cx < 100; cx++) {
        const b = g.getSoil(0, cx, cy);
        expect(grainsOf(b)).toBe(8);
        counts.set(materialOf(b), (counts.get(materialOf(b)) ?? 0) + 1);
      }
    // band 0 is topsoil only, band 1 clay only; stones and roots overwrite some cells
    for (let cy = 0; cy < 10; cy++) {
      for (let cx = 0; cx < 100; cx++) {
        const m = materialOf(g.getSoil(0, cx, cy));
        expect([Material.TOPSOIL, Material.STONE, Material.ROOT]).toContain(m);
      }
    }
    expect(counts.get(Material.STONE) ?? 0).toBeGreaterThan(0);
    expect(counts.get(Material.ROOT) ?? 0).toBeGreaterThan(0);
    expect(counts.get(Material.CLAY) ?? 0).toBeGreaterThan(0);
    expect(counts.get(Material.AIR) ?? 0).toBe(0);
    expect(counts.get(Material.SAND) ?? 0).toBe(0);
  });

  it('keeps the headroom empty and the padding bedrock', () => {
    const g = gen(3);
    for (let cx = 0; cx < 100; cx++) expect(g.getSoil(0, cx, -5)).toBe(0);
    expect(g.getSoil(0, 100, 3)).toBe(soilByte(Material.BEDROCK, 8));
  });
});

describe('SOIL hash section', () => {
  const sim = (g: SoilGrid) => {
    const s = createSim({ seed: 1 });
    s.registerHashSection(soilSection(g));
    return s;
  };
  const key = (s: ReturnType<typeof createSim>) => `${s.hash()[0]}:${s.hash()[1]}`;

  it('has tag 11 and covers soil and mark bytes of every filled row, headroom included', () => {
    const g = new SoilGrid(2, 64, 64);
    g.beginSection(0, 64, 64);
    g.fillMaterial(0, Material.TOPSOIL);
    const s = sim(g);
    const h0 = key(s);
    g.setSoil(0, 10, 10, 0);
    const h1 = key(s);
    expect(h1).not.toBe(h0);
    g.setMark(0, 10, 10, markByte(4, Mark.WET));
    const h2 = key(s);
    expect(h2).not.toBe(h1);
    g.setSoil(0, 3, -10, soilByte(Material.LOOSE, 8)); // a mound cell
    expect(key(s)).not.toBe(h2);
  });

  it('does not hash an inactive row', () => {
    const g = new SoilGrid(2, 64, 64);
    g.beginSection(0, 64, 64);
    g.fillMaterial(0, Material.TOPSOIL);
    const s = sim(g);
    const h0 = key(s);
    g.soil(1)[100] = 0x11; // row 1 is not filled
    expect(key(s)).toBe(h0);
  });

  it('writes the declared word count', () => {
    const g = new SoilGrid(2, 64, 64);
    g.beginSection(0, 64, 64);
    g.beginSection(1, 64, 32);
    expect(() => sim(g).hash()).not.toThrow();
  });
});

describe('soil grains', () => {
  it('counts grains of the logical section including the headroom, not the bedrock padding', () => {
    const g = new SoilGrid(1, 64, 64);
    g.beginSection(0, 64, 64);
    g.fillMaterial(0, Material.TOPSOIL);
    expect(g.totalGrains(0)).toBe(64 * 64 * 8);
    g.setSoil(0, 1, 1, soilByte(Material.TOPSOIL, 3));
    expect(g.totalGrains(0)).toBe(64 * 64 * 8 - 5);
    g.setSoil(0, 2, -1, soilByte(Material.LOOSE, 8));
    expect(g.totalGrains(0)).toBe(64 * 64 * 8 - 5 + 8);
  });
});
