import { describe, expect, it } from 'vitest';
import { DataUtils } from 'three';
import {
  TERRAIN_CHUNK_AREA,
  TERRAIN_CHUNK_CELLS,
  readTerrain,
  encodeTerrain,
  type TerrainChunkInput,
} from '@formicarium/protocol';
import { TerrainStore } from '@formicarium/render/terrain-store';
import { ENV_CM, TerrainPlanes, WATER_STRIDE, buildWaterInstances } from './terrain-planes.ts';

/** A 100 x 70 cell world (200 x 140 cm), two chunk columns, two chunk rows. */
function build(): {
  planes: TerrainPlanes;
  store: TerrainStore;
  heightAt: (x: number, y: number) => number;
} {
  const tw = 100;
  const th = 70;
  const heightAt = (x: number, y: number): number => 400 + x * 4 + y * 8;
  const chunks: TerrainChunkInput[] = [];
  for (let cy = 0; cy < 2; cy++)
    for (let cx = 0; cx < 2; cx++) {
      const height = new Uint16Array(TERRAIN_CHUNK_AREA);
      const feature = new Uint8Array(TERRAIN_CHUNK_AREA);
      for (let ly = 0; ly < 64; ly++)
        for (let lx = 0; lx < 64; lx++) {
          const x = cx * 64 + lx;
          const y = cy * 64 + ly;
          height[ly * 64 + lx] = x < tw && y < th ? heightAt(x, y) : 0;
          feature[ly * 64 + lx] = x < tw && y < th ? (x + y) % 19 : 0;
        }
      chunks.push({ cx, cy, height, feature });
    }
  const buf = encodeTerrain({
    biomeIndex: 0,
    tw,
    th,
    ew: 13,
    eh: 9,
    digestA: 1,
    digestB: 2,
    partIndex: 0,
    partCount: 1,
    chunks,
    objects: [],
  });
  const store = new TerrainStore('dark');
  store.apply(readTerrain(buf));
  const planes = TerrainPlanes.over(store.planes!);
  planes.finish();
  return { planes, store, heightAt };
}

describe('TerrainPlanes', () => {
  it('reads the store planes without copying them, edge chunks cropped', () => {
    const { planes, heightAt, store } = build();
    expect(planes.heightHq).toBe(store.planes!.heightHq);
    expect(planes.ground).toBe(store.planes!.groundHq);
    expect(planes.isOver(store.planes!)).toBe(true);
    expect(planes.heightHq[0]).toBe(heightAt(0, 0));
    expect(planes.heightHq[69 * 100 + 99]).toBe(heightAt(99, 69));
    expect(planes.feature[5 * 100 + 70]).toBe((70 + 5) % 19);
    expect(planes.minHq).toBe(heightAt(0, 0));
    expect(planes.maxHq).toBe(heightAt(99, 69));
    expect(TERRAIN_CHUNK_CELLS).toBe(64);
  });

  it('computes the sim ground (rounded mean) per environment cell, partial cells included', () => {
    const { planes, heightAt } = build();
    let sum = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) sum += heightAt(x, y);
    expect(planes.ground[0]).toBe(Math.floor((sum + 32) / 64));
    // the last column holds 4 cells (96..99) and the last row 6 (64..69)
    let s2 = 0;
    for (let y = 64; y < 70; y++) for (let x = 96; x < 100; x++) s2 += heightAt(x, y);
    expect(planes.ground[8 * 13 + 12]).toBe(Math.floor((s2 + 12) / 24));
  });

  it('writes half-float heights in cm above the lowest cell', () => {
    const { planes, heightAt } = build();
    const half = new Uint16Array(planes.tw * planes.th);
    planes.fillHalfHeights(half);
    const cm = DataUtils.fromHalfFloat(half[3 * 100 + 10] as number);
    expect(cm).toBeCloseTo((heightAt(10, 3) - heightAt(0, 0)) * 0.025, 1);
    expect(DataUtils.fromHalfFloat(half[0] as number)).toBe(0);
  });
});

describe('buildWaterInstances', () => {
  it('makes one flat sheet per wet environment cell at groundHq + waterHq', () => {
    const { planes } = build();
    const water = new Uint16Array(13 * 9);
    water[2 * 13 + 3] = 40;
    water[13 + 12] = 8;
    const out = new Float32Array(10 * WATER_STRIDE);
    const n = buildWaterInstances(planes, water, out);
    expect(n).toBe(2);
    // row-major order: the cell (12, 1) comes before (3, 2)
    expect(out[0]).toBe(12 * ENV_CM);
    expect(out[1]).toBe(ENV_CM);
    expect(out[2]).toBeCloseTo(((planes.ground[13 + 12] as number) + 8 - planes.minHq) * 0.025, 4);
    expect(out[3]).toBe(3 * ENV_CM);
    expect(out[5]).toBeCloseTo(
      ((planes.ground[2 * 13 + 3] as number) + 40 - planes.minHq) * 0.025,
      4,
    );
  });

  it('is empty when dry and never overruns the buffer', () => {
    const { planes } = build();
    expect(buildWaterInstances(planes, new Uint16Array(117), new Float32Array(30))).toBe(0);
    const all = new Uint16Array(117).fill(5);
    const small = new Float32Array(2 * WATER_STRIDE + 1);
    expect(buildWaterInstances(planes, all, small)).toBe(2);
  });
});
