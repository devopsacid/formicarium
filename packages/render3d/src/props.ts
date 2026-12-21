/**
 * Props (ADR-012 section 4.4): the terrain objects as instanced procedural geometry. This file is
 * the pure part: which mesh an object kind uses, whether the quality preset keeps it, and the
 * instance matrix written into a preallocated `Float32Array` (scene space: `y` is mirrored, see
 * `camera3d.ts`). The geometry itself is built in `art/prop-geometry.ts`.
 */
import { FeatureKind, type TerrainObject } from '@formicarium/protocol';
import { HQ_CM } from './picking.ts';

export type PropMesh =
  'stone' | 'log' | 'root' | 'trunk' | 'cards' | 'wall' | 'frond' | 'planter' | 'drum';
export const PROP_MESHES: readonly PropMesh[] = [
  'stone',
  'log',
  'root',
  'trunk',
  'cards',
  'wall',
  'frond',
  'planter',
  'drum',
];

/** Biome index of the urban courtyard (`BIOME_IDS`): its PLANT objects are potted. */
export const URBAN_BIOME = 3;

const PU_PER_CM = 256;

export function propMeshOf(kind: number): PropMesh | null {
  switch (kind) {
    case FeatureKind.STONE:
      return 'stone';
    case FeatureKind.LOG:
      return 'log';
    case FeatureKind.ROOT:
      return 'root';
    case FeatureKind.TRUNK:
      return 'trunk';
    case FeatureKind.TALL_GRASS:
    case FeatureKind.PLANT:
      return 'cards';
    case FeatureKind.WALL:
      return 'wall';
    default:
      return null;
  }
}

/**
 * The mesh of one object. The kind alone is not enough (2026-12-21): a LOG or WALL that is a point
 * and not a segment is a stump or a round blocker (the courtyard's bin and bench), and a PLANT is a
 * clump of broad leaves, in a pot where the biome is the courtyard. Before, the point objects had a
 * zero-length mesh and were not drawn at all.
 */
export function propMeshFor(obj: TerrainObject, biome: number): PropMesh | null {
  const mesh = propMeshOf(obj.kind);
  const point = obj.x === obj.x2 && obj.y === obj.y2;
  if (mesh === 'log' && point) return 'trunk';
  if (mesh === 'wall' && point) return 'drum';
  if (obj.kind === FeatureKind.PLANT) return biome === URBAN_BIOME ? 'planter' : 'frond';
  return mesh;
}

/** The feature kind whose terrain colour paints a mesh. */
export function propColorKind(mesh: PropMesh): number {
  switch (mesh) {
    case 'stone':
      return FeatureKind.STONE;
    case 'log':
      return FeatureKind.LOG;
    case 'root':
      return FeatureKind.ROOT;
    case 'trunk':
      return FeatureKind.TRUNK;
    case 'cards':
    case 'frond':
    case 'planter':
      return FeatureKind.PLANT;
    case 'wall':
    case 'drum':
      return FeatureKind.WALL;
  }
}

/** Deterministic thinning: object `i` is kept at density `d` (0..1) by a golden-ratio sequence. */
export function keepProp(i: number, density: number): boolean {
  if (density >= 1) return true;
  const f = (i * 0.6180339887498949) % 1;
  return f < density;
}

/**
 * Whether the preset draws object `i`. Only the small greenery (`cards`) is thinned: stones, logs,
 * roots, trunks and walls are also bumps in the height map, and a bump without its mesh shows as a
 * bare stair-stepped ridge (2026-12-21). Density 0 draws no props at all.
 */
export function keepMesh(mesh: PropMesh, i: number, density: number): boolean {
  if (density <= 0) return false;
  return mesh !== 'cards' || keepProp(i, density);
}

/**
 * A standing trunk is drawn cut off at this height (cm). The sim's trunks are 2 to 4 m tall on a
 * 4 m map: at full height the column left the frame, hid the ground behind it and, in the
 * whole-world view, read as a stray pole (on phones it filled the foreground). The world is a cut
 * block of soil already, so the tree is cut the same way: a low sawn stump with a pale top, and its
 * crown is told by a dappled shade on the ground (`art/shade-map.ts`). A cut is the same from every
 * camera and costs nothing per frame; fading props near the camera would need per-frame work and
 * transparency, and would change the picture while orbiting.
 */
export const TRUNK_CUT_CM = 12;

/** Height (cm) a prop is drawn with: the object's own, but a trunk never above `TRUNK_CUT_CM`. */
export function propViewHeight(mesh: PropMesh, heightCm: number): number {
  return mesh === 'trunk' ? Math.min(heightCm, TRUNK_CUT_CM) : heightCm;
}

/** The log mesh is this much wider than the sim's log, so it covers the stepped cells of its bump. */
export const LOG_COVER = 1.06;
const LOG_COVER_CM = 0.8;

/** Floats per instance matrix. */
export const MATRIX_FLOATS = 16;

/** Column-major matrix from three basis columns (already scaled) and a translation. */
function putBasis(
  out: Float32Array,
  o: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  px: number,
  py: number,
  pz: number,
): void {
  out[o] = ax;
  out[o + 1] = ay;
  out[o + 2] = az;
  out[o + 3] = 0;
  out[o + 4] = bx;
  out[o + 5] = by;
  out[o + 6] = bz;
  out[o + 7] = 0;
  out[o + 8] = cx;
  out[o + 9] = cy;
  out[o + 10] = cz;
  out[o + 11] = 0;
  out[o + 12] = px;
  out[o + 13] = py;
  out[o + 14] = pz;
  out[o + 15] = 1;
}

/**
 * Write the instance matrix of `obj` into `out` at float offset `o`. `baseZ` is the terrain height
 * (cm, scene z) under the object's start point; `zEnd` under its end point. Geometry conventions:
 * `stone` is a unit sphere, `log`, `root` and `wall` run along +x over unit length with unit
 * radius or half-thickness, `trunk`, `cards`, `frond`, `planter` and `drum` stand on +z with unit
 * height and unit radius.
 */
export function writePropMatrix(
  mesh: PropMesh,
  obj: TerrainObject,
  baseZ: number,
  zEnd: number,
  out: Float32Array,
  o: number,
): void {
  const x = obj.x / PU_PER_CM;
  const y = -(obj.y / PU_PER_CM);
  const r = Math.max(obj.radiusPu / PU_PER_CM, 0.05);
  const h = propViewHeight(mesh, Math.max(obj.heightHq * HQ_CM, 0.05));
  if (mesh === 'stone') {
    // variant turns the stone, so the one irregular stone mesh does not repeat (art lane)
    const a = (obj.variant & 255) * (Math.PI / 128);
    const c = Math.cos(a) * r;
    const sn = Math.sin(a) * r;
    putBasis(out, o, c, sn, 0, -sn, c, 0, 0, 0, h, x, y, baseZ + h * 0.2);
    return;
  }
  if (mesh === 'trunk' || mesh === 'drum') {
    putBasis(out, o, r, 0, 0, 0, r, 0, 0, 0, h, x, y, baseZ);
    return;
  }
  if (mesh === 'cards' || mesh === 'frond' || mesh === 'planter') {
    const s = Math.max(r, 0.2);
    // variant turns the crossed cards so a field of them does not look combed
    const a = (obj.variant & 255) * (Math.PI / 128);
    const c = Math.cos(a) * s;
    const sn = Math.sin(a) * s;
    putBasis(out, o, c, sn, 0, -sn, c, 0, 0, 0, h, x, y, baseZ);
    return;
  }
  // log, root, wall: from (x, y) to (x2, y2), lying on the terrain
  const x2 = obj.x2 / PU_PER_CM;
  const y2 = -(obj.y2 / PU_PER_CM);
  const dx = x2 - x;
  const dy = y2 - y;
  const dz = zEnd - baseZ;
  const len = Math.max(Math.hypot(dx, dy, dz), 0.1);
  const ex = dx / len;
  const ey = dy / len;
  const ez = dz / len;
  // horizontal perpendicular, and the up-ish third axis (ex x pe)
  const hl = Math.hypot(ex, ey) || 1;
  const px = -ey / hl;
  const py = ex / hl;
  const ux = -ez * py;
  const uy = ez * px;
  const uz = ex * py - ey * px;
  // a log lies on the ground and is a ridge of its own height in the height map (the ends sample
  // the ridge's top): the mesh is the same cylinder, a little wider, so it hides the stepped cells
  const half = mesh === 'log' ? Math.max(r, h / 2) : r;
  const t = mesh === 'log' ? half * LOG_COVER + LOG_COVER_CM : r;
  const up = mesh === 'wall' ? h : mesh === 'log' ? half * LOG_COVER : r;
  const sink = mesh === 'log' ? h / 2 : 0;
  putBasis(
    out,
    o,
    ex * len,
    ey * len,
    ez * len,
    px * t,
    py * t,
    0,
    ux * up,
    uy * up,
    uz * up,
    (x + x2) / 2,
    (y + y2) / 2,
    (baseZ + zEnd) / 2 + (mesh === 'wall' ? h / 2 : -sink),
  );
}

export interface PropSet {
  /** Instances per mesh, in `PROP_MESHES` order. */
  counts: number[];
  /** Matrices per mesh. */
  matrices: Float32Array[];
}

/** How many objects of each mesh the list holds (capacity for the matrices). */
export function countProps(objects: readonly TerrainObject[], biome = 0): number[] {
  const n = PROP_MESHES.map(() => 0);
  for (const o of objects) {
    const m = propMeshFor(o, biome);
    if (m !== null) n[PROP_MESHES.indexOf(m)]!++;
  }
  return n;
}

/**
 * Fill `set` for the objects the preset keeps. `zAt(xCm, yCm)` is the scene z of the terrain.
 */
export function buildProps(
  objects: readonly TerrainObject[],
  density: number,
  zAt: (xCm: number, yCm: number) => number,
  set: PropSet,
  biome = 0,
): void {
  set.counts.fill(0);
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i] as TerrainObject;
    const mesh = propMeshFor(obj, biome);
    if (mesh === null || !keepMesh(mesh, i, density)) continue;
    const k = PROP_MESHES.indexOf(mesh);
    const arr = set.matrices[k] as Float32Array;
    const n = set.counts[k] as number;
    if ((n + 1) * MATRIX_FLOATS > arr.length) continue;
    const z0 = zAt(obj.x / PU_PER_CM, obj.y / PU_PER_CM);
    const z1 = zAt(obj.x2 / PU_PER_CM, obj.y2 / PU_PER_CM);
    writePropMatrix(mesh, obj, z0, z1, arr, n * MATRIX_FLOATS);
    set.counts[k] = n + 1;
  }
}
