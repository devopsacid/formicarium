/**
 * Golden replay (M0 exit gate, Node leg): a committed FLG1 log of the trail-toy scenario with
 * brush, speed, pause and focus intents, and its expected final hash. If the sim, data or
 * layout changes on purpose, regenerate with `pnpm golden:update` and review the hash change.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseScript, replayCommand, runCommand } from './run.ts';

// Whole-colony runs take seconds, and the test files run in parallel workers.
vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../fixtures/golden/', import.meta.url);
// the sidecar `fm run --log` writes next to the log
const meta = JSON.parse(readFileSync(new URL('trail-toy.flg.json', dir), 'utf8')) as {
  scenario: string;
  seed: number;
  ticks: number;
  antCount: number;
  capacity: number;
  finalHash: string;
};
const checkpoints = meta.ticks / 100 + 1; // one per 100 ticks plus the end record
const log = new Uint8Array(readFileSync(new URL('trail-toy.flg', dir)));
const script = parseScript(JSON.parse(readFileSync(new URL('trail-toy.script.json', dir), 'utf8')));
const options = {
  scenario: meta.scenario,
  seed: meta.seed,
  ticks: meta.ticks,
  antCount: meta.antCount,
  capacity: meta.capacity,
};

describe('golden replay (trail-toy)', () => {
  it('the committed log replays from its header alone with every checkpoint matching', () => {
    const r = replayCommand(log);
    expect(r.code).toBe(0);
    expect(r.lines.join('\n')).toContain(`${checkpoints} checkpoints, ${meta.ticks} ticks`);
  });

  it('running the script again reproduces the committed log byte for byte and the final hash', () => {
    const r = runCommand({ ...options, script });
    expect(r.lines.at(-1)).toBe(`end ${meta.ticks} ${meta.finalHash}`);
    expect(Buffer.from(r.log).equals(Buffer.from(log))).toBe(true);
  });

  it('the script exercises brush, speed, pause and focus intents', () => {
    const kinds = new Set(script.map((i) => i.kind));
    expect([...kinds].sort()).toEqual(['brush', 'focus', 'pause', 'speed']);
    expect(script.filter((i) => i.kind === 'speed' && i.level === 10).length).toBeGreaterThan(0);
  });

  it('1x and 3x give identical hashes (speed is pacing, not state)', () => {
    const without = script.filter((i) => i.kind !== 'speed');
    const at = (level: 1 | 3, offset: number) => [
      ...without,
      { kind: 'speed' as const, level, tick: 5, seq: 1000 + offset },
    ];
    const one = runCommand({ ...options, script: at(1, 1) });
    const three = runCommand({ ...options, script: at(3, 2) });
    expect(three.lines).toEqual(one.lines);
  });

  it('a 10x run differs from 1x (reduced detail) but replays to its own hash', () => {
    const without = script.filter((i) => i.kind !== 'speed');
    const tenX = runCommand({
      ...options,
      script: [...without, { kind: 'speed', level: 10, tick: 5, seq: 2000 }],
    });
    const oneX = runCommand({ ...options, script: without });
    expect(tenX.lines.at(-1)).not.toBe(oneX.lines.at(-1));
    const back = replayCommand(tenX.log);
    expect(back.code).toBe(0);
  });
});
