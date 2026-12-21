/**
 * Per-instance albedo of the props: the `PROP_COLORS` colour of the object's kind and biome, varied
 * a little per object (`variant`) so a field of stones or tufts is not cloned. Written in the same
 * instance order as `buildProps` (same kind-to-mesh map, same thinning), as linear RGB because
 * three.js lights the instance colour in linear space. Runs on a world, theme, biome or preset
 * change, never per frame.
 */
import type { TerrainObject } from '@formicarium/protocol';
import { propColor } from '@formicarium/render/terrain-colors';
import type { CanvasTheme } from '@formicarium/render/tokens';
import { PROP_MESHES, keepMesh, propMeshFor } from '../props.ts';
import { fixtureColor } from './block-colors.ts';

/** Albedo spread per object: +-this share of brightness, from the object's `variant` byte. */
export const PROP_TINT_SPREAD = 0.09;

const toLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

/**
 * Fill `out[k]` (3 floats per instance of mesh `PROP_MESHES[k]`, sized for `countProps`) and
 * return the instances written per mesh.
 */
export function fillPropTints(
  objects: readonly TerrainObject[],
  density: number,
  theme: CanvasTheme,
  biome: number,
  out: readonly Float32Array[],
  counts: number[],
): number[] {
  counts.fill(0);
  for (let i = 0; i < objects.length; i++) {
    const obj = objects[i] as TerrainObject;
    const mesh = propMeshFor(obj, biome);
    if (mesh === null || !keepMesh(mesh, i, density)) continue;
    const k = PROP_MESHES.indexOf(mesh);
    const arr = out[k] as Float32Array;
    const n = counts[k] as number;
    if ((n + 1) * 3 > arr.length) continue;
    const c = fixtureColor(theme, mesh) ?? propColor(theme, biome, obj.kind);
    const f = 1 + PROP_TINT_SPREAD * (((obj.variant & 255) / 255) * 2 - 1);
    arr[n * 3] = toLinear(((c >> 16) & 255) * f);
    arr[n * 3 + 1] = toLinear(((c >> 8) & 255) * f);
    arr[n * 3 + 2] = toLinear((c & 255) * f);
    counts[k] = n + 1;
  }
  return counts;
}
