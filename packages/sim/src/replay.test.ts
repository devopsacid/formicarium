import { describe, expect, it } from 'vitest';
import { LogKind, type Intent } from '@formicarium/protocol';
import { createSim, type Sim } from './sim.ts';
import { recordRun, replayLog } from './replay.ts';
import { InputLogWriter, readInputLog } from './input-log.ts';
import { installToyWalk, spawnToyAnts } from './toy-walk.ts';

function make(seed = 5): Sim {
  const sim = createSim({ seed, capacity: 256 });
  installToyWalk(sim);
  spawnToyAnts(sim, 120);
  return sim;
}
const script: Intent[] = [
  { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick: 30, seq: 1 },
  { kind: 'speed', level: 10, tick: 30, seq: 2 },
  { kind: 'speed', level: 1, tick: 250, seq: 3 },
  { kind: 'pause', paused: true, tick: 260, seq: 4 },
];

describe('recordRun and replayLog', () => {
  it('records a checkpoint every 100 ticks, intents before their tick checkpoint, and an end record', () => {
    const log = readInputLog(recordRun(make(), { ticks: 350, intents: script }));
    const name = (k: string | number) =>
      k === LogKind.Checkpoint ? 'checkpoint' : k === LogKind.End ? 'end' : k;
    const kinds = log.records.map((r) => `${name(r.kind)}@${r.tick}`);
    expect(kinds).toEqual([
      'focus@30', 'speed@30', 'checkpoint@99', 'checkpoint@199', 'speed@250', 'pause@260',
      'checkpoint@299', 'end@350',
    ]); // prettier-ignore
  });

  it('same seed and same log give the same recording twice', () => {
    const a = recordRun(make(), { ticks: 350, intents: script });
    const b = recordRun(make(), { ticks: 350, intents: script });
    expect(b).toEqual(a);
  });

  it('replays a recording including a 1x to 10x to 1x switch', () => {
    const bytes = recordRun(make(), { ticks: 350, intents: script });
    const result = replayLog(bytes, () => make());
    expect(result).toMatchObject({ ok: true, checkpointsChecked: 4, endTick: 350 });
  });

  it('a different 10x script gives different checkpoints', () => {
    const a = readInputLog(recordRun(make(), { ticks: 200, intents: script }));
    const b = readInputLog(recordRun(make(), { ticks: 200, intents: [] }));
    const hashes = (l: typeof a) =>
      l.records
        .filter((r) => r.kind === LogKind.Checkpoint)
        .map((r) => (r as { hashA: number }).hashA);
    expect(hashes(a)[1]).not.toBe(hashes(b)[1]);
  });

  it('a tampered intent fails replay at the first diverging checkpoint', () => {
    const bytes = recordRun(make(), { ticks: 350, intents: script });
    const tampered = bytes.slice();
    // record 1 is speed@30 (level byte): header 44 + focus record (12 + 12) + 12 header bytes
    const levelOffset = 44 + 24 + 12;
    expect(tampered[levelOffset]).toBe(10);
    tampered[levelOffset] = 3; // 10x -> 3x: no reduced detail any more
    const result = replayLog(tampered, () => make());
    expect(result.ok).toBe(false);
    expect(result.divergedAtTick).toBe(99);
    expect(result.expected).toMatch(/^[0-9a-f]{16}$/);
    expect(result.actual).toMatch(/^[0-9a-f]{16}$/);
    expect(result.expected).not.toBe(result.actual);
  });

  it('a tampered checkpoint fails and names its tick', () => {
    const bytes = recordRun(make(), { ticks: 350, intents: script });
    const log = readInputLog(bytes);
    const w = new InputLogWriter(log.header);
    for (const r of log.records) {
      if (r.kind === LogKind.Checkpoint)
        w.appendCheckpoint(r.tick, r.tick === 199 ? r.hashA ^ 1 : r.hashA, r.hashB);
      else if (r.kind === LogKind.End) w.appendEnd(r.tick, r.hashA, r.hashB);
      else w.appendIntent(r);
    }
    const result = replayLog(w.finish(), () => make());
    expect(result).toMatchObject({ ok: false, divergedAtTick: 199 });
  });

  it('a wrong seed in the header fails', () => {
    const bytes = recordRun(make(5), { ticks: 120, intents: [] });
    const result = replayLog(bytes, () => make(6));
    expect(result.ok).toBe(false);
  });

  it('refuses logs that start from a saved state', () => {
    const w = new InputLogWriter({
      seed: 5,
      dataHash: 0,
      capacity: 256,
      antCount: 0,
      scenario: '',
      startTick: 100,
      startHashA: 1,
      startHashB: 2,
    });
    w.appendEnd(100, 1, 2);
    expect(() => replayLog(w.finish(), () => make())).toThrow(/startTick/);
  });
});

describe('finalHash and finishWithEnd', () => {
  it('replayLog reports the final hash, equal to the end record', () => {
    const bytes = recordRun(make(), { ticks: 250, intents: script });
    const log = readInputLog(bytes);
    const end = log.records.at(-1) as { hashA: number; hashB: number };
    const result = replayLog(bytes, () => make());
    expect(result.finalHash).toBe(
      (end.hashA >>> 0).toString(16).padStart(8, '0') +
        (end.hashB >>> 0).toString(16).padStart(8, '0'),
    );
  });

  it('finishWithEnd closes a copy and leaves the writer open', () => {
    const w = new InputLogWriter({ seed: 1, dataHash: 2, capacity: 16, antCount: 0, scenario: '' });
    w.appendIntent({ kind: 'speed', level: 3, tick: 0, seq: 1 });
    const closed = readInputLog(w.finishWithEnd(5, 7, 8));
    expect(closed.records.map((r) => r.kind)).toEqual(['speed', LogKind.End]);
    w.appendIntent({ kind: 'speed', level: 1, tick: 5, seq: 2 });
    const later = readInputLog(w.finishWithEnd(9, 1, 2));
    expect(later.records.map((r) => r.kind)).toEqual(['speed', 'speed', LogKind.End]);
    expect(w.finish().length).toBeLessThan(w.finishWithEnd(9, 1, 2).length); // still open
  });
});

describe('a log exported while paused at its last intent', () => {
  it('accepts an intent stamped at the end tick (queued, not yet applied) and replays ok', () => {
    const live = make();
    const w = new InputLogWriter({
      seed: 5,
      dataHash: 0,
      capacity: 256,
      antCount: 120,
      scenario: '',
    });
    for (let i = 0; i < 50; i++) live.step();
    const intent: Intent = {
      kind: 'focus',
      layer: 0,
      cx0: 0,
      cy0: 0,
      cx1: 0,
      cy1: 0,
      tick: live.nextTick,
      seq: 1,
    };
    expect(live.applyIntent(intent)).toBe(true);
    w.appendIntent(intent);
    const lanes = live.hash();
    const bytes = w.finishWithEnd(live.nextTick, lanes[0] as number, lanes[1] as number);
    const result = replayLog(bytes, () => make());
    expect(result).toMatchObject({ ok: true, endTick: 50 });
  });

  it('still rejects an intent stamped after the end tick', () => {
    const w = new InputLogWriter({
      seed: 5,
      dataHash: 0,
      capacity: 256,
      antCount: 120,
      scenario: '',
    });
    w.appendIntent({ kind: 'speed', level: 3, tick: 51, seq: 1 });
    expect(() => readInputLog(w.finishWithEnd(50, 1, 2))).toThrow(/after the end tick/);
  });
});

describe('replay hardening', () => {
  it('a recording cut short fails to replay instead of reporting ok', () => {
    const bytes = recordRun(make(), { ticks: 350, intents: script });
    expect(() => replayLog(bytes.subarray(0, bytes.length - 20), () => make())).toThrow(
      /end record/,
    );
    expect(() => replayLog(bytes.subarray(0, bytes.length - 8), () => make())).toThrow(/truncated/);
  });

  it('the log must end at the tick the replay reached: wrong end hash fails', () => {
    const bytes = recordRun(make(), { ticks: 120, intents: [] });
    const bad = bytes.slice();
    bad[bad.length - 1] = (bad[bad.length - 1] as number) ^ 1; // last byte of the end record's hash
    const r = replayLog(bad, () => make());
    expect(r.ok).toBe(false);
    expect(r.divergedAtTick).toBe(120);
  });
});
