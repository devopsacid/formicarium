import { describe, expect, it } from 'vitest';
import {
  FIXTURE_TERRAIN,
  FeatureKind,
  buildTerrainFixtureParts,
  buildWaterFixture,
  encodeTerrain,
  encodeWater,
  readTerrain,
  readWater,
  terrainChunkGrid,
  type TerrainChunkInput,
} from '@formicarium/protocol';
import { TerrainStore } from './terrain-store.ts';

const GRID = terrainChunkGrid(FIXTURE_TERRAIN.tw, FIXTURE_TERRAIN.th); // 4 x 3
const CHUNKS = GRID.chunksX * GRID.chunksY;

const sendFixture = (s: TerrainStore): void => {
  for (const b of buildTerrainFixtureParts('hills')) s.apply(readTerrain(b));
};
const drain = (s: TerrainStore): [number, number, Uint8Array][] => {
  const got: [number, number, Uint8Array][] = [];
  while (s.flush(100, (cx, cy, rgba) => got.push([cx, cy, rgba])) > 0);
  return got;
};
const keys = (u: [number, number, Uint8Array][]): string[] =>
  u.map((c) => `${c[0]},${c[1]}`).sort();

/** The fixture send with one chunk's height changed at its first cell. */
const resendWith = (s: TerrainStore, cx: number, cy: number): void => {
  const parts = buildTerrainFixtureParts('hills').map(readTerrain);
  const all: TerrainChunkInput[] = [];
  for (const p of parts) for (let i = 0; i < p.chunkCount; i++) all.push(p.chunk(i));
  const target = all.find((c) => c.cx === cx && c.cy === cy)!;
  const edited = { ...target, height: target.height.slice() };
  edited.height[0] = (edited.height[0] as number) + 4000;
  const last = parts[parts.length - 1]!;
  const objects = Array.from({ length: last.objectCount }, (_, i) => last.object(i));
  s.apply(
    readTerrain(
      encodeTerrain({
        ...FIXTURE_TERRAIN,
        partIndex: 0,
        partCount: 1,
        chunks: all.map((c) => (c === target ? edited : c)),
        objects,
      }),
    ),
  );
};

describe('terrain store: decode', () => {
  it('is not ready before a send and merges the fixture into planes and objects', () => {
    const s = new TerrainStore('dark');
    expect(s.ready).toBe(false);
    expect(s.info).toBeNull();
    sendFixture(s);
    expect(s.ready).toBe(true);
    expect(s.size).toEqual({ tw: 200, th: 140, ew: 25, eh: 18 });
    expect(s.objects.length).toBeGreaterThanOrEqual(4);
    expect(s.objects.map((o) => o.kind)).toContain(FeatureKind.TRUNK);
    // the fixture pond is WATER at its centre, a stone at (150, 40)
    expect(s.cellAt(60, 50)?.feature).toBe(FeatureKind.WATER);
    expect(s.cellAt(150, 40)?.feature).toBe(FeatureKind.STONE);
    expect(s.cellAt(-1, 0)).toBeNull();
    expect(s.cellAt(200, 0)).toBeNull();
    expect(s.info).toMatchObject({ chunks: CHUNKS, objects: s.objects.length });
  });

  it('does not build chunks until every part of the send has arrived', () => {
    // 17 x 4 = 68 chunks: two parts (64 + 4)
    const g = terrainChunkGrid(1088, 256);
    const mk = (cx: number, cy: number): TerrainChunkInput => ({
      cx,
      cy,
      height: new Uint16Array(4096),
      feature: new Uint8Array(4096),
    });
    const all: TerrainChunkInput[] = [];
    for (let cy = 0; cy < g.chunksY; cy++)
      for (let cx = 0; cx < g.chunksX; cx++) all.push(mk(cx, cy));
    const base = {
      biomeIndex: 2,
      tw: 1088,
      th: 256,
      ew: 136,
      eh: 32,
      digestA: 1,
      digestB: 2,
      partCount: 2,
    };
    const s = new TerrainStore('dark');
    s.apply(
      readTerrain(encodeTerrain({ ...base, partIndex: 0, chunks: all.slice(0, 64), objects: [] })),
    );
    expect(s.ready).toBe(false);
    expect(drain(s)).toHaveLength(0);
    s.apply(
      readTerrain(encodeTerrain({ ...base, partIndex: 1, chunks: all.slice(64), objects: [] })),
    );
    expect(s.ready).toBe(true);
    expect(drain(s)).toHaveLength(68);
  });

  it('holds the latest water message that arrives before the terrain, and applies it with the terrain', () => {
    const s = new TerrainStore('dark');
    s.applyWater(readWater(buildWaterFixture('hills'))); // no terrain yet: held
    expect(s.waterAt(60, 50)).toBe(0);
    sendFixture(s);
    expect(s.waterAt(60, 50)).toBe(400);
    expect(drain(s)).toHaveLength(CHUNKS);
    expect(s.waterAt(60, 50)).toBe(400);
    expect(s.waterAt(5, 5)).toBe(0);
    // the pond bed (60, 50) lies below the water surface of its cell, a dry cell has no depth
    expect(s.depthAt(60, 50)).toBeGreaterThan(0);
    expect(s.depthAt(5, 5)).toBe(0);
    expect(s.depthAt(-1, 5)).toBe(0);
    expect(s.info?.wetCells).toBeGreaterThan(0);
  });

  it('does not apply a water plane of another size', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    s.applyWater(
      readWater(
        encodeWater({ ew: 2, eh: 2, wetCellCount: 1, depthHq: Uint16Array.of(1, 0, 0, 0) }),
      ),
    );
    expect(s.waterAt(1, 1)).toBe(0);
  });
});

describe('terrain store: dirty chunks', () => {
  it('marks every chunk of a first send, flushes at most `limit` per call and then none', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    expect(s.dirtyChunks).toBe(CHUNKS);
    const seen: string[] = [];
    expect(s.flush(5, (cx, cy) => seen.push(`${cx},${cy}`))).toBe(5);
    expect(s.dirtyChunks).toBe(CHUNKS - 5);
    expect(s.flush(100, (cx, cy) => seen.push(`${cx},${cy}`))).toBe(CHUNKS - 5);
    expect(new Set(seen).size).toBe(CHUNKS);
    expect(s.flush(100, () => {})).toBe(0);
  });

  it('does not rebuild anything when an identical send arrives again', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    drain(s);
    sendFixture(s);
    expect(s.dirtyChunks).toBe(0);
  });

  it('rebuilds a changed chunk and the neighbours its hillshade reads, nothing else', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    drain(s);
    resendWith(s, 1, 1);
    expect(keys(drain(s))).toEqual(['0,1', '1,0', '1,1', '1,2', '2,1']);
  });

  it('clips neighbours at the world edge', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    drain(s);
    resendWith(s, 0, 0);
    expect(keys(drain(s))).toEqual(['0,0', '0,1', '1,0']);
  });

  it('reuses the chunk buffers: a rebuild writes the same array, a flush allocates no new one', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    const first = new Map(drain(s).map((c) => [`${c[0]},${c[1]}`, c[2]]));
    resendWith(s, 2, 1);
    for (const c of drain(s)) expect(c[2]).toBe(first.get(`${c[0]},${c[1]}`));
  });

  it('marks only the chunks holding a changed water cell', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    drain(s);
    s.applyWater(readWater(buildWaterFixture('hills')));
    const wet = keys(drain(s));
    // the pond (60, 50) r 12 spans cells 48..72 x 38..62: chunks x 0..1, y 0
    expect(wet).toEqual(['0,0', '1,0']);
    s.applyWater(readWater(buildWaterFixture('hills')));
    expect(s.dirtyChunks).toBe(0); // same water again: nothing to do
    const w = readWater(buildWaterFixture('hills'));
    const drained = encodeWater({
      ew: w.ew,
      eh: w.eh,
      wetCellCount: 0,
      depthHq: new Uint16Array(w.ew * w.eh),
    });
    s.applyWater(readWater(drained));
    expect(keys(drain(s))).toEqual(['0,0', '1,0']);
    expect(s.waterAt(60, 50)).toBe(0);
  });

  it('rebuilds every chunk on a theme switch, and only on a real switch', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    drain(s);
    s.setTheme('dark');
    expect(s.dirtyChunks).toBe(0);
    s.setTheme('light');
    expect(s.dirtyChunks).toBe(CHUNKS);
  });

  it('starts over for a world of another size', () => {
    const s = new TerrainStore('dark');
    sendFixture(s);
    drain(s);
    const chunk = { cx: 0, cy: 0, height: new Uint16Array(4096), feature: new Uint8Array(4096) };
    s.apply(
      readTerrain(
        encodeTerrain({
          biomeIndex: 1,
          tw: 64,
          th: 64,
          ew: 8,
          eh: 8,
          digestA: 1,
          digestB: 2,
          partIndex: 0,
          partCount: 1,
          chunks: [chunk],
          objects: [],
        }),
      ),
    );
    expect(s.size).toEqual({ tw: 64, th: 64, ew: 8, eh: 8 });
    expect(drain(s)).toHaveLength(1);
  });
});

describe('terrain store: read-only planes and surface lookup', () => {
  it('exposes the merged height and feature planes and the derived ground, null before a complete send', () => {
    const s = new TerrainStore('dark');
    expect(s.planes).toBeNull();
    sendFixture(s);
    const p = s.planes;
    expect(p).not.toBeNull();
    expect(p!.tw).toBe(200);
    expect(p!.heightHq.length).toBe(200 * 140);
    expect(p!.feature[50 * 200 + 60]).toBe(FeatureKind.WATER);
    expect(p!.groundHq.length).toBe(25 * 18);
    // the ground of an environment cell is the rounded mean of its 64 cells
    let sum = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) sum += p!.heightHq[y * 200 + x]!;
    expect(p!.groundHq[0]).toBe(Math.floor((sum + 32) / 64));
    // the same arrays are handed out again (no copy), and a resend updates them in place
    expect(s.planes!.heightHq).toBe(p!.heightHq);
    resendWith(s, 0, 0);
    expect(s.planes!.heightHq).toBe(p!.heightHq);
    expect(p!.heightHq[0]).toBe(s.cellAt(0, 0)!.heightHq);
  });

  it('gives the surface kind and the water depth under a point in cm', () => {
    const s = new TerrainStore('dark');
    expect(s.surfaceAt(120, 100)).toBeNull();
    sendFixture(s);
    // terrain cells are 2 cm: cell (60, 50) is at 120..122, 100..102 cm
    expect(s.surfaceAt(120.5, 100.5)).toMatchObject({ feature: FeatureKind.WATER, tx: 60, ty: 50 });
    expect(s.surfaceAt(300.5, 80.5)).toMatchObject({ feature: FeatureKind.STONE });
    expect(s.surfaceAt(-1, 0)).toBeNull();
    expect(s.surfaceAt(400, 0)).toBeNull();
    expect(s.surfaceAt(120.5, 100.5)!.depthHq).toBe(0);
    s.applyWater(readWater(buildWaterFixture('hills')));
    expect(s.surfaceAt(120.5, 100.5)!.depthHq).toBe(s.depthAt(60, 50));
    expect(s.depthAt(60, 50)).toBeGreaterThan(0);
  });
});
