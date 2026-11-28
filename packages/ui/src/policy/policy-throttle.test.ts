import { PolicyKey } from '@formicarium/protocol';
import { beforeEach, describe, expect, it } from 'vitest';
import { PolicyThrottle } from './policy-throttle.ts';

/** A manual clock with timers, so the throttle runs without real time. */
function rig() {
  let now = 1000;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  const sent: [number, number][] = [];
  const throttle = new PolicyThrottle({
    send: (k, v) => sent.push([k, v]),
    now: () => now,
    setTimer: (fn, ms) => {
      timers.set(next, { at: now + ms, fn });
      return next++;
    },
    clearTimer: (h) => void timers.delete(h as number),
    intervalMs: 250,
  });
  const advance = (ms: number): void => {
    const to = now + ms;
    for (;;) {
      const due = [...timers.entries()]
        .filter(([, t]) => t.at <= to)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = to;
  };
  return { throttle, sent, advance, timers };
}

describe('PolicyThrottle', () => {
  let r: ReturnType<typeof rig>;
  beforeEach(() => {
    r = rig();
  });

  it('sends the first drag value at once, then at most one per interval with the newest value', () => {
    r.throttle.drag(PolicyKey.FORAGE_BIAS, 5);
    r.advance(50);
    r.throttle.drag(PolicyKey.FORAGE_BIAS, 10);
    r.advance(50);
    r.throttle.drag(PolicyKey.FORAGE_BIAS, 15);
    r.advance(50);
    r.throttle.drag(PolicyKey.FORAGE_BIAS, 20);
    expect(r.sent).toEqual([[PolicyKey.FORAGE_BIAS, 5]]);
    r.advance(100); // 250 ms since the first send
    expect(r.sent).toEqual([
      [PolicyKey.FORAGE_BIAS, 5],
      [PolicyKey.FORAGE_BIAS, 20],
    ]);
    r.advance(1000);
    expect(r.sent).toHaveLength(2); // nothing left over
  });

  it('a release sends the final value immediately and cancels the pending one', () => {
    r.throttle.drag(PolicyKey.NURSE_BIAS, 5);
    r.throttle.drag(PolicyKey.NURSE_BIAS, 30);
    r.throttle.commit(PolicyKey.NURSE_BIAS, 30);
    expect(r.sent).toEqual([
      [PolicyKey.NURSE_BIAS, 5],
      [PolicyKey.NURSE_BIAS, 30],
    ]);
    r.advance(1000);
    expect(r.sent).toHaveLength(2);
  });

  it('does not repeat a value that is already the last one sent', () => {
    r.throttle.drag(PolicyKey.DIG_BIAS, 40);
    r.throttle.commit(PolicyKey.DIG_BIAS, 40);
    expect(r.sent).toEqual([[PolicyKey.DIG_BIAS, 40]]);
  });

  it('limits every key on its own', () => {
    r.throttle.drag(PolicyKey.FORAGE_BIAS, 5);
    r.throttle.drag(PolicyKey.GUARD_BIAS, -5);
    expect(r.sent).toEqual([
      [PolicyKey.FORAGE_BIAS, 5],
      [PolicyKey.GUARD_BIAS, -5],
    ]);
  });

  it('rounds and clamps what it sends to the protocol range', () => {
    r.throttle.commit(PolicyKey.FORAGE_BIAS, 250.4);
    r.throttle.commit(PolicyKey.CASTE_MAJOR_PCT, -20);
    r.throttle.commit(PolicyKey.RISK, -12.6);
    expect(r.sent).toEqual([
      [PolicyKey.FORAGE_BIAS, 100],
      [PolicyKey.CASTE_MAJOR_PCT, 0],
      [PolicyKey.RISK, -13],
    ]);
  });

  it('reset sends 0 only for keys that are not at their default', () => {
    r.throttle.commit(PolicyKey.FORAGE_BIAS, 50);
    r.sent.length = 0;
    const current: Record<number, number> = {
      [PolicyKey.FORAGE_BIAS]: 50,
      [PolicyKey.NURSE_BIAS]: -20,
      [PolicyKey.DIG_BIAS]: 0,
    };
    r.throttle.reset(
      [PolicyKey.FORAGE_BIAS, PolicyKey.NURSE_BIAS, PolicyKey.DIG_BIAS],
      (k) => current[k] ?? 0,
    );
    expect(r.sent).toEqual([
      [PolicyKey.FORAGE_BIAS, 0],
      [PolicyKey.NURSE_BIAS, 0],
    ]);
    expect(r.throttle.sent(PolicyKey.FORAGE_BIAS)).toBe(0);
  });

  it('dispose drops a pending trailing send', () => {
    r.throttle.drag(PolicyKey.RISK, 5);
    r.throttle.drag(PolicyKey.RISK, 10);
    r.throttle.dispose();
    r.advance(1000);
    expect(r.sent).toEqual([[PolicyKey.RISK, 5]]);
    expect(r.timers.size).toBe(0);
  });
});
