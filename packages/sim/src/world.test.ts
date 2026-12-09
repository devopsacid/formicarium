import { describe, expect, it } from 'vitest';
import { getScenario, TUNING } from '@formicarium/data';
import { StateHasher, hex16 } from './hash.ts';
import { loadTuning } from './tuning.ts';
import { createScenarioSim } from './scenario.ts';
import { EntranceFlag, MAX_ENTRANCES, MAX_FOOD_PILES, WorldTables, worldSection } from './world.ts';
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
  it('rejects the 65th pile and the 65th entrance', () => {
    const w = new WorldTables(1, 1);
    for (let i = 0; i < MAX_FOOD_PILES; i++) w.addPile(0, 0, 0, 1, 1, 1);
    expect(() => w.addPile(0, 0, 0, 1, 1, 1)).toThrow(/64/);
    for (let i = 0; i < MAX_ENTRANCES; i++) w.addEntrance(0, 0, 0, 0);
    expect(() => w.addEntrance(0, 0, 0, 0)).toThrow(/64/);
    expect(MAX_ENTRANCES).toBe(64);
  });
  it('pileNear never rejects a point inside a pile disc and rejects most far points', () => {
    const w = new WorldTables(256_000, 128_000);
    w.addPile(10_000, 20_000, 0, 3000, 50, 200);
    w.addPile(250_000, 120_000, 0, 5000, 50, 200);
    w.addPile(-500, 300, 0, 2000, 50, 200); // disc partly off the map
    let far = 0;
    let rejected = 0;
    for (let x = -4000; x <= 262_000; x += 997) {
      for (let y = -4000; y <= 132_000; y += 991) {
        let inside = false;
        for (let p = 0; p < w.pileCount; p++) {
          const dx = x - (w.pileX[p] as number);
          const dy = y - (w.pileY[p] as number);
          const r = w.pileRadiusPu[p] as number;
          if (dx * dx + dy * dy <= r * r) inside = true;
        }
        const near = w.pileNear(x, y);
        if (inside) expect(near).toBe(true);
        else {
          far++;
          if (!near) rejected++;
        }
      }
    }
    expect(rejected / far).toBeGreaterThan(0.9);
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

describe('WorldTables format 2 (ADR-008 section a.5)', () => {
  const tables = () => new WorldTables(256_000, 256_000, 2);

  it('piles carry nutrient, food, an Amount64 stock, a cap and a Q8 renewal rate', () => {
    const w = tables();
    const i = w.addPile(10, 20, 0, 30, 5_000_000_000, 255, {
      nutrient: 1,
      food: 3,
      cap: 8_000_000_000,
      renewQ8: 4000,
    });
    expect(i).toBe(0);
    expect([w.pileNutrient[0], w.pileFood[0], w.pileRenewQ8[0]]).toEqual([1, 3, 4000]);
    expect(w.pileStock[0]).toBe(5_000_000_000); // beyond Int32: an exact Float64 integer
    expect(w.pileCap[0]).toBe(8_000_000_000);
    expect(w.pileAmount).toBe(w.pileStock); // the M0 name stays an alias of the stock
  });

  it('defaults to a sugar pile with cap = initial stock and no renewal', () => {
    const w = tables();
    w.addPile(0, 0, 0, 1, 70, 9);
    expect([w.pileNutrient[0], w.pileFood[0], w.pileCap[0], w.pileRenewQ8[0]]).toEqual([
      0, 0, 70, 0,
    ]);
  });

  it('renews every pile by renewQ8 x 10 >> 8 ng per call, up to its cap', () => {
    const w = tables();
    w.addPile(0, 0, 0, 1, 1000, 255, { cap: 1100, renewQ8: 256 * 4 }); // 4 ng per tick
    w.addPile(0, 0, 0, 1, 50, 255, { renewQ8: 0 });
    w.renewPiles();
    expect(w.pileStock[0]).toBe(1040);
    expect(w.pileStock[1]).toBe(50);
    w.renewPiles();
    w.renewPiles();
    expect(w.pileStock[0]).toBe(1100); // capped
  });

  it('cutNutrient empties and stops every pile of that nutrient only', () => {
    const w = tables();
    w.addPile(0, 0, 0, 1, 900, 255, { nutrient: 0, renewQ8: 100 });
    w.addPile(0, 0, 0, 1, 800, 255, { nutrient: 1, renewQ8: 100 });
    w.addPile(0, 0, 0, 1, 700, 255, { nutrient: 0, renewQ8: 100 });
    w.cutNutrient(0);
    expect(Array.from(w.pileStock.subarray(0, 3))).toEqual([0, 800, 0]);
    expect(Array.from(w.pileRenewQ8.subarray(0, 3))).toEqual([0, 100, 0]);
    w.renewPiles();
    expect(w.pileStock[0]).toBe(0);
  });

  it('the format-2 world section hashes the stock as two words, low first, and every new field', () => {
    const hashOf = (mutate: (w: WorldTables) => void) => {
      const w = tables();
      w.addPile(10, 20, 0, 30, 8_589_934_592 + 5, 255, {
        nutrient: 1,
        food: 2,
        cap: 17_179_869_184,
        renewQ8: 7,
      });
      w.addEntrance(1, 2, 0, 0);
      mutate(w);
      const section = worldSection(w);
      const h = new StateHasher();
      h.word(section.tag);
      h.word(section.wordCount({} as never));
      section.write(h, {} as never);
      const lanes = h.lanes();
      return `${lanes[0]}:${lanes[1]}:${h.wordCount}`;
    };
    const base = hashOf(() => {});
    expect(
      hashOf((w) => void (w.pileStock[0] = (w.pileStock[0] as number) + 4_294_967_296)),
    ).not.toBe(base);
    expect(hashOf((w) => void (w.pileStock[0] = (w.pileStock[0] as number) + 1))).not.toBe(base);
    expect(hashOf((w) => void (w.pileCap[0] = (w.pileCap[0] as number) + 4_294_967_296))).not.toBe(
      base,
    );
    expect(hashOf((w) => void (w.pileCap[0] = (w.pileCap[0] as number) + 1))).not.toBe(base);
    expect(hashOf((w) => void (w.pileNutrient[0] = 0))).not.toBe(base);
    expect(hashOf((w) => void (w.pileFood[0] = 0))).not.toBe(base);
    expect(hashOf((w) => void (w.pileRenewQ8[0] = 8))).not.toBe(base);
    // ADR-006 section 12: per entrance row nest, cell x, flags and the mound accumulator
    expect(hashOf((w) => void (w.entranceNest[0] = 3))).not.toBe(base);
    expect(hashOf((w) => void (w.entranceCellX[0] = 9))).not.toBe(base);
    expect(hashOf((w) => void (w.entranceFlags[0] = EntranceFlag.SEALED))).not.toBe(base);
    expect(hashOf((w) => void (w.entranceMound[0] = 5))).not.toBe(base);
  });

  it('keeps the entrance rows of a nest: nest, cell, flags, mound', () => {
    const w = tables();
    const e = w.addEntrance(10, 20, 0, 1, {
      nest: 2,
      cellX: 40,
      flags: EntranceFlag.OPEN | EntranceFlag.MAIN,
    });
    expect(w.entranceNest[e]).toBe(2);
    expect(w.entranceCellX[e]).toBe(40);
    expect(w.entranceFlags[e]).toBe(5);
    expect(w.entranceMound[e]).toBe(0);
    const plain = w.addEntrance(1, 2, 0, 0);
    expect(w.entranceNest[plain]).toBe(255);
    expect(w.entranceFlags[plain]).toBe(0);
  });

  it('write then read restores every table (ADR-007 section 2.1)', () => {
    const src = tables();
    src.addPile(10, 20, 0, 30, 8_589_934_592 + 5, 255, {
      nutrient: 1,
      food: 2,
      cap: 17_179_869_184,
      renewQ8: 7,
    });
    src.addPile(1, 2, 0, 3, 4, 5);
    src.addEntrance(1, 2, 0, 1, { nest: 1, cellX: 7, flags: 5 });
    src.entranceMound[0] = 6;
    const words: number[] = [];
    const sec = worldSection(src);
    sec.write({ word: (v) => void words.push(v >>> 0), bytes: () => {} }, {} as never);
    expect(words.length).toBe(sec.wordCount({} as never));
    const dst = tables();
    let at = 0;
    worldSection(dst).read({ word: () => words[at++] as number, bytes: () => {} }, {} as never);
    expect(at).toBe(words.length);
    const again: number[] = [];
    worldSection(dst).write(
      { word: (v) => void again.push(v >>> 0), bytes: () => {} },
      {} as never,
    );
    expect(again).toEqual(words);
    expect(dst.entranceMound[0]).toBe(6);
    expect(dst.pileStock[0]).toBe(8_589_934_592 + 5);
  });

  it('format 1 (toy) keeps the M0 word layout: 4 + 6 per pile + 4 per entrance', () => {
    const w = new WorldTables(10, 10);
    w.addPile(1, 2, 0, 3, 4, 5);
    w.addEntrance(1, 1, 0, 0);
    expect(worldSection(w).wordCount({} as never)).toBe(4 + 6 + 4);
    const w2 = tables();
    w2.addPile(1, 2, 0, 3, 4, 5);
    w2.addEntrance(1, 1, 0, 0);
    expect(worldSection(w2).wordCount({} as never)).toBe(4 + 12 + 8);
  });
});
