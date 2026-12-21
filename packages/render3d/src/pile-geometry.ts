/**
 * Food pile shapes of the 3D view (palette P2): sugar is a low dome, prey a low four-sided
 * pyramid whose footprint is a diamond (the 2D marker's rotated square). Both are unit shapes (the
 * instance matrix scales them by the pile's radius in cm), with the P2 rim baked in as vertex
 * colours: a band round the base in the rim colour, then the fill colour with a baked light from
 * the upper left. The dome reads as a drop of syrup (smooth, one glint), the pyramid as a banded
 * shell with six legs, a dead beetle (environments-art.md section 3a). One geometry per kind makes
 * one draw call per kind; the colours are rewritten on a theme change.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three';

/** The diamond reaches this far along each axis (the 2D marker's `r * 1.15`). */
export const PYRAMID_REACH = 1.15;
/** Dome and pyramid heights as a share of the footprint radius: both are low. */
export const DOME_HEIGHT = 0.5;
export const PYRAMID_HEIGHT = 0.5;
/** The skirt hangs below the base so a pile on a slope does not float. */
const SKIRT = 0.3;
const DOME_SEGMENTS = 24;
const RIM = 0.14;

const tmp = new Color();

type Rgb = readonly [number, number, number];

/** One ring of the profile: its scale, height and the colour of the strip up to the next ring. */
interface Ring {
  s: number;
  z: number;
  /** Colour of the strip from this ring to the next, per face index. */
  c: (face: number) => Rgb;
}

const linear = (hex: number, shade = 1): Rgb => {
  tmp.setHex(hex);
  return [Math.min(1, tmp.r * shade), Math.min(1, tmp.g * shade), Math.min(1, tmp.b * shade)];
};

/** Non-indexed triangles of the strips between consecutive rings of an `n`-corner footprint. */
function sweep(n: number, corner: (j: number, s: number) => [number, number], rings: Ring[]) {
  const quads = (rings.length - 1) * n;
  const pos = new Float32Array(quads * 6 * 3);
  const col = new Float32Array(quads * 6 * 3);
  let p = 0;
  const put = (x: number, y: number, z: number, c: Rgb): void => {
    pos[p] = x;
    pos[p + 1] = y;
    pos[p + 2] = z;
    col[p] = c[0];
    col[p + 1] = c[1];
    col[p + 2] = c[2];
    p += 3;
  };
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k] as Ring;
    const b = rings[k + 1] as Ring;
    for (let j = 0; j < n; j++) {
      const c = a.c(j);
      const [ax0, ay0] = corner(j, a.s);
      const [ax1, ay1] = corner(j + 1, a.s);
      const [bx0, by0] = corner(j, b.s);
      const [bx1, by1] = corner(j + 1, b.s);
      put(ax0, ay0, a.z, c);
      put(ax1, ay1, a.z, c);
      put(bx1, by1, b.z, c);
      put(ax0, ay0, a.z, c);
      put(bx1, by1, b.z, c);
      put(bx0, by0, b.z, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Colour attribute of a dome or pyramid (kept in step with the palette by `paintPileGeometry`). */
export type PileKind = 'dome' | 'pyramid';

/** Baked light of the pile shapes: from the upper left of the map, as the terrain's sun. */
const LIGHT: readonly [number, number, number] = [-0.42, 0.42, 0.8];
/** The glint on the sugar drop sits where the surface faces half-way between light and eye. */
const GLINT: readonly [number, number, number] = [-0.3, 0.3, 0.9];
const DOME_STEPS = [28, 44, 58, 70, 80];

const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const WHITE: Rgb = [1, 1, 1];

function rings(kind: PileKind, rim: number, fill: number): Ring[] {
  const rimC = linear(rim);
  const skirt = linear(fill, 0.45);
  if (kind === 'dome') {
    // a drop of syrup: profile r = cos a, z = H sin a; the rim covers the lowest band, the body is
    // lit from the upper left and carries one glint
    const at = (deg: number): Pick<Ring, 's' | 'z'> => {
      const a = (deg * Math.PI) / 180;
      return { s: Math.cos(a), z: DOME_HEIGHT * Math.sin(a) };
    };
    const body =
      (deg: number) =>
      (j: number): Rgb => {
        const a = (deg * Math.PI) / 180;
        const az = ((j + 0.5) / DOME_SEGMENTS) * Math.PI * 2;
        // normal of the squashed sphere at this facet
        let nx = Math.cos(a) * Math.cos(az) * DOME_HEIGHT;
        let ny = Math.cos(a) * Math.sin(az) * DOME_HEIGHT;
        let nz = Math.sin(a);
        const l = Math.hypot(nx, ny, nz);
        nx /= l;
        ny /= l;
        nz /= l;
        const lit = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
        const g = Math.max(0, nx * GLINT[0] + ny * GLINT[1] + nz * GLINT[2]);
        // a drop is translucent: darkest just under the glint, glowing on the side away from the
        // light where it gathers it (the caustic), strongest low on the drop
        const away = Math.max(0, -(nx * LIGHT[0] + ny * LIGHT[1])) * Math.cos(a);
        const base = mixRgb(linear(fill, 0.62 + 0.36 * lit), WHITE, 0.42 * away);
        return mixRgb(base, WHITE, g > 0.99 ? 0.85 : g > 0.972 ? 0.3 : 0);
      };
    const rimEnd = 1 - RIM;
    const a0 = (Math.acos(rimEnd) * 180) / Math.PI;
    const steps = [a0, ...DOME_STEPS];
    const out: Ring[] = [
      { s: 1, z: -SKIRT, c: () => skirt },
      { ...at(0), c: () => rimC },
    ];
    steps.forEach((deg, i) => {
      const next = steps[i + 1] ?? 90;
      out.push({ ...at(deg), c: body((deg + next) / 2) });
    });
    out.push({ ...at(90), c: body(90) });
    return out;
  }
  // prey: a diamond shell in bands, like the plates of a dead beetle or woodlouse; four faces
  // shaded by direction (the same light), alternate bands a little darker
  const face = [0.74, 1.0, 0.9, 0.62];
  const inner = 1 - RIM;
  const band =
    (k: number) =>
    (j: number): Rgb =>
      linear(fill, (face[j % 4] as number) * (k % 2 === 0 ? 1 : 0.8));
  // the shell bulges: scale s and height z of each ring
  const shell: readonly (readonly [number, number])[] = [
    [inner, PYRAMID_HEIGHT * 0.2],
    [0.66, PYRAMID_HEIGHT * 0.56],
    [0.44, PYRAMID_HEIGHT * 0.8],
    [0.22, PYRAMID_HEIGHT * 0.94],
  ];
  return [
    { s: 1, z: -SKIRT, c: () => skirt },
    { s: 1, z: 0, c: () => rimC },
    ...shell.map(([sc, z], k) => ({ s: sc, z, c: band(k) })),
    { s: 0, z: PYRAMID_HEIGHT, c: () => rimC },
  ];
}

const domeCorner = (j: number, s: number): [number, number] => {
  const a = (j / DOME_SEGMENTS) * Math.PI * 2;
  return [Math.cos(a) * s, Math.sin(a) * s];
};
/** Diamond corners: east, north, west, south, each `PYRAMID_REACH` from the centre at scale 1. */
const pyramidCorner = (j: number, s: number): [number, number] => {
  const m = j & 3;
  const d = PYRAMID_REACH * s;
  return [m === 0 ? d : m === 2 ? -d : 0, m === 1 ? d : m === 3 ? -d : 0];
};

/** A unit dome: footprint radius 1, height `DOME_HEIGHT`, rim in `rim`, body in `fill` (hex). */
export function buildDome(rim: number, fill: number): BufferGeometry {
  return sweep(DOME_SEGMENTS, domeCorner, rings('dome', rim, fill));
}

/**
 * Legs of the prey shape, lying just above the ground (z `LEG_Z`): three jointed legs from each
 * side of the diamond (two thin triangles each), a small head past the east corner and two feelers.
 * Each entry is a triangle: root a, root b and the tip, as x, y.
 */
export const LEG_Z = 0.03;
/** Legs and head are the fill colour this much darker: burnt brown on paper and on night soil. */
export const LEG_SHADE = 0.5;
type Tri = readonly [number, number, number, number, number, number];
const LEGS: readonly Tri[] = (() => {
  const out: Tri[] = [];
  const edgeY = (x: number): number => PYRAMID_REACH - Math.abs(x);
  // a leg is two thin triangles: from the shell out to the knee, then back and out to the foot
  for (const side of [1, -1])
    for (const [x, kneeX, footX] of [
      [0.74, 0.98, 1.22],
      [0.3, 0.32, 0.22],
      [-0.34, -0.5, -0.86],
    ] as const) {
      const w = 0.06;
      const y0 = edgeY(x) * 0.94;
      // the front legs reach forwards, well clear of the diagonals (the diamond's sides stay bare there)
      const kneeY = edgeY(x) + (x > 0.5 ? 0.2 : 0.24);
      const footY = edgeY(x) + (x > 0.5 ? 0.3 : 0.44);
      out.push([x - w, side * y0, x + w, side * y0, kneeX, side * kneeY]);
      out.push([kneeX - w, side * kneeY, kneeX + w, side * kneeY, footX, side * footY]);
    }
  // the head: a small flat kite past the east corner, and two feelers
  const hx = PYRAMID_REACH;
  out.push([hx - 0.16, 0.2, hx - 0.16, -0.2, hx + 0.26, 0]);
  for (const side of [1, -1])
    out.push([hx + 0.12, side * 0.1, hx + 0.2, side * 0.03, hx + 0.52, side * 0.3]);
  return out;
})();

/**
 * A unit pyramid: diamond footprint reaching `PYRAMID_REACH`, height `PYRAMID_HEIGHT`, plus the
 * legs and head (the fill colour darkened: the pale rim of the dark theme made them look like sparks).
 */
export function buildPyramid(rim: number, fill: number): BufferGeometry {
  const body = sweep(4, pyramidCorner, rings('pyramid', rim, fill));
  const bp = body.getAttribute('position').array as Float32Array;
  const bc = body.getAttribute('color').array as Float32Array;
  const pos = new Float32Array(bp.length + LEGS.length * 9);
  const col = new Float32Array(pos.length);
  pos.set(bp);
  col.set(bc);
  const c = linear(fill, LEG_SHADE);
  let o = bp.length;
  for (const l of LEGS)
    for (let v = 0; v < 3; v++) {
      pos[o] = l[v * 2] as number;
      pos[o + 1] = l[v * 2 + 1] as number;
      pos[o + 2] = LEG_Z;
      col[o] = c[0];
      col[o + 1] = c[1];
      col[o + 2] = c[2];
      o += 3;
    }
  body.dispose();
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('color', new BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** Rewrite the colours of `geo` in place for a new palette (no new buffers). */
export function paintPileGeometry(
  geo: BufferGeometry,
  kind: PileKind,
  rim: number,
  fill: number,
): void {
  const fresh = kind === 'dome' ? buildDome(rim, fill) : buildPyramid(rim, fill);
  const dst = geo.getAttribute('color') as BufferAttribute;
  dst.array.set(fresh.getAttribute('color').array);
  dst.needsUpdate = true;
  fresh.dispose();
}

/**
 * Radius in cm of a pile's marker: the pile's real footprint scaled by the square root of its
 * share of capacity (as the 2D marker), never under `minCm` (about 3 px).
 */
export function pileMarkerRadius(
  radiusPu: number,
  puPerCm: number,
  share: number,
  minCm: number,
): number {
  const s = Math.min(1, Math.max(0, share));
  return Math.max((radiusPu / puPerCm) * Math.sqrt(s), minCm);
}
