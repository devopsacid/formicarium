import { describe, expect, it } from 'vitest';
import { buildAntBillboardData, buildAntMeshData } from './ant-geometry.ts';

describe('ant geometry', () => {
  it('the near mesh has at most about 120 triangles, within one ant length', () => {
    const m = buildAntMeshData();
    const tris = m.indices.length / 3;
    expect(tris).toBeGreaterThan(40);
    expect(tris).toBeLessThanOrEqual(125);
    for (const i of m.indices) expect(i).toBeLessThan(m.positions.length / 3);
    let minX = Infinity;
    let maxX = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      minX = Math.min(minX, m.positions[i]!);
      maxX = Math.max(maxX, m.positions[i]!);
    }
    expect(maxX - minX).toBeLessThan(1.3);
    expect(m.part.length).toBe(m.positions.length / 3);
    expect(m.part.some((p) => p === 1)).toBe(true);
  });
  it('the billboard is two triangles', () => {
    expect(buildAntBillboardData().indices.length / 3).toBe(2);
  });
});
