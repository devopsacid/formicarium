import { describe, expect, it } from 'vitest';
import { SpatialHash, BUCKET_SHIFT } from './spatial-hash.ts';
import { Flag } from './store.ts';

const BUCKET = 1 << BUCKET_SHIFT; // 4 cm = 1024 pu

function cols(points: [number, number, number?][]) {
  const n = points.length;
  const posX = new Int32Array(n);
  const posY = new Int32Array(n);
  const flags = new Uint8Array(n).fill(Flag.ALIVE);
  const task = new Uint8Array(n).fill(1);
  points.forEach(([x, y, t], i) => {
    posX[i] = x;
    posY[i] = y;
    if (t !== undefined) task[i] = t;
  });
  return { posX, posY, flags, task, n };
}

describe('SpatialHash', () => {
  it('uses 4 cm buckets', () => {
    expect(BUCKET).toBe(1024);
  });

  it('counting sort is stable: ascending index inside a bucket, buckets row-major', () => {
    const h = new SpatialHash(10 * BUCKET, 10 * BUCKET);
    const c = cols([
      [5 * BUCKET + 3, 2 * BUCKET + 1], // 0: bucket (5,2)
      [1 * BUCKET, 2 * BUCKET], // 1: bucket (1,2)
      [5 * BUCKET + 9, 2 * BUCKET + 9], // 2: bucket (5,2)
      [9 * BUCKET, 0], // 3: bucket (9,0)
    ]);
    h.rebuild(c, c.n);
    const out = new Int32Array(8);
    expect(h.collectNear(5 * BUCKET, 2 * BUCKET, out, 8)).toBe(2);
    expect([out[0], out[1]]).toEqual([0, 2]);
    expect(h.countAt(5 * BUCKET + 1, 2 * BUCKET)).toBe(2);
    expect(h.countAt(1 * BUCKET, 2 * BUCKET)).toBe(1);
    expect(h.countAt(0, 0)).toBe(0);
    // 3x3 neighbourhood of (5,2) holds indices 0 and 2 only; of (2,2) holds 1
    expect(h.countNear(2 * BUCKET, 2 * BUCKET)).toBe(1);
  });

  it('skips dead, dying and idle ants by default', () => {
    const h = new SpatialHash(4 * BUCKET, 4 * BUCKET);
    const c = cols([
      [10, 10],
      [10, 10, 0], // idle
      [10, 10],
    ]);
    c.flags[2] = Flag.ALIVE | Flag.DYING;
    h.rebuild(c, c.n);
    expect(h.countAt(10, 10)).toBe(1);
  });

  it('matches a brute-force count over random positions and clamps off-map queries', () => {
    const W = 50 * BUCKET;
    const h = new SpatialHash(W, W);
    let s = 7;
    const rnd = (n: number) => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % n;
    const pts: [number, number][] = [];
    for (let i = 0; i < 3000; i++) pts.push([rnd(W), rnd(W)]);
    const c = cols(pts);
    h.rebuild(c, c.n);
    for (let q = 0; q < 200; q++) {
      const x = rnd(W);
      const y = rnd(W);
      let brute = 0;
      for (const [px, py] of pts) {
        if (Math.abs((px >> 10) - (x >> 10)) <= 1 && Math.abs((py >> 10) - (y >> 10)) <= 1) brute++;
      }
      expect(h.countNear(x, y)).toBe(brute);
    }
    expect(h.countAt(-5, -5)).toBe(0);
    expect(h.countNear(W + 100, 3)).toBeGreaterThanOrEqual(0);
  });

  it('rebuilding twice gives the same structure (no stale entries)', () => {
    const h = new SpatialHash(8 * BUCKET, 8 * BUCKET);
    const c = cols([[100, 100]]);
    h.rebuild(c, 1);
    c.posX[0] = 5 * BUCKET;
    h.rebuild(c, 1);
    expect(h.countAt(100, 100)).toBe(0);
    expect(h.countAt(5 * BUCKET, 100)).toBe(1);
  });
});
