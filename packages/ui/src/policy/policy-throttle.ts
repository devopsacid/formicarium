import { POLICY_KEY_COUNT, POLICY_DEFAULT, type PolicyKey } from '@formicarium/protocol';
import { clampPolicy } from './policy-format.ts';

/** Gap between two intents of one slider while it is being dragged. */
export const POLICY_DRAG_INTERVAL_MS = 250;

export interface PolicyThrottleDeps {
  /** Send one `policy` intent. */
  send(key: PolicyKey, value: number): void;
  now(): number;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  intervalMs?: number;
}

/**
 * Rate limit of slider intents. While a slider is dragged the first value goes out at once and
 * then at most one per `intervalMs` (the newest value, never a stale one); the value at release
 * always goes out unless it is what was sent last. Each key is limited on its own. Values are
 * rounded and clamped to the protocol range, so a bad number never reaches the worker.
 */
export class PolicyThrottle {
  private readonly lastSent: (number | undefined)[] = new Array<number | undefined>(
    POLICY_KEY_COUNT,
  ).fill(undefined);
  private readonly lastAt: number[] = new Array<number>(POLICY_KEY_COUNT).fill(-Infinity);
  private readonly pending: (number | undefined)[] = new Array<number | undefined>(
    POLICY_KEY_COUNT,
  ).fill(undefined);
  private readonly timers: unknown[] = new Array<unknown>(POLICY_KEY_COUNT).fill(null);
  private readonly interval: number;

  constructor(private readonly deps: PolicyThrottleDeps) {
    this.interval = deps.intervalMs ?? POLICY_DRAG_INTERVAL_MS;
  }

  /** The slider moved (pointer drag or key repeat). */
  drag(key: PolicyKey, raw: number): void {
    const value = clampPolicy(key, raw);
    const wait = (this.lastAt[key] as number) + this.interval - this.deps.now();
    if (wait <= 0) {
      this.cancel(key);
      this.emit(key, value);
      return;
    }
    this.pending[key] = value;
    if (this.timers[key] === null) {
      this.timers[key] = this.deps.setTimer(() => {
        this.timers[key] = null;
        const v = this.pending[key];
        this.pending[key] = undefined;
        if (v !== undefined) this.emit(key, v);
      }, wait);
    }
  }

  /** The slider was released or changed by a key: send now. */
  commit(key: PolicyKey, raw: number): void {
    this.cancel(key);
    this.emit(key, clampPolicy(key, raw));
  }

  /** Back to the defaults: every key not already sent as its default goes out. */
  reset(keys: readonly PolicyKey[], currentOf: (key: PolicyKey) => number): void {
    for (const key of keys) {
      this.cancel(key);
      const sent = this.lastSent[key];
      if ((sent ?? currentOf(key)) !== POLICY_DEFAULT) this.emit(key, POLICY_DEFAULT);
      else if (sent === undefined) this.lastSent[key] = POLICY_DEFAULT;
    }
  }

  /** Last value sent for `key`, or undefined. */
  sent(key: PolicyKey): number | undefined {
    return this.lastSent[key];
  }

  dispose(): void {
    for (let k = 0; k < POLICY_KEY_COUNT; k++) this.cancel(k as PolicyKey);
  }

  private cancel(key: PolicyKey): void {
    const t = this.timers[key];
    if (t !== null) this.deps.clearTimer(t);
    this.timers[key] = null;
    this.pending[key] = undefined;
  }

  private emit(key: PolicyKey, value: number): void {
    if (this.lastSent[key] === value) return;
    this.lastSent[key] = value;
    this.lastAt[key] = this.deps.now();
    this.deps.send(key, value);
  }
}
