import { describe, expect, it, vi } from 'vitest';
import { ZoneKind, decodeWorldObjects, encodeWorldObjects } from '@formicarium/protocol';
import { hex16 } from './hash.ts';
import { EventKind, loadDefaultRuntime, dataHashFor, type Runtime } from './runtime/index.ts';
import { LIVING_PHASE_ORDER, DATA_HASH, createScenarioSim, type Colony } from './scenario.ts';
import { TICK_PHASES } from './scheduler.ts';
import { Flag, Kind } from './store.ts';
import { buildWorldObjects } from './world-objects.ts';

vi.setConfig({ testTimeout: 60_000 });

const runtime = loadDefaultRuntime('m1-colony');
const living = (seed = 1, rt: Runtime = runtime): Colony =>
  createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

describe('colony model switch', () => {
  it('toy scenarios have no nests, no events and the M0 table format', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy' });
    expect(c.model).toBe('toy');
    expect(c.nests.count).toBe(0);
    expect(c.events).toBeNull();
    expect(c.tables.format).toBe(1);
    expect(c.sim.world.dataHash).toBe(DATA_HASH);
  });

  it('a living scenario builds its nest, piles and per-run data hash from the runtime', () => {
    const c = living();
    expect(c.model).toBe('living');
    expect(c.tables.format).toBe(2);
    expect(c.nests.count).toBe(1);
    expect(c.nests.layer[0]).toBe(2);
    expect(c.tables.pileCount).toBe(runtime.scenario.piles.length);
    expect(c.tables.pileNutrient[0]).toBe(0);
    expect(c.tables.pileNutrient[c.tables.pileCount - 1]).toBe(1);
    expect(c.tables.pileStock[0]).toBe(runtime.scenario.piles[0]!.stockNg);
    expect(c.sim.world.dataHash).toBe(dataHashFor('m1-colony'));
    const e = c.tables;
    expect([e.entranceX[0], e.entranceY[0]]).toEqual([300 * 256, 300 * 256]);
    const nest = runtime.scenario.nest!;
    expect(c.nests.middenX[0]).toBe(300 * 256 + nest.middenOffsetXPu);
    expect(c.nests.zoneIndexOfKind(0, ZoneKind.QUEEN)).toBeGreaterThanOrEqual(0);
  });

  it('a living scenario without a runtime for a scenario object is refused', () => {
    const def = { ...runtime.scenario.def };
    expect(() => createScenarioSim({ seed: 1, scenario: def })).toThrow(/runtime/);
  });
});

describe('founders', () => {
  const c = living(3);
  c.sim.step();
  const a = c.sim.world.ants;
  const cols = a.cols;
  const f = runtime.scenario.founders!;
  const kinds = (k: number) => {
    const out: number[] = [];
    for (let i = 0; i < a.hwm; i++) if (cols.kind[i] === k) out.push(i);
    return out;
  };

  it('spawns one queen, the workers and the brood, all inside the nest layer', () => {
    expect(kinds(Kind.QUEEN)).toHaveLength(f.queens);
    expect(kinds(Kind.WORKER)).toHaveLength(f.workers);
    expect(kinds(Kind.BROOD)).toHaveLength(f.eggs + f.larvae + f.pupae);
    expect(a.liveCount).toBe(f.queens + f.workers + f.eggs + f.larvae + f.pupae);
    for (let i = 0; i < a.hwm; i++) {
      expect(cols.layer[i]).toBe(2);
      expect(cols.posX[i]).toBeGreaterThanOrEqual(0);
      expect(cols.posX[i]).toBeLessThan(c.nests.widthPu[0] as number);
      expect(cols.posY[i]).toBeLessThan(c.nests.heightPu[0] as number);
      expect(cols.task[i]).toBe(0);
    }
  });

  it('puts the queen in the queen zone and brood in the brood zone', () => {
    const q = kinds(Kind.QUEEN)[0] as number;
    expect(c.nests.zoneAt(0, cols.posX[q] as number, cols.posY[q] as number)).toBe(ZoneKind.QUEEN);
    expect(cols.speed[q]).toBe(0);
    for (const i of kinds(Kind.BROOD))
      expect(c.nests.zoneAt(0, cols.posX[i] as number, cols.posY[i] as number)).toBe(
        ZoneKind.BROOD,
      );
  });

  it('spreads worker ages evenly over the founder range, as uint32 modular birth ticks', () => {
    const tick = c.sim.nextTick;
    const ages = kinds(Kind.WORKER).map((i) => (tick - (cols.birthTick[i] as number)) >>> 0);
    const base = tick; // the spawn commit ran at the end of tick 0
    const rel = ages.map((x) => x - base);
    expect(Math.min(...rel)).toBeGreaterThanOrEqual(f.workerAgeMinTicks - 1);
    expect(Math.max(...rel)).toBeLessThanOrEqual(f.workerAgeMaxTicks + 1);
    for (let k = 1; k < rel.length; k++)
      expect(rel[k]).toBeGreaterThanOrEqual(rel[k - 1] as number);
    expect(new Set(rel).size).toBe(rel.length);
  });

  it('gives eggs, larvae and pupae their stage and evenly spread progress', () => {
    const brood = kinds(Kind.BROOD);
    const stages = [0, 0, 0];
    for (const i of brood) stages[cols.broodStage[i] as number]!++;
    expect(stages).toEqual([f.eggs, f.larvae, f.pupae]);
    const eggs = brood
      .filter((i) => cols.broodStage[i] === 0)
      .map((i) => cols.broodProgress[i] as number);
    expect(eggs).toEqual(eggs.slice().sort((x, y) => x - y));
    expect(new Set(eggs).size).toBe(eggs.length);
    const sp = runtime.species[0]!;
    const egg = brood.find((i) => cols.broodStage[i] === 0) as number;
    expect(cols.lifespanTicks[egg]).toBe(sp.brood.eggTicks);
  });

  it('draws individual thresholds around the base and a lifespan near the potential', () => {
    const col = runtime.tuning.colony;
    const sp = runtime.species[0]!;
    for (const i of kinds(Kind.WORKER)) {
      for (let k = 0; k < 8; k++) {
        const th = cols.thresholds[i * 8 + k] as number;
        expect(Math.abs(th - col.thresholdBaseQ8)).toBeLessThanOrEqual(
          col.thresholdIndividualSpreadQ8,
        );
      }
      const life = cols.lifespanTicks[i] as number;
      const j = sp.worker.lifespanJitterQ8;
      expect(life).toBeGreaterThanOrEqual(
        Math.floor((sp.worker.lifespanPotentialTicks * (256 - j)) / 256),
      );
      expect(life).toBeLessThanOrEqual(
        Math.ceil((sp.worker.lifespanPotentialTicks * (256 + j)) / 256),
      );
      expect(cols.crop[i]).toBeGreaterThan(0);
      expect(cols.colony[i]).toBe(0);
      expect(cols.species[i]).toBe(0);
    }
  });

  it('the layered hash holds every founder on the nest layer and nothing on the surface', () => {
    c.sim.step();
    expect(c.hash.size).toBe(a.liveCount);
    expect(c.hash.countNear(0, 300 * 256, 300 * 256)).toBe(0);
    const q = kinds(Kind.QUEEN)[0] as number;
    expect(c.hash.countNear(2, cols.posX[q] as number, cols.posY[q] as number)).toBeGreaterThan(0);
  });
});

describe('living systems', () => {
  it('renew piles every 10 ticks, up to the cap', () => {
    const c = living();
    const cap = c.tables.pileCap[0] as number;
    const step = (c.tables.pileRenewQ8[0]! * 10) >> 8;
    expect(step).toBeGreaterThan(0);
    c.tables.pileStock[0] = cap - 3 * step - 1;
    const before = c.tables.pileStock[0] as number;
    c.sim.run(1); // tick 0 is a renewal tick
    expect(c.tables.pileStock[0]).toBe(before + step);
    c.sim.run(9);
    expect(c.tables.pileStock[0]).toBe(before + step);
    c.sim.run(1); // tick 10
    expect(c.tables.pileStock[0]).toBe(before + 2 * step);
    c.sim.run(10); // tick 20
    expect(c.tables.pileStock[0]).toBe(before + 3 * step);
    c.sim.run(10); // tick 30 would overshoot: capped
    expect(c.tables.pileStock[0]).toBe(cap);
  });

  it('fire scenario events in phase 1: a sugar cut at tick 30 empties the sugar piles', () => {
    const rt: Runtime = {
      ...runtime,
      scenario: {
        ...runtime.scenario,
        events: [
          {
            kind: EventKind.CUT_NUTRIENT,
            atTick: 30,
            whenWorkersAtLeast: 0,
            nutrient: 0,
            colony: 0,
            pile: null,
          },
        ],
      },
    };
    const c = living(1, rt);
    c.sim.run(30);
    expect(c.tables.pileStock[0]).toBeGreaterThan(0);
    c.sim.run(1);
    expect(c.tables.pileStock[0]).toBe(0);
    expect(c.tables.pileStock[c.tables.pileCount - 1]).toBeGreaterThan(0);
    expect(c.events!.next).toBe(1);
  });

  it('register in the documented phase order', () => {
    const c = living();
    for (const phase of TICK_PHASES) {
      const want: readonly number[] = LIVING_PHASE_ORDER[phase];
      const got = c.sim.systemIds(phase);
      // what S2-A installs is a prefix-compatible subsequence of the documented order
      let at = 0;
      for (const id of got) {
        at = want.indexOf(id, at);
        expect(at, `${phase}: ${id}`).toBeGreaterThanOrEqual(0);
      }
    }
    expect(c.sim.systemIds('intents')).toHaveLength(2); // events, then the topology commit
    expect(c.sim.systemIds('sensing')).toHaveLength(1);
  });
});

describe('determinism of a living scenario', () => {
  const run = (seed: number, level?: 1 | 3): string => {
    const c = living(seed);
    if (level !== undefined) c.sim.applyIntent({ kind: 'speed', level, tick: 0, seq: 1 });
    c.sim.run(250);
    return hashOf(c);
  };
  it('same seed twice gives the same hash; another seed differs', () => {
    expect(run(5)).toBe(run(5));
    expect(run(5)).not.toBe(run(6));
  });
  it('1x and 3x give identical hashes', () => {
    expect(run(5, 3)).toBe(run(5, 1));
  });
});

describe('living state is in the hash', () => {
  it('nest stores, nest geometry and the event index change the hash', () => {
    const c = living();
    c.sim.run(3);
    const base = hashOf(c);
    for (const set of [
      () => void (c.nests.storeSugar[0] = 1),
      () => void (c.nests.storePrey[0] = 8_589_934_592),
      () => void (c.nests.anchorX[0] = (c.nests.anchorX[0] as number) + 1),
      () => void (c.nests.soil.soil(0)[c.nests.soil.index(3, 3)] = 0x21),
      () => void (c.tables.pileCap[0] = (c.tables.pileCap[0] as number) + 1),
      () => void (c.events!.next = 1),
    ]) {
      const snapshot = hashOf(c);
      set();
      expect(hashOf(c)).not.toBe(snapshot);
    }
    expect(base).toBeTruthy();
  });
  it('a founder column that only living scenarios write is hashed (death columns)', () => {
    const c = living();
    c.sim.run(3);
    const base = hashOf(c);
    c.sim.world.ants.cols.deathCause[0] = 3;
    expect(hashOf(c)).not.toBe(base);
  });
});

describe('world objects format 2', () => {
  it('lists piles in ug with nutrient and cap, and the nest with its zones and midden', () => {
    const c = living();
    const w = buildWorldObjects(c.tables, c.nests);
    const back = decodeWorldObjects(encodeWorldObjects(w));
    expect(back.piles).toHaveLength(c.tables.pileCount);
    expect(back.piles[0]!.amount).toBe(Math.floor((c.tables.pileStock[0] as number) / 1000));
    expect(back.piles[0]!.capUg).toBe(Math.floor((c.tables.pileCap[0] as number) / 1000));
    expect(back.piles.at(-1)!.nutrient).toBe(1);
    expect(back.nests).toHaveLength(1);
    const n = back.nests[0]!;
    expect(n.layer).toBe(2);
    expect(n.zones).toHaveLength(c.nests.zoneCount[0] as number);
    expect([n.middenX, n.middenY]).toEqual([c.nests.middenX[0], c.nests.middenY[0]]);
    expect([n.portalX, n.portalY]).toEqual([c.nests.portalX[0], 0]);
  });
  it('a toy world has no nests and keeps unit amounts', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy' });
    const w = buildWorldObjects(c.tables, c.nests);
    expect(w.nests ?? []).toHaveLength(0);
    expect(w.piles[0]!.amount).toBe(c.tables.pileStock[0]);
  });
});

describe('flags', () => {
  it('spawned founders are alive and not dying', () => {
    const c = living();
    c.sim.step();
    expect(c.sim.world.ants.cols.flags[0]).toBe(Flag.ALIVE);
  });
});
