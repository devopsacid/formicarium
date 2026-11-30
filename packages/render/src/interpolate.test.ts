import {
  EntityFlag,
  Hdr,
  createSlotViews,
  slotByteLength,
  type SlotViews,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  computeAlpha,
  headingDelta,
  interpolateAnts,
  interpolatePositions,
} from './interpolate.ts';

const C = 8;
function slot(): SlotViews {
  return createSlotViews(new ArrayBuffer(slotByteLength(C)), 0, C);
}
function put(s: SlotViews, i: number, x: number, y: number, gen = 1, alive = true): void {
  s.posX[i] = x;
  s.posY[i] = y;
  s.gen[i] = gen;
  s.flags[i] = alive ? EntityFlag.ALIVE : 0;
  s.header[Hdr.HWM] = Math.max(s.header[Hdr.HWM] as number, i + 1);
}

describe('computeAlpha', () => {
  it('ramps over 100/speed ms and clamps', () => {
    expect(computeAlpha(1000, 1000, 1, false)).toBe(0);
    expect(computeAlpha(1050, 1000, 1, false)).toBeCloseTo(0.5);
    expect(computeAlpha(1500, 1000, 1, false)).toBe(1);
    expect(computeAlpha(1010, 1000, 10, false)).toBeCloseTo(1);
    expect(computeAlpha(1010, 1000, 3, false)).toBeCloseTo(0.3);
    expect(computeAlpha(900, 1000, 1, false)).toBe(0);
    expect(computeAlpha(1000, 1000, 1, true)).toBe(1);
    expect(computeAlpha(1050, 1000, 0, false)).toBeCloseTo(0.5); // speed word not written yet
  });
});

describe('headingDelta', () => {
  it('takes the shortest arc', () => {
    expect(headingDelta(100, 200)).toBe(100);
    expect(headingDelta(65_500, 36)).toBe(72);
    expect(headingDelta(36, 65_500)).toBe(-72);
    expect(headingDelta(0, 32768)).toBe(-32768);
  });
});

describe('interpolatePositions', () => {
  it('lerps entities alive in both slots with equal gen', () => {
    const prev = slot();
    const latest = slot();
    put(prev, 0, 0, 100);
    put(latest, 0, 100, 300);
    const out = new Float32Array(2 * C);
    expect(interpolatePositions(latest, prev, 0.5, out)).toBe(1);
    expect([out[0], out[1]]).toEqual([50, 200]);
  });

  it('draws at latest when gen differs, prev is dead, absent, or beyond its hwm', () => {
    const prev = slot();
    const latest = slot();
    put(prev, 0, 0, 0, 1);
    put(latest, 0, 100, 100, 2); // slot reused: no interpolation
    put(prev, 1, 0, 0, 1, false);
    put(latest, 1, 100, 100, 1); // was dead
    put(latest, 2, 100, 100, 1); // beyond prev hwm (2)
    const out = new Float32Array(2 * C);
    expect(interpolatePositions(latest, prev, 0.5, out)).toBe(3);
    expect(Array.from(out.slice(0, 6))).toEqual([100, 100, 100, 100, 100, 100]);
    expect(interpolatePositions(latest, null, 0.5, out)).toBe(3);
  });

  it('skips dead entities and ignores anything past hwm', () => {
    const latest = slot();
    put(latest, 0, 1, 1);
    put(latest, 1, 2, 2, 1, false);
    put(latest, 2, 3, 3);
    latest.posX[5] = 99;
    latest.flags[5] = EntityFlag.ALIVE; // beyond hwm
    const out = new Float32Array(2 * C);
    expect(interpolatePositions(latest, null, 1, out)).toBe(2);
    expect(Array.from(out.slice(0, 4))).toEqual([1, 1, 3, 3]);
  });
});

describe('interpolateAnts', () => {
  const mk = () => ({
    x: new Float32Array(C),
    y: new Float32Array(C),
    rot: new Float32Array(C),
    carrying: new Uint8Array(C),
    visual: new Uint8Array(C),
    flags: new Uint8Array(C),
    colony: new Uint8Array(C),
  });
  it('copies the colony byte of the entities it keeps', () => {
    const latest = slot();
    put(latest, 0, 256, 256);
    put(latest, 1, 512, 512);
    latest.colony[0] = 0;
    latest.colony[1] = 1;
    const out = mk();
    expect(interpolateAnts(latest, null, 1, out, null, 0)).toBe(2);
    expect(Array.from(out.colony.slice(0, 2))).toEqual([0, 1]);
  });
  it('lerps position and heading by the shortest arc and reports cm and radians', () => {
    const prev = slot();
    const latest = slot();
    put(prev, 0, 0, 0);
    put(latest, 0, 256 * 10, 256 * 20);
    prev.heading[0] = 65_500; // -36
    latest.heading[0] = 36; // +36: shortest arc crosses zero
    latest.flags[0] = (latest.flags[0] as number) | EntityFlag.CARRYING;
    latest.visual[0] = 0x31;
    const out = mk();
    expect(interpolateAnts(latest, prev, 0.5, out, null, 0)).toBe(1);
    expect(out.x[0]).toBeCloseTo(5);
    expect(out.y[0]).toBeCloseTo(10);
    expect(Math.abs(Math.sin(out.rot[0] as number))).toBeLessThan(1e-3); // halfway across zero
    expect(out.carrying[0]).toBe(1);
    expect(out.visual[0]).toBe(0x31);
    expect((out.flags[0] as number) & EntityFlag.CARRYING).toBe(EntityFlag.CARRYING);
  });
  it('does not lerp across a portal crossing: it appears at the new layer position', () => {
    const prev = slot();
    const latest = slot();
    put(prev, 0, 256 * 60, 256 * 100); // on the surface, at the entrance
    put(latest, 0, 256 * 6, 256 * 8); // on the nest layer, just below the portal
    latest.layer[0] = 2;
    const out = mk();
    expect(interpolateAnts(latest, prev, 0.5, out, null, 2)).toBe(1);
    expect([out.x[0], out.y[0]]).toEqual([6, 8]);
    expect(interpolateAnts(latest, prev, 0.5, out, null, 0)).toBe(0);
  });
  it('converts a quarter turn to pi/2', () => {
    const latest = slot();
    put(latest, 0, 0, 0);
    latest.heading[0] = 16384;
    const out = mk();
    interpolateAnts(latest, null, 1, out, null, 0);
    expect(out.rot[0]).toBeCloseTo(Math.PI / 2);
  });
  it('culls to a cm rectangle and to the viewed layer', () => {
    const latest = slot();
    put(latest, 0, 256 * 5, 256 * 5);
    put(latest, 1, 256 * 50, 256 * 50);
    put(latest, 2, 256 * 6, 256 * 6);
    latest.layer[2] = 1;
    const out = mk();
    const n = interpolateAnts(latest, null, 1, out, { x0: 0, y0: 0, x1: 10, y1: 10 }, 0);
    expect(n).toBe(1);
    expect(out.x[0]).toBeCloseTo(5);
  });
});
