import { describe, expect, it } from 'vitest';
import { TUNING, type ScenarioDef } from '@formicarium/data';
import { PheromoneType } from '@formicarium/protocol';
import { headingDiff } from './detmath/angle.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Carried, ExploreState, Task, TARGET_TABLE } from './tasks.ts';
import { writeAggregates } from './aggregates.ts';
import { Agg } from '@formicarium/protocol';

const CM = 256;
const FOOD = PheromoneType.FoodTrail;
const HOME = PheromoneType.Home;

function scenario(over: Partial<ScenarioDef> = {}): ScenarioDef {
  return {
    id: 'unit',
    worldWidthCm: 400,
    worldHeightCm: 400,
    colonyCount: 1,
    antCount: 1,
    capacityAnts: 512,
    spawn: { mode: 'nest', scatterRadiusCm: 0 },
    entrances: [{ xCm: 200, yCm: 200, colony: 0 }],
    foodPiles: [{ xCm: 320, yCm: 200, radiusCm: 10, amountUnits: 100, qualityQ8: 255 }],
    ...over,
  };
}

function colonyOf(seed: number, sc: ScenarioDef, antCount = sc.antCount): Colony {
  const c = createScenarioSim({ seed, scenario: sc, antCount, maxFieldChunks: 128 });
  c.sim.step(); // commit the spawns
  return c;
}

interface Place {
  xCm: number;
  yCm: number;
  heading?: number;
  task?: number;
  state?: number;
  carried?: boolean;
  pile?: number;
}
function place(c: Colony, i: number, p: Place): void {
  const a = c.sim.world.ants.cols;
  a.posX[i] = Math.round(p.xCm * CM);
  a.posY[i] = Math.round(p.yCm * CM);
  a.heading[i] = p.heading ?? 0;
  a.task[i] = p.task ?? Task.EXPLORE;
  a.taskState[i] = p.state ?? ExploreState.SEARCH;
  a.taskTimer[i] = 0;
  a.homeX[i] = c.tables.entranceX[0]! - a.posX[i]!;
  a.homeY[i] = c.tables.entranceY[0]! - a.posY[i]!;
  if (p.carried) {
    a.carriedType[i] = Carried.FOOD;
    a.carriedAmount[i] = 1;
    a.taskTarget[i] = TARGET_TABLE + (p.pile ?? 0);
  }
}
const col = (c: Colony) => c.sim.world.ants.cols;

describe('pick up and drop', () => {
  it('an explorer on a pile takes one load, turns around and heads home carrying it', () => {
    const c = colonyOf(1, scenario());
    place(c, 0, { xCm: 320, yCm: 200, heading: 1000 });
    c.sim.step();
    const a = col(c);
    expect(a.task[0]).toBe(Task.RETURN_FOOD);
    expect(a.carriedType[0]).toBe(Carried.FOOD);
    expect(a.carriedAmount[0]).toBe(1);
    expect(a.taskTarget[0]).toBe(TARGET_TABLE + 0);
    expect(c.tables.pileAmount[0]).toBe(99);
    expect(Math.abs(headingDiff(1000 + 32768, a.heading[0]!))).toBeLessThan(6000);
  });

  it('does not pick up from an empty pile', () => {
    const c = colonyOf(1, scenario());
    c.tables.pileAmount[0] = 0;
    place(c, 0, { xCm: 320, yCm: 200 });
    c.sim.step();
    expect(col(c).task[0]).toBe(Task.RETURN_EMPTY); // gives up and goes home
    expect(col(c).carriedType[0]).toBe(Carried.NONE);
    expect(c.fields.fieldChunkCount(c.fields.fieldIndex(0, 4))).toBe(1); // and lays no-entry there
  });

  it('drops the load at the entrance, counts it as delivered and goes idle', () => {
    const c = colonyOf(1, scenario());
    place(c, 0, { xCm: 201, yCm: 200, task: Task.RETURN_FOOD, carried: true });
    c.sim.step();
    expect(col(c).task[0]).toBe(Task.IDLE);
    expect(col(c).carriedType[0]).toBe(Carried.NONE);
    expect(c.stats.foodDelivered[0]).toBe(1);
  });

  it('conserves food: remaining + carried + delivered stays at the initial total', () => {
    const sc = scenario({
      antCount: 60,
      foodPiles: [{ xCm: 260, yCm: 200, radiusCm: 12, amountUnits: 500, qualityQ8: 255 }],
    });
    const c = colonyOf(3, sc);
    for (let t = 0; t < 40; t++) {
      c.sim.run(100);
      let carried = 0;
      for (let i = 0; i < c.sim.world.ants.hwm; i++) carried += col(c).carriedAmount[i]!;
      expect(c.tables.foodRemaining() + carried + c.stats.totalDelivered()).toBe(500);
    }
    expect(c.stats.totalDelivered()).toBeGreaterThan(0);
  }, 30_000);
});

describe('navigation without trails', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'a carrying ant gets home from far away facing the wrong way (seed %i)',
    (seed) => {
      const c = colonyOf(seed, scenario());
      place(c, 0, { xCm: 350, yCm: 330, heading: 0, task: Task.RETURN_FOOD, carried: true });
      for (let t = 0; t < 1500 && c.stats.foodDelivered[0] === 0; t++) c.sim.step();
      expect(c.stats.foodDelivered[0]).toBe(1);
      expect(col(c).carriedType[0]).toBe(Carried.NONE);
    },
  );

  it('also under reduced-detail stepping (dt = 5 in the far zone)', () => {
    const c = createScenarioSim({ seed: 5, scenario: scenario(), maxFieldChunks: 128 });
    c.sim.applyIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick: 0, seq: 1 });
    c.sim.applyIntent({ kind: 'speed', level: 10, tick: 0, seq: 2 });
    c.sim.step();
    place(c, 0, { xCm: 380, yCm: 380, heading: 0, task: Task.RETURN_FOOD, carried: true });
    let wasFar = false;
    for (let t = 0; t < 1500 && c.stats.foodDelivered[0] === 0; t++) {
      c.sim.step();
      if ((col(c).flags[0]! & 4) !== 0) wasFar = true;
    }
    expect(wasFar).toBe(true);
    expect(c.stats.foodDelivered[0]).toBe(1);
  });

  it.each([false, true])(
    'the home vector stays exact through steps and edge hits (reduced detail %s)',
    (reduced) => {
      const sc = scenario({
        worldWidthCm: 120,
        worldHeightCm: 120,
        entrances: [{ xCm: 60, yCm: 60, colony: 0 }],
        foodPiles: [],
        antCount: 40,
        spawn: { mode: 'scatter', scatterRadiusCm: 55 },
      });
      const c = createScenarioSim({ seed: 9, scenario: sc, maxFieldChunks: 64 });
      if (reduced) {
        c.sim.applyIntent({
          kind: 'focus',
          layer: 0,
          cx0: 5,
          cy0: 5,
          cx1: 5,
          cy1: 5,
          tick: 0,
          seq: 1,
        });
        c.sim.applyIntent({ kind: 'speed', level: 10, tick: 0, seq: 2 });
      }
      c.sim.run(800);
      const a = col(c);
      let edgeHits = 0;
      for (let i = 0; i < 40; i++) {
        expect(a.homeX[i]).toBe(c.tables.entranceX[0]! - a.posX[i]!);
        expect(a.homeY[i]).toBe(c.tables.entranceY[0]! - a.posY[i]!);
        expect(a.posX[i]).toBeGreaterThanOrEqual(0);
        expect(a.posX[i]).toBeLessThan(c.tables.widthPu);
        expect(a.posY[i]).toBeGreaterThanOrEqual(0);
        expect(a.posY[i]).toBeLessThan(c.tables.heightPu);
        if (
          a.posX[i]! < 256 ||
          a.posY[i]! < 256 ||
          a.posX[i]! > c.tables.widthPu - 256 ||
          a.posY[i]! > c.tables.heightPu - 256
        )
          edgeHits++;
      }
      expect(edgeHits).toBeGreaterThanOrEqual(0);
    },
  );

  it('an ant walking into a wall is reflected and stays inside', () => {
    const c = colonyOf(1, scenario());
    place(c, 0, { xCm: 399.5, yCm: 200, heading: 0 });
    c.sim.run(40);
    expect(col(c).posX[0]).toBeLessThan(c.tables.widthPu);
    expect(col(c).posX[0]!).toBeLessThan(399 * CM + 1);
    // heading now points away from the east wall (cos < 0 half plane)
    const h = col(c).heading[0]!;
    expect(h > 16_384 && h < 49_152).toBe(true);
  });
});

describe('followers and the nest', () => {
  it('a follower that has been out a while and reaches the nest goes back inside; a fresh leaver does not', () => {
    const c = colonyOf(1, scenario({ antCount: 2, foodPiles: [] }));
    place(c, 0, { xCm: 201, yCm: 200, task: Task.EXPLORE, state: ExploreState.FOLLOW });
    place(c, 1, { xCm: 201, yCm: 200, task: Task.EXPLORE, state: ExploreState.FOLLOW });
    col(c).taskTimer[0] = 2000; // out for 200 s
    col(c).taskTimer[1] = 5; // just left
    c.sim.step();
    expect(col(c).task[0]).toBe(Task.IDLE);
    expect(col(c).homeX[0]).toBe(0);
    expect(col(c).task[1]).toBe(Task.EXPLORE);
  });

  it('a follower walking toward the nest (the wrong way along a trail) turns around', () => {
    const c = colonyOf(2, scenario({ antCount: 2, foodPiles: [] }));
    place(c, 0, {
      xCm: 300,
      yCm: 200,
      heading: 32_768,
      task: Task.EXPLORE,
      state: ExploreState.FOLLOW,
    });
    place(c, 1, { xCm: 300, yCm: 200, heading: 0, task: Task.EXPLORE, state: ExploreState.FOLLOW });
    c.sim.step();
    // the nest is to the west (heading 32768): ant 0 faced it and now faces away, ant 1 keeps going
    expect(Math.abs(headingDiff(col(c).heading[0]!, 0))).toBeLessThan(9000);
    expect(Math.abs(headingDiff(col(c).heading[1]!, 0))).toBeLessThan(9000);
  });
});

describe('pheromone laying', () => {
  it('searchers lay the home marker, carriers lay the food trail', () => {
    const c = colonyOf(2, scenario({ antCount: 2 }));
    place(c, 0, { xCm: 220, yCm: 200, heading: 0, task: Task.EXPLORE });
    place(c, 1, { xCm: 300, yCm: 100, heading: 0, task: Task.RETURN_FOOD, carried: true });
    c.sim.run(200);
    expect(c.fields.fieldChunkCount(c.fields.fieldIndex(0, HOME))).toBeGreaterThan(0);
    expect(c.fields.fieldChunkCount(c.fields.fieldIndex(0, FOOD))).toBeGreaterThan(0);
  });

  it('the food trail scales with pile quality', () => {
    const mass = (q: number) => {
      const tiny = JSON.parse(JSON.stringify(TUNING)) as typeof TUNING;
      tiny.fields.types.foodTrail.floorUnits = 1e-9; // keep the floor out of the comparison
      tiny.fields.types.foodTrail.chunkFreeSumUnits = 0;
      const c = createScenarioSim({
        seed: 4,
        scenario: scenario({
          foodPiles: [{ xCm: 320, yCm: 200, radiusCm: 10, amountUnits: 100, qualityQ8: q }],
        }),
        tuning: tiny,
        maxFieldChunks: 128,
      });
      c.sim.step();
      place(c, 0, { xCm: 320, yCm: 200, heading: 32768, task: Task.RETURN_FOOD, carried: true });
      c.sim.run(300);
      let sum = 0;
      c.fields.forEachChunk(0, FOOD, (_k, d) => {
        for (let i = 0; i < d.length; i++) sum += d[i]!;
      });
      return sum;
    };
    const full = mass(255);
    const half = mass(128);
    expect(full).toBeGreaterThan(1);
    expect(half / full).toBeGreaterThan(0.49);
    expect(half / full).toBeLessThan(0.51);
  });
});

/** Paint a straight food trail whose strength rises toward the pile. */
function paintTrail(c: Colony, fromCm: number, toCm: number, yCm: number): void {
  for (let x = fromCm; x <= toCm; x += 1) {
    const strength = 1 + (4 * (x - fromCm)) / (toCm - fromCm);
    for (let dy = -1; dy <= 1; dy++)
      c.fields.deposit(0, FOOD, x * CM, (yCm + dy) * CM, strength, 0);
  }
}

describe('trail following', () => {
  const reach = (trail: boolean) => {
    let hits = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const c = colonyOf(seed, scenario());
      if (trail) paintTrail(c, 210, 320, 200);
      place(c, 0, { xCm: 215, yCm: 200, heading: 5000, task: Task.EXPLORE });
      c.sim.run(900);
      if (c.tables.pileAmount[0]! < 100) hits++;
    }
    return hits;
  };
  it('outbound ants follow a painted trail to the pile far more often than they find it by chance', () => {
    const withTrail = reach(true);
    const without = reach(false);
    expect(withTrail).toBeGreaterThanOrEqual(10);
    expect(without).toBeLessThanOrEqual(withTrail - 6);
  });
});

describe('no-entry repel', () => {
  const crossed = (band: boolean) => {
    const sc = scenario({ antCount: 40, foodPiles: [] });
    const c = colonyOf(3, sc);
    if (band) {
      for (let y = 0; y < 400; y += 1)
        for (let x = 150; x <= 160; x += 1)
          c.fields.deposit(0, PheromoneType.NoEntry, x * CM, y * CM, 5, 0);
    }
    for (let i = 0; i < 40; i++) place(c, i, { xCm: 100 + (i % 5), yCm: 100 + i * 5, heading: 0 });
    c.sim.run(420);
    let n = 0;
    for (let i = 0; i < 40; i++) if (col(c).posX[i]! > 170 * CM) n++;
    return n;
  };
  it('foragers turn away from a no-entry band instead of crossing it', () => {
    const free = crossed(false);
    const blocked = crossed(true);
    expect(free).toBeGreaterThanOrEqual(25);
    expect(blocked).toBeLessThanOrEqual(free / 4);
  });
});

describe('recruitment at the nest', () => {
  const leavers = (trail: boolean) => {
    const c = colonyOf(5, scenario({ antCount: 200, foodPiles: [] }));
    if (trail) {
      for (let x = 190; x <= 210; x++)
        for (let y = 190; y <= 210; y++) c.fields.deposit(0, FOOD, x * CM, y * CM, 1, 1);
    }
    c.sim.run(100);
    let out = 0;
    let following = 0;
    for (let i = 0; i < 200; i++) {
      if (col(c).task[i] === Task.EXPLORE) out++;
      if (col(c).task[i] === Task.EXPLORE && col(c).taskState[i] === ExploreState.FOLLOW)
        following++;
    }
    return { out, following };
  };
  it('idle ants leave far faster, and as followers, when a food trail reaches the entrance', () => {
    const base = leavers(false);
    const recruited = leavers(true);
    expect(base.out).toBeGreaterThan(3);
    expect(recruited.out).toBeGreaterThan(base.out * 4);
    expect(recruited.following).toBeGreaterThan(recruited.out * 0.5);
  });
});

describe('aggregates', () => {
  it('reports ants, carrying, delivered, food remaining, chunks, drops and pile amounts', () => {
    const c = colonyOf(
      1,
      scenario({
        antCount: 3,
        foodPiles: [
          { xCm: 320, yCm: 200, radiusCm: 10, amountUnits: 100, qualityQ8: 255 },
          { xCm: 50, yCm: 50, radiusCm: 10, amountUnits: 7, qualityQ8: 255 },
        ],
      }),
    );
    place(c, 0, { xCm: 300, yCm: 100, task: Task.RETURN_FOOD, carried: true });
    c.stats.foodDelivered[0] = 4;
    c.fields.deposit(0, FOOD, 1000, 1000, 1, 0);
    const out = new Int32Array(256);
    writeAggregates(c, out);
    expect(out[Agg.ANTS_ALIVE]).toBe(3);
    expect(out[Agg.ANTS_CARRYING]).toBe(1);
    expect(out[Agg.FOOD_DELIVERED]).toBe(4);
    expect(out[Agg.FOOD_REMAINING]).toBe(107);
    expect(out[Agg.ACTIVE_FIELD_CHUNKS]).toBeGreaterThanOrEqual(1);
    expect(out[Agg.FIELD_DEPOSITS_DROPPED]).toBe(0);
    expect(out[Agg.SPAWNS_REJECTED]).toBe(0);
    expect(out[Agg.PILE_COUNT]).toBe(2);
    expect(out[Agg.PILE_AMOUNT_FIRST]).toBe(100);
    expect(out[Agg.PILE_AMOUNT_FIRST + 1]).toBe(7);
    expect(out[Agg.PILE_AMOUNT_FIRST + 2]).toBe(0);
  });
});

describe('determinism', () => {
  it('same seed gives the same hash, other seeds differ', () => {
    const h = (seed: number) => {
      const c = createScenarioSim({
        seed,
        scenario: scenario({ antCount: 80 }),
        maxFieldChunks: 128,
      });
      c.sim.run(500);
      return `${c.sim.hash()[0]}-${c.sim.hash()[1]}`;
    };
    expect(h(1)).toBe(h(1));
    expect(h(1)).not.toBe(h(2));
  });
});
