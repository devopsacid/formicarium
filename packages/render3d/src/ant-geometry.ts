/**
 * Ant geometry in ant lengths (ADR-012 section 4.5): +x forward, +z up, body length 1. `mesh` is
 * the near band (at most about 120 triangles: head, thorax, abdomen, six legs, and a crumb
 * that only shows on a carrying ant); `billboard` is the 2-triangle quad of the mid band.
 */
import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';

export interface AntGeometryData {
  positions: Float32Array;
  normals: Float32Array;
  part: Float32Array;
  indices: Uint16Array;
}

/** The near mesh is drawn by the art lane: `art/ant-mesh.ts`. */
export { buildAntMeshData } from './art/ant-mesh.ts';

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
