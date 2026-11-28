import { SIM_MS_PER_TICK, type SpeedLevel } from '@formicarium/protocol';

/** Longest wall gap counted in one step (a stalled or backgrounded tab). */
export const MAX_FRAME_MS = 250;
/** Ticks the sim may owe; anything above is dropped, so a slow tab slows down, not spirals. */
export const MAX_LAG_TICKS = 20;

/**
 * Wall-clock pacing of the fixed 100 ms sim tick. Pure: the caller supplies `now` in ms.
 * Allowed in the worker only; the sim itself never sees wall time.
 */
export class Pacer {
  level: SpeedLevel = 1;
  paused = false;
  /** Ticks dropped by the lag clamp, cumulative. */
  droppedTicks = 0;
  private owedMs = 0;
  private last = Number.NaN;

  /** Ticks to run now. Call `consume` with the number actually run. */
  begin(now: number): number {
    const gap = Number.isNaN(this.last) ? 0 : Math.min(Math.max(now - this.last, 0), MAX_FRAME_MS);
    this.last = now;
    if (this.paused) {
      this.owedMs = 0;
      return 0;
    }
    this.owedMs += gap * this.level;
    const cap = MAX_LAG_TICKS * SIM_MS_PER_TICK;
    if (this.owedMs > cap) {
      this.droppedTicks += Math.floor((this.owedMs - cap) / SIM_MS_PER_TICK);
      this.owedMs = cap;
    }
    return Math.floor(this.owedMs / SIM_MS_PER_TICK);
  }

  consume(ticks: number): void {
    this.owedMs = Math.max(0, this.owedMs - ticks * SIM_MS_PER_TICK);
  }

  setPaused(paused: boolean, now: number): void {
    this.paused = paused;
    this.last = now;
    this.owedMs = 0;
  }

  setLevel(level: SpeedLevel): void {
    this.level = level;
  }

  get lagTicks(): number {
    return Math.floor(this.owedMs / SIM_MS_PER_TICK);
  }
}
