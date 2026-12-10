import { describe, expect, it, vi } from 'vitest';
import { DeathCause, ZoneKind } from '@formicarium/protocol';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import type { RuntimeDisease } from './runtime/nest-tuning.ts';
import { InfectionState } from './disease.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Kind } from './store.ts';
import { DAY, base, hashOf, run, variant, workersOf } from './nest-test-util.ts';

vi.setConfig({ testTimeout: 120_000 });

const CERTAIN = 0xffffffff;
/** Hash of the rate-0 test below, taken on the trophallaxis-only model before the rule existed. */
const RATE_ZERO_HASH = '7f2692ba914ed805';

/** A runtime whose disease numbers are overridden, and whose corpses are never cue-active (no undertakers). */
function rtOf(over: Partial<RuntimeDisease> = {}, workers = 40): Runtime {
  const rt = variant({ workers, eggs: 0, larvae: 0, pupae: 0, piles: false });
  const colony = { ...rt.tuning.colony, deathCueDelayTicks: 1_000_000_000 };
  return {
    ...rt,
    tuning: {
      ...rt.tuning,
      colony,
      nest: { ...rt.tuning.nest, disease: { ...rt.tuning.nest.disease, ...over } },
    },
  };
}

function colonyWith(over: Partial<RuntimeDisease> = {}, disease = true, workers = 40): Colony {
  const c = createScenarioSim({
    seed: 5,
    scenario: 'm1-colony',
    runtime: rtOf(over, workers),
    disease,
  });
  c.tasks!.allocationEnabled = false;
  c.sim.step();
  return c;
}

const out = new Int32Array(2);

/** Put slot `i` in a room of nest 0, as a point of the zone `kind`. */
function place(c: Colony, i: number, kind: number, k = 0): void {
  const cols = c.sim.world.ants.cols;
  expect(c.nests.pointInZoneHalves(0, kind, 9_000 + 7_000 * k, 20_000 + 5_000 * k, out)).toBe(true);
  cols.posX[i] = out[0] as number;
  cols.posY[i] = out[1] as number;
  cols.layer[i] = c.nests.layer[0] as number;
  cols.nest[i] = 0;
}

/** Turn `n` workers into corpses lying in the room `kind`, dead `ageTicks` ago. */
function plant(c: Colony, n: number, kind: number, ageTicks: number): number[] {
  const cols = c.sim.world.ants.cols;
  const ws = workersOf(c).slice(-n);
  ws.forEach((w, k) => {
    c.death!.die(w, DeathCause.STARVATION);
    place(c, w, kind, k);
    cols.deathTick[w] = (c.sim.nextTick - ageTicks) >>> 0;
  });
  return ws;
}

const state = (c: Colony, i: number): number => (c.sim.world.ants.cols.infection[i] as number) & 3;

/** Visit `i` once per period over `ticks`, as physiology does. */
const clocks = new WeakMap<Colony, number>();
function visits(c: Colony, i: number, ticks: number): void {
  const d = c.living!.disease!;
  const t0 = clocks.get(c) ?? c.sim.nextTick;
  for (let t = t0; t < t0 + ticks; t += 10) {
    d.refreshSources(t);
    d.visit(i, t);
  }
  clocks.set(c, t0 + ticks);
}

describe('disease tuning conversion', () => {
  it('converts the numbers file values to ticks (life-history class, 1 real day = 552 ticks)', () => {
    const d = loadDefaultRuntime('m2-nest').tuning.nest.disease;
    expect(d.corpseInfectiousTicks).toBe(1105);
    expect(d.exposedCarryTicks).toBe(552);
    expect(d.infectionLethalTicks).toBe(1657);
    // 0.02 per real day = 0.261 per game day: per tick x 10 ticks = 3.62e-4 per visit
    expect((d.roomExposurePerCorpsePerTickQ32 * 10) / 4_294_967_296).toBeCloseTo(3.62e-4, 6);
  });
});

describe('where the system runs', () => {
  it('m1-colony and the toy scenarios have no disease system; m2-nest has', () => {
    const m1 = createScenarioSim({ seed: 1, scenario: 'm1-colony' });
    expect(m1.living!.disease).toBeNull();
    const m2 = createScenarioSim({ seed: 1, scenario: 'm2-nest' });
    expect(m2.living!.disease).not.toBeNull();
  });
});

describe('sources: infectious corpses lying in a room', () => {
  it('counts a corpse older than corpseInfectiousTicks in its room, not a fresh one', () => {
    const c = colonyWith();
    const d = c.living!.disease!;
    const old = plant(c, 2, ZoneKind.BROOD, 2_000);
    plant(c, 1, ZoneKind.BROOD, 100).forEach((w) => expect(w).toBeDefined());
    d.refreshSources(c.sim.nextTick);
    expect(d.sourcesAt(0, ZoneKind.BROOD)).toBe(2);
    expect(d.sourcesAt(0, ZoneKind.STORE)).toBe(0);
    expect(old.length).toBe(2);
  });

  it('does not count a carried corpse, one outside a room (tunnel) or one on the surface', () => {
    const c = colonyWith();
    const d = c.living!.disease!;
    const cols = c.sim.world.ants.cols;
    const [a, b, e] = plant(c, 3, ZoneKind.BROOD, 2_000) as [number, number, number];
    cols.flags[a] = (cols.flags[a] as number) | 8; // Flag.CARRIED
    cols.layer[b] = 0; // surface (a midden)
    place(c, e, ZoneKind.GENERAL);
    d.refreshSources(c.sim.nextTick);
    expect(d.sourcesAt(0, ZoneKind.BROOD)).toBe(0);
  });
});

describe('room exposure', () => {
  it('exposes a worker in a room with an infectious corpse, by the room route', () => {
    const c = colonyWith({ roomExposurePerCorpsePerTickQ32: CERTAIN / 10 });
    plant(c, 1, ZoneKind.BROOD, 2_000);
    const [w] = workersOf(c);
    place(c, w!, ZoneKind.BROOD, 5);
    visits(c, w!, 300);
    expect(state(c, w!)).toBe(InfectionState.EXPOSED);
    expect(c.sim.world.ants.cols.infection[w!]! & 4).toBe(0); // room route
    expect(c.living!.disease!.counters.exposedRoom).toBe(1);
  });

  it('leaves a worker in another room, and every worker when there is no source, healthy', () => {
    const c = colonyWith({ roomExposurePerCorpsePerTickQ32: CERTAIN / 10 });
    plant(c, 3, ZoneKind.BROOD, 2_000);
    const [w] = workersOf(c);
    place(c, w!, ZoneKind.STORE);
    visits(c, w!, 3_000);
    expect(state(c, w!)).toBe(InfectionState.HEALTHY);

    const quiet = colonyWith({ roomExposurePerCorpsePerTickQ32: CERTAIN / 10 });
    const [v] = workersOf(quiet);
    place(quiet, v!, ZoneKind.BROOD);
    visits(quiet, v!, 3_000);
    expect(state(quiet, v!)).toBe(InfectionState.HEALTHY);
    expect(quiet.living!.disease!.counters.exposedRoom).toBe(0);
  });
});

describe('progression: exposed -> infected -> dies or recovers', () => {
  const expose = (c: Colony, w: number, contact = false): void => {
    c.living!.disease!.expose(w, contact);
  };

  it('an exposed ant becomes infected after exposedCarryTicks and dies after infectionLethalTicks (kill fraction 1)', () => {
    const c = colonyWith({ killQ32: CERTAIN, selfGroomPerTickQ32: 0 });
    const [w] = workersOf(c);
    const cols = c.sim.world.ants.cols;
    expose(c, w!);
    visits(c, w!, 500);
    expect(state(c, w!)).toBe(InfectionState.EXPOSED);
    visits(c, w!, 100); // 600 > 552
    expect(state(c, w!)).toBe(InfectionState.INFECTED);
    visits(c, w!, 1_500);
    expect(cols.kind[w!]).toBe(Kind.WORKER);
    visits(c, w!, 300); // past 552 + 1657 = 2209
    expect(cols.kind[w!]).toBe(Kind.CORPSE);
    expect(cols.deathCause[w!]).toBe(DeathCause.DISEASE);
    expect(c.death!.counters.adultCum[DeathCause.DISEASE]).toBe(1);
  });

  it('recovers to healthy when the draw said survive (kill fraction 0)', () => {
    const c = colonyWith({ killQ32: 0, selfGroomPerTickQ32: 0 });
    const [w] = workersOf(c);
    expose(c, w!);
    visits(c, w!, 2_400);
    expect(c.sim.world.ants.cols.kind[w!]).toBe(Kind.WORKER);
    expect(c.sim.world.ants.cols.infection[w!]).toBe(0);
    expect(c.living!.disease!.counters.recovered).toBe(1);
  });

  it('self-grooming clears an exposed ant before it is infected', () => {
    const c = colonyWith({ selfGroomPerTickQ32: CERTAIN / 10, killQ32: CERTAIN });
    const [w] = workersOf(c);
    expose(c, w!);
    visits(c, w!, 100);
    expect(c.sim.world.ants.cols.infection[w!]).toBe(0);
  });

  it('the contact route kills by contactKillQ32, not killQ32', () => {
    const c = colonyWith({ killQ32: CERTAIN, contactKillQ32: 0, selfGroomPerTickQ32: 0 });
    const [w] = workersOf(c);
    expose(c, w!, true);
    visits(c, w!, 2_400);
    expect(c.sim.world.ants.cols.kind[w!]).toBe(Kind.WORKER);
    expect(c.sim.world.ants.cols.infection[w!]).toBe(0);
  });
});

describe('contact spread and grooming', () => {
  const pair = (over: Partial<RuntimeDisease>): { c: Colony; a: number; b: number } => {
    const c = colonyWith(over);
    const [a, b] = workersOf(c) as [number, number];
    c.living!.disease!.expose(a, false);
    return { c, a, b };
  };

  it('an exposed ant passes spores to a healthy nestmate (contact route)', () => {
    const { c, a, b } = pair({ contactTransmissionQ32: CERTAIN, groomClearQ32: 0 });
    c.living!.disease!.onContact(a, b);
    expect(state(c, b)).toBe(InfectionState.EXPOSED);
    expect(c.sim.world.ants.cols.infection[b]! & 4).toBe(4);
    expect(state(c, a)).toBe(InfectionState.EXPOSED);
  });

  it('works whichever of the pair is the donor', () => {
    const { c, a, b } = pair({ contactTransmissionQ32: CERTAIN, groomClearQ32: 0 });
    c.living!.disease!.onContact(b, a);
    expect(state(c, b)).toBe(InfectionState.EXPOSED);
  });

  it('transmits nothing at probability 0, from an infected ant, or between two healthy ants', () => {
    const none = pair({ contactTransmissionQ32: 0 });
    none.c.living!.disease!.onContact(none.a, none.b);
    expect(state(none.c, none.b)).toBe(InfectionState.HEALTHY);

    const inf = pair({ contactTransmissionQ32: CERTAIN });
    inf.c.sim.world.ants.cols.infection[inf.a] = InfectionState.INFECTED;
    inf.c.living!.disease!.onContact(inf.a, inf.b);
    expect(state(inf.c, inf.b)).toBe(InfectionState.HEALTHY);

    const c = colonyWith({ contactTransmissionQ32: CERTAIN });
    const [x, y] = workersOf(c) as [number, number];
    c.living!.disease!.onContact(x, y);
    expect(state(c, x) + state(c, y)).toBe(0);
  });

  it('grooming clears the exposed ant after a contact with a healthy nestmate', () => {
    const { c, a, b } = pair({ contactTransmissionQ32: 0, groomClearQ32: CERTAIN });
    c.living!.disease!.onContact(a, b);
    expect(c.sim.world.ants.cols.infection[a]).toBe(0);
    expect(c.living!.disease!.counters.groomed).toBe(1);
  });

  it('no grooming control: groomClear 0 leaves the exposed ant exposed', () => {
    const { c, a, b } = pair({ contactTransmissionQ32: 0, groomClearQ32: 0 });
    for (let k = 0; k < 50; k++) c.living!.disease!.onContact(a, b);
    expect(state(c, a)).toBe(InfectionState.EXPOSED);
  });

  it('spreads through the colony by real trophallaxis contacts', () => {
    const c = colonyWith({
      contactTransmissionQ32: CERTAIN / 2,
      groomClearQ32: 0,
      selfGroomPerTickQ32: 0,
    });
    const cols = c.sim.world.ants.cols;
    // empty crops beside full ones: the workers feed each other (trophallaxis is the contact)
    workersOf(c).forEach((i, k) => {
      place(c, i, ZoneKind.BROOD);
      cols.speed[i] = 0;
      cols.crop[i] = k % 2 === 1 ? 0 : base.species[0]!.worker.cropCapNg;
    });
    // the empty-crop half is exposed; the full-crop half can only catch it by contact
    workersOf(c).forEach((w, k) => {
      if (k % 2 === 1) c.living!.disease!.expose(w, false);
    });
    run(c, 200);
    expect(c.living!.disease!.counters.exposedContact).toBeGreaterThanOrEqual(1);
  });
});

describe('no effect when there is no source', () => {
  it('a colony with disease on and no corpse or infected ant keeps its hash', () => {
    const on = colonyWith({}, true);
    const off = colonyWith({}, false);
    run(on, 600);
    run(off, 600);
    expect(hashOf(on)).toBe(hashOf(off));
    expect(on.living!.disease!.counters.exposedRoom).toBe(0);
    expect(on.living!.disease!.counters.exposedContact).toBe(0);
  });

  it('D1: m2-nest for one game day has 0 exposures and the same hash with disease off', () => {
    const on = createScenarioSim({ seed: 2, scenario: 'm2-nest' });
    const off = createScenarioSim({ seed: 2, scenario: 'm2-nest', disease: false });
    run(on, DAY);
    run(off, DAY);
    const k = on.living!.disease!.counters;
    expect(k.exposedRoom + k.exposedContact + k.infected).toBe(0);
    expect(hashOf(on)).toBe(hashOf(off));
  });

  it('is deterministic with a source: two runs agree', () => {
    const a = colonyWith({ roomExposurePerCorpsePerTickQ32: CERTAIN / 100 });
    const b = colonyWith({ roomExposurePerCorpsePerTickQ32: CERTAIN / 100 });
    for (const c of [a, b]) {
      c.tasks!.allocationEnabled = true;
      plant(c, 6, ZoneKind.BROOD, 2_000);
      run(c, DAY / 6);
    }
    expect(hashOf(a)).toBe(hashOf(b));
    expect(base.scenario.id).toBe('m1-colony');
  });
});

describe('proximity allogrooming (numbers file section 14.2)', () => {
  const D = (c: Colony) => c.living!.disease!;

  /** A colony of `n` workers; nobody is stepped, so positions stay as placed. */
  function still(over: Partial<RuntimeDisease>, n = 6): Colony {
    return colonyWith(over, true, n);
  }

  /** Put every living entity far from the pair's bucket, then the pair `a`, `b` together. */
  function isolate(c: Colony, ids: number[]): void {
    const cols = c.sim.world.ants.cols;
    const keep = new Set(ids);
    for (let i = 0; i < c.sim.world.ants.hwm; i++) {
      if (((cols.flags[i] as number) & 1) === 0 || keep.has(i)) continue;
      place(c, i, ZoneKind.STORE, 4);
    }
    ids.forEach((i) => place(c, i, ZoneKind.BROOD, 0));
    c.hash.rebuild(cols, c.sim.world.ants.hwm, true);
  }

  function setExposed(c: Colony, i: number, tick: number): void {
    const cols = c.sim.world.ants.cols;
    cols.infection[i] = InfectionState.EXPOSED;
    cols.deathTick[i] = tick;
  }

  it('converts allogroomContactsPerRealDay 8 to 0.1448 per 10-tick visit (life-history rate)', () => {
    const d = loadDefaultRuntime('m2-nest').tuning.nest.disease;
    expect((d.allogroomContactsPerTickQ32 * 10) / 4_294_967_296).toBeCloseTo(0.1448, 3);
  });

  it('with no self-grooming, 0.77-0.83 of 2,000 exposed ants with a healthy partner are cleared within the carry', () => {
    const c = still({ selfGroomPerTickQ32: 0, killQ32: 0 });
    const [a, b] = workersOf(c) as [number, number];
    isolate(c, [a, b]);
    expect(
      c.hash.countAt(
        c.sim.world.ants.cols.layer[a]!,
        c.sim.world.ants.cols.posX[a]!,
        c.sim.world.ants.cols.posY[a]!,
      ),
    ).toBe(2);
    const cols = c.sim.world.ants.cols;
    let cleared = 0;
    for (let trial = 0; trial < 2_000; trial++) {
      const t0 = 100_000 + trial * 1_000;
      cols.infection[b] = 0;
      cols.deathTick[b] = 0;
      setExposed(c, a, t0);
      for (let t = t0; t < t0 + 550; t += 10) {
        // the partner stays healthy (a spore-bearing partner makes a contact a no-op: the 0.80 is
        // the all-healthy case of the numbers file; with spread on it is about 0.71)
        cols.infection[b] = 0;
        D(c).visit(a, t);
        if (cols.infection[a] === 0) break;
      }
      if (cols.infection[a] === 0) cleared++;
    }
    expect(cleared / 2_000).toBeGreaterThan(0.77);
    expect(cleared / 2_000).toBeLessThan(0.83);
  });

  it('an exposed ant alone in its bucket has no allogrooming contacts', () => {
    const c = still({ selfGroomPerTickQ32: 0, allogroomContactsPerTickQ32: CERTAIN / 10 });
    const [a] = workersOf(c) as [number];
    isolate(c, [a]);
    setExposed(c, a, 5_000);
    for (let t = 5_000; t < 5_500; t += 10) D(c).visit(a, t);
    expect(D(c).counters.allogroomContacts).toBe(0);
    expect(state(c, a)).toBe(InfectionState.EXPOSED);
  });

  it('a surface ant gets no allogrooming', () => {
    const c = still({ selfGroomPerTickQ32: 0, allogroomContactsPerTickQ32: CERTAIN / 10 });
    const [a, b] = workersOf(c) as [number, number];
    isolate(c, [a, b]);
    const cols = c.sim.world.ants.cols;
    cols.layer[a] = 0;
    cols.layer[b] = 0;
    c.hash.rebuild(cols, c.sim.world.ants.hwm, true);
    setExposed(c, a, 5_000);
    for (let t = 5_000; t < 5_500; t += 10) D(c).visit(a, t);
    expect(D(c).counters.allogroomContacts).toBe(0);
  });

  it('the partner is exposed by contact at about 0.05 per contact, and a contact happens once per visit', () => {
    const c = still({
      selfGroomPerTickQ32: 0,
      groomClearQ32: 0,
      allogroomContactsPerTickQ32: CERTAIN / 10,
    });
    const [a, b] = workersOf(c) as [number, number];
    isolate(c, [a, b]);
    const cols = c.sim.world.ants.cols;
    const n = 4_000;
    let hit = 0;
    for (let k = 0; k < n; k++) {
      const t = 10_000 + k * 10;
      cols.infection[b] = 0;
      cols.deathTick[b] = 0;
      setExposed(c, a, t);
      D(c).visit(a, t);
      if (((cols.infection[b] as number) & 3) === InfectionState.EXPOSED) {
        hit++;
        expect(cols.infection[b]! & 4).toBe(4); // contact route
      }
    }
    expect(D(c).counters.allogroomContacts).toBe(n);
    expect(hit / n).toBeGreaterThan(0.035);
    expect(hit / n).toBeLessThan(0.065);
  });

  it('draws the partner among the others of the bucket (never itself), all of them reachable', () => {
    const c = still({
      selfGroomPerTickQ32: 0,
      groomClearQ32: 0,
      contactTransmissionQ32: CERTAIN,
      allogroomContactsPerTickQ32: CERTAIN / 10,
    });
    const ws = workersOf(c);
    const [a, ...others] = ws.slice(0, 4) as [number, number, number, number];
    isolate(c, [a, ...others]);
    const cols = c.sim.world.ants.cols;
    const seen = new Set<number>();
    for (let k = 0; k < 200; k++) {
      const t = 20_000 + k * 10;
      for (const o of others) cols.infection[o] = 0;
      setExposed(c, a, t);
      D(c).visit(a, t);
      for (const o of others) if (cols.infection[o]) seen.add(o);
      expect(state(c, a)).toBe(InfectionState.EXPOSED);
    }
    expect([...seen].sort((p, q) => p - q)).toEqual([...others].sort((p, q) => p - q));
  });

  it('rate 0 reproduces the trophallaxis-only model (pinned hash of a disease run)', () => {
    const c = colonyWith({
      allogroomContactsPerTickQ32: 0,
      contactTransmissionQ32: CERTAIN / 4,
      groomClearQ32: CERTAIN / 5,
    });
    const cols = c.sim.world.ants.cols;
    workersOf(c).forEach((w, k) => {
      place(c, w, ZoneKind.BROOD, k % 3);
      cols.crop[w] = k % 2 === 1 ? 0 : base.species[0]!.worker.cropCapNg;
      if (k % 4 === 0) D(c).expose(w, false);
    });
    run(c, 1_200);
    expect(D(c).counters.allogroomContacts).toBe(0);
    expect(hashOf(c)).toBe(RATE_ZERO_HASH);
  });

  it('D1: m2-nest for one game day still has 0 exposures with the rule on', () => {
    const on = createScenarioSim({ seed: 2, scenario: 'm2-nest' });
    run(on, DAY);
    const k = on.living!.disease!.counters;
    expect(k.exposedRoom + k.exposedContact + k.allogroomContacts).toBe(0);
  });
});
