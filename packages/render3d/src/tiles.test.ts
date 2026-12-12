import { minHeapGrowth } from './test-heap.ts';
import { describe, expect, it } from 'vitest';
import { createTileSet, selectTiles } from './tiles.ts';

const all = (): boolean => true;

describe('selectTiles', () => {
  const set = createTileSet(10, 10);
  it('puts the near tiles on level 0 and the far ones on coarser levels', () => {
    selectTiles(10, 10, 128, { x: 64, y: 64, z: 50 }, 'medium', all, set);
    const total = set.counts.reduce((a, b) => a + b, 0);
    expect(total).toBe(100);
    expect(set.counts[0]).toBeGreaterThan(0);
    expect(set.counts[3]).toBeGreaterThan(0);
    // the tile under the eye is at level 0
    const lv0 = set.offsets[0]!;
    expect([lv0[0], lv0[1]]).toEqual([0, 0]);
  });

  it('skips tiles the view test rejects', () => {
    selectTiles(10, 10, 128, { x: 64, y: 64, z: 50 }, 'medium', (x0) => x0 < 256, set);
    expect(set.counts.reduce((a, b) => a + b, 0)).toBe(20);
  });

  it('allocates nothing per frame', () => {
    const vis = (): boolean => true;
    const eye = { x: 64, y: 64, z: 50 };
    let i = 0;
    const grown = minHeapGrowth(() => {
      eye.x = 64 + (i++ % 7);
      selectTiles(10, 10, 128, eye, 'high', vis, set);
    }, 20_000);
    expect(grown).toBeLessThan(100_000);
  });
});
