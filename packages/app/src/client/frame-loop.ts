export interface FrameLoopDeps<F> {
  /** Take the newest snapshot frame; null if there is none yet. Holds a buffer slot until `release`. */
  acquire(): F | null;
  render(frame: F | null, nowMs: number): void;
  /** Give the held slot back; called exactly once for every non-null `acquire`. */
  release(): void;
  /** Per-frame work around the render (input, focus intents, statistics). */
  before?(nowMs: number): void;
  after?(nowMs: number, frame: F | null): void;
  /** The first error of any frame; later errors are swallowed so the UI is told once. */
  onError(error: unknown): void;
  /** `requestAnimationFrame`. */
  schedule(callback: (nowMs: number) => void): void;
}

/**
 * The animation-frame loop of the page. A frame that throws must neither keep the snapshot
 * slot held (the worker would run out of buffers and the view would freeze for good) nor end
 * the rAF chain, so the slot is released in `finally` and the next frame is always scheduled.
 */
export function createFrameLoop<F>(deps: FrameLoopDeps<F>): { start(): void } {
  let reported = false;
  const loop = (nowMs: number): void => {
    try {
      deps.before?.(nowMs);
      const frame = deps.acquire();
      try {
        deps.render(frame, nowMs);
      } finally {
        if (frame !== null) deps.release();
      }
      deps.after?.(nowMs, frame);
    } catch (error) {
      if (!reported) {
        reported = true;
        try {
          deps.onError(error);
        } catch {
          // the error reporter must not break the loop either
        }
      }
    } finally {
      deps.schedule(loop);
    }
  };
  return { start: () => deps.schedule(loop) };
}
