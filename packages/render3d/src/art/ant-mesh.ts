/**
 * The near-band ant mesh (ADR-012 section 4.5; style guide `environments-art.md` section 5), in
 * ant lengths: +x forward, +z up, nose to gaster tip about 1. A worker silhouette that reads at
 * 20 to 60 px: a big oval gaster, a petiole node, a slim mesosoma, a broad head, elbowed antennae
 * and six two-segment legs splayed forward, out and back; plus the carried crumb (`part` 1),
 * shown only on a carrying ant. 116 triangles (budget about 120). The colour is the theme's ant
 * token, lit by the vertex normals; nothing here is per frame.
 */
import { SphereGeometry } from 'three';
import type { AntGeometryData } from '../ant-geometry.ts';

interface Part {
  positions: number[];
  normals: number[];
  part: number[];
  indices: number[];
}

type V3 = readonly [number, number, number];

function addEllipsoid(out: Part, segW: number, segH: number, c: V3, r: V3, part: number): void {
  const g = new SphereGeometry(1, segW, segH);
  const base = out.positions.length / 3;
  const p = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    // three's sphere is y-up; ours is z-up
    out.positions.push(c[0] + p.getX(i) * r[0], c[1] + p.getZ(i) * r[1], c[2] + p.getY(i) * r[2]);
    const nx = nrm.getX(i) / r[0];
    const ny = nrm.getZ(i) / r[1];
    const nz = nrm.getY(i) / r[2];
    const l = Math.hypot(nx, ny, nz) || 1;
    out.normals.push(nx / l, ny / l, nz / l);
    out.part.push(part);
  }
  const idx = g.getIndex();
  if (idx !== null)
    for (let i = 0; i < idx.count; i++) {
      // skip the degenerate pole triangles three's sphere carries
      const a = idx.getX(i - (i % 3));
      const b = idx.getX(i - (i % 3) + 1);
      const cc = idx.getX(i - (i % 3) + 2);
      if (a === b || b === cc || a === cc) continue;
      out.indices.push(base + idx.getX(i));
    }
  g.dispose();
}

/** One thin tapered triangle from `a` (width `w`, across the segment in plan) to the point `b`. */
function blade(out: Part, a: V3, b: V3, w: number): void {
  const base = out.positions.length / 3;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  const px = (-dy / l) * w * 0.5;
  const py = (dx / l) * w * 0.5;
  out.positions.push(a[0] - px, a[1] - py, a[2], a[0] + px, a[1] + py, a[2], b[0], b[1], b[2]);
  for (let i = 0; i < 3; i++) {
    out.normals.push(0, 0, 1);
    out.part.push(0);
  }
  out.indices.push(base, base + 1, base + 2);
}

/** Leg on `side` (+1 left, -1 right): hip on the mesosoma, knee up and out, foot on the ground. */
function leg(out: Part, hipX: number, side: number, reach: number): void {
  const hip: V3 = [hipX, side * 0.05, 0.04];
  const knee: V3 = [hipX + reach * 0.45, side * 0.24, 0.13];
  const foot: V3 = [hipX + reach, side * 0.42, -0.05];
  blade(out, hip, knee, 0.035);
  blade(out, knee, foot, 0.025);
}

function antenna(out: Part, side: number): void {
  const root: V3 = [0.34, side * 0.035, 0.1];
  const elbow: V3 = [0.4, side * 0.11, 0.16];
  const tip: V3 = [0.5, side * 0.17, 0.08];
  blade(out, root, elbow, 0.02);
  blade(out, elbow, tip, 0.018);
}

export function buildAntMeshData(): AntGeometryData {
  const o: Part = { positions: [], normals: [], part: [], indices: [] };
  addEllipsoid(o, 6, 4, [-0.3, 0, 0.06], [0.21, 0.15, 0.13], 0); // gaster
  addEllipsoid(o, 4, 2, [-0.07, 0, 0.07], [0.035, 0.04, 0.06], 0); // petiole node
  addEllipsoid(o, 5, 3, [0.07, 0, 0.07], [0.13, 0.065, 0.065], 0); // mesosoma
  addEllipsoid(o, 5, 3, [0.27, 0, 0.08], [0.09, 0.085, 0.07], 0); // head
  addEllipsoid(o, 4, 3, [0.43, 0, 0.05], [0.07, 0.07, 0.06], 1); // carried crumb
  for (const side of [1, -1]) {
    leg(o, 0.12, side, 0.2); // front legs reach forward
    leg(o, 0.07, side, 0.0); // middle legs out
    leg(o, 0.02, side, -0.26); // hind legs back
    antenna(o, side);
  }
  return {
    positions: new Float32Array(o.positions),
    normals: new Float32Array(o.normals),
    part: new Float32Array(o.part),
    indices: new Uint16Array(o.indices),
  };
}
