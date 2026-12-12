/**
 * Ant geometry in ant lengths (ADR-012 section 4.5): +x forward, +z up, body length 1. `mesh` is
 * the near band (at most about 120 triangles: head, thorax, abdomen, six legs, and a crumb
 * that only shows on a carrying ant); `billboard` is the 2-triangle quad of the mid band.
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  SphereGeometry,
  Uint16BufferAttribute,
} from 'three';

interface Part {
  positions: number[];
  normals: number[];
  part: number[];
  indices: number[];
}

function addEllipsoid(
  out: Part,
  segW: number,
  segH: number,
  c: readonly [number, number, number],
  r: readonly [number, number, number],
  part: number,
): void {
  const g = new SphereGeometry(1, segW, segH);
  const base = out.positions.length / 3;
  const p = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    out.positions.push(c[0] + p.getX(i) * r[0], c[1] + p.getZ(i) * r[1], c[2] + p.getY(i) * r[2]);
    out.normals.push(nrm.getX(i), nrm.getZ(i), nrm.getY(i));
    out.part.push(part);
  }
  const idx = g.getIndex();
  if (idx !== null) for (let i = 0; i < idx.count; i++) out.indices.push(base + idx.getX(i));
  g.dispose();
}

function addLeg(out: Part, x: number, side: number, reach: number): void {
  const base = out.positions.length / 3;
  const tip = [x + reach * 0.4, side * 0.42, -0.06] as const;
  const root = [x, side * 0.08, 0.0] as const;
  const knee = [x + reach * 0.15, side * 0.25, 0.1] as const;
  for (const v of [root, knee, tip]) {
    out.positions.push(v[0], v[1], v[2]);
    out.normals.push(0, 0, 1);
    out.part.push(0);
  }
  out.indices.push(base, base + 1, base + 2);
}

export interface AntGeometryData {
  positions: Float32Array;
  normals: Float32Array;
  part: Float32Array;
  indices: Uint16Array;
}

export function buildAntMeshData(): AntGeometryData {
  const o: Part = { positions: [], normals: [], part: [], indices: [] };
  addEllipsoid(o, 6, 4, [-0.3, 0, 0.02], [0.22, 0.15, 0.15], 0); // abdomen
  addEllipsoid(o, 6, 4, [0.08, 0, 0.02], [0.14, 0.08, 0.08], 0); // thorax
  addEllipsoid(o, 5, 3, [0.32, 0, 0.03], [0.1, 0.09, 0.08], 0); // head
  addEllipsoid(o, 5, 3, [0.5, 0, 0.0], [0.07, 0.07, 0.07], 1); // carried crumb
  addLeg(o, 0.02, 1, 0.3);
  addLeg(o, 0.02, -1, 0.3);
  addLeg(o, 0.1, 1, 0.0);
  addLeg(o, 0.1, -1, 0.0);
  addLeg(o, 0.18, 1, -0.3);
  addLeg(o, 0.18, -1, -0.3);
  return {
    positions: new Float32Array(o.positions),
    normals: new Float32Array(o.normals),
    part: new Float32Array(o.part),
    indices: new Uint16Array(o.indices),
  };
}

export function buildAntBillboardData(): AntGeometryData {
  return {
    positions: new Float32Array([-0.5, -0.25, 0, 0.5, -0.25, 0, 0.5, 0.25, 0, -0.5, 0.25, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    part: new Float32Array(4),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

export function toGeometry(d: AntGeometryData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(d.positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(d.normals, 3));
  g.setAttribute('aPart', new Float32BufferAttribute(d.part, 1));
  g.setIndex(new Uint16BufferAttribute(d.indices, 1));
  return g;
}
