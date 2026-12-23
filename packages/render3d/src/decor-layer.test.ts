import { Matrix4, Vector3, type InstancedMesh } from 'three';
import { PU_PER_CM, type FoodPile, type WorldObjects } from '@formicarium/protocol';
import { COLORS } from '@formicarium/render/tokens';
import { describe, expect, it } from 'vitest';
import { DecorLayer } from './decor-layer.ts';
import { DOME_HEIGHT, PREY_HEIGHT } from './pile-geometry.ts';
import type { SliceFrame } from './picking.ts';
import { typicalYoungOldGrowth } from './test-heap.ts';

interface Inside {
  sugar: InstancedMesh;
  prey: InstancedMesh;
  markBars: InstancedMesh;
  markFill: InstancedMesh;
}
const inside = (d: DecorLayer): Inside => d as unknown as Inside;

const pile = (over: Partial<FoodPile>): FoodPile => ({
  x: 100 * PU_PER_CM,
  y: 80 * PU_PER_CM,
  layer: 0,
  radiusPu: 6 * PU_PER_CM,
  amount: 100,
  nutrient: 0,
  ...over,
});
const world = (piles: FoodPile[]): WorldObjects => ({
  widthPu: 600 * PU_PER_CM,
  heightPu: 600 * PU_PER_CM,
  entrances: [{ x: 300 * PU_PER_CM, y: 300 * PU_PER_CM, layer: 0, colony: 0 }],
  piles,
});
const flatZ = (): number => 2;

const scaleOf = (m: InstancedMesh, i: number): Vector3 => {
  const mat = new Matrix4();
  m.getMatrixAt(i, mat);
  return new Vector3().setFromMatrixScale(mat);
};

const EXPECTED_PINS: number[] = [
  113.20620068386201, -17.286007085442524, 86.03527265340091, 100.29457353472718,
  -17.286007085442524, 85.61747783243658, 113.88211258988825, -17.286007085442524,
  86.07843546281572, -6772.132713211785, -17.286007085442524, 85.14397801756866,
];

describe('DecorLayer piles', () => {
  it('draws one mesh per pile kind and skips spent or underground piles', () => {
    const d = new DecorLayer(false);
    d.setWorld(
      world([
        pile({}),
        pile({ x: 120 * PU_PER_CM }),
        pile({ nutrient: 1, x: 140 * PU_PER_CM }),
        pile({ amount: 0, x: 160 * PU_PER_CM }),
        pile({ layer: 2, x: 180 * PU_PER_CM }),
      ]),
      flatZ,
      4,
      () => 1,
    );
    const { sugar, prey } = inside(d);
    expect(sugar.count).toBe(2);
    expect(prey.count).toBe(1);
    // draw calls of the piles: the two meshes, however many piles
    expect(d.group.children.filter((c) => c === sugar || c === prey)).toHaveLength(2);
  });

  it('sizes a pile to its real footprint, like the 2D marker', () => {
    const d = new DecorLayer(false);
    d.setWorld(world([pile({}), pile({ nutrient: 1 })]), flatZ, 4, () => 1);
    // 6 cm radius at full stock
    expect(scaleOf(inside(d).sugar, 0).x).toBeCloseTo(6, 4);
    expect(scaleOf(inside(d).prey, 0).x).toBeCloseTo(6, 4);
    // a quarter of the stock: half the radius (square root); never under 3 px
    d.setWorld(world([pile({})]), flatZ, 4, () => 0.25);
    expect(scaleOf(inside(d).sugar, 0).x).toBeCloseTo(3, 4);
    d.setWorld(world([pile({})]), flatZ, 4, () => 0);
    expect(scaleOf(inside(d).sugar, 0).x).toBeCloseTo(3 / 4, 4);
  });

  it('lists the surface piles for the ground shade: real footprint and height, shrinking as eaten', () => {
    const d = new DecorLayer(false);
    d.setWorld(
      world([
        pile({}),
        pile({ nutrient: 1, x: 140 * PU_PER_CM }),
        pile({ layer: 2 }),
        pile({ amount: 0 }),
      ]),
      flatZ,
      4,
      () => 1,
    );
    expect(d.pileShadeCount).toBe(2);
    expect(Array.from(d.pileShade.subarray(0, 8))).toEqual([
      100,
      80,
      6,
      6 * DOME_HEIGHT,
      140,
      80,
      6,
      expect.closeTo(6 * PREY_HEIGHT, 5),
    ]);
    // far out the marker is held at 3 px, the shade keeps the pile's real size
    d.setWorld(world([pile({})]), flatZ, 0.01, () => 0.25);
    expect(scaleOf(inside(d).sugar, 0).x).toBeCloseTo(300, 2);
    expect(d.pileShade[2]).toBeCloseTo(3, 5);
    // more piles than the buffer held: it grows once and keeps every pile
    const many = Array.from({ length: 40 }, (_, i) => pile({ x: (50 + i * 10) * PU_PER_CM }));
    d.setWorld(world(many), flatZ, 4, () => 1);
    expect(d.pileShadeCount).toBe(40);
    expect(d.pileShade[39 * 4]).toBe(440);
  });

  it('draws a crater round each surface entrance: real size up close, a flat apron far out', () => {
    const d = new DecorLayer(false);
    const mounds = (): InstancedMesh => (d as unknown as { mounds: InstancedMesh }).mounds;
    d.setMoundLook(0x8a6a48, 2);
    d.setWorld(world([]), flatZ, 8, () => 1);
    expect(mounds().count).toBe(1);
    // 8 px per cm: the hole marker is 1.2 cm, the crater as wide, a third of that tall times the lift
    const near = scaleOf(mounds(), 0);
    expect(near.x).toBeCloseTo(1.2, 4);
    expect(near.z).toBeCloseTo(1.2 * 0.34 * 2, 4);
    // 1 px per cm: the marker is held at 7 px (7 cm); the crater keeps its size and lies flat
    d.setWorld(world([]), flatZ, 1, () => 1);
    const far = scaleOf(mounds(), 0);
    expect(far.x).toBeLessThan(3);
    expect(far.z).toBeLessThan(0.2);
  });

  it('follows the palette without new draw calls or buffers', () => {
    const d = new DecorLayer(false);
    const before = (
      d as unknown as { sugarGeo: { getAttribute(n: string): { array: unknown } } }
    ).sugarGeo.getAttribute('color').array;
    const saved = COLORS.food;
    COLORS.food = 0x123456;
    d.applyTheme();
    COLORS.food = saved;
    const after = (
      d as unknown as { sugarGeo: { getAttribute(n: string): { array: unknown } } }
    ).sugarGeo.getAttribute('color').array;
    expect(after).toBe(before);
  });
});

describe('DecorLayer slice marks', () => {
  const f: SliceFrame = {
    ax: 50,
    ay: 40,
    dirX: 1,
    dirY: 0,
    groundZ: 5,
    sectionW: 60,
    sectionD: 40,
  };
  const bp = { kind: 'dig', rect: { x0: 4, y0: 2, x1: 12, y1: 8 }, tag: 0 } as const;

  it('draws the blueprint rectangle and the cell outline on the slice, and hides them', () => {
    const d = new DecorLayer(false);
    d.setSliceMarks(f, bp, { x: 20, y: 3 }, 8);
    const { markBars, markFill } = inside(d);
    expect(markFill.count).toBe(1);
    expect(markBars.count).toBe(16);
    // the fill is centred on the rectangle: scene x = ax + 8, y = -ay, z = groundZ - 5
    const m = new Matrix4();
    markFill.getMatrixAt(0, m);
    const p = new Vector3().setFromMatrixPosition(m);
    expect([p.x, p.y, p.z]).toEqual([58, -40, 0]);
    d.setSliceMarks(f, null, { x: 20, y: 3 }, 8);
    expect(markFill.count).toBe(0);
    expect(markBars.count).toBe(8);
    d.setSliceMarks(null, bp, null, 8);
    expect(markBars.count).toBe(0);
  });

  it('writes each bar as basis (axis, down, normal) plus position, straight into the buffer', () => {
    const d = new DecorLayer(false);
    const g: SliceFrame = { ...f, dirX: 0.6, dirY: 0.8 };
    d.setSliceMarks(g, bp, { x: 20, y: 3 }, 8);
    const { markBars } = inside(d);
    const a = markBars.instanceMatrix.array;
    // blueprint outline bar 0 (the 8 cm top edge, widened by the 3.5 px casing) and cell bar 8
    const bar0 = [5.0625, -6.75, 0, 0, 0, 0, -0.4375, 0, -0.8, -0.6, 0, 0, 54.8, -46.4, 3, 1];
    const bar8 = [0.8625, -1.15, 0, 0, 0, 0, -0.4375, 0, -0.8, -0.6, 0, 0, 62.3, -56.4, 2, 1];
    for (let k = 0; k < 16; k++) {
      expect(a[k] as number).toBeCloseTo(bar0[k] as number, 4);
      expect(a[128 + k] as number).toBeCloseTo(bar8[k] as number, 4);
    }
  });

  it('pins the buffers written for several (pxPerCm, rect) inputs', () => {
    // values recorded from the code before the px scalars were cached; the same floats reach the GPU
    const g: SliceFrame = { ...f, dirX: 0.6, dirY: 0.8 };
    const sum = (a: ArrayLike<number>, n: number): number => {
      let t = 0;
      for (let i = 0; i < n; i++) t += (a[i] as number) * (1 + (i % 7) * 0.37);
      return t;
    };
    const cases: [number, number, number][] = [
      [8, 0, 0],
      [0.5, 0, 0],
      [37.25, 0, 0],
      [0, 0, 0],
    ];
    const got: number[] = [];
    for (const [px] of cases) {
      const d = new DecorLayer(false);
      d.setSliceMarks(g, bp, { x: 20, y: 3 }, px);
      const { markBars, markFill } = inside(d);
      got.push(sum(markBars.instanceMatrix.array, 256), sum(markFill.instanceMatrix.array, 16));
      // the same layer asked again, after another zoom, must not keep the old zoom's widths
      d.setSliceMarks(g, null, { x: 20, y: 3 }, px * 2 + 1);
      got.push(sum(markBars.instanceMatrix.array, 128));
    }
    expect(got).toEqual(EXPECTED_PINS);
  });

  it('allocates nothing per frame', () => {
    const d = new DecorLayer(false);
    const cell = { x: 20, y: 3 };
    const grown = typicalYoungOldGrowth(() => d.setSliceMarks(f, bp, cell, 8), 2000);
    expect(grown).toBeLessThan(100_000);
  });
});
