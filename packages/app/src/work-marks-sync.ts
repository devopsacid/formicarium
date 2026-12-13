/**
 * Work marks follow the view (nest-detail-view 3.2, owner decision): on in a nest view, off on the
 * surface, and the player's own choice is remembered per kind of view in `localStorage`. `step` is
 * called with each HUD state; it returns the patch to apply when the view changed kind and the
 * remembered choice differs, and remembers a toggle made within one kind of view.
 */
import type { KeyValueStore } from '@formicarium/ui';

const KEY_NEST = 'formicarium.workMarks.nest';
const KEY_SURFACE = 'formicarium.workMarks.surface';

export class WorkMarksSync {
  private layer = -1;
  private on = false;
  constructor(private readonly storage: () => KeyValueStore | null) {}

  step(viewLayer: number, workMarks: boolean): { workMarks: boolean; workIsolate: null } | null {
    const nest = viewLayer !== 0;
    const first = this.layer === -1;
    const kindChanged = first || (this.layer !== 0) !== nest;
    this.layer = viewLayer;
    if (kindChanged) {
      const want = this.recall(nest);
      this.on = want;
      return want === workMarks ? null : { workMarks: want, workIsolate: null };
    }
    if (workMarks !== this.on) {
      this.on = workMarks;
      this.remember(nest, workMarks);
    }
    return null;
  }

  private recall(nest: boolean): boolean {
    try {
      const v = this.storage()?.getItem(nest ? KEY_NEST : KEY_SURFACE) ?? null;
      return v === null ? nest : v === '1';
    } catch {
      return nest;
    }
  }

  private remember(nest: boolean, on: boolean): void {
    try {
      this.storage()?.setItem(nest ? KEY_NEST : KEY_SURFACE, on ? '1' : '0');
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
  }
}

/** The renderer's counts (typed) against the HUD's copy. */
export function sameCounts(a: ArrayLike<number>, b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
