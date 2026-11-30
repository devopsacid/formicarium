/** The contract functions of ADR-011 section 10.2: aggregate words 512..655 and the entity bits. */
import {
  AGGREGATE_WORDS,
  EntityFlag,
  readWarPanel,
  WarState as PanelState,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { writeAggregates } from '../aggregates.ts';
import { createScenarioSim } from '../scenario.ts';
import { Kind } from '../store.ts';
import { WarCol, WarTask, writeWarEntityBits } from './index.ts';

describe('war aggregates (layout 5)', () => {
  it('a war scenario fills the colony table and the war header', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'war-duel' });
    c.sim.run(100);
    const out = new Int32Array(AGGREGATE_WORDS);
    writeAggregates(c, out);
    const p = readWarPanel(out);
    expect(p.state).toBe(PanelState.RUNNING);
    expect(p.colonyCount).toBe(2);
    expect(p.playerColony).toBe(255);
    expect(p.winner).toBe(255);
    expect(p.maxTick).toBeGreaterThan(0);
    expect(p.colonies[0]?.alive).toBe(20);
    expect(p.colonies[1]?.startAnts).toBe(20);
    expect(p.colonies[0]?.control).toBe(2);
    expect(p.colonies[0]?.profileId).toBe(1);
    expect(out[512 + 16 * 2]).toBe(0); // rows beyond the colonies are zero
  });

  it('the player scenario reports control 1 and the player colony', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'war-symmetric' });
    c.sim.run(20);
    const out = new Int32Array(AGGREGATE_WORDS);
    writeAggregates(c, out);
    const p = readWarPanel(out);
    expect(p.playerColony).toBe(0);
    expect(p.colonies[0]?.control).toBe(1);
    expect(p.colonies[1]?.control).toBe(2);
  });

  it('a toy scenario leaves the war words zero', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy' });
    c.sim.run(20);
    const out = new Int32Array(AGGREGATE_WORDS);
    writeAggregates(c, out);
    expect(readWarPanel(out).state).toBe(PanelState.NONE);
    expect(out.subarray(512, 656).every((v) => v === 0)).toBe(true);
  });

  it('a layout-4 sized buffer is left alone', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'war-duel' });
    c.sim.run(5);
    const out = new Int32Array(512);
    expect(() => writeAggregates(c, out)).not.toThrow();
  });
});

describe('writeWarEntityBits', () => {
  it('flags fighters and the injured, shows corpses and carriers with existing codes', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'war-duel' });
    c.sim.run(3);
    const cols = c.sim.world.ants.cols;
    cols.task[0] = WarTask.FIGHT;
    cols.injury[1] = 1;
    cols.kind[2] = Kind.CORPSE;
    cols.task[3] = WarTask.CARRY;
    cols.carriedType[3] = 4;
    cols.task[4] = WarTask.RESPOND;
    const n = 6;
    const flags = new Uint8Array(n).fill(EntityFlag.ALIVE);
    const visual = new Uint8Array(n);
    const carried = new Uint8Array(n);
    writeWarEntityBits(c, flags, visual, carried, n);
    expect(flags[0]! & EntityFlag.FIGHTING).toBeTruthy();
    expect(flags[1]! & EntityFlag.INJURED).toBeTruthy();
    expect(visual[2]).toBe(0x50); // CORPSE / FRESH
    expect(visual[3]).toBe(0x03); // WORKER / CARRYING_PREY
    expect(carried[3]).toBe(4);
    expect(visual[4]).toBe(0x09); // WORKER / GUARD
    expect(c.war?.state.get(0, WarCol.ALIVE)).toBeGreaterThanOrEqual(0);
  });

  it('does nothing for a toy scenario', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy' });
    const flags = new Uint8Array(4).fill(1);
    writeWarEntityBits(c, flags, new Uint8Array(4), new Uint8Array(4), 4);
    expect(Array.from(flags)).toEqual([1, 1, 1, 1]);
  });
});
