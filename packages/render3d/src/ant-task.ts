import { TASK_NONE, taskOfVisual } from '@formicarium/protocol';

/** The "no task" value of a packed ant (a queen, brood, a corpse). */
export const NO_TASK = -1;

/** Task id (`TaskId`) of an ant for the work marks, `NO_TASK` for anything but a worker. */
export function antTask(visual: number, flags: number): number {
  const t = taskOfVisual(visual, flags);
  return t === TASK_NONE ? NO_TASK : t;
}
