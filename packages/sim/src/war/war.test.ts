/** Unit tests of the war slice (ADR-011 G8): simultaneity, holder cap, local advantage, flight, corpses, brush policy, raid, outcome. */
import { WAR, getScenario, type ScenarioDef, type WarDef } from '@formicarium/data';
import { PheromoneType } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createScenarioSim, type Colony } from '../scenario.ts';
import { validateIntent, GENERIC_BOUNDS } from '../validate-intent.ts';
import { Flag, Kind } from '../store.ts';
import { Task } from '../tasks.ts';
import {
  NO_COLONY,
  NestWar,
  WarCol,
  WarEnd,
  WarPhase,
  WarTask,
  brushColonyAllowed,
  loadWarRuntime,
  localAdvantageQ8,
} from './index.ts';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const CM = 256;

/** War data where every contact becomes a fight and nobody flees (unless `over` says so). */
function warData(over: (w: WarDef) => void = () => {}): WarDef {
  const w = clone(WAR);
  for (const p of w.profiles) {
    p.neutralGroundFraction = 1;
    p.homeGroundFraction = 1;
    p.hpUnits = 2000;
  }
  w.combat.fleeProb = 0;
  w.combat.contactRadiusCm = 3;
  w.corpses.corpsePickupRadiusCm = 3;
  over(w);
  return w;
}

/** A tiny two-colony world: colony 0 at (60, 60) cm, colony 1 at (140, 60) cm; ants start idle. */
function tiny(a: number, b: number, control: ('player' | 'ai')[] = ['ai', 'ai']): ScenarioDef {
  const s = clone(getScenario('war-duel'));
  s.id = 'war-tiny';
  s.entrances = [
    { xCm: 60, yCm: 60, colony: 0 },
    { xCm: 140, yCm: 60, colony: 1 },
  ];
  s.foodPiles = [];
  s.spawn = { mode: 'nest', scatterRadiusCm: 0 };
  s.antCount = a + b;
  s.capacityAnts = 64;
  const w = s.war as NonNullable<ScenarioDef['war']>;
  w.arena = false;
  w.control = control;
  w.colonies[0] = { profile: 'lasius_niger', ants: a };
  w.colonies[1] = { profile: 'lasius_niger', ants: b };
  return s;
}

function make(a: number, b: number, war = warData(), control?: ('player' | 'ai')[]): Colony {
  const c = createScenarioSim({ seed: 3, scenario: tiny(a, b, control), war });
  c.sim.step(); // commits the spawns
  return c;
}

/** Place worker `i` at (x, y) cm as a free explorer. */
function place(c: Colony, i: number, xCm: number, yCm: number, task: number = Task.EXPLORE): void {
  const cols = c.sim.world.ants.cols;
  cols.posX[i] = Math.round(xCm * CM);
  cols.posY[i] = Math.round(yCm * CM);
  cols.task[i] = task;
  cols.taskState[i] = 0;
}

const colonyOf = (c: Colony, i: number): number => c.sim.world.ants.cols.colony[i] as number;
const idOf = (c: Colony, i: number): number => c.sim.world.ants.idOf(i);

describe('localAdvantageQ8', () => {
  it('is the plain ratio at root 1, clamped to [min, max]', () => {
    expect(localAdvantageQ8(1, 1, 128, 768, 1)).toBe(256);
    expect(localAdvantageQ8(3, 1, 128, 768, 1)).toBe(768);
    expect(localAdvantageQ8(30, 1, 128, 768, 1)).toBe(768);
    expect(localAdvantageQ8(1, 30, 128, 768, 1)).toBe(128);
    expect(localAdvantageQ8(5, 0, 128, 768, 1)).toBe(768);
  });
  it('takes the fourth root at root 4 and is off at root 0', () => {
    expect(localAdvantageQ8(16, 1, 128, 768, 4)).toBe(512);
    expect(localAdvantageQ8(1, 16, 64, 768, 4)).toBe(128);
    expect(localAdvantageQ8(9, 1, 128, 768, 0)).toBe(256);
  });
});

describe('war runtime and install', () => {
  it('converts war.json to integers', () => {
    const rt = loadWarRuntime(WAR, getScenario('war-duel'));
    expect(rt.colonyCount).toBe(2);
    expect(rt.playerColony).toBe(NO_COLONY);
    expect(rt.profile.atkQ8[1]).toBe(
      Math.round(((2 * WAR.combat.damagePerMnPerSecondUnits) / 10) * 256),
    );
    expect(rt.combat.holdersMax).toBe(6);
  });
  it('war scenarios install a war; toy scenarios do not', () => {
    expect(createScenarioSim({ seed: 1, scenario: 'trail-toy' }).war).toBeNull();
    const watch = createScenarioSim({ seed: 1, scenario: 'war-symmetric-watch' });
    expect(watch.war?.playerColony).toBe(NO_COLONY);
    const play = createScenarioSim({ seed: 1, scenario: 'war-symmetric' });
    expect(play.war?.playerColony).toBe(0);
  });
  it('spawns interleave A, B, A, B and the remainder', () => {
    const c = make(3, 5);
    const colonies = Array.from({ length: 8 }, (_, i) => colonyOf(c, i));
    expect(colonies).toEqual([0, 1, 0, 1, 0, 1, 1, 1]);
    expect(c.sim.world.ants.cols.hp[0]).toBe(2000);
  });
});

describe('combat', () => {
  it('two identical ants take equal damage in the same tick and die together (simultaneity)', () => {
    const c = make(1, 1);
    place(c, 0, 100, 60);
    place(c, 1, 100.5, 60);
    const hp = c.sim.world.ants.cols.hp;
    let sawFight = false;
    for (let t = 0; t < 600 && (hp[0] as number) > 0; t++) {
      c.sim.step();
      expect(hp[0]).toBe(hp[1]);
      if (c.sim.world.ants.cols.task[0] === WarTask.FIGHT) sawFight = true;
    }
    expect(sawFight).toBe(true);
    const cols = c.sim.world.ants.cols;
    expect(cols.kind[0]).toBe(Kind.CORPSE);
    expect(cols.kind[1]).toBe(Kind.CORPSE);
    expect(c.war?.state.get(0, WarCol.DEATHS)).toBe(1);
    expect(c.war?.state.get(1, WarCol.DEATHS)).toBe(1);
  });

  it('at most six ants hold one victim', () => {
    const c = make(9, 1);
    const cols = c.sim.world.ants.cols;
    // slot order is 0 (A), 1 (B), 2 (A) ...: the victim is the only colony-1 ant, slot 1
    for (let i = 0; i < 10; i++) {
      if (i === 1) place(c, i, 100, 60);
      else place(c, i, 100 + (i % 3) * 0.3, 60 + Math.floor(i / 3) * 0.3);
    }
    const victim = idOf(c, 1);
    let most = 0;
    for (let t = 0; t < 40; t++) {
      c.sim.step();
      let holders = 0;
      for (let i = 0; i < 10; i++)
        if (cols.task[i] === WarTask.FIGHT && cols.taskTarget[i] === victim && i !== 1) holders++;
      most = Math.max(most, holders);
      expect(holders).toBeLessThanOrEqual(6);
    }
    expect(most).toBeGreaterThanOrEqual(2);
  });

  it('a held injured ant cannot flee, a lone one can', () => {
    const data = warData((w) => {
      w.combat.fleeProb = 1;
      w.combat.fleeCheckPeriodTicks = 1;
      for (const p of w.profiles) p.hpUnits = 60_000;
    });
    // held by two: ants 1 and 3 (colony 1) hold ant 0 (colony 0)
    const c = make(2, 2, data);
    const cols = c.sim.world.ants.cols;
    for (let i = 0; i < 4; i++) place(c, i, 100, 60, WarTask.FIGHT);
    cols.taskTarget[0] = idOf(c, 1);
    cols.taskTarget[1] = idOf(c, 0);
    cols.taskTarget[3] = idOf(c, 0);
    cols.taskTarget[2] = idOf(c, 1);
    cols.injury[0] = 1;
    for (let t = 0; t < 20; t++) {
      c.sim.step();
      expect(cols.task[0]).toBe(WarTask.FIGHT);
    }
    // a lone injured fighter: colony 1 ant 1 held only by ant 0 flees at once
    const d = make(1, 1, data);
    const dc = d.sim.world.ants.cols;
    place(d, 0, 100, 60, WarTask.FIGHT);
    place(d, 1, 100, 60, WarTask.FIGHT);
    dc.taskTarget[0] = idOf(d, 1);
    dc.taskTarget[1] = idOf(d, 0);
    dc.injury[1] = 1;
    for (let t = 0; t < 5; t++) d.sim.step();
    expect(dc.task[1]).not.toBe(WarTask.FIGHT);
  });

  it('a corpse is kept in the spatial hash with the combat cause', () => {
    const c = make(3, 1);
    const cols = c.sim.world.ants.cols;
    for (let i = 0; i < 4; i++) place(c, i, 100, 60);
    for (let t = 0; t < 600 && cols.kind[1] === Kind.WORKER; t++) c.sim.step();
    expect(cols.kind[1]).toBe(Kind.CORPSE);
    expect(cols.deathCause[1]).toBe(4);
    expect(cols.task[1]).toBe(WarTask.CORPSE);
    c.sim.step();
    c.hash.order();
    const inHash = Array.from(c.hash.entries.subarray(0, c.hash.size)).includes(1);
    expect(inHash).toBe(true);
  });

  it('a winner carries an enemy corpse home as food', () => {
    const c = make(1, 1);
    const cols = c.sim.world.ants.cols;
    cols.kind[1] = Kind.CORPSE;
    cols.task[1] = WarTask.CORPSE;
    cols.speed[1] = 0;
    place(c, 1, 62, 60, WarTask.CORPSE);
    place(c, 0, 62.2, 60);
    cols.homeX[0] = -2 * CM;
    cols.homeY[0] = 0;
    for (let t = 0; t < 200; t++) c.sim.step();
    expect(c.war?.state.get(0, WarCol.CORPSES_RETRIEVED)).toBe(1);
    expect(c.war?.state.get(0, WarCol.CORPSE_FOOD)).toBe(WAR.corpses.corpseFoodUnits);
    expect((cols.flags[1] as number) & Flag.ALIVE).toBe(0);
  });

  it('fighting ants lay alarm in their own colony field', () => {
    const c = make(1, 1);
    place(c, 0, 100, 60);
    place(c, 1, 100.5, 60);
    for (let t = 0; t < 30; t++) c.sim.step();
    for (const col of [0, 1]) {
      const f = c.fields.fieldIndex(col, PheromoneType.Alarm);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(c.fields.fieldChunkCount(f)).toBeGreaterThan(0);
    }
  });
});

describe('WAR-B balance logic', () => {
  it('an alarm responder leaves enemy corpses alone, a free explorer takes them', () => {
    for (const [task, taken] of [
      [WarTask.RESPOND, 0],
      [Task.EXPLORE, 1],
    ] as const) {
      const c = make(1, 1);
      const cols = c.sim.world.ants.cols;
      cols.kind[1] = Kind.CORPSE;
      cols.task[1] = WarTask.CORPSE;
      cols.speed[1] = 0;
      place(c, 1, 62, 60, WarTask.CORPSE);
      place(c, 0, 62.2, 60, task);
      cols.homeX[0] = -2 * CM;
      cols.homeY[0] = 0;
      for (let t = 0; t < 30; t++) c.sim.step();
      expect(
        (c.war?.state.get(0, WarCol.CORPSES_RETRIEVED) ?? 0) +
          (cols.task[0] === WarTask.CARRY ? 1 : 0),
      ).toBe(taken);
    }
  });

  it('a nest is raided out although a few defenders are still near it, when the raiders dominate', () => {
    const data = warData((w) => {
      w.raid.radiusCm = 200;
      w.raid.minAttackersCount = 3;
      w.raid.dominanceRatio = 2;
      w.raid.breachUnits = 20;
      w.raid.holdS = 5;
    });
    const c = make(2, 8, data);
    const cols = c.sim.world.ants.cols;
    let defenders = 0;
    for (let i = 0; i < 10; i++) {
      if (colonyOf(c, i) === 0) {
        // one stands 22 cm from its entrance (a defender), the other is far away
        place(c, i, defenders === 0 ? 82 : 190, defenders === 0 ? 60 : 110);
        cols.speed[i] = 0;
        defenders++;
      } else {
        place(c, i, 60 + (i % 3), 62, WarTask.RAID);
        cols.taskTarget[i] = 1;
        cols.speed[i] = 0;
      }
    }
    for (let t = 0; t < 600 && c.war?.state.phase !== WarPhase.ENDED; t++) c.sim.step();
    expect(c.war?.state.get(0, WarCol.NEST_STATE)).toBe(NestWar.RAIDED_OUT);
    expect(c.war?.state.reason).toBe(WarEnd.RAIDED_OUT);
    expect(c.war?.state.winner).toBe(1);
  });

  it('the AI raid path leaves from its own nest, not from the fight site', () => {
    const c = make(10, 10, warData());
    const s = c.war?.state;
    // a fight 72 cm from nest 0 (outside the defend radius), at tick 90
    s?.recordSite(0, 100 * CM, 120 * CM, 90);
    for (let t = c.sim.nextTick; t <= 101; t++) c.sim.step();
    expect(s?.get(0, WarCol.FRONT_SET)).toBeGreaterThan(0);
    const x = (s?.get(0, WarCol.FRONT_X) ?? 0) / CM;
    const y = (s?.get(0, WarCol.FRONT_Y) ?? 0) / CM;
    expect(Math.abs(x - 60 - 25)).toBeLessThan(1);
    expect(Math.abs(y - 60)).toBeLessThan(1);
  });
});

describe('brush policy', () => {
  const brush = (colony: number, seq: number, tick: number) =>
    ({
      kind: 'brush',
      pheromone: PheromoneType.Alarm,
      colony,
      layer: 0,
      strength: 255,
      radiusCells: 2,
      points: Int32Array.from([100 * CM, 60 * CM]),
      tick,
      seq,
    }) as const;

  it('an observer scenario ignores every brush', () => {
    const c = make(1, 1);
    c.sim.applyIntent(brush(0, 1, c.sim.nextTick));
    c.sim.applyIntent(brush(1, 2, c.sim.nextTick));
    c.sim.step();
    for (const col of [0, 1])
      expect(c.fields.fieldChunkCount(c.fields.fieldIndex(col, PheromoneType.Alarm))).toBe(0);
    expect(brushColonyAllowed(c, 0)).toBe(false);
  });

  it('a player scenario paints for the player colony only', () => {
    const c = make(1, 1, warData(), ['player', 'ai']);
    c.sim.applyIntent(brush(0, 1, c.sim.nextTick));
    c.sim.applyIntent(brush(1, 2, c.sim.nextTick));
    c.sim.step();
    expect(c.fields.fieldChunkCount(c.fields.fieldIndex(0, PheromoneType.Alarm))).toBeGreaterThan(
      0,
    );
    expect(c.fields.fieldChunkCount(c.fields.fieldIndex(1, PheromoneType.Alarm))).toBe(0);
    expect(brushColonyAllowed(c, 0)).toBe(true);
    expect(brushColonyAllowed(c, 1)).toBe(false);
  });

  it('toy runs allow any brush (no war)', () => {
    expect(brushColonyAllowed({ war: null }, 0)).toBe(true);
  });
});

describe('raid, outcome and the AI', () => {
  it('a siege with no defenders breaches the nest, which is raided out; the besieger wins', () => {
    const data = warData((w) => {
      w.raid.radiusCm = 30;
      w.raid.minAttackersCount = 3;
      w.raid.dominanceRatio = 1;
      w.raid.breachUnits = 20;
      w.raid.holdS = 5;
      w.alarm.field.floorUnits = 0.005;
    });
    const c = make(2, 6, data);
    const cols = c.sim.world.ants.cols;
    for (let i = 0; i < 8; i++) {
      if (colonyOf(c, i) === 0) place(c, i, 190, 110);
      else {
        place(c, i, 60 + (i % 3), 60, WarTask.RAID);
        cols.taskTarget[i] = 1; // entrance 0
        cols.speed[i] = 0;
      }
    }
    for (let t = 0; t < 400 && c.war?.state.phase !== WarPhase.ENDED; t++) c.sim.step();
    const s = c.war?.state;
    expect(s?.get(0, WarCol.NEST_STATE)).toBe(NestWar.RAIDED_OUT);
    expect(s?.phase).toBe(WarPhase.ENDED);
    expect(s?.winner).toBe(1);
    expect(s?.reason).toBe(WarEnd.RAIDED_OUT);
  });

  it('the timeout is decided by the ratio of ants alive', () => {
    const data = warData((w) => {
      w.outcome.maxDurationS = 5;
      for (const p of w.profiles) {
        p.neutralGroundFraction = 0;
        p.homeGroundFraction = 0;
      }
    });
    const c = make(3, 1, data);
    for (let t = 0; t < 80; t++) c.sim.step();
    expect(c.war?.state.reason).toBe(WarEnd.TIMEOUT);
    expect(c.war?.state.winner).toBe(0);
    const eq = make(2, 2, data);
    for (let t = 0; t < 80; t++) eq.sim.step();
    expect(eq.war?.state.winner).toBe(NO_COLONY);
  });

  it('the AI paints alarm strokes that pass validateIntent', () => {
    const c = createScenarioSim({ seed: 2, scenario: 'war-duel' });
    for (const stroke of c.war?.ai.strokes ?? [])
      expect(
        validateIntent({ ...stroke, tick: 0, seq: 0 }, { ...GENERIC_BOUNDS, colonyCount: 2 }),
      ).toBeNull();
    let painted = false;
    for (let t = 0; t < 3000 && !painted; t++) {
      c.sim.step();
      painted =
        (c.war?.state.get(0, WarCol.LAST_STROKE) ?? 0) > 0 ||
        (c.war?.state.get(1, WarCol.LAST_STROKE) ?? 0) > 0;
    }
    expect(painted).toBe(true);
  }, 60_000);

  it('a war is deterministic per seed and differs between seeds', () => {
    const run = (seed: number): string => {
      const c = createScenarioSim({ seed, scenario: 'war-duel' });
      c.sim.run(600);
      return Array.from(c.sim.hash()).join(':');
    };
    expect(run(5)).toBe(run(5));
    expect(run(5)).not.toBe(run(6));
  }, 60_000);
});
