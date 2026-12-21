/**
 * Meshes of the predators of the 3D view (ADR-015 section 9, placeholder art): the three hunters
 * as low-poly triangle soups lifted from the 2D body plans (`predator-shapes.ts`), the flat state
 * cues, the bird's shadow grid and wing and the kill-site cross. Pure numbers, no three.js, built
 * once. Unit size: a hunter is 1 long (its span), +x forward, +z up, centred on its axis; the
 * instance matrix scales it by the span in cm. Each vertex carries a shade factor (darker under,
 * lighter on top) that multiplies the instance albedo, as the props do.
 */
import { BODY_PLANS, type BodyPlan } from '@formicarium/render/predator-shapes';

export interface Soup {
  /** Positions, normals and shade colours, three floats per vertex each. */
  p: number[];
  n: number[];
  c: number[];
}

type V3 = readonly [number, number, number];

/** Canvas px (64 square, +x forward, axis at 32) to unit length. */
const U = 1 / 64;
/** Height of the body centre above the ground and of a knee above its hip, in spans. */
export const BODY_Z = 0.1;
const KNEE_RISE = 0.12;
const LEG_RADIUS_K = 0.55;

function tri(s: Soup, a: V3, b: V3, c: V3): void {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-12) return;
  nx /= l;
  ny /= l;
  nz /= l;
  // darker underneath, lighter on top (the shade-factor convention of the props)
  const shade = 0.72 + 0.4 * (nz * 0.5 + 0.5);
  for (const v of [a, b, c]) {
    s.p.push(v[0], v[1], v[2]);
    s.n.push(nx, ny, nz);
    s.c.push(shade, shade, shade);
  }
}

/** Ellipsoid of radii (rx, ry, rz) at (cx, 0, cz): `SEGS` around, `RINGS` bands. */
function blob(s: Soup, cx: number, cz: number, rx: number, ry: number, rz: number): void {
  const segs = 8;
  const rings = 4;
  const at = (i: number, j: number): V3 => {
    const lat = -Math.PI / 2 + (Math.PI * j) / rings;
    const lon = (Math.PI * 2 * i) / segs;
    return [
      cx + Math.cos(lat) * Math.cos(lon) * rx,
      Math.cos(lat) * Math.sin(lon) * ry,
      cz + Math.sin(lat) * rz,
    ];
  };
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < segs; i++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      tri(s, a, b, c);
      tri(s, a, c, d);
    }
}

/** A four-sided tube of half-width `r` from `a` to `b` (a leg segment). */
function prism(s: Soup, a: V3, b: V3, r: number): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const d: V3 = [dx / l, dy / l, dz / l];
  const ref: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let ux = d[1] * ref[2] - d[2] * ref[1];
  let uy = d[2] * ref[0] - d[0] * ref[2];
  let uz = d[0] * ref[1] - d[1] * ref[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = d[1] * uz - d[2] * uy;
  const vy = d[2] * ux - d[0] * uz;
  const vz = d[0] * uy - d[1] * ux;
  const corner = (p: V3, su: number, sv: number): V3 => [
    p[0] + (ux * su + vx * sv) * r,
    p[1] + (uy * su + vy * sv) * r,
    p[2] + (uz * su + vz * sv) * r,
  ];
  const k: readonly (readonly [number, number])[] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  for (let i = 0; i < 4; i++) {
    const [su0, sv0] = k[i] as readonly [number, number];
    const [su1, sv1] = k[(i + 1) % 4] as readonly [number, number];
    const a0 = corner(a, su0, sv0);
    const a1 = corner(a, su1, sv1);
    const b0 = corner(b, su0, sv0);
    const b1 = corner(b, su1, sv1);
    tri(s, a0, a1, b1);
    tri(s, a0, b1, b0);
  }
}

/** A hunter of body plan `plan`, in spans. */
export function hunterSoup(plan: BodyPlan): Soup {
  const s: Soup = { p: [], n: [], c: [] };
  for (const [cx, rx, ry] of plan.blobs)
    blob(s, (cx - 32) * U, BODY_Z + ry * U * 0.45, rx * U, ry * U, ry * U * 0.85);
  const r = Math.max(plan.legWidth * U * LEG_RADIUS_K, 0.022);
  const hipZ = BODY_Z + 0.02;
  for (const [x0, kx, ky, fx, fy] of plan.legs)
    for (const sgn of [-1, 1]) {
      const hip: V3 = [(x0 - 32) * U, sgn * 0.03, hipZ];
      const knee: V3 = [(kx - 32) * U, sgn * ky * U, hipZ + KNEE_RISE];
      const foot: V3 = [(fx - 32) * U, sgn * fy * U, r]; // the tube's corners just touch z = 0
      prism(s, hip, knee, r);
      prism(s, knee, foot, r);
    }
  for (const [x0, y0, x1, y1] of plan.feelers)
    for (const sgn of [-1, 1])
      prism(
        s,
        [(x0 - 32) * U, sgn * y0 * U, BODY_Z + 0.03],
        [(x1 - 32) * U, sgn * y1 * U, BODY_Z + 0.02],
        r * 0.7,
      );
  return s;
}

/** The three hunters by `AnimalKind` - 1. */
export function hunterSoups(): Soup[] {
  return BODY_PLANS.map(hunterSoup);
}

// ---------------------------------------------------------------------- flat shapes

/** Flat triangles facing +z: positions only (a basic material needs nothing else). */
export interface Flat {
  p: number[];
}

function quad(
  f: Flat,
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  d: readonly [number, number],
): void {
  f.p.push(
    a[0],
    a[1],
    0,
    b[0],
    b[1],
    0,
    c[0],
    c[1],
    0,
    a[0],
    a[1],
    0,
    c[0],
    c[1],
    0,
    d[0],
    d[1],
    0,
  );
}

/** An annular arc between radii r0 and r1 from angle a0 to a1. */
function arc(f: Flat, r0: number, r1: number, a0: number, a1: number, steps: number): void {
  for (let i = 0; i < steps; i++) {
    const s = a0 + ((a1 - a0) * i) / steps;
    const e = a0 + ((a1 - a0) * (i + 1)) / steps;
    quad(
      f,
      [Math.cos(s) * r0, Math.sin(s) * r0],
      [Math.cos(s) * r1, Math.sin(s) * r1],
      [Math.cos(e) * r1, Math.sin(e) * r1],
      [Math.cos(e) * r0, Math.sin(e) * r0],
    );
  }
}

/** Cue canvas radius in spans (the 2D cue canvas is 1.7 spans wide). */
const CUE_R = 0.85;

/** STALK: six dashes round the hunter. */
export function stalkCueFlat(): Flat {
  const f: Flat = { p: [] };
  const seg = (Math.PI * 2) / 12;
  for (let k = 0; k < 12; k += 2) arc(f, CUE_R * 0.9, CUE_R * 0.98, k * seg, (k + 1) * seg, 3);
  return f;
}

/** STRIKE: an eight-point burst. */
export function strikeCueFlat(): Flat {
  const f: Flat = { p: [] };
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const w = Math.PI / 9;
    const tip: [number, number] = [Math.cos(a) * CUE_R, Math.sin(a) * CUE_R];
    const l: [number, number] = [Math.cos(a - w) * CUE_R * 0.58, Math.sin(a - w) * CUE_R * 0.58];
    const r: [number, number] = [Math.cos(a + w) * CUE_R * 0.58, Math.sin(a + w) * CUE_R * 0.58];
    f.p.push(0, 0, 0, l[0], l[1], 0, tip[0], tip[1], 0, 0, 0, 0, tip[0], tip[1], 0, r[0], r[1], 0);
  }
  return f;
}

/** HANDLE: a ring and the prey as a dot ahead of the head. */
export function handleCueFlat(): Flat {
  const f: Flat = { p: [] };
  arc(f, CUE_R * 0.58, CUE_R * 0.66, 0, Math.PI * 2, 24);
  const cx = CUE_R * 0.55;
  const r = 0.06;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const b = ((i + 1) * Math.PI) / 4;
    f.p.push(
      cx,
      0,
      0,
      cx + Math.cos(a) * r,
      Math.sin(a) * r,
      0,
      cx + Math.cos(b) * r,
      Math.sin(b) * r,
      0,
    );
  }
  return f;
}

/** The kill-site cross, half-edge 0.5, arm half-width 0.1. */
export function crossFlat(): Flat {
  const f: Flat = { p: [] };
  const h = 0.5;
  const w = 0.1;
  quad(f, [-h, -w], [h, -w], [h, w], [-h, w]);
  quad(f, [-w, -h], [w, -h], [w, h], [-w, h]);
  return f;
}

/** A bird seen from above, +x its head, wing span 1 (the 2D polygon, fan-filled around the body). */
export function wingFlat(): Flat {
  const poly: [number, number][] = [
    [60, 32],
    [40, 28],
    [30, 4],
    [18, 2],
    [24, 26],
    [8, 30],
    [4, 32],
    [8, 34],
    [24, 38],
    [18, 62],
    [30, 60],
    [40, 36],
  ];
  const f: Flat = { p: [] };
  const pt = (i: number): [number, number] => {
    const q = poly[i] as [number, number];
    return [(q[0] - 32) * U, (q[1] - 32) * U];
  };
  // the polygon is star-shaped around (0.1, 0): a fan from there
  const o: [number, number] = [-0.1, 0];
  for (let i = 0; i < poly.length; i++) {
    const a = pt(i);
    const b = pt((i + 1) % poly.length);
    f.p.push(o[0], o[1], 0, a[0], a[1], 0, b[0], b[1], 0);
  }
  return f;
}

// ---------------------------------------------------------------------- the bird's shadow grid

/** Rows of the area shadow, by share of the radius: how dark and whether ink or rim colour. */
export const SHADOW_ROWS: readonly (readonly [share: number, rim: 0 | 1, alpha: number])[] = [
  [0, 0, 0.55],
  [0.45, 0, 0.6],
  [0.8, 0, 0.6],
  [0.92, 0, 0.55],
  [0.95, 1, 0.9],
  [0.98, 1, 0.9],
  [1, 1, 0],
];
export const SHADOW_SEGS = 24;
export const SHADOW_VERTS = 1 + (SHADOW_ROWS.length - 1) * SHADOW_SEGS;

/** Triangle indices of the shadow grid: a fan at the centre, then quads between rows. */
export function shadowIndex(): number[] {
  const idx: number[] = [];
  const rowStart = (r: number): number => 1 + (r - 1) * SHADOW_SEGS;
  for (let i = 0; i < SHADOW_SEGS; i++)
    idx.push(0, rowStart(1) + i, rowStart(1) + ((i + 1) % SHADOW_SEGS));
  for (let r = 1; r < SHADOW_ROWS.length - 1; r++)
    for (let i = 0; i < SHADOW_SEGS; i++) {
      const a = rowStart(r) + i;
      const b = rowStart(r) + ((i + 1) % SHADOW_SEGS);
      const c = rowStart(r + 1) + i;
      const d = rowStart(r + 1) + ((i + 1) % SHADOW_SEGS);
      idx.push(a, c, d, a, d, b);
    }
  return idx;
}

/** Offset of vertex `v` from the shadow's centre in units of the radius (x, y). */
export function shadowOffset(v: number, out: { x: number; y: number }): void {
  if (v === 0) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const r = 1 + Math.floor((v - 1) / SHADOW_SEGS);
  const i = (v - 1) % SHADOW_SEGS;
  const a = (i * Math.PI * 2) / SHADOW_SEGS;
  const share = (SHADOW_ROWS[r] as readonly [number, number, number])[0];
  out.x = Math.cos(a) * share;
  out.y = Math.sin(a) * share;
}

/** Row of vertex `v`. */
export function shadowRowOf(v: number): number {
  return v === 0 ? 0 : 1 + Math.floor((v - 1) / SHADOW_SEGS);
}

export const srgbToLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
