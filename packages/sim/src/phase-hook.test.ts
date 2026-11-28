import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import { TICK_PHASES } from './scheduler.ts';

describe('phase hook', () => {
  it('is called around every phase in order, once per tick, and does not change the hash', () => {
    const calls: string[] = [];
    const a = createSim({ seed: 1, capacity: 8 });
    a.phaseHook = (phase, begin) => calls.push(`${begin ? '+' : '-'}${TICK_PHASES[phase]}`);
    a.step();
    expect(calls).toHaveLength(TICK_PHASES.length * 2);
    expect(calls.slice(0, 4)).toEqual(['+intents', '-intents', '+env', '-env']);
    expect(calls.at(-1)).toBe('-publish');
    const b = createSim({ seed: 1, capacity: 8 });
    b.step();
    expect(Array.from(a.hash())).toEqual(Array.from(b.hash()));
  });
});
