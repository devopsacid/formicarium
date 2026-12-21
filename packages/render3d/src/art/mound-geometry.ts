/**
 * The crater of soil crumbs round a nest entrance (style guide `environments-art.md` section 3b):
 * a low ring that rises from the ground to a crest and falls into the hole, uneven like tipped
 * soil. Unit space: the hole marker has radius 1, the crater's lip starts at `MOUND_INNER` (outside
 * the P2 entrance ring, which stays visible), the crest is at `MOUND_CREST` and the foot at
 * `MOUND_OUTER`; height 1 is the crest. The `color` attribute holds shade factors for the instance
 * colour, as on the props. Built once.
 */
import { BufferGeometry, Float32BufferAttribute } from 'three';

export const MOUND_INNER = 1.5;
export const MOUND_CREST = 2.15;
export const MOUND_OUTER = 3.4;
const SEGMENTS = 14;

function rnd(i: number): number {
  let h = Math.imul(i ^ 0x5bd1e995, 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Rings from the hole outwards: radius, height and shade. */
const RINGS: readonly (readonly [number, number, number])[] = [
  [MOUND_INNER * 0.86, -0.15, 0.55],
  [MOUND_INNER, 0.62, 0.78],
  [MOUND_CREST, 1, 1.12],
  [(MOUND_CREST + MOUND_OUTER) / 2, 0.42, 1],
  [MOUND_OUTER, -0.12, 0.9],
];

/** Triangle soup of the mound: positions, normals (flat) and shade colours. */
export function moundSoup(): { p: number[]; n: number[]; c: number[] } {
  const p: number[] = [];
  const n: number[] = [];
  const c: number[] = [];
  const at = (ring: number, seg: number): [number, number, number, number] => {
    const [r, z, shade] = RINGS[ring] as readonly [number, number, number];
    const s = seg % SEGMENTS;
    const a = (s / SEGMENTS) * Math.PI * 2;
    // the crest and the foot wander, the lip round the hole stays a clean circle
    const wob = ring <= 1 ? 1 : 0.88 + 0.26 * rnd(s * 7 + ring * 31);
    const lift = ring === 2 ? 0.8 + 0.4 * rnd(s * 13 + 5) : 1;
    return [
      Math.cos(a) * r * wob,
      Math.sin(a) * r * wob,
      z * lift,
      shade * (0.92 + 0.16 * rnd(s * 3 + ring)),
    ];
  };
  const tri = (a: readonly number[], b: readonly number[], d: readonly number[]): void => {
    const ux = (b[0] as number) - (a[0] as number);
    const uy = (b[1] as number) - (a[1] as number);
    const uz = (b[2] as number) - (a[2] as number);
    const vx = (d[0] as number) - (a[0] as number);
    const vy = (d[1] as number) - (a[1] as number);
    const vz = (d[2] as number) - (a[2] as number);
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (const v of [a, b, d]) {
      p.push(v[0] as number, v[1] as number, v[2] as number);
      n.push(nx, ny, nz);
      c.push(v[3] as number, v[3] as number, v[3] as number);
    }
  };
  for (let ring = 0; ring + 1 < RINGS.length; ring++)
    for (let s = 0; s < SEGMENTS; s++) {
      const a = at(ring, s);
      const b = at(ring, s + 1);
      const e = at(ring + 1, s + 1);
      const d = at(ring + 1, s);
      // outwards is counter-clockwise seen from above: normals point up
      tri(a, e, b);
      tri(a, d, e);
    }
  return { p, n, c };
}

export function buildMoundGeometry(): BufferGeometry {
  const s = moundSoup();
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(s.p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(s.n, 3));
  g.setAttribute('color', new Float32BufferAttribute(s.c, 3));
  return g;
}
