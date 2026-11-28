import type { ChunkRect } from '@formicarium/protocol';

export const FOCUS_MIN_INTERVAL_MS = 500; // at most twice per wall second (ADR-004 section 7)

/** Decides when a chunk-quantised viewport becomes a `focus` intent. Call every frame. */
export class FocusThrottle {
  private last: ChunkRect | null = null;
  private lastAt = -Infinity;

  update(nowMs: number, rect: ChunkRect): ChunkRect | null {
    const l = this.last;
    if (l && l.cx0 === rect.cx0 && l.cy0 === rect.cy0 && l.cx1 === rect.cx1 && l.cy1 === rect.cy1) {
      return null;
    }
    if (nowMs - this.lastAt < FOCUS_MIN_INTERVAL_MS) return null;
    this.last = { ...rect };
    this.lastAt = nowMs;
    return { ...rect };
  }
}
