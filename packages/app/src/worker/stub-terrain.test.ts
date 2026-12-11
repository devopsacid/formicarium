import {
  FeatureKind,
  applyTerrain,
  createTerrainMirror,
  readTerrain,
  readWater,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { STUB_WORLD_PU } from './stub-backend.ts';
import { StubTerrain } from './stub-terrain.ts';
import { TerrainStreamer } from './terrain-stream.ts';

describe('StubTerrain', () => {
  const t = new StubTerrain(STUB_WORLD_PU);

  it('covers the stub world: 2 cm cells, 8-cell environment cells', () => {
    expect(t.tw).toBe(STUB_WORLD_PU / 512);
    expect(t.th).toBe(t.tw);
    expect(t.ew).toBe(Math.ceil(t.tw / 8));
    expect(t.heightHq.length).toBe(t.tw * t.th);
    expect(t.waterHq.length).toBe(t.ew * t.eh);
  });

  it('has hills, a pond and a few features, deterministic', () => {
    const other = new StubTerrain(STUB_WORLD_PU);
    expect(other.heightHq).toEqual(t.heightHq);
    expect(t.heightHq.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(
      t.heightHq.reduce((a, b) => Math.min(a, b)) + 500,
    );
    const kinds = new Set(t.feature);
    for (const k of [FeatureKind.WATER, FeatureKind.STONE, FeatureKind.LOG, FeatureKind.TRUNK])
      expect(kinds.has(k), String(k)).toBe(true);
    expect(t.objectCount).toBeGreaterThanOrEqual(4);
    expect(t.wetCellCount).toBeGreaterThan(0);
  });

  it('round trips through the streamer and the protocol reader', () => {
    const parts = new TerrainStreamer().terrainParts(t);
    const mirror = createTerrainMirror(readTerrain(parts[0]!));
    for (const p of parts) {
      const rd = readTerrain(p);
      applyTerrain(mirror, {
        ...rd,
        chunks: Array.from({ length: rd.chunkCount }, (_, i) => rd.chunk(i)),
        objects: Array.from({ length: rd.objectCount }, (_, i) => rd.object(i)),
      });
    }
    expect(mirror.complete).toBe(true);
    expect(mirror.heightHq).toEqual(t.heightHq);
    expect(mirror.feature).toEqual(t.feature);
    expect(mirror.objects).toHaveLength(t.objectCount);
  });

  it('the water level moves on a tick and bumps the generation only then', () => {
    const w = new StubTerrain(STUB_WORLD_PU);
    const g = w.generation;
    w.advanceTo(1);
    expect(w.generation).toBe(g);
    const before = w.waterHq.slice();
    w.advanceTo(100);
    expect(w.generation).toBeGreaterThan(g);
    expect(w.waterHq).not.toEqual(before);
    const msg = readWater(new TerrainStreamer().pollWater(0, w)!);
    expect(msg.wetCellCount).toBe(w.wetCellCount);
  });
});
