import { describe, expect, it } from 'vitest';
import { getScenario, TUNING } from '@formicarium/data';
import { hex16 } from './hash.ts';
import { loadTuning } from './tuning.ts';
import { createScenarioSim } from './scenario.ts';
import { MAX_ENTRANCES, MAX_FOOD_PILES, WorldTables } from './world.ts';
import { float32Bits } from './detmath/evap.ts';
import { Flag } from './store.ts';

describe('loadTuning', () => {
  const rt = loadTuning(TUNING);
  it('converts half-lives to ticks and builds the evaporation tables (ADR-002 test vector)', () => {
    expect(rt.fields.foodTrail.halfLifeTicks).toBe(2400);
    expect(rt.fields.home.halfLifeTicks).toBe(12_000);
    expect(rt.fields.noEntry.halfLifeTicks).toBe(1800);
    expect(float32Bits(rt.fields.foodTrail.evap.k)).toBe(0x3f7fed13);
  });
  it('converts speed to 1/4096 cm per tick and probabilities to Q16', () => {
    expect(rt.ant.speedUnits).toBe(1229);
    expect(rt.ant.idleLeaveQ16).toBe(Math.round(0.01 * 65536));
    expect(rt.ant.searchMaxTicks).toBe(TUNING.ant.searchMaxS * 10);
    expect(rt.ant.entranceRadiusPu).toBe(Math.round(TUNING.ant.entranceRadiusCm * 256));
  });
  it('stores field values as float32', () => {
    expect(rt.fields.foodTrail.floor).toBe(Math.fround(TUNING.fields.types.foodTrail.floorUnits));
  });
  it('indexes field types by protocol type id', () => {
    expect(rt.fieldTypeIds).toEqual([0, 1, 4]);
  });
});

describe('WorldTables', () => {
  it('stores piles and entrances as table rows', () => {
    const w = new WorldTables(256_000, 256_000);
    expect(w.addPile(1000, 2000, 0, 3000, 50, 200)).toBe(0);
    expect(w.addPile(5, 6, 0, 7, 8, 9)).toBe(1);
    expect(w.addEntrance(10, 20, 0, 0)).toBe(0);
    expect([w.pileCount, w.entranceCount]).toEqual([2, 1]);
    expect(w.pileAmount[0]).toBe(50);
    expect(w.foodRemaining()).toBe(58);
  });
  it('rejects the 65th pile and the 17th entrance', () => {
    const w = new WorldTables(1, 1);
    for (let i = 0; i < MAX_FOOD_PILES; i++) w.addPile(0, 0, 0, 1, 1, 1);
    expect(() => w.addPile(0, 0, 0, 1, 1, 1)).toThrow(/64/);
    for (let i = 0; i < MAX_ENTRANCES; i++) w.addEntrance(0, 0, 0, 0);
    expect(() => w.addEntrance(0, 0, 0, 0)).toThrow(/16/);
  });
  it('takeFromPile hands out at most the remainder', () => {
    const w = new WorldTables(1, 1);
    w.addPile(0, 0, 0, 1, 5, 255);
    expect(w.takeFromPile(0, 3)).toBe(3);
    expect(w.takeFromPile(0, 3)).toBe(2);
    expect(w.takeFromPile(0, 3)).toBe(0);
    expect(w.pileAmount[0]).toBe(0);
  });
});

describe('scenario loading', () => {
  it('builds the trail-toy world from data (cm to pu) and spawns the initial ants at the entrance', () => {
    const colony = createScenarioSim({ seed: 1, scenario: 'trail-toy' });
    const sc = getScenario('trail-toy');
    const t = colony.tables;
    expect(t.widthPu).toBe(1000 * 256);
    expect(t.pileCount).toBe(sc.foodPiles.length);
    expect(t.pileX[0]).toBe(sc.foodPiles[0]!.xCm * 256);
    expect(t.pileRadiusPu[0]).toBe(sc.foodPiles[0]!.radiusCm * 256);
    expect(t.entranceCount).toBe(1);
    colony.sim.step(); // spawns are committed at the end of the first tick
    const a = colony.sim.world.ants;
    expect(a.liveCount).toBe(sc.antCount);
    expect(a.cols.posX[0]).toBe(sc.entrances[0]!.xCm * 256);
    expect(a.cols.flags[0]! & Flag.ALIVE).toBe(Flag.ALIVE);
    expect(a.cols.speed[0]).toBe(1229);
  });

  it('antCount and capacity can be overridden; scatter spawns spread around the entrance', () => {
    const colony = createScenarioSim({
      seed: 2,
      scenario: 'bench-20k',
      antCount: 500,
      capacity: 1024,
    });
    colony.sim.step();
    expect(colony.sim.world.ants.capacity).toBe(1024);
    expect(colony.sim.world.ants.liveCount).toBe(500);
    const { posX, posY, task } = colony.sim.world.ants.cols;
    let far = 0;
    for (let i = 0; i < 500; i++) {
      expect(task[i]).toBe(1);
      const dx = posX[i]! - 1000 * 256;
      const dy = posY[i]! - 1000 * 256;
      if (dx * dx + dy * dy > 25_600 * 25_600) far++;
    }
    expect(far).toBeGreaterThan(300);
  });

  it('spawns more than the default spawn queue holds (no silent rejection)', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy', antCount: 6000, capacity: 8192 });
    c.sim.step();
    expect(c.sim.world.ants.liveCount).toBe(6000);
    expect(c.sim.world.ants.spawnsRejected).toBe(0);
  });

  it('is deterministic and the world section is part of the state hash', () => {
    const hash = (seed: number, amount?: number) => {
      const c = createScenarioSim({ seed, scenario: 'trail-toy', antCount: 50 });
      if (amount !== undefined) c.tables.pileAmount[0] = amount;
      c.sim.run(30);
      return hex16(c.sim.hash()[0]!, c.sim.hash()[1]!);
    };
    expect(hash(1)).toBe(hash(1));
    expect(hash(1)).not.toBe(hash(2));
    expect(hash(1, 1)).not.toBe(hash(1));
  });

  it('carries a non-zero data hash', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy', antCount: 1 });
    expect(c.sim.world.dataHash).not.toBe(0);
  });

  it('rejects unknown scenarios', () => {
    expect(() => createScenarioSim({ seed: 1, scenario: 'nope' })).toThrow(/nope/);
  });
});
