/**
 * Golden replay of the garden environment (ADR-012 section 8, E-ENV, Node leg): a committed FLG1
 * log of `env-golden` (garden terrain, rain on game day 1, brush strokes over the pond and the
 * paving) and its sidecar. A change of sim behaviour or env data changes the hash on purpose only:
 * regenerate with `pnpm golden:update:env` and report the change.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseScript, replayCommand, runCommand } from './run.ts';

vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../fixtures/golden/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('env-garden.flg.json', dir), 'utf8')) as {
  scenario: string;
  seed: number;
  ticks: number;
  antCount: number;
  capacity: number;
  finalHash: string;
};
const log = new Uint8Array(readFileSync(new URL('env-garden.flg', dir)));
const script = parseScript(
  JSON.parse(readFileSync(new URL('env-garden.script.json', dir), 'utf8')),
);
const options = {
  scenario: meta.scenario,
  seed: meta.seed,
  ticks: meta.ticks,
  antCount: meta.antCount,
  capacity: meta.capacity,
};

describe('golden replay (env-garden)', () => {
  it('replays from its header alone, every checkpoint matching, to the sidecar hash', () => {
    const r = replayCommand(log);
    expect(r.code).toBe(0);
    expect(r.lines.join('\n')).toContain(`final hash ${meta.finalHash}`);
  });

  it('running the script again reproduces the committed log byte for byte', () => {
    const r = runCommand({ ...options, script });
    expect(r.lines.at(-1)).toBe(`end ${meta.ticks} ${meta.finalHash}`);
    expect(Buffer.from(r.log).equals(Buffer.from(log))).toBe(true);
  });

  it('the run spans the rain (ticks 7,200 to 8,640) and strokes before and during it', () => {
    expect(meta.scenario).toBe('env-golden');
    expect(meta.ticks).toBeGreaterThan(8_640);
    const brushes = script.filter((i) => i.kind === 'brush').map((i) => i.tick);
    expect(brushes.some((t) => t < 7_200)).toBe(true);
    expect(brushes.some((t) => t >= 7_200 && t <= 8_640)).toBe(true);
  });

  it('without the brush strokes the final hash differs (the strokes are in the log)', () => {
    const r = runCommand({ ...options, script: script.filter((i) => i.kind !== 'brush') });
    expect(r.lines.at(-1)).not.toBe(`end ${meta.ticks} ${meta.finalHash}`);
  });
});
