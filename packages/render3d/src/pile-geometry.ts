/**
 * Food pile shapes of the 3D view (palette P2): sugar is a low dome, prey a low four-sided
 * pyramid whose footprint is a diamond (the 2D marker's rotated square). Both are unit shapes (the
 * instance matrix scales them by the pile's radius in cm), with the P2 rim baked in as vertex
 * colours: a light band round the base, then the fill colour shaded by height or by face. One
 * geometry per kind makes one draw call per kind; the colours are rewritten on a theme change.
 */
import { BufferAttribute, BufferGeometry, Color } from 'three';

/** The diamond reaches this far along each axis (the 2D marker's `r * 1.15`). */
export const PYRAMID_REACH = 1.15;
/** Dome and pyramid heights as a share of the footprint radius: both are low. */
export const DOME_HEIGHT = 0.5;
export const PYRAMID_HEIGHT = 0.62;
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

function rings(kind: PileKind, rim: number, fill: number): Ring[] {
  const rimC = linear(rim);
  const skirt = linear(fill, 0.45);
  if (kind === 'dome') {
    // profile r = cos a, z = H sin a; the rim covers the lowest band
    const at = (deg: number): Pick<Ring, 's' | 'z'> => {
      const a = (deg * Math.PI) / 180;
      return { s: Math.cos(a), z: DOME_HEIGHT * Math.sin(a) };
    };
    const body = (deg: number): Rgb => linear(fill, 0.72 + 0.28 * Math.sin((deg * Math.PI) / 180));
    const rimEnd = 1 - RIM;
    const a0 = (Math.acos(rimEnd) * 180) / Math.PI;
    const steps = [a0, 50, 70];
    const out: Ring[] = [
      { s: 1, z: -SKIRT, c: () => skirt },
      { ...at(0), c: () => rimC },
    ];
    steps.forEach((deg, i) => {
      const next = steps[i + 1] ?? 90;
      const shade = body((deg + next) / 2);
      out.push({ ...at(deg), c: () => shade });
    });
    out.push({ ...at(90), c: () => rimC });
    return out;
  }
  // pyramid: four faces shaded by direction (a fixed light from the north-west)
  const face = [0.92, 0.78, 0.64, 0.86];
  const inner = 1 - RIM;
  return [
    { s: 1, z: -SKIRT, c: () => skirt },
    { s: 1, z: 0, c: () => rimC },
    { s: inner, z: PYRAMID_HEIGHT * RIM, c: (j) => linear(fill, face[j % 4] as number) },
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

/** A unit pyramid: diamond footprint reaching `PYRAMID_REACH`, height `PYRAMID_HEIGHT`. */
export function buildPyramid(rim: number, fill: number): BufferGeometry {
  return sweep(4, pyramidCorner, rings('pyramid', rim, fill));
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
