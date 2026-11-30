import { describe, expect, it } from 'vitest';
import type { Intent } from '@formicarium/protocol';
import { InputLogError, InputLogWriter, readInputLog } from './input-log.ts';
import { MAX_END_TICK, validateIntent } from './validate-intent.ts';
import { createSim } from './sim.ts';
import { applyAndLogIntent, replayLog } from './replay.ts';

const header = { seed: 1, dataHash: 2, capacity: 1024, antCount: 300, scenario: 'x' };
const bounds = { widthPu: 800 * 256, heightPu: 800 * 256, colonyCount: 1 };

function brush(points: number[], over: Partial<Extract<Intent, { kind: 'brush' }>> = {}): Intent {
  return {
    kind: 'brush', pheromone: 4, colony: 0, layer: 0, strength: 100, radiusCells: 2,
    points: Int32Array.from(points), tick: 5, seq: 1, ...over,
  } as Intent; // prettier-ignore
}

function log(f: (w: InputLogWriter) => void, init = header): Uint8Array {
  const w = new InputLogWriter(init);
  f(w);
  return w.finish();
}

describe('readInputLog structure', () => {
  it('requires an End record', () => {
    expect(() => readInputLog(log((w) => w.appendCheckpoint(99, 1, 2)))).toThrow(/end record/);
    expect(() => readInputLog(log(() => undefined))).toThrow(/end record/);
  });

  it('rejects two End records and records after End', () => {
    const twice = log((w) => {
      w.appendEnd(0, 1, 2);
      w.appendEnd(0, 1, 2);
    });
    expect(() => readInputLog(twice)).toThrow(InputLogError);
    const after = log((w) => {
      w.appendEnd(10, 1, 2);
      w.appendIntent({ kind: 'speed', level: 1, tick: 11, seq: 1 });
    });
    expect(() => readInputLog(after)).toThrow(/after the end record/);
  });

  it('rejects stray bytes after End', () => {
    const ok = log((w) => w.appendEnd(10, 1, 2));
    const padded = new Uint8Array(ok.length + 3);
    padded.set(ok);
    expect(() => readInputLog(padded)).toThrow(InputLogError);
  });

  it('requires the checkpoints implied by the end tick, in order', () => {
    const fewer = log((w) => {
      w.appendCheckpoint(99, 1, 2);
      w.appendEnd(250, 1, 2);
    });
    expect(() => readInputLog(fewer)).toThrow(/checkpoint/);
    const more = log((w) => {
      w.appendCheckpoint(99, 1, 2);
      w.appendCheckpoint(199, 1, 2);
      w.appendEnd(150, 1, 2);
    });
    expect(() => readInputLog(more)).toThrow(/checkpoint/);
    const wrongTick = log((w) => {
      w.appendCheckpoint(98, 1, 2);
      w.appendEnd(100, 1, 2);
    });
    expect(() => readInputLog(wrongTick)).toThrow(/checkpoint/);
    const good = log((w) => {
      w.appendCheckpoint(99, 1, 2);
      w.appendCheckpoint(199, 1, 2);
      w.appendEnd(250, 1, 2);
    });
    expect(readInputLog(good).records).toHaveLength(3);
  });

  it('rejects intents stamped after the end tick and accepts one stamped at it', () => {
    const late = log((w) => {
      w.appendIntent({ kind: 'speed', level: 1, tick: 11, seq: 1 });
      w.appendEnd(10, 1, 2);
    });
    expect(() => readInputLog(late)).toThrow(/end tick/);
    const at = log((w) => {
      w.appendIntent({ kind: 'speed', level: 1, tick: 10, seq: 1 });
      w.appendEnd(10, 1, 2);
    });
    expect(() => readInputLog(at)).not.toThrow(); // exported while paused (ADR-004 addendum)
  });

  it('caps the end tick, capacity and ant count before anything is allocated', () => {
    expect(() => readInputLog(log((w) => w.appendEnd(MAX_END_TICK + 1, 1, 2)))).toThrow(/end tick/);
    const big = { ...header, capacity: 262_145 };
    expect(() => readInputLog(log((w) => w.appendEnd(0, 1, 2), big))).toThrow(/capacity/);
    const zero = { ...header, capacity: 0 };
    expect(() => readInputLog(log((w) => w.appendEnd(0, 1, 2), zero))).toThrow(/capacity/);
    const ants = { ...header, antCount: 1025 };
    expect(() => readInputLog(log((w) => w.appendEnd(0, 1, 2), ants))).toThrow(/ant count/);
  });

  it('rejects a brush whose points would make the line walk run for billions of steps', () => {
    const evil = log((w) => {
      w.appendIntent(brush([0, 0, 2_000_000_000, 2_000_000_000]));
      w.appendEnd(10, 1, 2);
    });
    expect(() => readInputLog(evil)).toThrow(/brush/);
  });
});

describe('validateIntent', () => {
  it('accepts a valid brush, speed, pause and focus', () => {
    expect(validateIntent(brush([0, 0, 1000, 1000]), bounds)).toBeNull();
    expect(validateIntent({ kind: 'speed', level: 10, tick: 1, seq: 1 }, bounds)).toBeNull();
    expect(validateIntent({ kind: 'pause', paused: true, tick: 1, seq: 1 }, bounds)).toBeNull();
    expect(
      validateIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 5, cy1: 5, tick: 1, seq: 1 }, bounds),
    ).toBeNull(); // prettier-ignore
  });

  it('accepts brush points up to a brush radius outside the world, not beyond', () => {
    const r = 3;
    const edge = bounds.widthPu + (r << 9);
    expect(validateIntent(brush([edge, 0], { radiusCells: r }), bounds)).toBeNull();
    expect(validateIntent(brush([edge + 1, 0], { radiusCells: r }), bounds)).toMatch(/outside/);
    expect(validateIntent(brush([-(r << 9) - 1, 0], { radiusCells: r }), bounds)).toMatch(
      /outside/,
    );
    expect(validateIntent(brush([0, bounds.heightPu + (r << 9) + 1], { radiusCells: r }), bounds)).toMatch(/outside/); // prettier-ignore
  });

  it('rejects malformed brushes', () => {
    expect(validateIntent(brush([]), bounds)).toMatch(/points/);
    expect(validateIntent(brush([1, 2, 3]), bounds)).toMatch(/points/);
    expect(validateIntent(brush(new Array(514).fill(0)), bounds)).toMatch(/points/);
    expect(validateIntent(brush([0, 0], { strength: 0 }), bounds)).toMatch(/strength/);
    expect(validateIntent(brush([0, 0], { strength: 256 }), bounds)).toMatch(/strength/);
    expect(validateIntent(brush([0, 0], { radiusCells: 0 }), bounds)).toMatch(/radius/);
    expect(validateIntent(brush([0, 0], { radiusCells: 17 }), bounds)).toMatch(/radius/);
    expect(validateIntent(brush([0, 0], { pheromone: 9 as 0 }), bounds)).toMatch(/pheromone/);
    expect(validateIntent(brush([0, 0], { colony: 1 }), bounds)).toMatch(/colony/);
    expect(validateIntent(brush([0, 0], { layer: 256 }), bounds)).toMatch(/layer/);
  });

  it('rejects bad stamps, speed levels and focus rectangles', () => {
    expect(validateIntent({ kind: 'speed', level: 4 as 1, tick: 1, seq: 1 }, bounds)).toMatch(
      /speed/,
    );
    expect(validateIntent({ kind: 'speed', level: 1, tick: -1, seq: 1 }, bounds)).toMatch(/tick/);
    expect(validateIntent({ kind: 'speed', level: 1, tick: 1.5, seq: 1 }, bounds)).toMatch(/tick/);
    expect(validateIntent({ kind: 'speed', level: 1, tick: MAX_END_TICK + 1, seq: 1 }, bounds)).toMatch(/tick/); // prettier-ignore
    expect(
      validateIntent({ kind: 'speed', level: 1, tick: 1, seq: 4_294_967_296 }, bounds),
    ).toMatch(/seq/);
    const f = { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 1, cy1: 1, tick: 1, seq: 1 } as const;
    expect(validateIntent({ ...f, cx1: 40_000 }, bounds)).toMatch(/focus/);
    expect(validateIntent({ ...f, cy0: 0.5 }, bounds)).toMatch(/focus/);
    expect(validateIntent({ ...f, layer: -1 }, bounds)).toMatch(/focus/);
    expect(validateIntent({ ...f, cx0: 3, cx1: 1 }, bounds)).toMatch(/focus/);
  });
});

describe('applyAndLogIntent', () => {
  it('validates, then logs and applies; a rejected intent changes neither', () => {
    const sim = createSim({ seed: 1, capacity: 16 });
    const w = new InputLogWriter({ ...header, capacity: 16, antCount: 0 });
    const good: Intent = { kind: 'speed', level: 3, tick: 2, seq: 1 };
    expect(applyAndLogIntent(sim, w, good, bounds)).toBeNull();
    const sizeAfterGood = w.byteLength;
    const evil = brush([0, 0, 2_000_000_000, 0], { tick: 3, seq: 2 });
    expect(applyAndLogIntent(sim, w, evil, bounds)).toMatch(/outside/);
    expect(w.byteLength).toBe(sizeAfterGood);
    sim.run(5);
    expect(applyAndLogIntent(sim, w, { kind: 'speed', level: 1, tick: 1, seq: 3 }, bounds)).toMatch(
      /already ran/,
    );
    expect(w.byteLength).toBe(sizeAfterGood);
    expect(sim.stats.intentsApplied).toBe(1);
  });

  it('a log written through it replays', () => {
    const make = () => createSim({ seed: 1, capacity: 16 });
    const sim = make();
    const w = new InputLogWriter({ ...header, capacity: 16, antCount: 0 });
    sim.onCheckpoint = (t, a, b) => w.appendCheckpoint(t, a, b);
    applyAndLogIntent(sim, w, { kind: 'speed', level: 10, tick: 3, seq: 1 }, bounds);
    sim.run(250);
    const lanes = sim.hash();
    const bytes = w.finishWithEnd(sim.nextTick, lanes[0] as number, lanes[1] as number);
    expect(replayLog(bytes, () => make())).toMatchObject({ ok: true, checkpointsChecked: 3 });
  });
});
