/**
 * Prop geometry of the 3D view (ADR-012 section 4.4; style guide `environments-art.md` section
 * 3): low-poly procedural shapes, unit-sized so the instance matrices of `props.ts` scale them
 * (see `writePropMatrix` for the conventions). Each mesh carries a `color` attribute of shade
 * factors (bark grooves, pale cut ends, a lighter sunlit stone top, darker grass bases) that
 * multiply the per-instance albedo from `PROP_COLORS`; the colours themselves stay in
 * `terrain-colors.ts`. Built once per world, never per frame.
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  IcosahedronGeometry,
  MeshLambertMaterial,
} from 'three';
import type { PropMesh } from '../props.ts';

/** Triangle soup: positions, normals and shade colours, three floats per vertex each. */
export interface PropSoup {
  p: number[];
  n: number[];
  c: number[];
}

const soup = (): PropSoup => ({ p: [], n: [], c: [] });

/** Stable pseudo-random in [0, 1) from an integer. */
function rnd(i: number): number {
  let h = Math.imul(i ^ 0x5bd1e995, 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

type V3 = readonly [number, number, number];

function vert(s: PropSoup, v: V3, n: V3, shade: number | V3): void {
  s.p.push(v[0], v[1], v[2]);
  s.n.push(n[0], n[1], n[2]);
  if (typeof shade === 'number') s.c.push(shade, shade, shade);
  else s.c.push(shade[0], shade[1], shade[2]);
}

function faceNormal(a: V3, b: V3, c: V3): V3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** A flat-shaded triangle. */
function flatTri(s: PropSoup, a: V3, b: V3, c: V3, sa: number | V3, sb = sa, sc = sa): void {
  const n = faceNormal(a, b, c);
  vert(s, a, n, sa);
  vert(s, b, n, sb);
  vert(s, c, n, sc);
}

/**
 * Stone: an icosphere (80 faces) with each vertex pushed in or out by up to 14 % (shared vertices
 * move together, so no cracks), the bottom flattened, flat-shaded facets, darker underneath and a
 * warm light top.
 */
export function stoneSoup(): PropSoup {
  const ico = new IcosahedronGeometry(1, 1);
  const pos = ico.getAttribute('position');
  const s = soup();
  const keyed = (i: number): V3 => {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = Math.round(x * 97) * 7919 + Math.round(y * 97) * 131 + Math.round(z * 97);
    const k = 0.86 + 0.28 * rnd(key);
    return [x * k, y * k, Math.max(z * k, -0.55)];
  };
  const shade = (v: V3): V3 => {
    const t = (v[2] + 0.55) / 1.7;
    const g = 0.62 + 0.45 * t;
    return [g * (1 + 0.04 * t), g, g * (1 - 0.05 * t)];
  };
  for (let i = 0; i < pos.count; i += 3) {
    const a = keyed(i);
    const b = keyed(i + 1);
    const c = keyed(i + 2);
    flatTri(s, a, b, c, shade(a), shade(b), shade(c));
  }
  ico.dispose();
  return s;
}

/**
 * Ring-to-ring tube along an axis. `rings` gives per ring the axial position and radius;
 * `sides` around; `groove` darkens alternate sides; smooth radial normals.
 */
function tube(
  s: PropSoup,
  axis: 'x' | 'z',
  rings: readonly (readonly [number, number, number])[],
  sides: number,
  shadeOf: (side: number, ring: number) => number,
  arch = 0,
): void {
  const at = (ring: number, side: number): { v: V3; n: V3 } => {
    const [t, r, bump] = rings[ring] as readonly [number, number, number];
    const a = (side / sides) * Math.PI * 2;
    const jag = 1 + 0.06 * (rnd(side * 17 + 3) - 0.5) + bump;
    const ca = Math.cos(a) * r * jag;
    const sa = Math.sin(a) * r * jag;
    if (axis === 'x') {
      const lift = arch * (1 - 4 * t * t);
      return { v: [t, ca, sa + lift], n: [0, Math.cos(a), Math.sin(a)] };
    }
    return { v: [ca, sa, t], n: [Math.cos(a), Math.sin(a), 0] };
  };
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      const a = at(r, i);
      const b = at(r, j);
      const c = at(r + 1, j);
      const d = at(r + 1, i);
      const sa = shadeOf(i, r);
      const sb = shadeOf(j, r);
      const sc = shadeOf(j, r + 1);
      const sd = shadeOf(i, r + 1);
      vert(s, a.v, a.n, sa);
      vert(s, b.v, b.n, sb);
      vert(s, c.v, c.n, sc);
      vert(s, a.v, a.n, sa);
      vert(s, c.v, c.n, sc);
      vert(s, d.v, d.n, sd);
    }
}

/** A flat cap (fan) closing a ring, pale in the middle like a cut end with rings. */
function cap(
  s: PropSoup,
  axis: 'x' | 'z',
  t: number,
  r: number,
  sides: number,
  facing: 1 | -1,
  mid: number,
  rim: number,
): void {
  const n: V3 = axis === 'x' ? [facing, 0, 0] : [0, 0, facing];
  const c: V3 = axis === 'x' ? [t, 0, 0] : [0, 0, t];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const p0: V3 =
      axis === 'x'
        ? [t, Math.cos(a0) * r, Math.sin(a0) * r]
        : [Math.cos(a0) * r, Math.sin(a0) * r, t];
    const p1: V3 =
      axis === 'x'
        ? [t, Math.cos(a1) * r, Math.sin(a1) * r]
        : [Math.cos(a1) * r, Math.sin(a1) * r, t];
    vert(s, c, n, mid);
    if (facing > 0) {
      vert(s, p0, n, rim);
      vert(s, p1, n, rim);
    } else {
      vert(s, p1, n, rim);
      vert(s, p0, n, rim);
    }
  }
}

/** Log: a 7-sided barked prism along +x (unit length, unit radius), slightly bulged, pale cut ends. */
export function logSoup(): PropSoup {
  const s = soup();
  const sides = 7;
  tube(
    s,
    'x',
    [
      [-0.5, 1, 0],
      [0, 1, 0.04],
      [0.5, 1, 0],
    ],
    sides,
    (i) => (i % 2 === 0 ? 1 : 0.74),
  );
  cap(s, 'x', -0.5, 1, sides, -1, 1.55, 1.15);
  cap(s, 'x', 0.5, 1, sides, 1, 1.55, 1.15);
  return s;
}

/** Root: a 5-sided tube along +x that tapers and arches up out of the soil. */
export function rootSoup(): PropSoup {
  const s = soup();
  tube(
    s,
    'x',
    [
      [-0.5, 1, 0],
      [-0.15, 0.85, 0],
      [0.2, 0.7, 0],
      [0.5, 0.5, 0],
    ],
    5,
    (i, r) => (i % 2 === 0 ? 1 : 0.82) * (0.8 + 0.07 * r),
    0.35,
  );
  return s;
}

/** Trunk: a 10-sided grooved column on +z (0..1) with a root flare at the foot and a lid. */
export function trunkSoup(): PropSoup {
  const s = soup();
  const sides = 10;
  tube(
    s,
    'z',
    [
      [0, 1.38, 0],
      [0.035, 1.1, 0],
      [0.12, 1, 0],
      [1, 0.8, 0],
    ],
    sides,
    (i, r) => (i % 2 === 0 ? 1 : 0.7) * (r === 0 ? 0.7 : 1),
  );
  // the sawn top (the trunk is drawn cut, props.ts TRUNK_CUT_CM): pale wood like a log's end
  cap(s, 'z', 1, 0.8, sides, 1, 1.58, 1.2);
  return s;
}

/**
 * Grass tuft or plant clump: seven blades fanned out and leaning outwards, each one tapered
 * triangle, dark at the base and light at the tip. Normals lean up so a tuft lights like a
 * canopy, not like seven mirrors.
 */
export function tuftSoup(): PropSoup {
  const s = soup();
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd(i + 11) * 0.6;
    const lean = 0.35 + 0.35 * rnd(i + 29);
    const h = 0.65 + 0.35 * rnd(i + 47);
    const w = 0.09;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const base0: V3 = [ca * 0.1 - sa * w, sa * 0.1 + ca * w, 0];
    const base1: V3 = [ca * 0.1 + sa * w, sa * 0.1 - ca * w, 0];
    const tip: V3 = [ca * (0.1 + lean), sa * (0.1 + lean), h];
    const fn = faceNormal(base0, base1, tip);
    const up: V3 = [fn[0] * 0.4, fn[1] * 0.4, Math.abs(fn[2]) * 0.4 + 0.92];
    const l = Math.hypot(up[0], up[1], up[2]);
    const nn: V3 = [up[0] / l, up[1] / l, up[2] / l];
    vert(s, base0, nn, 0.55);
    vert(s, base1, nn, 0.55);
    vert(s, tip, nn, 1.25);
  }
  return s;
}

/** Wall: a box along +x (unit length, half-thickness 1, height 1 centred), damp foot, light coping. */
export function wallSoup(): PropSoup {
  const s = soup();
  const x0 = -0.5;
  const x1 = 0.5;
  const y0 = -1;
  const y1 = 1;
  const z0 = -0.5;
  const z1 = 0.5;
  const sh = (z: number): number => (z < 0 ? 0.72 : 1.06);
  const quad = (a: V3, b: V3, c: V3, d: V3): void => {
    flatTri(s, a, b, c, sh(a[2]), sh(b[2]), sh(c[2]));
    flatTri(s, a, c, d, sh(a[2]), sh(c[2]), sh(d[2]));
  };
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]); // -y face
  quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]); // +y face
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]); // +x end
  quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]); // -x end
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); // top
  return s;
}

/**
 * Plant clump: nine broad leaves arching outwards and five shorter ones standing in the middle,
 * each a kite of two triangles, dark at the base and light at the tip (a fern or a rosette).
 */
export function frondSoup(): PropSoup {
  const s = soup();
  const leaf = (a: number, reach: number, top: number, w: number, tone: number): void => {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const at = (r: number, side: number, z: number): V3 => [
      ca * r - sa * side,
      sa * r + ca * side,
      z,
    ];
    const base = at(0.06, 0, 0.02);
    const l = at(reach * 0.55, w, top);
    const r = at(reach * 0.55, -w, top);
    const tip = at(reach, 0, top * 0.62);
    const up = (v: V3): V3 => {
      const x = ca * 0.45 + v[0] * 0.1;
      const y = sa * 0.45 + v[1] * 0.1;
      const k = Math.hypot(x, y, 0.88);
      return [x / k, y / k, 0.88 / k];
    };
    vert(s, base, up(base), 0.55 * tone);
    vert(s, r, up(r), 0.95 * tone);
    vert(s, l, up(l), 1.02 * tone);
    vert(s, l, up(l), 1.02 * tone);
    vert(s, r, up(r), 0.95 * tone);
    vert(s, tip, up(tip), 1.22 * tone);
  };
  for (let i = 0; i < 9; i++)
    leaf(
      (i / 9) * Math.PI * 2 + rnd(i + 5) * 0.4,
      0.78 + 0.22 * rnd(i + 61),
      0.55 + 0.25 * rnd(i + 83),
      0.2,
      i % 2 === 0 ? 1 : 0.86,
    );
  for (let i = 0; i < 5; i++)
    leaf((i / 5) * Math.PI * 2 + 0.3, 0.42, 0.85 + 0.15 * rnd(i + 7), 0.13, 1.08);
  return s;
}

/** Shade factors that turn the planter's terracotta instance colour into olive leaves. */
const LEAF_ON_POT: V3 = [0.5, 1.22, 0.7];

/**
 * Planter: a terracotta pot (tapered, with a thick rim and dark soil) holding a rounded bush. One
 * mesh, one instance colour (the pot's); the bush carries the factors that make it olive.
 */
export function planterSoup(): PropSoup {
  const s = soup();
  const sides = 10;
  const potTop = 0.42;
  tube(
    s,
    'z',
    [
      [0, 0.64, 0],
      [potTop - 0.07, 0.8, 0],
      [potTop - 0.07, 0.88, 0],
      [potTop, 0.88, 0],
    ],
    sides,
    (_i, r) => (r >= 1 ? 1.12 : 0.82 + 0.16 * r),
  );
  cap(s, 'z', potTop - 0.02, 0.84, sides, 1, 0.5, 0.56);
  const ico = new IcosahedronGeometry(1, 1);
  const pos = ico.getAttribute('position');
  const keyed = (i: number): V3 => {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = Math.round(x * 89) * 6151 + Math.round(y * 89) * 193 + Math.round(z * 89);
    const k = 0.8 + 0.3 * rnd(key);
    return [x * k * 0.92, y * k * 0.92, 0.7 + z * k * 0.3];
  };
  const tone = (v: V3): V3 => {
    const g = 0.84 + 0.5 * (v[2] - 0.4);
    return [LEAF_ON_POT[0] * g, LEAF_ON_POT[1] * g, LEAF_ON_POT[2] * g];
  };
  for (let i = 0; i < pos.count; i += 3) {
    const a = keyed(i);
    const b = keyed(i + 1);
    const c = keyed(i + 2);
    flatTri(s, a, b, c, tone(a), tone(b), tone(c));
  }
  ico.dispose();
  return s;
}

/** Drum: a round blocker (the courtyard's bin or bench): a 12-sided cylinder, lighter band, inset lid. */
export function drumSoup(): PropSoup {
  const s = soup();
  const sides = 12;
  tube(
    s,
    'z',
    [
      [0, 1, 0],
      [0.06, 0.96, 0],
      [0.86, 0.96, 0],
      [0.9, 1.03, 0],
      [1, 1.03, 0],
    ],
    sides,
    (_i, r) => (r === 0 ? 0.7 : r >= 3 ? 1.15 : 0.84 + 0.1 * r),
  );
  cap(s, 'z', 0.97, 1, sides, 1, 0.74, 0.9);
  return s;
}

export function propSoup(mesh: PropMesh): PropSoup {
  switch (mesh) {
    case 'stone':
      return stoneSoup();
    case 'log':
      return logSoup();
    case 'root':
      return rootSoup();
    case 'trunk':
      return trunkSoup();
    case 'cards':
      return tuftSoup();
    case 'wall':
      return wallSoup();
    case 'frond':
      return frondSoup();
    case 'planter':
      return planterSoup();
    case 'drum':
      return drumSoup();
  }
}

export function buildPropGeometry(mesh: PropMesh): BufferGeometry {
  const s = propSoup(mesh);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(s.p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(s.n, 3));
  g.setAttribute('color', new Float32BufferAttribute(s.c, 3));
  return g;
}

/** Material of a prop mesh: Lambert, white (the instance colour is the albedo), shade colours on. */
export function createPropMaterial(mesh: PropMesh): MeshLambertMaterial {
  return new MeshLambertMaterial({
    side: DoubleSide,
    vertexColors: true,
    flatShading: mesh === 'stone' || mesh === 'wall' || mesh === 'planter',
  });
}
