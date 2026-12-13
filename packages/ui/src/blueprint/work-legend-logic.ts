import type { MessageKey } from '../i18n/index.ts';

/** The key that toggles the work marks (W is the camera's pan up, so it is not free). */
export const WORK_KEY = 'M';

export interface LegendRow {
  task: number;
  count: number;
  /** No ant does this now: the row stays listed, muted (an honest key). */
  empty: boolean;
}

/** Task of the Fight row (`TaskId.FIGHT`): listed only in a war or while someone fights. */
const FIGHT = 8;

/** The legend rows: task 0..7 always, with their counts (0 included), and Fight when it applies. */
export function legendRows(counts: readonly number[], war: boolean): LegendRow[] {
  const rows: LegendRow[] = [];
  const last = war || (counts[FIGHT] ?? 0) > 0 ? FIGHT : FIGHT - 1;
  for (let task = 0; task <= last; task++) {
    const count = counts[task] ?? 0;
    rows.push({ task, count, empty: count === 0 });
  }
  return rows;
}

/** A row press: isolate that task, or clear the isolate when it is the one already isolated. */
export function nextIsolate(current: number | null, pressed: number): number | null {
  return current === pressed ? null : pressed;
}

export function workHintKey(reduced: boolean): MessageKey {
  return reduced ? 'work.zoomHint' : 'work.isolateHint';
}
