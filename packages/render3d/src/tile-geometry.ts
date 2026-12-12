/**
 * Grid geometry shared by every terrain tile of one level (ADR-012 section 4.3): `n x n` vertices
 * over a unit square (attribute `position` = u, v, skirt flag), plus a skirt ring that the vertex
 * shader drops, so the cracks between tiles of different levels are closed. Pure arrays; the
 * renderer wraps them in three.js geometry.
 */
export interface TileGrid {
  /** u, v in 0..1 and the skirt flag (0 surface, 1 skirt vertex), 3 floats per vertex. */
  positions: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  triangleCount: number;
}

export function buildTileGrid(n: number): TileGrid {
  const surface = n * n;
  const ring = 4 * (n - 1);
  const vertexCount = surface + ring;
  const positions = new Float32Array(vertexCount * 3);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const o = (y * n + x) * 3;
      positions[o] = x / (n - 1);
      positions[o + 1] = y / (n - 1);
    }
  // boundary vertex ids around the square, clockwise from (0, 0)
  const edge: number[] = [];
  for (let x = 0; x < n - 1; x++) edge.push(x);
  for (let y = 0; y < n - 1; y++) edge.push(y * n + (n - 1));
  for (let x = n - 1; x > 0; x--) edge.push((n - 1) * n + x);
  for (let y = n - 1; y > 0; y--) edge.push(y * n);
  for (let i = 0; i < ring; i++) {
    const src = (edge[i] as number) * 3;
    const o = (surface + i) * 3;
    positions[o] = positions[src] as number;
    positions[o + 1] = positions[src + 1] as number;
    positions[o + 2] = 1;
  }
  const quads = (n - 1) * (n - 1);
  const triangleCount = quads * 2 + ring * 2;
  const indices = new Uint16Array(triangleCount * 3);
  let k = 0;
  for (let y = 0; y < n - 1; y++)
    for (let x = 0; x < n - 1; x++) {
      const a = y * n + x;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = b;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = d;
    }
  for (let i = 0; i < ring; i++) {
    const a = edge[i] as number;
    const b = edge[(i + 1) % ring] as number;
    const sa = surface + i;
    const sb = surface + ((i + 1) % ring);
    indices[k++] = a;
    indices[k++] = sa;
    indices[k++] = b;
    indices[k++] = b;
    indices[k++] = sa;
    indices[k++] = sb;
  }
  return { positions, indices, vertexCount, triangleCount };
}
