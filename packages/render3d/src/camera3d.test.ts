import { describe, expect, it } from 'vitest';
import {
  DIST_MIN,
  FOV_Y,
  START_PITCH,
  distMaxFor,
  fitDistFor,
  PITCH_MAX,
  PITCH_MIN,
  clampOrbit,
  eyeOf,
  fromCamera2D,
  orbitBy,
  panBy,
  planesFor,
  pxPerCmAt,
  rayFromScreen,
  rayPlaneZ,
  rotateBy,
  tiltBy,
  toCamera2D,
  zoomAbout,
  zoomBy,
  type OrbitLimits,
  type OrbitState,
} from './camera3d.ts';

const lim: OrbitLimits = { distMax: 1000, worldW: 600, worldH: 600 };
const view = { viewW: 800, viewH: 600 };
const s0: OrbitState = { tx: 300, ty: 300, yaw: 0, pitch: Math.PI / 4, dist: 100 };

describe('orbit camera', () => {
  it('places the eye on the +y side of the target at yaw 0 (the 2D screen-down side)', () => {
    const e = eyeOf(s0);
    expect(e.x).toBeCloseTo(300);
    expect(e.y).toBeCloseTo(300 + Math.cos(Math.PI / 4) * 100);
    expect(e.z).toBeCloseTo(Math.sin(Math.PI / 4) * 100);
  });

  it('clamps pitch to 15..89 degrees, distance, and the target to the world', () => {
    const c = clampOrbit({ tx: -5, ty: 9999, yaw: 7, pitch: 3, dist: 0.1 }, lim);
    expect(c.tx).toBe(0);
    expect(c.ty).toBe(600);
    expect(c.pitch).toBe(PITCH_MAX);
    expect(c.dist).toBe(DIST_MIN);
    expect(clampOrbit({ ...s0, pitch: 0 }, lim).pitch).toBe(PITCH_MIN);
    expect(clampOrbit({ ...s0, dist: 1e9 }, lim).dist).toBe(1000);
    expect(c.yaw).toBe(7); // yaw is free
  });

  it('rotateBy and tiltBy move yaw freely and pitch within limits', () => {
    expect(rotateBy(s0, 1).yaw).toBeCloseTo(1);
    expect(tiltBy(s0, -1000, lim).pitch).toBe(PITCH_MAX);
    expect(tiltBy(s0, 1000, lim).pitch).toBe(PITCH_MIN);
    // dragging two fingers up (negative px) raises the pitch toward top-down
    expect(tiltBy(s0, -10, lim).pitch).toBeGreaterThan(s0.pitch);
  });

  it('pan makes the content follow the pointer at any yaw', () => {
    const k = 2; // px per cm
    const a = panBy({ ...s0, pitch: PITCH_MAX, yaw: 0 }, 20, 0, k, lim);
    expect(a.tx).toBeCloseTo(290, 1); // dragged right: the view moves left
    const b = panBy({ ...s0, pitch: PITCH_MAX, yaw: 0 }, 0, 20, k, lim);
    expect(b.ty).toBeCloseTo(290, 1); // dragged down: the view moves up (smaller y)
    const c = panBy({ ...s0, pitch: PITCH_MAX, yaw: Math.PI }, 20, 0, k, lim);
    expect(c.tx).toBeCloseTo(310, 1);
  });

  it('orbitBy changes yaw and pitch', () => {
    const o = orbitBy(s0, 100, 50, lim);
    expect(o.yaw).not.toBe(s0.yaw);
    expect(o.pitch).not.toBe(s0.pitch);
  });

  it('zoomBy scales the distance and respects the limits', () => {
    expect(zoomBy(s0, 2, lim).dist).toBeCloseTo(50);
    expect(zoomBy(s0, 1e6, lim).dist).toBe(DIST_MIN);
    expect(zoomBy(s0, 1e-6, lim).dist).toBe(1000);
  });

  it('pxPerCm and the near and far planes follow the distance', () => {
    const a = pxPerCmAt(s0, FOV_Y, 600);
    expect(pxPerCmAt({ ...s0, dist: 200 }, FOV_Y, 600)).toBeCloseTo(a / 2);
    const p1 = planesFor(s0, 800);
    const p2 = planesFor({ ...s0, dist: 800 }, 800);
    expect(p2.near).toBeGreaterThan(p1.near);
    expect(p1.far).toBeGreaterThan(p1.near);
  });
});

describe('2D to 3D camera mapping', () => {
  const cam = { x: 210, y: 340, zoom: 3.2, ...view, worldW: 600, worldH: 600 };
  it('round trips the 2D camera through the 3D state at pitch 89 degrees', () => {
    const o = fromCamera2D(cam, 0);
    expect(o.pitch).toBeCloseTo(PITCH_MAX);
    expect(o.tx).toBe(210);
    expect(o.ty).toBe(340);
    const back = toCamera2D(o, view.viewW, view.viewH, 600, 600);
    expect(back.x).toBeCloseTo(210);
    expect(back.y).toBeCloseTo(340);
    expect(back.zoom).toBeCloseTo(3.2, 6);
  });

  it('keeps the 2D centre and zoom when only the pitch or yaw changes', () => {
    const o = fromCamera2D(cam, 0.7);
    const t = tiltBy(rotateBy(o, 1.1), 40, lim);
    const back = toCamera2D({ ...t, dist: o.dist }, view.viewW, view.viewH, 600, 600);
    expect(back.x).toBeCloseTo(210);
    expect(back.zoom).toBeCloseTo(3.2, 6);
  });
});

describe('rays', () => {
  it('the centre pixel looks at the target, and top-down screen-down is +y', () => {
    const top = { ...s0, pitch: PITCH_MAX, yaw: 0 };
    const c = rayFromScreen(top, FOV_Y, 800, 600, 400, 300);
    // the ray from the eye passes through the target
    const e = eyeOf(top);
    const t = (0 - e.z) / c.dz;
    expect(e.x + c.dx * t).toBeCloseTo(300, 3);
    expect(e.y + c.dy * t).toBeCloseTo(300, 3);
    const down = rayFromScreen(top, FOV_Y, 800, 600, 400, 500);
    const td = (0 - e.z) / down.dz;
    expect(e.y + down.dy * td).toBeGreaterThan(300); // lower on the screen = larger y, as in 2D
    const right = rayFromScreen(top, FOV_Y, 800, 600, 700, 300);
    const tr = (0 - e.z) / right.dz;
    expect(e.x + right.dx * tr).toBeGreaterThan(300);
  });

  it('zoomAbout keeps the ground point under the cursor fixed', () => {
    const o = { ...s0, pitch: 1.0, yaw: 0.6, dist: 300 };
    const sx = 620;
    const sy = 180;
    const hit = (s: OrbitState): { x: number; y: number } => {
      const e = eyeOf(s);
      const r = rayFromScreen(s, FOV_Y, 800, 600, sx, sy);
      const t = -e.z / r.dz;
      return { x: e.x + r.dx * t, y: e.y + r.dy * t };
    };
    const before = hit(o);
    const z = zoomAbout(o, 1.8, sx, sy, 800, 600, { ...lim, distMax: 2000 });
    expect(z.dist).toBeCloseTo(300 / 1.8);
    const after = hit(z);
    expect(after.x).toBeCloseTo(before.x, 2);
    expect(after.y).toBeCloseTo(before.y, 2);
  });
});

describe('start pitch and tilted fit', () => {
  it('starts about 50 degrees above the ground, inside the orbit limits', () => {
    expect(START_PITCH).toBeCloseTo((50 * Math.PI) / 180, 6);
    expect(START_PITCH).toBeGreaterThan(PITCH_MIN);
    expect(START_PITCH).toBeLessThan(PITCH_MAX);
  });
  it('fits the whole world in the tilted view, farther than the top-down fit', () => {
    for (const [vw, vh, ww, wh] of [
      [1280, 800, 4000, 3000],
      [390, 844, 4000, 3000],
      [800, 1280, 2000, 2000],
    ] as const) {
      const d = fitDistFor(START_PITCH, vw, vh, ww, wh);
      expect(d).toBeGreaterThanOrEqual(distMaxFor(vw, vh, ww, wh));
      expect(d).toBeLessThan(distMaxFor(vw, vh, ww, wh) * 1.5);
      const o = { tx: ww / 2, ty: wh / 2, yaw: 0, pitch: START_PITCH, dist: d * 1.001 };
      // the near edge of the world is inside the bottom of the view, the far edge inside the top
      const bottom = rayPlaneZ(rayFromScreen(o, FOV_Y, vw, vh, vw / 2, vh), 0);
      expect(bottom!.y).toBeGreaterThanOrEqual(wh);
      const top = rayPlaneZ(rayFromScreen(o, FOV_Y, vw, vh, vw / 2, 0), 0);
      expect(top === null || top.y <= 0).toBe(true);
    }
  });
  it('the top-down fit is the plain one', () => {
    const top = distMaxFor(1280, 800, 4000, 3000);
    const d = fitDistFor(PITCH_MAX, 1280, 800, 4000, 3000);
    expect(d).toBeGreaterThanOrEqual(top);
    expect(d).toBeLessThan(top * 1.02); // 89 degrees is not exactly overhead
  });
});
