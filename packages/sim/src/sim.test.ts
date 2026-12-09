import { describe, expect, it } from 'vitest';
import type { Intent } from '@formicarium/protocol';
import { SIM_ENTITY_LAYOUT_VERSION } from './layout-version.ts';
import { createSim, HashTag, type Sim, type TickPhase } from './sim.ts';
import { TICK_PHASES } from './scheduler.ts';
import { SystemId } from './rng.ts';
import { hex16 } from './hash.ts';
import { installToyWalk, spawnToyAnts } from './toy-walk.ts';

function toySim(seed = 1, ants = 100, capacity = 256): Sim {
  const sim = createSim({ seed, capacity });
  installToyWalk(sim);
  spawnToyAnts(sim, ants);
  return sim;
}
const speed = (tick: number, seq: number, level: 1 | 3 | 10): Intent => ({
  kind: 'speed',
  level,
  tick,
  seq,
});
const focus = (tick: number, seq: number): Intent => ({
  kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick, seq,
}); // prettier-ignore
const hashOf = (sim: Sim) => hex16(sim.hash()[0]!, sim.hash()[1]!);

describe('createSim', () => {
  it('defaults to capacity 32768 and tick 0', () => {
    const sim = createSim({ seed: 7 });
    expect(sim.world.ants.capacity).toBe(32_768);
    expect(sim.nextTick).toBe(0);
    expect(sim.world.seed).toBe(7);
    expect(sim.world.reducedDetail).toBe(false);
  });

  it('rejects an invalid capacity', () => {
    expect(() => createSim({ seed: 1, capacity: 0 })).toThrow();
    expect(() => createSim({ seed: 1, capacity: 262_145 })).toThrow();
  });
});

describe('phases', () => {
  it('runs registered systems in phase order, then registration order', () => {
    const sim = createSim({ seed: 1 });
    const calls: string[] = [];
    // register in a scrambled order
    for (const phase of [...TICK_PHASES].reverse()) {
      for (const tag of ['a', 'b']) {
        sim.register(phase as TickPhase, {
          id: SystemId.ENV,
          run: () => void calls.push(`${phase}:${tag}`),
        });
      }
    }
    sim.step();
    const expected = TICK_PHASES.flatMap((p) => [`${p}:a`, `${p}:b`]);
    expect(calls).toEqual(expected);
  });

  it('passes the tick context and advances nextTick', () => {
    const sim = createSim({ seed: 9 });
    const seen: number[] = [];
    sim.register('movement', {
      id: SystemId.MOVEMENT,
      run: (ctx) => {
        seen.push(ctx.tick);
        expect(ctx.seed).toBe(9);
        expect(ctx.reducedDetail).toBe(false);
      },
    });
    sim.step();
    sim.step();
    sim.step();
    expect(seen).toEqual([0, 1, 2]);
    expect(sim.nextTick).toBe(3);
  });

  it('refuses registration after the first step', () => {
    const sim = createSim({ seed: 1 });
    sim.step();
    expect(() => sim.register('env', { id: SystemId.ENV, run: () => {} })).toThrow();
    expect(() =>
      sim.registerHashSection({ tag: 99, wordCount: () => 0, write: () => {} }),
    ).toThrow();
  });

  it('commits structural changes after population and before publish', () => {
    const sim = createSim({ seed: 1, capacity: 16 });
    const live: number[] = [];
    sim.register('population', {
      id: SystemId.POPULATION,
      run: (_c, w) => void live.push(w.ants.liveCount),
    });
    sim.register('publish', {
      id: SystemId.SPAWN,
      run: (_c, w) => void live.push(w.ants.liveCount),
    });
    sim.world.ants.spawn(1, 0, 0, 0, 0, 0, 0);
    sim.step();
    expect(live).toEqual([0, 1]); // births of tick t are visible in publish of tick t
  });
});

describe('determinism', () => {
  it('same seed gives the same hash, a different seed a different one', () => {
    const a = toySim(1);
    const b = toySim(1);
    const c = toySim(2);
    for (let t = 0; t < 300; t++) {
      a.step();
      b.step();
      c.step();
    }
    expect(hashOf(a)).toBe(hashOf(b));
    expect(hashOf(a)).not.toBe(hashOf(c));
    expect(hashOf(a)).toMatch(/^[0-9a-f]{16}$/);
  });

  it('batching does not matter and the hash evolves every tick', () => {
    const a = toySim();
    const b = toySim();
    const seen = new Set<string>();
    for (let t = 0; t < 120; t++) {
      a.step();
      seen.add(hashOf(a));
    }
    b.run(120);
    expect(hashOf(a)).toBe(hashOf(b));
    expect(seen.size).toBe(120);
  });

  it('hash does not depend on capacity while nothing is rejected', () => {
    const a = toySim(1, 50, 64);
    const b = toySim(1, 50, 4096);
    a.run(150);
    b.run(150);
    expect(hashOf(a)).toBe(hashOf(b));
  });

  it('hashing is read-only', () => {
    const a = toySim();
    const b = toySim();
    for (let t = 0; t < 50; t++) {
      a.step();
      a.hash();
      b.step();
    }
    expect(hashOf(a)).toBe(hashOf(b));
  });

  it('the header covers tick, seed, layout version, data hash, detail flag and focus', () => {
    const base = createSim({ seed: 1 });
    const h0 = hashOf(base);
    expect(hashOf(createSim({ seed: 2 }))).not.toBe(h0);
    expect(hashOf(createSim({ seed: 1, dataHash: 5 }))).not.toBe(h0);
    const stepped = createSim({ seed: 1 });
    stepped.step();
    expect(hashOf(stepped)).not.toBe(h0);
    expect(SIM_ENTITY_LAYOUT_VERSION).toBe(3);
    expect(hashOf(createSim({ seed: 1 }))).toBe(h0);
  });

  it('custom hash sections extend the stream in tag order, and their words must match the count', () => {
    const mk = (value: number) => {
      const sim = createSim({ seed: 1 });
      sim.registerHashSection({
        tag: HashTag.WORLD,
        wordCount: () => 1,
        write: (h) => h.word(value),
      });
      return sim;
    };
    expect(hashOf(mk(1))).not.toBe(hashOf(mk(2)));
    expect(hashOf(mk(1))).toBe(hashOf(mk(1)));
    expect(hashOf(mk(1))).not.toBe(hashOf(createSim({ seed: 1 })));
    const bad = createSim({ seed: 1 });
    bad.registerHashSection({ tag: HashTag.WORLD, wordCount: () => 2, write: (h) => h.word(1) });
    expect(() => bad.hash()).toThrow();
  });
});

describe('checkpoints', () => {
  it('fire after ticks 99, 199, ... with the hash of that moment', () => {
    const sim = toySim();
    const got: Array<[number, string]> = [];
    sim.onCheckpoint = (tick, a, b) => void got.push([tick, hex16(a, b)]);
    sim.run(250);
    expect(got.map((g) => g[0])).toEqual([99, 199]);
    const again = toySim();
    again.run(100);
    expect(got[0]![1]).toBe(hashOf(again));
    expect(sim.lastCheckpoint.tick).toBe(199);
    expect(hex16(sim.lastCheckpoint.hashA, sim.lastCheckpoint.hashB)).toBe(got[1]![1]);
  });
});

describe('intents', () => {
  it('rejects intents stamped for a tick that already ran', () => {
    const sim = createSim({ seed: 1 });
    sim.run(5);
    expect(sim.applyIntent(speed(4, 1, 3))).toBe(false);
    expect(sim.applyIntent(speed(5, 2, 3))).toBe(true);
    expect(sim.stats.intentsRejected).toBe(1);
  });

  it('applies intents of the current tick in seq order, regardless of arrival order', () => {
    const sim = createSim({ seed: 1 });
    const order: number[] = [];
    sim.setIntentHandler('brush', (i) => void order.push(i.seq));
    const brush = (tick: number, seq: number): Intent => ({
      kind: 'brush', pheromone: 0, colony: 0, layer: 0, strength: 10, radiusCells: 1,
      points: new Int32Array([0, 0]), tick, seq,
    }); // prettier-ignore
    sim.applyIntent(brush(2, 9));
    sim.applyIntent(brush(1, 5));
    sim.applyIntent(brush(1, 3));
    sim.applyIntent(brush(2, 4));
    sim.applyIntent(brush(1, 4));
    sim.run(3);
    expect(order).toEqual([3, 4, 5, 4, 9]);
    expect(sim.stats.intentsApplied).toBe(5);
  });

  it('may be preloaded far in the future, as a replay does', () => {
    const sim = createSim({ seed: 1 });
    sim.applyIntent(speed(500, 1, 10));
    sim.run(500);
    expect(sim.world.reducedDetail).toBe(false);
    sim.step();
    expect(sim.world.reducedDetail).toBe(true);
  });

  it('speed sets reducedDetail only for level 10; focus sets the rectangle; pause is inert', () => {
    const sim = createSim({ seed: 1 });
    sim.applyIntent(speed(0, 1, 3));
    sim.applyIntent({ kind: 'pause', paused: true, tick: 0, seq: 2 });
    sim.step();
    expect(sim.world.reducedDetail).toBe(false);
    sim.applyIntent(speed(1, 3, 10));
    sim.applyIntent({ kind: 'focus', layer: 0, cx0: 1, cy0: 2, cx1: 3, cy1: 4, tick: 1, seq: 4 });
    sim.step();
    expect(sim.world.reducedDetail).toBe(true);
    expect(sim.world.focus).toEqual({ layer: 0, cx0: 1, cy0: 2, cx1: 3, cy1: 4 });
    sim.applyIntent(speed(2, 5, 1));
    sim.step();
    expect(sim.world.reducedDetail).toBe(false);
  });

  it('systems see the reduced-detail flag set by an intent of the same tick', () => {
    const sim = createSim({ seed: 1 });
    let seen = false;
    sim.register('decision', {
      id: SystemId.DECISION,
      run: (ctx) => void (seen = ctx.reducedDetail),
    });
    sim.applyIntent(speed(0, 1, 10));
    sim.step();
    expect(seen).toBe(true);
  });

  it('brush without a handler is ignored but counted', () => {
    const sim = createSim({ seed: 1 });
    sim.applyIntent({
      kind: 'brush', pheromone: 0, colony: 0, layer: 0, strength: 1, radiusCells: 1,
      points: new Int32Array([1, 1]), tick: 0, seq: 1,
    }); // prettier-ignore
    sim.step();
    expect(sim.stats.intentsApplied).toBe(1);
  });
});

describe('speed levels', () => {
  it('1x and 3x give bit-identical states for the same intents (speed is pacing)', () => {
    const a = toySim();
    const b = toySim();
    a.applyIntent(speed(0, 1, 1));
    a.applyIntent(focus(20, 2));
    b.applyIntent(speed(0, 1, 3));
    b.applyIntent(focus(20, 2));
    b.applyIntent(speed(50, 3, 1));
    b.applyIntent({ kind: 'pause', paused: true, tick: 60, seq: 4 });
    a.applyIntent({ kind: 'pause', paused: true, tick: 60, seq: 4 });
    a.applyIntent(speed(50, 3, 3));
    a.run(300);
    b.run(300);
    expect(hashOf(a)).toBe(hashOf(b));
  });

  it('10x changes the state by design; switching 1x to 10x to 1x replays exactly', () => {
    const plain = toySim();
    const fast = toySim();
    const script: Intent[] = [focus(10, 1), speed(10, 2, 10), speed(150, 3, 1)];
    for (const i of script) fast.applyIntent(i);
    plain.run(400);
    fast.run(400);
    expect(hashOf(plain)).not.toBe(hashOf(fast));
    const again = toySim();
    for (const i of script) again.applyIntent(i);
    again.run(400);
    expect(hashOf(again)).toBe(hashOf(fast));
  });

  it('far agents step five times less often at 10x', () => {
    const sim = toySim(1, 120, 256);
    sim.applyIntent(focus(0, 1));
    sim.applyIntent(speed(0, 2, 10));
    let steps = 0;
    let nearSteps = 0;
    sim.register('movement', {
      id: SystemId.MOVEMENT,
      run: (ctx, w) => {
        const { stepDt, posX, posY, flags } = w.ants.cols;
        for (let i = 0; i < w.ants.hwm; i++) {
          if (stepDt[i] === 0) continue;
          steps++;
          if (!(flags[i]! & 4)) nearSteps++;
        }
        void ctx;
        void posX;
        void posY;
      },
    });
    sim.run(100);
    const { flags } = sim.world.ants.cols;
    let far = 0;
    for (let i = 0; i < sim.world.ants.hwm; i++) if (flags[i]! & 4) far++;
    expect(far).toBeGreaterThan(10);
    expect(far).toBeLessThan(120);
    // far entities contribute about 1/5 of a step per tick
    const nearCount = 120 - far;
    expect(steps - nearSteps).toBeLessThan(far * 100 * 0.3);
    expect(nearSteps).toBeGreaterThan(nearCount * 80);
  });
});

describe('capacity', () => {
  it('counts rejected spawns in stats and keeps running', () => {
    const sim = createSim({ seed: 1, capacity: 8 });
    for (let i = 0; i < 12; i++) sim.world.ants.spawn(1, 0, 0, 0, 0, 0, 0);
    sim.step();
    expect(sim.world.ants.liveCount).toBe(8);
    expect(sim.stats.spawnsRejected).toBe(4);
  });
});
