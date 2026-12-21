/**
 * Golden replay of the predator world (ADR-015 section 10, lane PRED-S): a committed FLG1 log of
 * `env-predators` (garden terrain, 60 workers, the flag on) with a placed wolf spider, a placed
 * bird and a placed jumping spider, spans at 3x and 10x, and its sidecar. A change of predator
 * behaviour or data changes the hash on purpose only: regenerate with
 * `pnpm golden:update:predators` and report the change.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { WorldFlag, decodeLogHeader } from '@formicarium/protocol';
import { BirdWord, Counter, createScenarioSim, hex16 } from '@formicarium/sim';
import { parseScript, replayCommand, runCommand } from './run.ts';

vi.setConfig({ testTimeout: 180_000 });

const dir = new URL('../fixtures/golden/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('env-predators.flg.json', dir), 'utf8')) as {
  scenario: string;
  seed: number;
  ticks: number;
  antCount: number;
  capacity: number;
  finalHash: string;
  predators: boolean;
};
const log = new Uint8Array(readFileSync(new URL('env-predators.flg', dir)));
const script = parseScript(
  JSON.parse(readFileSync(new URL('env-predators.script.json', dir), 'utf8')),
);
const options = {
  scenario: meta.scenario,
  seed: meta.seed,
  ticks: meta.ticks,
  antCount: meta.antCount,
  capacity: meta.capacity,
  predators: true,
};

describe('golden replay (env-predators)', () => {
  it('the log header carries the predators world flag', () => {
    expect(meta.predators).toBe(true);
    expect(decodeLogHeader(log).header.worldFlags).toBe(WorldFlag.PREDATORS);
  });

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

  it('the run has a hunter kill and a bird catch, and spans 3x and 10x', () => {
    const c = createScenarioSim({ seed: meta.seed, scenario: meta.scenario, predators: true });
    for (const i of script) expect(c.sim.applyIntent(i)).toBe(true);
    c.sim.run(meta.ticks);
    const p = c.predators;
    expect(p).not.toBeNull();
    const w = (p as NonNullable<typeof p>).world;
    expect(w.counters[Counter.KILLS_HUNTER]).toBeGreaterThanOrEqual(1);
    expect(w.counters[Counter.KILLS_BIRD]).toBeGreaterThanOrEqual(1);
    expect(w.bird[BirdWord.EVENTS_CUM]).toBeGreaterThanOrEqual(1);
    const levels = script
      .filter((i) => i.kind === 'speed')
      .map((i) => (i as { level: number }).level);
    expect(levels).toContain(3);
    expect(levels).toContain(10);
    const l = c.sim.hash();
    expect(hex16(l[0] as number, l[1] as number)).toBe(meta.finalHash);
  });

  it('the same log read as a run without predators does not replay (the flag is part of the run)', () => {
    const r = runCommand({ ...options, predators: false, script: [] });
    expect(r.lines.at(-1)).not.toBe(`end ${meta.ticks} ${meta.finalHash}`);
  });
});
