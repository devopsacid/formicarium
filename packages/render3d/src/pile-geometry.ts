/**
 * Food pile shapes of the 3D view (palette P2): sugar is a low dome, prey a dead caterpillar on
 * a flat diamond (the 2D marker's rotated square). Both are unit shapes (the instance matrix scales
 * them by the pile's radius in cm, so a pile shrinks as it is eaten), with the P2 rim baked in as
 * vertex colours: a band round the base in the rim colour, then the fill colour with a baked light
 * from the upper left. The dome reads as a drop of syrup (smooth, one glint); the prey as a
 * segmented body with a head and short legs (environments-art.md section 3a; until 2026-12-21 it
 * was a banded pyramid with long legs, which read as an orange tent with spikes). One geometry per
 * kind makes one draw call per kind; the colours are rewritten on a theme change.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three';

/** The diamond reaches this far along each axis (the 2D marker's `r * 1.15`). */
export const PREY_REACH = 1.15;
/** Height of the dome and of the prey's body as a share of the footprint radius: both are low. */
export const DOME_HEIGHT = 0.5;
export const PREY_HEIGHT = 0.42;
/** Width of the diamond's rim band (share of the reach) and the shade of the mat inside it. */
export const PREY_RIM = 0.16;
export const PREY_FLOOR_SHADE = 0.48;
/** The mat rises this much to its middle, so uneven ground does not cut into it. */
export const PREY_FLOOR_Z = 0.12;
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

/** Colour attribute of a dome or prey shape (kept in step with the palette by `paintPileGeometry`). */
export type PileKind = 'dome' | 'prey';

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
  // prey: the P2 marker lies flat on the ground (a diamond with the rim colour as its band, the
  // fill colour darkened as a mat under the insect); the insect itself is built by `buildPrey`
  const floor = linear(fill, PREY_FLOOR_SHADE);
  return [
    { s: 1, z: -SKIRT, c: () => skirt },
    { s: 1, z: 0, c: () => rimC },
    { s: 1 - PREY_RIM, z: PREY_FLOOR_Z * 0.8, c: () => floor },
    { s: 0, z: PREY_FLOOR_Z, c: () => floor },
  ];
}

const domeCorner = (j: number, s: number): [number, number] => {
  const a = (j / DOME_SEGMENTS) * Math.PI * 2;
  return [Math.cos(a) * s, Math.sin(a) * s];
};
/** Diamond corners: east, north, west, south, each `PREY_REACH` from the centre at scale 1. */
const preyCorner = (j: number, s: number): [number, number] => {
  const m = j & 3;
  const d = PREY_REACH * s;
  return [m === 0 ? d : m === 2 ? -d : 0, m === 1 ? d : m === 3 ? -d : 0];
};

/** A unit dome: footprint radius 1, height `DOME_HEIGHT`, rim in `rim`, body in `fill` (hex). */
export function buildDome(rim: number, fill: number): BufferGeometry {
  return sweep(DOME_SEGMENTS, domeCorner, rings('dome', rim, fill));
}

/**
 * The dead insect on the prey marker: a caterpillar lying on its side of the diamond's long axis,
 * head to the east. `PREY_SEGMENTS` body segments (a swept arch that swells at each segment and
 * pinches at each joint, alternate segments a little darker), a small dark head, and a pair of
 * short dark legs under every segment. All of it in the prey fill colour, lit from the upper left.
 */
export const PREY_SEGMENTS = 6;
/** Body centreline: from the tail to the neck along x, bowed a little (a dead grub curls). */
export const PREY_BODY: readonly [number, number] = [-0.84, 0.44];
const BODY_HALF_WIDTH = 0.33;
const BODY_BOW = 0.1;
/** Points of the body's cross-section arch (from one side over the back to the other). */
const ARCH = 5;
/** The legs lie just above the mat. */
export const LEG_Z = PREY_FLOOR_Z + 0.02;
/** Legs and head are the fill colour this much darker: burnt brown on paper and on night soil. */
export const LEG_SHADE = 0.2;
const LEG_REACH = 0.12;
/** The joints between segments are this much darker than the segments' middles. */
export const JOINT_SHADE = 0.45;
const HEAD_RADIUS = 0.17;

const bodyY = (t: number): number => BODY_BOW * Math.sin(Math.PI * t) - BODY_BOW * 0.5;
const bodyX = (t: number): number => PREY_BODY[0] + (PREY_BODY[1] - PREY_BODY[0]) * t;
/** Half-width of the body at `t` (0 tail .. 1 neck): thin ends, pinched joints. */
function bodyGirth(i: number): number {
  const t = i / (PREY_SEGMENTS * 2);
  const taper = 0.5 + 0.5 * Math.sin(Math.PI * (0.1 + 0.8 * t));
  return BODY_HALF_WIDTH * taper * (i % 2 === 0 ? 0.8 : 1);
}

function preySoup(fill: number): { pos: number[]; col: number[] } {
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (a: Rgb, b: Rgb, c: Rgb, ca: Rgb, cb: Rgb = ca, cc: Rgb = ca): void => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    col.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2]);
  };
  const lit = (nx: number, ny: number, nz: number): number => {
    const l = Math.hypot(nx, ny, nz) || 1;
    return Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / l);
  };
  const hRatio = (PREY_HEIGHT - PREY_FLOOR_Z) / BODY_HALF_WIDTH;
  // ring `i` of the body: the arch at x, from the south side over the back to the north side
  const rings = PREY_SEGMENTS * 2;
  const ring = (i: number): Rgb[] => {
    const t = i / rings;
    const w = bodyGirth(i);
    const out: Rgb[] = [];
    for (let k = 0; k < ARCH; k++) {
      const a = (k / (ARCH - 1)) * Math.PI;
      out.push([
        bodyX(t),
        bodyY(t) - Math.cos(a) * w,
        PREY_FLOOR_Z * 0.9 + Math.sin(a) * w * hRatio,
      ]);
    }
    return out;
  };
  for (let i = 0; i < rings; i++) {
    const a = ring(i);
    const b = ring(i + 1);
    const band = (i >> 1) % 2 === 0 ? 1 : 0.88;
    for (let k = 0; k + 1 < ARCH; k++) {
      const mid = ((k + 0.5) / (ARCH - 1)) * Math.PI;
      const l = lit(0, -Math.cos(mid) * hRatio, Math.sin(mid));
      // the pure fill colour on the lit back, darker down the flanks (no white: the hue is the
      // cue), and a dark groove at every joint so the segments read from far away
      const sh = Math.min(1, band * (0.5 + 0.56 * l));
      const ca = linear(fill, sh * (i % 2 === 0 ? JOINT_SHADE : 1));
      const cb = linear(fill, sh * (i % 2 === 0 ? 1 : JOINT_SHADE));
      tri(a[k] as Rgb, b[k] as Rgb, b[k + 1] as Rgb, ca, cb, cb);
      tri(a[k] as Rgb, b[k + 1] as Rgb, a[k + 1] as Rgb, ca, cb, ca);
    }
  }
  // the tail end: a fan that closes the first ring
  const tail = ring(0);
  const tip: Rgb = [bodyX(0) - 0.05, bodyY(0), PREY_FLOOR_Z];
  for (let k = 0; k + 1 < ARCH; k++)
    tri(tail[k] as Rgb, tail[k + 1] as Rgb, tip, linear(fill, 0.3));
  // the head: a small faceted dome in the dark shade, past the neck
  const hx = PREY_BODY[1] + HEAD_RADIUS * 0.55;
  const hy = bodyY(1);
  const hz = PREY_HEIGHT * 0.62 - PREY_FLOOR_Z;
  const sides = 8;
  // profile of the head: scale and height of each ring, then the crown
  const prof: readonly (readonly [number, number])[] = [
    [1, 0],
    [0.92, 0.45],
    [0.6, 0.85],
    [0, 1],
  ];
  const hp = (j: number, k: number): Rgb => {
    const a = (j / sides) * Math.PI * 2;
    const [sc, z] = prof[k] as readonly [number, number];
    return [
      hx + Math.cos(a) * HEAD_RADIUS * sc,
      hy + Math.sin(a) * HEAD_RADIUS * sc,
      PREY_FLOOR_Z * 0.9 + z * hz,
    ];
  };
  for (let j = 0; j < sides; j++) {
    const am = ((j + 0.5) / sides) * Math.PI * 2;
    for (let k = 0; k + 1 < prof.length; k++) {
      const up = 0.3 + 0.5 * k;
      const c = linear(fill, LEG_SHADE * (0.8 + 0.9 * lit(Math.cos(am), Math.sin(am), up)));
      tri(hp(j, k), hp(j + 1, k), hp(j + 1, k + 1), c);
      if (k + 2 < prof.length) tri(hp(j, k), hp(j + 1, k + 1), hp(j, k + 1), c);
    }
  }
  // a pair of short legs under every segment
  const leg = linear(fill, LEG_SHADE);
  for (let sgm = 0; sgm < PREY_SEGMENTS; sgm++) {
    const i = sgm * 2 + 1;
    const t = i / rings;
    const w = bodyGirth(i);
    for (const side of [1, -1]) {
      const y0 = bodyY(t) + side * w * 0.85;
      tri(
        [bodyX(t) - 0.05, y0, LEG_Z],
        [bodyX(t) + 0.05, y0, LEG_Z],
        [bodyX(t) + 0.03, bodyY(t) + side * (w + LEG_REACH), LEG_Z],
        leg,
      );
    }
  }
  return { pos, col };
}

/**
 * The unit prey shape: the diamond marker flat on the ground (reach `PREY_REACH`, the P2 rim as its
 * band) and the dead caterpillar on it, `PREY_HEIGHT` tall.
 */
export function buildPrey(rim: number, fill: number): BufferGeometry {
  const base = sweep(4, preyCorner, rings('prey', rim, fill));
  const bp = base.getAttribute('position').array as Float32Array;
  const bc = base.getAttribute('color').array as Float32Array;
  const insect = preySoup(fill);
  const pos = new Float32Array(bp.length + insect.pos.length);
  const col = new Float32Array(pos.length);
  pos.set(bp);
  col.set(bc);
  pos.set(insect.pos, bp.length);
  col.set(insect.col, bp.length);
  base.dispose();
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
  const fresh = kind === 'dome' ? buildDome(rim, fill) : buildPrey(rim, fill);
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
