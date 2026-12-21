import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BIOME_IDS,
  FeatureKind,
  FEATURE_KIND_COUNT,
  MAX_TERRAIN_CHUNKS_PER_PART,
  MAX_TERRAIN_OBJECTS,
  PROTOCOL_VERSION,
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_BYTES,
  TERRAIN_HEADER_WORDS,
  TERRAIN_OBJECT_WORDS,
  WATER_HEADER_WORDS,
  applyTerrain,
  biomeIndexOf,
  createTerrainMirror,
  decodeTerrain,
  decodeWater,
  encodeTerrain,
  encodeWater,
  readTerrain,
  readWater,
  splitTerrainChunks,
  terrainChunkGrid,
  terrainMessageBytes,
  waterMessageBytes,
  type TerrainChunkInput,
  type TerrainPartInput,
} from './index.ts';
import {
  FIXTURE_TERRAIN,
  buildTerrainFixtureParts,
  buildWaterFixture,
  terrainFixtureHeight,
} from './terrain-fixture.ts';

function chunk(cx: number, cy: number, seed: number): TerrainChunkInput {
  const height = new Uint16Array(TERRAIN_CHUNK_AREA);
  const feature = new Uint8Array(TERRAIN_CHUNK_AREA);
  for (let i = 0; i < TERRAIN_CHUNK_AREA; i++) {
    height[i] = (i * 7 + seed) & 0xffff;
    feature[i] = (i + seed) % FEATURE_KIND_COUNT;
  }
  return { cx, cy, height, feature };
}

const part = (over: Partial<TerrainPartInput> = {}): TerrainPartInput => ({
  biomeIndex: 1,
  tw: 130,
  th: 70,
  ew: 17,
  eh: 9,
  digestA: -5,
  digestB: 0x7fffffff,
  partIndex: 0,
  partCount: 1,
  chunks: [chunk(0, 0, 1), chunk(2, 1, 9)],
  objects: [
    {
      kind: FeatureKind.TRUNK,
      x: 10,
      y: -20,
      x2: 10,
      y2: -20,
      radiusPu: 4000,
      heightHq: 9000,
      variant: 200,
    },
    { kind: FeatureKind.LOG, x: 1, y: 2, x2: 3, y2: 4, radiusPu: 5, heightHq: 6, variant: 7 },
  ],
  ...over,
});

describe('terrain constants', () => {
  it('fixes the ids and sizes of ADR-012 section 5', () => {
    expect(PROTOCOL_VERSION).toBe(9);
    expect(BIOME_IDS).toEqual(['garden', 'forest_floor', 'steppe', 'urban']);
    expect(biomeIndexOf('steppe')).toBe(2);
    expect(biomeIndexOf('nope')).toBe(-1);
    expect(FeatureKind.BARE).toBe(0);
    expect(FeatureKind.DRY_CRUST).toBe(17);
    expect(FeatureKind.TRUNK).toBe(18);
    expect(FEATURE_KIND_COUNT).toBe(19);
    expect(TERRAIN_HEADER_WORDS).toBe(16);
    expect(TERRAIN_CHUNK_BYTES).toBe(8 + 2 * 4096 + 4096);
    expect(TERRAIN_OBJECT_WORDS).toBe(8);
    expect(MAX_TERRAIN_CHUNKS_PER_PART).toBe(64);
    expect(MAX_TERRAIN_OBJECTS).toBe(4096);
    expect(WATER_HEADER_WORDS).toBe(4);
  });
});

describe('terrain message', () => {
  it('has the documented byte length and header words', () => {
    const buf = encodeTerrain(part());
    expect(buf.byteLength).toBe(terrainMessageBytes(2, 2));
    expect(buf.byteLength).toBe(64 + 2 * 12296 + 2 * 32);
    const h = new Int32Array(buf, 0, 16);
    expect([...h]).toEqual([1, 1, 130, 70, 17, 9, 512, 8, 2, 2, 0, 1, -5, 0x7fffffff, 0, 0]);
  });
  it('round-trips chunks and objects, keeping signed words', () => {
    const p = part();
    const d = decodeTerrain(encodeTerrain(p));
    expect(d.biomeIndex).toBe(1);
    expect([d.tw, d.th, d.ew, d.eh, d.partIndex, d.partCount]).toEqual([130, 70, 17, 9, 0, 1]);
    expect([d.digestA, d.digestB]).toEqual([-5, 0x7fffffff]);
    expect(d.objects).toEqual(p.objects);
    expect(d.chunks).toHaveLength(2);
    expect(d.chunks[1]?.cx).toBe(2);
    expect(d.chunks[1]?.cy).toBe(1);
    expect(d.chunks[1]?.height).toEqual(p.chunks[1]?.height);
    expect(d.chunks[1]?.feature).toEqual(p.chunks[1]?.feature);
  });
  it('reads chunk planes as views without copying', () => {
    const buf = encodeTerrain(part());
    const r = readTerrain(buf);
    const c = r.chunk(0);
    expect(c.height.buffer).toBe(buf);
    expect(c.feature.buffer).toBe(buf);
    expect(r.chunkCount).toBe(2);
    expect(r.objectCount).toBe(2);
    expect(r.object(1).kind).toBe(FeatureKind.LOG);
  });
  it('only the last part carries objects', () => {
    const big = { tw: 2048, th: 2048, ew: 256, eh: 256, chunks: [chunk(0, 0, 1)] };
    expect(() => encodeTerrain(part({ ...big, partIndex: 0, partCount: 2 }))).toThrow(/object/);
    const first = encodeTerrain(part({ ...big, partIndex: 0, partCount: 2, objects: [] }));
    expect(readTerrain(first).objectCount).toBe(0);
    expect(() => encodeTerrain(part({ ...big, partIndex: 1, partCount: 2 }))).not.toThrow();
    // a 6-chunk world is one part
    expect(() => encodeTerrain(part({ partCount: 2 }))).toThrow(/part count/);
  });
  it('rejects malformed input on encode', () => {
    expect(() => encodeTerrain(part({ biomeIndex: 4 }))).toThrow(/biome/);
    expect(() => encodeTerrain(part({ tw: 0 }))).toThrow(/size/);
    expect(() => encodeTerrain(part({ tw: 2049 }))).toThrow(/size/);
    expect(() => encodeTerrain(part({ ew: 16 }))).toThrow(/environment/);
    expect(() => encodeTerrain(part({ partIndex: 1, partCount: 1 }))).toThrow(/part/);
    expect(() => encodeTerrain(part({ chunks: [chunk(3, 0, 1)] }))).toThrow(/outside/);
    expect(() => encodeTerrain(part({ chunks: [chunk(0, 0, 1), chunk(0, 0, 2)] }))).toThrow(
      /duplicate/,
    );
    const bad = chunk(0, 0, 1);
    expect(() => encodeTerrain(part({ chunks: [{ ...bad, height: new Uint16Array(3) }] }))).toThrow(
      /planes/,
    );
    const many = Array.from({ length: 65 }, (_, i) => chunk(i % 3, 0, 1));
    expect(() =>
      encodeTerrain(part({ tw: 2048, th: 2048, ew: 256, eh: 256, chunks: many })),
    ).toThrow(/chunk count/);
  });
  it('rejects malformed buffers on read', () => {
    const good = encodeTerrain(part());
    expect(() => readTerrain(good.slice(0, good.byteLength - 4))).toThrow(/length/);
    expect(() => readTerrain(new ArrayBuffer(10))).toThrow(/size/);
    const wrongFormat = good.slice(0);
    new Int32Array(wrongFormat, 0, 1)[0] = 2;
    expect(() => readTerrain(wrongFormat)).toThrow(/format/);
    const reserved = good.slice(0);
    new Int32Array(reserved, 0, 16)[15] = 1;
    expect(() => readTerrain(reserved)).toThrow(/reserved/);
    const cell = good.slice(0);
    new Int32Array(cell, 0, 16)[6] = 256;
    expect(() => readTerrain(cell)).toThrow(/cell/);
    const outside = good.slice(0);
    new Int32Array(outside, 64, 1)[0] = 9;
    expect(() => readTerrain(outside)).toThrow(/outside/);
    const dup = good.slice(0);
    const di = new Int32Array(dup, 64 + 12296, 2);
    di[0] = 0;
    di[1] = 0;
    expect(() => readTerrain(dup)).toThrow(/duplicate/);
  });
  it('accessors reject bad indices', () => {
    const r = readTerrain(encodeTerrain(part()));
    expect(() => r.chunk(2)).toThrow();
    expect(() => r.object(-1)).toThrow();
  });
});

describe('terrain parts and mirror', () => {
  it('splits a chunk list into parts of at most 64', () => {
    expect(splitTerrainChunks(0)).toEqual([{ first: 0, count: 0 }]);
    expect(splitTerrainChunks(64)).toEqual([{ first: 0, count: 64 }]);
    expect(splitTerrainChunks(130)).toEqual([
      { first: 0, count: 64 },
      { first: 64, count: 64 },
      { first: 128, count: 2 },
    ]);
  });
  it('grid covers the world with 64-cell chunks', () => {
    expect(terrainChunkGrid(130, 70)).toEqual({ chunksX: 3, chunksY: 2 });
    expect(terrainChunkGrid(2048, 2048)).toEqual({ chunksX: 32, chunksY: 32 });
  });
  it('a mirror merges parts into world planes and keeps the objects', () => {
    const parts = buildTerrainFixtureParts('hills');
    expect(parts.length).toBeGreaterThan(0);
    const first = decodeTerrain(parts[0] as ArrayBuffer);
    const mirror = createTerrainMirror(first);
    for (const p of parts) applyTerrain(mirror, decodeTerrain(p));
    expect(mirror.partsSeen).toBe(parts.length);
    expect(mirror.complete).toBe(true);
    expect(mirror.heightHq[5 * mirror.tw + 7]).toBe(terrainFixtureHeight('hills', 7, 5));
    expect(mirror.objects.length).toBeGreaterThan(0);
    expect(mirror.objects.some((o) => o.kind === FeatureKind.TRUNK)).toBe(true);
  });
  it('a repeated send (after loaded) replaces without double counting', () => {
    const parts = buildTerrainFixtureParts('hills');
    const mirror = createTerrainMirror(decodeTerrain(parts[0] as ArrayBuffer));
    for (const p of parts) applyTerrain(mirror, decodeTerrain(p));
    for (const p of parts) applyTerrain(mirror, decodeTerrain(p));
    expect(mirror.complete).toBe(true);
    expect(mirror.objects.length).toBe(buildObjectsCount(parts));
  });
});

function buildObjectsCount(parts: ArrayBuffer[]): number {
  return readTerrain(parts[parts.length - 1] as ArrayBuffer).objectCount;
}

describe('water message', () => {
  const depth = new Uint16Array(17 * 9);
  depth[3] = 40;
  depth[100] = 7;
  it('round-trips', () => {
    const buf = encodeWater({ ew: 17, eh: 9, wetCellCount: 2, depthHq: depth });
    expect(buf.byteLength).toBe(waterMessageBytes(17, 9));
    expect(buf.byteLength).toBe(16 + 17 * 9 * 2);
    expect([...new Int32Array(buf, 0, 4)]).toEqual([1, 17, 9, 2]);
    const d = decodeWater(buf);
    expect(d.wetCellCount).toBe(2);
    expect(d.depthHq).toEqual(depth);
  });
  it('reads a view, not a copy', () => {
    const buf = encodeWater({ ew: 17, eh: 9, wetCellCount: 2, depthHq: depth });
    expect(readWater(buf).depthHq.buffer).toBe(buf);
  });
  it('rejects bad input', () => {
    expect(() =>
      encodeWater({ ew: 17, eh: 9, wetCellCount: 2, depthHq: new Uint16Array(3) }),
    ).toThrow(/length/);
    expect(() =>
      encodeWater({ ew: 0, eh: 9, wetCellCount: 0, depthHq: new Uint16Array(0) }),
    ).toThrow(/size/);
    expect(() => encodeWater({ ew: 17, eh: 9, wetCellCount: 154, depthHq: depth })).toThrow(/wet/);
    const buf = encodeWater({ ew: 17, eh: 9, wetCellCount: 2, depthHq: depth });
    expect(() => readWater(buf.slice(0, 40))).toThrow(/length/);
    const f = buf.slice(0);
    new Int32Array(f, 0, 1)[0] = 3;
    expect(() => readWater(f)).toThrow(/format/);
  });
  it('a tiny odd-sized world is not 4-byte aligned and still reads', () => {
    const d = new Uint16Array(3);
    d[1] = 9;
    const buf = encodeWater({ ew: 3, eh: 1, wetCellCount: 1, depthHq: d });
    expect(buf.byteLength).toBe(22);
    expect(decodeWater(buf).depthHq).toEqual(d);
  });
});

describe('terrain-v1 fixtures', () => {
  const dir = fileURLToPath(new URL('../fixtures/terrain-v1/', import.meta.url));
  const files: Record<string, Uint8Array | string> = {};
  for (const variant of ['hills'] as const) {
    buildTerrainFixtureParts(variant).forEach((b, i) => {
      files[`terrain-${variant}-${i}.bin`] = new Uint8Array(b);
    });
    files[`water-${variant}.bin`] = new Uint8Array(buildWaterFixture(variant));
  }
  files['manifest.json'] =
    JSON.stringify(
      {
        terrainFormat: 1,
        waterFormat: 1,
        protocol: 8, // frozen: the terrain-v1 fixtures were written under protocol 8
        chunkBytes: TERRAIN_CHUNK_BYTES,
        hills: {
          biome: 'garden',
          biomeIndex: FIXTURE_TERRAIN.biomeIndex,
          tw: FIXTURE_TERRAIN.tw,
          th: FIXTURE_TERRAIN.th,
          ew: FIXTURE_TERRAIN.ew,
          eh: FIXTURE_TERRAIN.eh,
          parts: buildTerrainFixtureParts('hills').length,
          files: Object.keys(files).filter((n) => n.endsWith('.bin')),
        },
        note: 'Generated by terrain.test.ts (UPDATE_FIXTURES=1). Synthetic hills with a pond, stones, a log and trunks. Not a simulation and not the sim generator.',
      },
      null,
      1,
    ) + '\n';
  it('are up to date (UPDATE_FIXTURES=1 regenerates them)', () => {
    if (process.env.UPDATE_FIXTURES === '1') {
      mkdirSync(dir, { recursive: true });
      for (const [name, data] of Object.entries(files)) writeFileSync(dir + name, data);
    }
    expect(existsSync(dir)).toBe(true);
    for (const [name, data] of Object.entries(files)) {
      expect(readFileSync(dir + name).equals(Buffer.from(data)), name).toBe(true);
    }
  });
  it('the committed messages decode', () => {
    for (const name of Object.keys(files).filter((n) => n.endsWith('.bin'))) {
      const b = readFileSync(dir + name);
      const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      if (name.startsWith('water')) expect(() => readWater(buf), name).not.toThrow();
      else expect(() => readTerrain(buf), name).not.toThrow();
    }
  });
  it('the water fixture agrees with the lowered pond cells', () => {
    const w = decodeWater(buildWaterFixture('hills'));
    let wet = 0;
    for (const v of w.depthHq) if (v > 0) wet++;
    expect(wet).toBe(w.wetCellCount);
    expect(wet).toBeGreaterThan(0);
  });
});
