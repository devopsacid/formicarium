import { AUTOSAVE_INTERVAL_MS } from './slots.ts';

/**
 * Counts unpaused wall time (ADR-007 section 5.3). Feed it elapsed milliseconds with
 * `advance`; it answers true once `intervalMs` of running time has passed since the last save of
 * any kind (`reset`). A long gap (a sleeping tab) counts for at most `maxStepMs`.
 */
export class AutosaveClock {
  private elapsed = 0;

  constructor(
    readonly intervalMs: number = AUTOSAVE_INTERVAL_MS,
    private readonly maxStepMs = 65_000,
  ) {}

  advance(dtMs: number, running: boolean): boolean {
    if (!running || dtMs <= 0) return false;
    this.elapsed += Math.min(dtMs, this.maxStepMs);
    return this.elapsed >= this.intervalMs;
  }

  reset(): void {
    this.elapsed = 0;
  }

  /** Unpaused ms since the last save. */
  get sinceSaveMs(): number {
    return this.elapsed;
  }
}
