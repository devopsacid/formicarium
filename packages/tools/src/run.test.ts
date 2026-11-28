import { describe, expect, it } from 'vitest';
import { parseScript, replayCommand, runCommand } from './run.ts';

const base = { seed: 3, ticks: 450, antCount: 200, capacity: 512, scenario: 'trail-toy' };
const focus = { tick: 20, kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0 };

describe('parseScript', () => {
  it('stamps seq in order and keeps brush points as Int32Array', () => {
    const script = parseScript([
      { tick: 5, kind: 'speed', level: 3 },
      {
        tick: 9,
        kind: 'brush',
        pheromone: 0,
        colony: 0,
        layer: 0,
        strength: 50,
        radiusCells: 2,
        points: [1, 2, 3, 4],
      },
    ]);
    expect(script.map((i) => i.seq)).toEqual([1, 2]);
    const brush = script[1];
    expect(brush?.kind === 'brush' && brush.points).toBeInstanceOf(Int32Array);
  });
  it('rejects unknown kinds and bad speed levels', () => {
    expect(() => parseScript([{ tick: 0, kind: 'teleport' }])).toThrow(/kind/);
    expect(() => parseScript([{ tick: 0, kind: 'speed', level: 7 }])).toThrow(/speed/);
    expect(() => parseScript({})).toThrow(/array/);
  });
});

describe('run', () => {
  it('prints a checkpoint line every 100 ticks and an end line', () => {
    const r = runCommand({ ...base, script: [] });
    expect(r.lines).toHaveLength(5);
    expect(r.lines[0]).toMatch(/^tick 99 [0-9a-f]{16}$/);
    expect(r.lines[3]).toMatch(/^tick 399 [0-9a-f]{16}$/);
    expect(r.lines[4]).toMatch(/^end 450 [0-9a-f]{16}$/);
  });

  it('same seed and same script give the same hashes and the same log, twice', () => {
    const script = parseScript([focus, { tick: 20, kind: 'speed', level: 10 }]);
    const a = runCommand({ ...base, script });
    const b = runCommand({ ...base, script });
    expect(b.lines).toEqual(a.lines);
    expect(b.log).toEqual(a.log);
    expect(runCommand({ ...base, seed: 4, script }).lines).not.toEqual(a.lines);
  });

  it('1x and 3x give identical hashes for the same intents', () => {
    const at = (level: number) =>
      parseScript([
        focus,
        { tick: 0, kind: 'speed', level },
        { tick: 200, kind: 'pause', paused: true },
      ]);
    expect(runCommand({ ...base, script: at(3) }).lines).toEqual(
      runCommand({ ...base, script: at(1) }).lines,
    );
  });

  it('10x differs from 1x with a focus rectangle', () => {
    const at = (level: number) => parseScript([focus, { tick: 21, kind: 'speed', level }]);
    expect(runCommand({ ...base, script: at(10) }).lines).not.toEqual(
      runCommand({ ...base, script: at(1) }).lines,
    );
  });
});

describe('replay', () => {
  const script = parseScript([
    focus,
    { tick: 30, kind: 'speed', level: 10 },
    { tick: 300, kind: 'speed', level: 1 },
  ]);
  const recorded = runCommand({ ...base, script });

  it('verifies every checkpoint of a recorded log', () => {
    const r = replayCommand(recorded.log);
    expect(r.code).toBe(0);
    expect(r.lines.join('\n')).toMatch(/replay ok: 5 checkpoints, 450 ticks/);
  });

  it('a tampered log fails with a non-zero code and the diverging tick', () => {
    const tampered = recorded.log.slice();
    tampered[56 + 24 + 12] = 1; // 56 = header with "trail-toy"
    // // the first speed record's level: 10 -> 1
    const r = replayCommand(tampered);
    expect(r.code).toBe(1);
    expect(r.lines.join('\n')).toMatch(/replay FAILED at tick 99/);
  });

  it('a log that is not FLG1 fails with code 2', () => {
    const r = replayCommand(new Uint8Array(64));
    expect(r.code).toBe(2);
    expect(r.lines.join('\n')).toMatch(/magic/);
  });
});

describe('scenarios', () => {
  it('runs every shipped scenario headless and replays it', () => {
    for (const scenario of ['trail-toy', 'two-sources']) {
      const r = runCommand({
        seed: 2,
        ticks: 220,
        antCount: 50,
        capacity: 256,
        scenario,
        script: [],
      });
      expect(r.lines).toHaveLength(3);
      const back = replayCommand(r.log);
      expect(back.code).toBe(0);
    }
  });

  it('replay rebuilds the run from the header alone', () => {
    const r = runCommand({ ...base, scenario: 'two-sources', ticks: 120, script: [] });
    expect(replayCommand(r.log).code).toBe(0);
  });

  it('replay refuses a log recorded against different data (data hash in the FLG1 header)', () => {
    const r = runCommand({ ...base, ticks: 120, script: [] });
    const view = new DataView(r.log.buffer, r.log.byteOffset);
    view.setUint32(12, view.getUint32(12, true) ^ 1, true); // dataHash field of the header
    const back = replayCommand(r.log);
    expect(back.code).toBe(2);
    expect(back.lines.join('\n')).toMatch(/data hash/);
  });

  it('rejects an unknown scenario', () => {
    expect(() => runCommand({ ...base, scenario: 'nope', script: [] })).toThrow(/nope/);
  });
});
