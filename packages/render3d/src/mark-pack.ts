/**
 * Packing of the work marks of the 3D view (nest-detail-view 3.2): one instance per badge, 16 bytes:
 * a position and the task id. Nest slice: scene x, y, z in cm, as the slice ants (`SLICE_ANT_VS`
 * negates y). Surface: x, y in cm and 0 (the shader reads the terrain height). The rules (isolate,
 * the crowd rule) are `markShown` of the 2D renderer, so both views agree. Allocates nothing.
 */
import { markShown } from '@formicarium/render/work-marks';
import { NO_TASK, antTask } from './ant-task.ts';
import type { PackColumns } from './ant-pack.ts';
import { slicePointInto } from './ant-pack.ts';
import type { SliceFrame } from './picking.ts';

/** Floats per packed mark: x, y, z, task. */
export const MARK_STRIDE = 4;
export { NO_TASK, antTask };

const scratch = { x: 0, y: 0, z: 0 };

/** Marks of the ants of a nest layer on their slice; returns how many were written. */
export function packSliceMarks(
  n: number,
  cols: PackColumns,
  frame: SliceFrame,
  isolate: number | null,
  reduced: boolean,
  out: Float32Array,
): number {
  const room = Math.floor(out.length / MARK_STRIDE);
  let k = 0;
  for (let i = 0; i < n && k < room; i++) {
    const t = antTask(cols.visual[i] as number, cols.flags[i] as number);
    if (t === NO_TASK || !markShown(t, isolate, reduced)) continue;
    slicePointInto(frame, cols.x[i] as number, cols.y[i] as number, scratch);
    const o = k * MARK_STRIDE;
    out[o] = scratch.x;
    out[o + 1] = scratch.y;
    out[o + 2] = scratch.z;
    out[o + 3] = t;
    k++;
  }
  return k;
}

/** Marks of the surface ants; returns how many were written. */
export function packSurfaceMarks(
  n: number,
  cols: PackColumns,
  isolate: number | null,
  reduced: boolean,
  out: Float32Array,
): number {
  const room = Math.floor(out.length / MARK_STRIDE);
  let k = 0;
  for (let i = 0; i < n && k < room; i++) {
    const t = antTask(cols.visual[i] as number, cols.flags[i] as number);
    if (t === NO_TASK || !markShown(t, isolate, reduced)) continue;
    const o = k * MARK_STRIDE;
    out[o] = cols.x[i] as number;
    out[o + 1] = cols.y[i] as number;
    out[o + 2] = 0;
    out[o + 3] = t;
    k++;
  }
  return k;
}
