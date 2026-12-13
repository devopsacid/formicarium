/**
 * Work marks (docs/design/nest-detail-view.md 3.2): one badge with a shape per task above each
 * worker. The task of an ant is ADR-014's `taskOfVisual`, so the marks, the legend counts and the
 * colony chart agree. Pure tables and rules; the 2D (Pixi) and 3D (three.js) renderers draw them.
 */
import { EntityFlag, Hdr, TASK_NONE, taskOfVisual, type SlotViews } from '@formicarium/protocol';

/** Tasks 0..8 (`TaskId`): idle, forage, nurse, undertake, guard, dig, store, scout, fight. */
export const WORK_MARK_TASKS = 9;

export type WorkMarkShape =
  'ring' | 'triangle' | 'disc' | 'cross' | 'diamond' | 'square' | 'bar' | 'plus' | 'bowtie';

/** The shape carries the meaning; colour is the second cue (colour-blind safe). Index = task id. */
export const WORK_MARK_SHAPES: readonly WorkMarkShape[] = [
  'ring',
  'triangle',
  'disc',
  'cross',
  'diamond',
  'square',
  'bar',
  'plus',
  'bowtie',
];

/**
 * Mark colours, the colony chart's dark-theme series values (the badge plate is dark in both
 * themes, so the same values serve both). Index = task id.
 */
export const WORK_MARK_COLORS: readonly number[] = [
  0x8a8170, 0xe69f00, 0x56b4e9, 0xcc79a7, 0xd55e00, 0x0072b2, 0xf0e442, 0x009e73, 0xff9d8a,
];

/** Badge plate and rim (both themes). */
export const WORK_MARK_PLATE = 0x17130e;
export const WORK_MARK_RIM = 0xe8d9b5;

/** Badge diameter on screen, CSS px (desktop, touch). */
export const WORK_BADGE_PX = 11;
export const WORK_BADGE_PX_TOUCH = 12;
/** An ant shorter than this on screen gets no badge (design 3.2). */
export const WORK_MARK_MIN_ANT_PX = 5;
/** More ants than this on screen: only an isolated class shows badges. */
export const WORK_MARKS_DENSITY_MAX = 400;
/** Isolate: the other workers draw at this opacity. */
export const WORK_DIM_ALPHA = 0.28;

/** True when the view is too crowded for a badge on every ant. */
export function marksReduced(antsOnScreen: number): boolean {
  return antsOnScreen > WORK_MARKS_DENSITY_MAX;
}

/** Whether the ant with `task` gets a badge: never a non-worker; an isolated class only; else all unless reduced. */
export function markShown(task: number, isolate: number | null, reduced: boolean): boolean {
  if (task === TASK_NONE) return false;
  if (isolate !== null) return task === isolate;
  return !reduced;
}

/**
 * Count the live workers of `layer` per task into `out` (9 entries); returns the total. Allocates
 * nothing. The legend's counts: the whole viewed nest, on screen or not.
 */
export function countWorkTasks(latest: SlotViews, layer: number, out: Int32Array): number {
  out.fill(0);
  const hwm = Math.min(latest.header[Hdr.HWM] as number, latest.capacity);
  const { flags, visual } = latest;
  let total = 0;
  for (let i = 0; i < hwm; i++) {
    const f = flags[i] as number;
    if ((f & EntityFlag.ALIVE) === 0 || latest.layer[i] !== layer) continue;
    const t = taskOfVisual(visual[i] as number, f);
    if (t === TASK_NONE) continue;
    out[t] = (out[t] as number) + 1;
    total++;
  }
  return total;
}
