/** Scenario events `rain` and `vibration` (ADR-006 sections 9.1 and 9.2, M2-G). */
import { describe, expect, it } from 'vitest';
import { StateHasher } from './hash.ts';
import { createSim } from './sim.ts';
import { ScenarioEvents, eventsSection } from './events.ts';
import { RainState } from './water.ts';
import { EventKind, type RuntimeEvent } from './runtime/scenario.ts';
import { NestTable } from './nest.ts';
import { SoilGrid } from './soil.ts';
import { WorldTables } from './world.ts';
import { createScenarioSim } from './scenario.ts';

const base = { atTick: -1, whenWorkersAtLeast: 0, nutrient: 0, colony: 0, pile: null } as const;
const rain = (atTick: number, durationTicks: number, intensityQ8 = 256): RuntimeEvent => ({
  ...base,
  kind: EventKind.RAIN,
  atTick,
  durationTicks,
  intensityQ8,
});
const vibration = (atTick: number, nest: number): RuntimeEvent => ({
  ...base,
  kind: EventKind.VIBRATION,
  atTick,
  nest,
});

function setup(defs: RuntimeEvent[]) {
  const sim = createSim({ seed: 1, capacity: 16 });
  const tables = new WorldTables(100 * 256, 100 * 256, 2);
  const nests = new NestTable(tables, new SoilGrid(2, 64, 32));
  const state = new RainState();
  const events = new ScenarioEvents(
    defs,
    { tables, nests, ants: sim.world.ants },
    {
      rain: state,
      rainCheckTicks: 20,
    },
  );
  const log: string[] = [];
  events.onRainStart = (t) => log.push(`start@${t}`);
  events.onRainCheck = (t) => log.push(`check@${t}`);
  events.onVibration = (nest, t) => log.push(`vib${nest}@${t}`);
  return { events, state, log, tables };
}

describe('rain events', () => {
  it('sets the rain state, checks at start and every check period, ends on time', () => {
    const { events, state, log } = setup([rain(5, 50)]);
    for (let t = 0; t < 80; t++) {
      events.update(t);
      if (t === 4) expect(state.active).toBe(0);
      if (t === 5) expect(state.active).toBe(1);
      if (t === 54) expect(state.active).toBe(1);
      if (t === 55) expect(state.active).toBe(0);
    }
    expect(log).toEqual(['start@5', 'check@25', 'check@45']);
    expect(state.endTick).toBe(55);
    expect(state.intensityQ8).toBe(256);
  });

  it('a second rain during a rain extends it', () => {
    const { events, state } = setup([rain(5, 50), rain(30, 100, 128)]);
    for (let t = 0; t < 40; t++) events.update(t);
    expect(state.active).toBe(1);
    expect(state.endTick).toBe(130);
    expect(state.startTick).toBe(5);
  });

  it('vibration calls its hook with the nest row, and neither kind adds a pile', () => {
    const { events, log, tables } = setup([vibration(3, 1), rain(4, 10)]);
    for (let t = 0; t < 10; t++) events.update(t);
    expect(log[0]).toBe('vib1@3');
    expect(tables.pileCount).toBe(0);
  });

  it('is hashed only when asked, and read back', () => {
    const a = setup([rain(5, 50)]);
    for (let t = 0; t < 10; t++) a.events.update(t);
    const withRain = eventsSection(a.events, a.state);
    const plain = eventsSection(a.events);
    expect(withRain.wordCount(undefined as never)).toBe(plain.wordCount(undefined as never) + 4);
    const h1 = new StateHasher();
    withRain.write(h1, undefined as never);
    const b = setup([rain(5, 50)]);
    const h2 = new StateHasher();
    eventsSection(b.events, b.state).write(h2, undefined as never);
    expect([...h1.lanes()]).not.toEqual([...h2.lanes()]);
    // read back what was written
    const words: number[] = [];
    withRain.write(
      { word: (w: number) => words.push(w), bytes: () => undefined } as never,
      undefined as never,
    );
    let k = 0;
    eventsSection(b.events, b.state).read(
      { word: () => words[k++] as number, bytes: () => undefined } as never,
      undefined as never,
    );
    expect(b.events.next).toBe(a.events.next);
    expect(b.state.active).toBe(1);
    expect(b.state.endTick).toBe(55);
  });
});

describe('rain in a scenario', () => {
  it('m2-rain-collapse starts raining at its event tick', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm2-rain-collapse' });
    expect(c.living?.rain).not.toBeNull();
    for (let t = 0; t < 99; t++) c.sim.step();
    expect(c.living?.rain?.active).toBe(0);
    for (let t = 0; t < 3; t++) c.sim.step();
    expect(c.living?.rain?.active).toBe(1);
  });
});
