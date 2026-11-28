import { describe, expect, it } from 'vitest';
import { MAX_LAG_TICKS, Pacer } from './pacer.ts';

/** Drive a pacer with 8 ms steps for `ms` of wall time; return ticks run. */
function run(p: Pacer, from: number, ms: number): { ticks: number; end: number } {
  let ticks = 0;
  let now = from;
  const end = from + ms;
  while (now < end) {
    now += 8;
    const n = p.begin(now);
    p.consume(n);
    ticks += n;
  }
  return { ticks, end: now };
}

describe('Pacer', () => {
  it('runs 10, 30 and 100 ticks per wall second at 1x, 3x, 10x', () => {
    for (const [level, perSecond] of [
      [1, 10],
      [3, 30],
      [10, 100],
    ] as const) {
      const p = new Pacer();
      p.setLevel(level);
      p.begin(0);
      const { ticks } = run(p, 0, 10_000);
      expect(Math.abs(ticks - perSecond * 10)).toBeLessThanOrEqual(2);
    }
  });

  it('does not run while paused and does not burst after resume', () => {
    const p = new Pacer();
    p.begin(0);
    p.setPaused(true, 100);
    expect(run(p, 100, 5000).ticks).toBe(0);
    p.setPaused(false, 5100);
    expect(p.begin(5108)).toBe(0);
  });

  it('clamps catch-up after a stall and counts dropped ticks', () => {
    const p = new Pacer();
    p.setLevel(10);
    p.begin(0);
    const due = p.begin(60_000); // one huge gap: capped at 250 ms, then at the lag limit
    expect(due).toBeLessThanOrEqual(MAX_LAG_TICKS);
    expect(p.lagTicks).toBeLessThanOrEqual(MAX_LAG_TICKS);
    p.consume(due);
    expect(p.begin(60_008)).toBeLessThanOrEqual(1);
  });

  it('keeps the owed backlog bounded when ticks are slower than real time', () => {
    const p = new Pacer();
    p.setLevel(10);
    let now = 0;
    p.begin(now);
    let maxLag = 0;
    let ticks = 0;
    for (let i = 0; i < 2000; i++) {
      now += 20;
      const due = p.begin(now);
      const run = Math.min(due, 1); // can only afford one tick per iteration
      p.consume(run);
      ticks += run;
      maxLag = Math.max(maxLag, p.lagTicks);
    }
    expect(maxLag).toBeLessThanOrEqual(MAX_LAG_TICKS);
    expect(p.droppedTicks).toBeGreaterThan(0);
    expect(ticks).toBe(2000);
  });
});
