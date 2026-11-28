import { describe, expect, it, vi } from 'vitest';
import { LogKind, PolicyKey, type Intent } from '@formicarium/protocol';
import { Lane, engagementQ16 } from './allocation.ts';
import { InputLogError, InputLogWriter, readInputLog } from './input-log.ts';
import { applyAndLogIntent, recordRun, replayLog } from './replay.ts';
import { createScenarioSim } from './scenario.ts';
import { TaskId } from './tasks.ts';
import { validateIntent } from './validate-intent.ts';
import { DAY, colonyOf, variant, workersOf } from './nest-test-util.ts';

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
    expect(result).toMatchObject({ ok: true, checkpointsChecked: 11, endTick: 1000 });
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

describe('the forage slider shifts the engagement of idle workers (ADR-008 g.2)', () => {
  /**
   * Idle workers meet a balanced forage stimulus (128, numbers file section 8) after the slider
   * has been at `value` for `days` game days (the stimulus is 0 meanwhile, so nobody leaves and the
   * ramp runs on the idle pool). Returns how many engaged in one window, and how many the
   * thresholds predict.
   */
  function engaged(value: number, days: number, seed = 5): { got: number; expect: number } {
    const c = colonyOf(
      variant({ workers: 200, queens: 0, eggs: 0, larvae: 0, pupae: 0, piles: false }),
      seed,
    );
    c.nests.storeSugar[0] = 50_000_000_000; // the idle pool is fed
    const a = c.allocation!;
    a.freezeStimuli = true;
    a.setPolicy(0, PolicyKey.FORAGE_BIAS, value);
    for (let t = 0; t < days * DAY; t++) c.sim.step();
    a.setStimulus(0, Lane.FORAGE, 128);
    const cols = c.sim.world.ants.cols;
    const ws = workersOf(c);
    const tick = c.sim.nextTick;
    let expectN = 0;
    for (const i of ws) expectN += engagementQ16(128, a.theta(i, Lane.FORAGE, tick), 2) / 65_536;
    for (let t = 0; t < 10; t++) c.sim.step();
    return { got: ws.filter((i) => cols.task[i] === TaskId.FORAGE).length, expect: expectN };
  }

  it('moves the response of the workforce towards the numbers-file sizes after a game day', () => {
    // the same days pass in every run, so the workers age alike
    const none = engaged(0, 4);
    const none1 = engaged(0, 1);
    const up1 = engaged(100, 1);
    const up4 = engaged(100, 4);
    const down4 = engaged(-100, 4);
    // after four days the bias has all but arrived: P(128, 88) = 0.68, P(128, 168) = 0.37 in
    // the numbers file, against 0.5 without it (age bias and individual spread blur it)
    expect(up4.got).toBeGreaterThan(1.2 * none.got);
    expect(down4.got).toBeLessThan(0.8 * none.got);
    // after one day it is on its way: between the two
    expect(up1.got).toBeGreaterThan(none1.got);
    expect(up1.got / none1.got).toBeLessThan(up4.got / none.got);
    for (const r of [none, none1, up1, up4, down4])
      expect(Math.abs(r.got - r.expect)).toBeLessThan(25);
  });

  it('shows nothing at once: a quarter day moves the bias by under half the target', () => {
    const c = colonyOf(variant({ workers: 4, queens: 0, eggs: 0, larvae: 0, pupae: 0 }));
    c.allocation!.setPolicy(0, PolicyKey.FORAGE_BIAS, 100);
    for (let t = 0; t < DAY / 4; t++) c.sim.step();
    expect(Math.abs(c.allocation!.biasEffQ16(0, Lane.FORAGE)) / 256).toBeLessThan(20);
  });
});
