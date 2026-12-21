import {
  Agg,
  FIXTURE_V6_CAPACITY,
  buildSnapshotV6Slot,
  createSlotViews,
  type SlotViews,
} from '@formicarium/protocol';
import { applyCanvasTheme } from '@formicarium/render/canvas-theme';
import { InstancedMesh, Mesh } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PredatorLayer } from './predator-layer.ts';
import { SHADOW_VERTS } from './predator-geometry.ts';

const slot = (step: 0 | 1): SlotViews =>
  createSlotViews(buildSnapshotV6Slot(step), 0, FIXTURE_V6_CAPACITY);
const flat = (x: number, y: number): number => 1 + 0.01 * x + 0.02 * y;

let layer: PredatorLayer | null = null;
afterEach(() => {
  layer?.dispose();
  layer = null;
});

const meshes = (l: PredatorLayer): InstancedMesh[] =>
  l.group.children.filter((c): c is InstancedMesh => (c as InstancedMesh).isInstancedMesh === true);

describe('PredatorLayer', () => {
  it('draws two instances per hunter kind from the fixture, one draw per kind', () => {
    layer = new PredatorLayer('dark');
    const info = layer.update(slot(1), slot(0), 1, flat, 5, false, true);
    expect(info.hunters).toBe(6);
    const [wolf, jumper, beetle] = meshes(layer);
    expect([wolf!.count, jumper!.count, beetle!.count]).toEqual([2, 2, 2]);
    expect(layer.group.visible).toBe(true);
    expect(wolf!.visible && jumper!.visible && beetle!.visible).toBe(true);
  });

  it('writes the position with y mirrored and z from the terrain', () => {
    layer = new PredatorLayer('dark');
    layer.update(slot(1), null, 1, flat, 1000, false, true);
    const wolf = meshes(layer)[0]!;
    const m = wolf.instanceMatrix.array as Float32Array;
    // row 0 of the fixture: x = 21 cm, y = 30 cm
    expect(m[12]).toBeCloseTo(21, 3);
    expect(m[13]).toBeCloseTo(-30, 3);
    expect(m[14]).toBeCloseTo(flat(21, 30), 3);
    // at a high zoom the boost is 1: the length is the span (3.4 cm)
    expect(Math.hypot(m[0]!, m[1]!)).toBeCloseTo(3.4 * 1.0, 1);
  });

  it('keeps a hunter at least 16 px long when zoomed out', () => {
    layer = new PredatorLayer('dark');
    layer.update(slot(0), null, 1, flat, 1, false, true);
    const wolf = meshes(layer)[0]!;
    const m = wolf.instanceMatrix.array as Float32Array;
    expect(Math.hypot(m[4]!, m[5]!)).toBeCloseTo(16, 1);
  });

  it('shows a cue only for STALK, STRIKE and HANDLE', () => {
    layer = new PredatorLayer('dark');
    layer.update(slot(1), slot(0), 1, flat, 5, false, true);
    const all = meshes(layer);
    const cues = all.slice(3);
    // step B: row 0 STALK, row 2 STRIKE, row 5 HIDE (no cue)
    expect(cues.map((c) => c.count)).toEqual([1, 1, 0]);
    expect(cues[2]!.visible).toBe(false);
    layer.update(slot(0), null, 1, flat, 5, false, true);
    // step A: row 2 STALK, row 5 HANDLE
    expect(cues.map((c) => c.count)).toEqual([1, 0, 1]);
  });

  it('fades a SHELTER hunter towards the ground colour', () => {
    layer = new PredatorLayer('dark');
    layer.update(slot(0), null, 1, flat, 5, false, true);
    const beetle = meshes(layer)[2]!;
    const col = beetle.instanceColor!.array as Float32Array;
    // beetles in the fixture: row 3 SHELTER (half-faded), row 4 AREA_SEARCH (solid)
    expect(col[0]).toBeLessThan(col[3]!);
  });

  it('draws nothing with the flag off, without a block or in a nest view', () => {
    layer = new PredatorLayer('dark');
    const off = slot(1);
    off.aggregates[Agg.PRED_ENABLED] = 0;
    expect(layer.update(off, null, 1, flat, 5, false, true)).toEqual({
      hunters: 0,
      shadow: false,
      kill: false,
    });
    expect(layer.group.visible).toBe(false);
    for (const m of meshes(layer)) expect(m.visible).toBe(false);
    expect(layer.update(slot(1), null, 1, flat, 5, false, false).hunters).toBe(0);
    expect(layer.update(null, null, 1, flat, 5, false, true).hunters).toBe(0);
    const v5 = { ...slot(1), animals: undefined } as unknown as SlotViews;
    expect(layer.update(v5, null, 1, flat, 5, false, true).hunters).toBe(0);
  });

  it('lays the bird shadow on the terrain with the rim at BIRD_RADIUS_PU', () => {
    layer = new PredatorLayer('dark');
    const info = layer.update(slot(1), null, 1, flat, 5, false, true);
    expect(info.shadow).toBe(true);
    const shadow = layer.group.children.find(
      (c) =>
        (c as Mesh).isMesh === true &&
        (c as InstancedMesh).isInstancedMesh !== true &&
        (c as Mesh).geometry.getAttribute('position').count === SHADOW_VERTS,
    ) as Mesh;
    const pos = shadow.geometry.getAttribute('position');
    // the centre is (70, 55) and the last row (the rim) is 40 cm out
    expect(pos.getX(0)).toBeCloseTo(70, 3);
    expect(pos.getY(0)).toBeCloseTo(-55, 3);
    expect(pos.getZ(0)).toBeGreaterThan(flat(70, 55));
    const last = SHADOW_VERTS - 1;
    expect(Math.hypot(pos.getX(last) - 70, -pos.getY(last) - 55)).toBeCloseTo(40, 3);
    expect(pos.getZ(last)).toBeCloseTo(flat(pos.getX(last), -pos.getY(last)) + 0.5, 3);
    expect((shadow.material as { opacity: number }).opacity).toBe(1);
  });

  it('fades the shadow in while circling and draws the kill cross', () => {
    layer = new PredatorLayer('light');
    const a = slot(0);
    const info = layer.update(a, null, 1, flat, 5, false, true);
    expect(info.shadow).toBe(true);
    expect(info.kill).toBe(true);
    const shadow = layer.group.children.find(
      (c) =>
        (c as Mesh).isMesh === true &&
        (c as InstancedMesh).isInstancedMesh !== true &&
        (c as Mesh).geometry.getAttribute('position').count === SHADOW_VERTS,
    ) as Mesh;
    const op = (shadow.material as { opacity: number }).opacity;
    expect(op).toBeGreaterThan(0.25);
    expect(op).toBeLessThan(0.75);
  });

  it('is cheap to repeat: the instance buffers and geometries are reused', () => {
    layer = new PredatorLayer('dark');
    layer.update(slot(1), slot(0), 0, flat, 5, false, true);
    const ref = meshes(layer).map((m) => m.instanceMatrix.array);
    for (let i = 0; i < 20; i++) layer.update(slot(1), slot(0), i / 20, flat, 5, false, true);
    expect(meshes(layer).map((m) => m.instanceMatrix.array)).toEqual(ref);
    expect(meshes(layer)[0]!.instanceMatrix.array).toBe(ref[0]);
  });

  it('retints for a theme switch: a faded hunter fades towards the new ground', () => {
    applyCanvasTheme('dark');
    layer = new PredatorLayer('dark');
    layer.update(slot(0), null, 1, flat, 5, false, true);
    const before = Array.from(meshes(layer)[2]!.instanceColor!.array.slice(0, 3));
    applyCanvasTheme('light');
    layer.applyTheme('light');
    layer.update(slot(0), null, 1, flat, 5, false, true);
    // beetle row 3 is in SHELTER (half-faded): the pale sand ground makes it lighter
    const after = Array.from(meshes(layer)[2]!.instanceColor!.array.slice(0, 3));
    expect(after[0]).toBeGreaterThan(before[0]!);
    expect(after[1]).toBeGreaterThan(before[1]!);
    applyCanvasTheme('dark');
  });
});
