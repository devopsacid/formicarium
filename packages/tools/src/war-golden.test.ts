/**
 * Golden replay of the war (ADR-011 G4, Node leg): a committed FLG1 log of `war-duel` and its
 * sidecar. A change of sim behaviour or war data changes the hash on purpose only: regenerate with
 * `pnpm golden:update:war` and report the change.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { replayCommand, runCommand } from './run.ts';

vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../fixtures/golden/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('war-duel.flg.json', dir), 'utf8')) as {
  scenario: string;
  seed: number;
  ticks: number;
  antCount: number;
  capacity: number;
  finalHash: string;
};
const log = new Uint8Array(readFileSync(new URL('war-duel.flg', dir)));

describe('golden replay (war-duel)', () => {
  it('replays from its header alone, every checkpoint matching, to the sidecar hash', () => {
    const r = replayCommand(log);
    expect(r.code).toBe(0);
    expect(r.lines.join('\n')).toContain(`final hash ${meta.finalHash}`);
  });
  it('running the scenario again reproduces the committed log byte for byte', () => {
    const r = runCommand({
      scenario: meta.scenario,
      seed: meta.seed,
      ticks: meta.ticks,
      antCount: meta.antCount,
      capacity: meta.capacity,
      script: [],
    });
    expect(r.lines.at(-1)).toBe(`end ${meta.ticks} ${meta.finalHash}`);
    expect(Buffer.from(r.log).equals(Buffer.from(log))).toBe(true);
  });
});
