import { describe, expect, it } from 'vitest';
import { FOV_Y, PITCH_MAX, rayFromScreen, type OrbitState } from './camera3d.ts';
import {
  HQ_CM,
  heightAtCm,
  marchHeightField,
  pickSliceCell,
  slicePoint,
  type HeightField,
  type SliceFrame,
} from './picking.ts';

/** A 40 x 40 cell field (2 cm cells, 80 cm): flat 1 cm, with a 10 cm plateau at x 40..60. */
function field(): HeightField {
  const tw = 40;
  const h = new Uint16Array(tw * tw);
  for (let y = 0; y < tw; y++)
    for (let x = 0; x < tw; x++) h[y * tw + x] = x >= 20 && x < 30 ? 10 / HQ_CM : 1 / HQ_CM;
  return { tw, th: tw, cellCm: 2, heightHq: h };
}

describe('heightAtCm', () => {
  it('reads cm, interpolates and clamps outside', () => {
    const f = field();
    expect(heightAtCm(f, 10, 10)).toBeCloseTo(1);
    expect(heightAtCm(f, 50, 40)).toBeCloseTo(10);
    expect(heightAtCm(f, -50, -50)).toBeCloseTo(1);
    const mid = heightAtCm(f, 40, 40); // the plateau edge
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(10);
  });
});

describe('marchHeightField', () => {
  const f = field();
  it('hits flat ground where the ray meets z = 1', () => {
    const r = { ox: 10, oy: 10, oz: 21, dx: 0, dy: 0.6, dz: -0.8 };
    const hit = marchHeightField(r, f, 80, 80);
    expect(hit).not.toBeNull();
    expect(hit!.z).toBeCloseTo(1, 1);
    expect(hit!.y).toBeCloseTo(10 + (20 / 0.8) * 0.6, 0);
  });

  it('hits the plateau before the ground behind it', () => {
    // from x = 5 looking along +x and down: the plateau top (10 cm) at x >= 40 is hit first
    const r = { ox: 5, oy: 40, oz: 30, dx: 0.8, dy: 0, dz: -0.6 };
    const hit = marchHeightField(r, f, 80, 80);
    expect(hit).not.toBeNull();
    expect(hit!.x).toBeGreaterThanOrEqual(30);
    expect(hit!.z).toBeGreaterThan(1.5); // the wall of the plateau, not the flat behind it
  });

  it('misses when the ray leaves the world or points up', () => {
    expect(marchHeightField({ ox: 10, oy: 10, oz: 20, dx: 0, dy: 0, dz: 1 }, f, 80, 80)).toBeNull();
    expect(
      marchHeightField({ ox: 10, oy: 10, oz: 20, dx: 1, dy: 0, dz: -0.01 }, f, 80, 80),
    ).toBeNull();
  });

  it('picks the ground point under the screen centre of a top-down view', () => {
    const s: OrbitState = { tx: 20, ty: 20, yaw: 0, pitch: PITCH_MAX, dist: 60 };
    const r = rayFromScreen(s, FOV_Y, 800, 600, 400, 300);
    const hit = marchHeightField(r, f, 80, 80);
    expect(hit!.x).toBeCloseTo(20, 0);
    expect(hit!.y).toBeCloseTo(20, 0);
  });
});

describe('pickSliceCell', () => {
  const frame: SliceFrame = {
    ax: 10,
    ay: 10,
    dirX: 1,
    dirY: 0,
    groundZ: 2,
    sectionW: 40,
    sectionD: 30,
  };
  it('maps a ray through the section plane to a cell and back', () => {
    const p = slicePoint(frame, 12.5, 7.5);
    // an eye 30 cm in front of the plane (toward +y), looking straight at the point
    const r = { ox: p.x, oy: p.y + 30, oz: p.z, dx: 0, dy: -1, dz: 0 };
    expect(pickSliceCell(r, frame)).toEqual({ x: 12, y: 7 });
  });
  it('rejects points outside the section and rays parallel to the plane', () => {
    const out = slicePoint(frame, 45, 7);
    expect(pickSliceCell({ ox: out.x, oy: 40, oz: out.z, dx: 0, dy: -1, dz: 0 }, frame)).toBeNull();
    expect(pickSliceCell({ ox: 0, oy: 40, oz: 2, dx: 1, dy: 0, dz: 0 }, frame)).toBeNull();
    // headroom is pickable, above it is not
    const head = slicePoint(frame, 5, -10);
    expect(pickSliceCell({ ox: head.x, oy: 40, oz: head.z, dx: 0, dy: -1, dz: 0 }, frame)).toEqual({
      x: 5,
      y: -10,
    });
    const sky = slicePoint(frame, 5, -40);
    expect(pickSliceCell({ ox: sky.x, oy: 40, oz: sky.z, dx: 0, dy: -1, dz: 0 }, frame)).toBeNull();
  });
});
