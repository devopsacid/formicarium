import { describe, expect, it } from 'vitest';
import { LayeredSpatialHash, BUCKET_SHIFT } from './spatial-hash.ts';
import { Flag } from './store.ts';

const BUCKET = 1 << BUCKET_SHIFT; // 4 cm = 1024 pu

const surface = (w: number, h: number) => [{ layer: 0, widthPu: w, heightPu: h }];

function cols(points: [number, number, number?][]) {
  const n = points.length;
  const layer = new Uint8Array(n);
  const posX = new Int32Array(n);
  const posY = new Int32Array(n);
  const flags = new Uint8Array(n).fill(Flag.ALIVE);
  const task = new Uint8Array(n).fill(1);
  points.forEach(([x, y, t], i) => {
    posX[i] = x;
    posY[i] = y;
    if (t !== undefined) task[i] = t;
  });
  return { posX, posY, flags, task, layer, n };
}

describe('LayeredSpatialHash on the surface alone (the M0 behaviour)', () => {
  it('uses 4 cm buckets', () => {
    expect(BUCKET).toBe(1024);
  });

  it('counting sort is stable: ascending index inside a bucket, buckets row-major', () => {
    const h = new LayeredSpatialHash(surface(10 * BUCKET, 10 * BUCKET));
    const c = cols([
      [5 * BUCKET + 3, 2 * BUCKET + 1], // 0: bucket (5,2)
      [1 * BUCKET, 2 * BUCKET], // 1: bucket (1,2)
      [5 * BUCKET + 9, 2 * BUCKET + 9], // 2: bucket (5,2)
      [9 * BUCKET, 0], // 3: bucket (9,0)
    ]);
    h.rebuild(c, c.n);
    const out = new Int32Array(8);
    expect(h.collectNear(0, 5 * BUCKET, 2 * BUCKET, out, 8)).toBe(2);
    expect([out[0], out[1]]).toEqual([0, 2]);
    expect(h.countAt(0, 5 * BUCKET + 1, 2 * BUCKET)).toBe(2);
    expect(h.countAt(0, 1 * BUCKET, 2 * BUCKET)).toBe(1);
    expect(h.countAt(0, 0, 0)).toBe(0);
    // 3x3 neighbourhood of (5,2) holds indices 0 and 2 only; of (2,2) holds 1
    expect(h.countNear(0, 2 * BUCKET, 2 * BUCKET)).toBe(1);
  });

  it('skips dead, dying and idle ants by default', () => {
    const h = new LayeredSpatialHash(surface(4 * BUCKET, 4 * BUCKET));
    const c = cols([
      [10, 10],
      [10, 10, 0], // idle
      [10, 10],
    ]);
    c.flags[2] = Flag.ALIVE | Flag.DYING;
    h.rebuild(c, c.n);
    expect(h.countAt(0, 10, 10)).toBe(1);
  });

  it('matches a brute-force count over random positions and clamps off-map queries', () => {
    const W = 50 * BUCKET;
    const h = new LayeredSpatialHash(surface(W, W));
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
      expect(h.countNear(0, x, y)).toBe(brute);
    }
    expect(h.countAt(0, -5, -5)).toBe(0);
    expect(h.countNear(0, W + 100, 3)).toBeGreaterThanOrEqual(0);
  });

  it('rebuilding twice gives the same structure (no stale entries)', () => {
    const h = new LayeredSpatialHash(surface(8 * BUCKET, 8 * BUCKET));
    const c = cols([[100, 100]]);
    h.rebuild(c, 1);
    c.posX[0] = 5 * BUCKET;
    h.rebuild(c, 1);
    expect(h.countAt(0, 100, 100)).toBe(0);
    expect(h.countAt(0, 5 * BUCKET, 100)).toBe(1);
  });
});

/** A surface plus two nest chambers (layers 2 and 3), each a few buckets wide. */
function layered() {
  return new LayeredSpatialHash(
    [
      { layer: 0, widthPu: 10 * BUCKET, heightPu: 10 * BUCKET },
      { layer: 2, widthPu: 4 * BUCKET, heightPu: 3 * BUCKET },
      { layer: 3, widthPu: 4 * BUCKET, heightPu: 3 * BUCKET },
    ],
    64,
  );
}

describe('LayeredSpatialHash across layers', () => {
  it('keeps ants of the same position on different layers apart', () => {
    const h = layered();
    const c = cols([
      [BUCKET + 5, BUCKET + 5], // 0 surface
      [BUCKET + 5, BUCKET + 5], // 1 nest 0
      [BUCKET + 5, BUCKET + 5], // 2 nest 1
      [BUCKET + 6, BUCKET + 6], // 3 nest 0
    ]);
    c.layer[1] = 2;
    c.layer[2] = 3;
    c.layer[3] = 2;
    h.rebuild(c, c.n, true);
    expect(h.countAt(0, BUCKET + 5, BUCKET + 5)).toBe(1);
    expect(h.countAt(2, BUCKET + 5, BUCKET + 5)).toBe(2);
    expect(h.countAt(3, BUCKET + 5, BUCKET + 5)).toBe(1);
    const out = new Int32Array(8);
    expect(h.collectNear(2, BUCKET, BUCKET, out, 8)).toBe(2);
    expect([out[0], out[1]]).toEqual([1, 3]);
    expect(h.collectNear(3, BUCKET, BUCKET, out, 8)).toBe(1);
    expect(out[0]).toBe(2);
    expect(h.countNear(0, BUCKET, BUCKET)).toBe(1);
  });

  it('a 3x3 query never reaches into the neighbouring layer grid', () => {
    const h = layered();
    // last column of the nest-0 chamber and the first of nest 1 are adjacent in bucket space
    const c = cols([
      [4 * BUCKET - 1, 0], // nest 0, right edge
      [0, 0], // nest 1, left edge
    ]);
    c.layer[0] = 2;
    c.layer[1] = 3;
    h.rebuild(c, c.n, true);
    expect(h.countNear(2, 4 * BUCKET - 1, 0)).toBe(1);
    expect(h.countNear(3, 0, 0)).toBe(1);
    expect(h.countNear(2, 4 * BUCKET + 10, 0)).toBe(1); // bucket 4 is off the grid; bucket 3 is inside its 3x3
  });

  it('epoch moves on every rebuild, so caches built from the buckets can tell they are stale', () => {
    const h = layered();
    const c = cols([[0, 0]]);
    const e0 = h.epoch;
    h.rebuild(c, c.n, true);
    expect(h.epoch).toBe(e0 + 1);
    h.rebuild(c, c.n, true);
    expect(h.epoch).toBe(e0 + 2);
  });

  it('query3x3 writes bucket ranges into scratch arrays, in row-major bucket order', () => {
    const h = layered();
    const c = cols([
      [2 * BUCKET, BUCKET], // 0 nest 0 bucket (2,1)
      [BUCKET, 0], // 1 nest 0 bucket (1,0)
      [2 * BUCKET + 7, BUCKET + 7], // 2 nest 0 bucket (2,1)
      [3 * BUCKET, 2 * BUCKET], // 3 nest 0 bucket (3,2)
    ]);
    for (let i = 0; i < 4; i++) c.layer[i] = 2;
    h.rebuild(c, c.n, true);
    const n = h.query3x3(2, 2 * BUCKET, BUCKET);
    expect(n).toBeLessThanOrEqual(9);
    const seen: number[] = [];
    for (let r = 0; r < n; r++)
      for (let k = h.rangeStart[r] as number; k < (h.rangeEnd[r] as number); k++)
        seen.push(h.entries[k] as number);
    expect(seen).toEqual([1, 0, 2, 3]); // (1,0), then (2,1) holds 0 and 2, then (3,2)
  });

  it('toy mode ignores nest layers and idle ants; living mode keeps every alive ant', () => {
    const h = layered();
    const c = cols([
      [10, 10, 0], // surface, idle
      [10, 10, 1], // surface, active
      [10, 10, 0], // nest 0, idle
    ]);
    c.layer[2] = 2;
    h.rebuild(c, c.n, false);
    expect(h.size).toBe(1);
    expect(h.countAt(0, 10, 10)).toBe(1);
    expect(h.countAt(2, 10, 10)).toBe(0);
    h.rebuild(c, c.n, true);
    expect(h.size).toBe(3);
    expect(h.countAt(0, 10, 10)).toBe(2);
    expect(h.countAt(2, 10, 10)).toBe(1);
  });

  it('skips dying ants and ants on layers without a grid; answers 0 for an unknown layer', () => {
    const h = layered();
    const c = cols([[10, 10], [10, 10], [10, 10]]); // prettier-ignore
    c.flags[1] = Flag.ALIVE | Flag.DYING;
    c.layer[2] = 9;
    h.rebuild(c, c.n, true);
    expect(h.size).toBe(1);
    expect(h.countAt(9, 10, 10)).toBe(0);
    expect(h.countNear(200, 10, 10)).toBe(0);
    expect(h.hasLayer(2)).toBe(true);
    expect(h.hasLayer(4)).toBe(false);
  });

  it('rebuilding after a move across layers leaves no stale counts', () => {
    const h = layered();
    const c = cols([[10, 10]]);
    h.rebuild(c, 1, true);
    c.layer[0] = 3;
    h.rebuild(c, 1, true);
    expect(h.countAt(0, 10, 10)).toBe(0);
    expect(h.countAt(3, 10, 10)).toBe(1);
  });

  it('a layer list must start with the surface and list each layer once', () => {
    expect(() => new LayeredSpatialHash([{ layer: 2, widthPu: 1, heightPu: 1 }])).toThrow(
      /surface/,
    );
    expect(
      () =>
        new LayeredSpatialHash([
          { layer: 0, widthPu: 1, heightPu: 1 },
          { layer: 2, widthPu: 1, heightPu: 1 },
          { layer: 2, widthPu: 1, heightPu: 1 },
        ]),
    ).toThrow(/twice/);
  });
});
