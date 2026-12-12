import { describe, expect, it } from 'vitest';
import { buildTileGrid } from './tile-geometry.ts';
import { TILE_VERTS } from './lod.ts';

describe('buildTileGrid', () => {
  for (const n of TILE_VERTS) {
    it(`${n} x ${n}: counts, ranges and a closed skirt`, () => {
      const g = buildTileGrid(n);
      expect(g.vertexCount).toBe(n * n + 4 * (n - 1));
      expect(g.triangleCount).toBe(2 * (n - 1) * (n - 1) + 8 * (n - 1));
      expect(g.indices.length).toBe(g.triangleCount * 3);
      for (const i of g.indices) expect(i).toBeLessThan(g.vertexCount);
      let skirt = 0;
      for (let v = 0; v < g.vertexCount; v++) {
        const u = g.positions[v * 3] as number;
        const w = g.positions[v * 3 + 1] as number;
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
        if (g.positions[v * 3 + 2] === 1) {
          skirt++;
          // skirt vertices lie on the boundary
          expect(u === 0 || u === 1 || w === 0 || w === 1).toBe(true);
        }
      }
      expect(skirt).toBe(4 * (n - 1));
    });
  }
});
