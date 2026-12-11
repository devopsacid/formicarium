import {
  MAX_TERRAIN_CHUNKS_PER_PART,
  TERRAIN_CHUNK_BYTES,
  applyTerrain,
  biomeIndexOf,
  createTerrainMirror,
  readTerrain,
  readWater,
  terrainMessageBytes,
  waterMessageBytes,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { TerrainStreamer, WATER_MIN_INTERVAL_MS, type TerrainSource } from './terrain-stream.ts';

type Mutable = { -readonly [K in keyof TerrainSource]: TerrainSource[K] };

function source(tw: number, th: number, biomeId = 'garden'): Mutable {
  const ew = Math.ceil(tw / 8);
  const eh = Math.ceil(th / 8);
  const heightHq = new Uint16Array(tw * th);
  const feature = new Uint8Array(tw * th);
  for (let i = 0; i < heightHq.length; i++) {
    heightHq[i] = (i * 7) & 0xffff;
    feature[i] = i % 19;
  }
  const objects = new Int32Array(16);
  objects.set([18, 512, 1024, 512, 1024, 2048, 60000, 5], 0);
  objects.set([14, 100, 200, 300, 400, 0, 12, 255], 8);
  return {
    biomeId,
    tw,
    th,
    ew,
    eh,
    heightHq,
    feature,
    waterHq: new Uint16Array(ew * eh),
    objects,
    objectCount: 2,
    digestA: -5,
    digestB: 0x12345678,
    wetCellCount: 0,
    generation: 1,
  };
}

describe('terrain parts', () => {
  it('one part at 600 cm, objects in the last part, round trip through the mirror', () => {
    const src = source(300, 300);
    const parts = new TerrainStreamer().terrainParts(src);
    // 5 x 5 chunks
    expect(parts).toHaveLength(1);
    expect(parts[0]!.byteLength).toBe(terrainMessageBytes(25, 2));
    const r = readTerrain(parts[0]!);
    expect(r.biomeIndex).toBe(biomeIndexOf('garden'));
    expect(r.objectCount).toBe(2);
    expect(r.digestA).toBe(-5);
    const mirror = createTerrainMirror(r);
    for (const p of parts) {
      const rd = readTerrain(p);
      applyTerrain(mirror, {
        ...rd,
        chunks: Array.from({ length: rd.chunkCount }, (_, i) => rd.chunk(i)),
        objects: Array.from({ length: rd.objectCount }, (_, i) => rd.object(i)),
      });
    }
    expect(mirror.complete).toBe(true);
    expect(mirror.heightHq).toEqual(src.heightHq);
    expect(mirror.feature).toEqual(src.feature);
    expect(mirror.objects[0]).toEqual({
      kind: 18,
      x: 512,
      y: 1024,
      x2: 512,
      y2: 1024,
      radiusPu: 2048,
      heightHq: 60000,
      variant: 5,
    });
  });

  it('splits into parts of at most 64 chunks, 12,296 bytes each chunk', () => {
    const src = source(640, 600); // 10 x 10 chunks (100): 64 + 36
    const parts = new TerrainStreamer().terrainParts(src);
    expect(parts).toHaveLength(2);
    expect(readTerrain(parts[0]!).chunkCount).toBe(MAX_TERRAIN_CHUNKS_PER_PART);
    expect(readTerrain(parts[0]!).objectCount).toBe(0);
    expect(readTerrain(parts[1]!).objectCount).toBe(2);
    expect(parts[0]!.byteLength).toBe(16 * 4 + 64 * TERRAIN_CHUNK_BYTES);
    const mirror = createTerrainMirror(readTerrain(parts[0]!));
    for (const p of parts) {
      const rd = readTerrain(p);
      applyTerrain(mirror, {
        ...rd,
        chunks: Array.from({ length: rd.chunkCount }, (_, i) => rd.chunk(i)),
        objects: [],
      });
    }
    expect(mirror.heightHq).toEqual(src.heightHq);
  });

  it('a send is repeatable (resend after load gives identical bytes)', () => {
    const src = source(200, 140);
    const s = new TerrainStreamer();
    const a = s.terrainParts(src);
    const b = s.terrainParts(src);
    expect(a.map((x) => new Uint8Array(x))).toEqual(b.map((x) => new Uint8Array(x)));
    expect(a[0]).not.toBe(b[0]);
  });

  it('refuses an unknown biome', () => {
    expect(() => new TerrainStreamer().terrainParts(source(64, 64, 'moon'))).toThrow(/biome/);
  });
});

describe('water cadence', () => {
  it('sends once after a terrain send, then only when the generation moved, at most 2 Hz', () => {
    const src = source(300, 300);
    const s = new TerrainStreamer();
    s.terrainParts(src);
    const first = s.pollWater(1000, src);
    expect(first).not.toBeNull();
    expect(first!.byteLength).toBe(waterMessageBytes(38, 38));
    expect(s.pollWater(1100, src)).toBeNull(); // unchanged
    expect(s.pollWater(5000, src)).toBeNull(); // unchanged, any time
    src.waterHq[3] = 40;
    src.wetCellCount = 1;
    src.generation = 2;
    expect(s.pollWater(5100, src)).not.toBeNull();
    src.generation = 3;
    expect(s.pollWater(5200, src)).toBeNull(); // too soon
    expect(s.pollWater(5100 + WATER_MIN_INTERVAL_MS - 1, src)).toBeNull();
    const w = s.pollWater(5100 + WATER_MIN_INTERVAL_MS, src);
    expect(w).not.toBeNull();
    const rd = readWater(w!);
    expect(rd.wetCellCount).toBe(1);
    expect(rd.depthHq[3]).toBe(40);
    expect(s.pollWater(9000, src)).toBeNull();
  });

  it('a terrain resend makes the water go out again, without waiting for the interval', () => {
    const src = source(64, 64);
    const s = new TerrainStreamer();
    s.terrainParts(src);
    expect(s.pollWater(1000, src)).not.toBeNull();
    s.terrainParts(src);
    expect(s.pollWater(1001, src)).not.toBeNull();
  });

  it('the water message is a copy, the sim plane is not aliased', () => {
    const src = source(64, 64);
    const s = new TerrainStreamer();
    s.terrainParts(src);
    const w = readWater(s.pollWater(0, src)!);
    src.waterHq[0] = 9;
    expect(w.depthHq[0]).toBe(0);
  });

  it('water sizes: 2.8 KB at 600 cm and 70 KB at 30 m', () => {
    expect(waterMessageBytes(38, 38)).toBe(2904);
    expect(waterMessageBytes(188, 188)).toBe(70_704);
  });
});
