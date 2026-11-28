import { describe, expect, it, vi } from 'vitest';
import { LogKind, PolicyKey, type Intent } from '@formicarium/protocol';
import { Lane } from './allocation.ts';
import { InputLogError, InputLogWriter, readInputLog } from './input-log.ts';
import { applyAndLogIntent, recordRun, replayLog } from './replay.ts';
import { createScenarioSim } from './scenario.ts';
import { TaskId } from './tasks.ts';
import { validateIntent } from './validate-intent.ts';
import { DAY, colonyOf, hashOf, variant, workersOf } from './nest-test-util.ts';

vi.setConfig({ testTimeout: 240_000 });

const bounds = { widthPu: 153_600, heightPu: 153_600, colonyCount: 1 };
const pol = (over: Partial<Extract<Intent, { kind: 'policy' }>> = {}): Intent => ({
  kind: 'policy',
  colony: 0,
  key: PolicyKey.FORAGE_BIAS,
  value: 50,
  tick: 5,
  seq: 1,
  ...over,
});

describe('validateIntent for policy', () => {
  it('accepts a known key with an integer value in its range', () => {
    expect(validateIntent(pol(), bounds)).toBeNull();
    expect(validateIntent(pol({ value: -100 }), bounds)).toBeNull();
    expect(validateIntent(pol({ key: PolicyKey.CASTE_MAJOR_PCT, value: 100 }), bounds)).toBeNull();
  });
  it('rejects an unknown colony, key, an out-of-range or fractional value', () => {
    expect(validateIntent(pol({ colony: 1 }), bounds)).toMatch(/colony/);
    expect(validateIntent(pol({ key: 9 as never }), bounds)).toMatch(/key/);
    expect(validateIntent(pol({ value: 101 }), bounds)).toMatch(/value/);
    expect(validateIntent(pol({ key: PolicyKey.CASTE_REPRO_PCT, value: -1 }), bounds)).toMatch(
      /value/,
    );
    expect(validateIntent(pol({ value: 1.5 }), bounds)).toMatch(/value/);
  });
});

describe('policy records in the input log', () => {
  it('round-trips through the writer and the reader', () => {
    const w = new InputLogWriter({ seed: 1, dataHash: 0, capacity: 64, antCount: 0, scenario: '' });
    w.appendIntent(pol({ value: -37, tick: 10, seq: 1 }));
    w.appendIntent(pol({ key: PolicyKey.RISK, value: 100, tick: 20, seq: 2 }));
    w.appendEnd(30, 0, 0);
    const log = readInputLog(w.finish());
    const p = log.records.filter((r) => r.kind === 'policy');
    expect(p).toEqual([
      pol({ value: -37, tick: 10, seq: 1 }),
      pol({ key: PolicyKey.RISK, value: 100, tick: 20, seq: 2 }),
    ]);
    expect(LogKind.Policy).toBe(5);
  });

  it('the reader rejects an out-of-range value and a bad pad byte', () => {
    const w = new InputLogWriter({ seed: 1, dataHash: 0, capacity: 64, antCount: 0, scenario: '' });
    w.appendIntent(pol({ tick: 10, seq: 1 }));
    w.appendEnd(30, 0, 0);
    const bytes = w.finish();
    const at = bytes.length - (12 + 8) - 12 - 4; // end record (12 + 8), then this record's payload
    const bad = bytes.slice();
    bad[at + 3] = 1;
    expect(() => readInputLog(bad)).toThrow(InputLogError);
    const bad2 = bytes.slice();
    bad2[at + 2] = 120;
    expect(() => readInputLog(bad2)).toThrow(InputLogError);
  });

  it('applyAndLogIntent refuses an invalid policy before it is logged', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'm1-colony' });
    const w = new InputLogWriter({ seed: 1, dataHash: 0, capacity: 64, antCount: 0, scenario: '' });
    expect(applyAndLogIntent(c.sim, w, pol({ value: 500 }), bounds)).toMatch(/value/);
    expect(applyAndLogIntent(c.sim, w, pol(), bounds)).toBeNull();
    expect(c.sim.stats.intentsRejected).toBe(1);
  });
});

describe('policy intent replay test', () => {
  const make = (): ReturnType<typeof createScenarioSim>['sim'] =>
    createScenarioSim({ seed: 3, scenario: 'm1-colony' }).sim;
  const script: Intent[] = [
    pol({ key: PolicyKey.FORAGE_BIAS, value: 100, tick: 120, seq: 1 }),
    pol({ key: PolicyKey.NURSE_BIAS, value: -50, tick: 300, seq: 2 }),
    { kind: 'speed', level: 10, tick: 400, seq: 3 },
    pol({ key: PolicyKey.FORAGE_BIAS, value: 0, tick: 500, seq: 4 }),
    { kind: 'speed', level: 1, tick: 700, seq: 5 },
  ];

  it('records and replays a living colony with policy intents, checkpoint by checkpoint', () => {
    const bytes = recordRun(make(), { ticks: 1000, intents: script, scenario: 'm1-colony' });
    const log = readInputLog(bytes);
    expect(log.records.filter((r) => r.kind === 'policy')).toHaveLength(3);
    const result = replayLog(bytes, () => make());
    expect(result).toMatchObject({ ok: true, checkpointsChecked: 10, endTick: 1000 });
  });

  it('replays ten times to the same final hash', () => {
    const bytes = recordRun(make(), { ticks: 600, intents: script, scenario: 'm1-colony' });
    const hashes = new Set<string>();
    for (let k = 0; k < 10; k++) hashes.add(replayLog(bytes, () => make()).finalHash);
    expect(hashes.size).toBe(1);
  });

  it('the policy is part of the state: the same run without it hashes differently', () => {
    const withPolicy = recordRun(make(), { ticks: 400, intents: script, scenario: 'm1-colony' });
    const without = recordRun(make(), {
      ticks: 400,
      intents: script.filter((i) => i.kind !== 'policy'),
      scenario: 'm1-colony',
    });
    expect(replayLog(withPolicy, () => make()).finalHash).not.toBe(
      replayLog(without, () => make()).finalHash,
    );
  });
});

describe('the forage slider shifts the forager share (ADR-008 g.2)', () => {
  /** Average workers on FORAGE over `days` game days after the change, once per 100 ticks. */
  function share(value: number, seed: number): { before: number; after: number } {
    const c = colonyOf(
      variant({
        workers: 80,
        queens: 0,
        eggs: 0,
        larvae: 0,
        pupae: 0,
        ageMinTicks: 20_000,
        ageMaxTicks: 40_000,
      }),
      seed,
    );
    c.nests.storeSugar[0] = 0;
    const cols = c.sim.world.ants.cols;
    const ws = workersOf(c);
    const mean = (ticks: number): number => {
      let s = 0;
      let n = 0;
      for (let t = 0; t < ticks; t++) {
        c.sim.step();
        if (t % 100 === 0) {
          s += ws.filter((i) => cols.task[i] === TaskId.FORAGE).length;
          n++;
        }
      }
      return s / n;
    };
    mean(DAY / 2); // warm-up
    const before = mean(DAY);
    c.allocation!.setPolicy(0, PolicyKey.FORAGE_BIAS, value);
    mean(DAY); // the ramp: one game day
    const after = mean(DAY);
    expect(c.allocation!.biasTargetQ8(0, Lane.FORAGE)).toBe(-value * 0.4);
    return { before, after };
  }

  it('+100 raises and -100 lowers the number of foragers a day after the change', () => {
    const up = share(100, 11);
    const down = share(-100, 11);
    // same colony and seed up to the change: the same level before it
    expect(Math.abs(up.before - down.before)).toBeLessThan(0.5);
    expect(up.after).toBeGreaterThan(down.after);
    expect(hashOf(colonyOf(variant({ workers: 1 })))).toBeTypeOf('string');
  });
});
