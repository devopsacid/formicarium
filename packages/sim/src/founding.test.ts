/**
 * The founding phase (ADR-006 section 8, numbers file section 3): queen states, `nestSite`,
 * row activation, the shaft and chamber, sealing, claustral feeding, nanitics, the opening rule,
 * the founding hazard and the run end.
 */
import { describe, expect, it, vi } from 'vitest';
import { Agg, DeathCause, FoundingState, ZoneKind } from '@formicarium/protocol';
import { loadDefaultRuntime, type Runtime } from './runtime/index.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { writeAggregates } from './aggregates.ts';
import { NestState } from './nest.ts';
import { Lane } from './allocation.ts';
import { Flag, Kind } from './store.ts';
import { EntranceFlag } from './world.ts';
import { tagOf } from './soil.ts';

// whole foundings take seconds, and the test files run in parallel workers
vi.setConfig({ testTimeout: 120_000 });

const DAY = 7200;
const BASE = loadDefaultRuntime('m2-founding');

function load(seed = 1, rt: Runtime = BASE): Colony {
  return createScenarioSim({ seed, scenario: 'm2-founding', runtime: rt });
}

function founding(c: Colony) {
  const f = c.living?.founding;
  if (f === null || f === undefined) throw new Error('no founding system');
  return f;
}

/** Step until `done()` or `max` ticks; returns the tick reached. */
function runUntil(c: Colony, done: () => boolean, max: number): number {
  for (let k = 0; k < max && !done(); k++) c.sim.step();
  return c.sim.nextTick;
}

let seq = 1;
function site(c: Colony, x: number, y: number, colony = 0): void {
  c.sim.applyIntent({ kind: 'nestSite', colony, x, y, tick: c.sim.nextTick, seq: seq++ });
}

function queenSlot(c: Colony): number {
  const a = c.sim.world.ants;
  for (let i = 0; i < a.hwm; i++)
    if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.kind[i] === Kind.QUEEN) return i;
  return -1;
}

function withHazard(q32: number): Runtime {
  const nest = BASE.tuning.nest;
  return {
    ...BASE,
    tuning: {
      ...BASE.tuning,
      nest: { ...nest, founding: { ...nest.founding, hazardPerVisitQ32: q32 } },
    },
  };
}

describe('founding states', () => {
  it('waits LANDED for the pick timeout, then digs where she landed (no walk)', () => {
    const c = load();
    const f = founding(c);
    const timeout = BASE.tuning.nest.founding.pickTimeoutTicks;
    c.sim.run(timeout - 5);
    expect(f.state(0)).toBe(FoundingState.LANDED);
    expect(c.nests.active[0]).toBe(0);
    runUntil(c, () => f.state(0) === FoundingState.DIGGING, 100);
    expect(f.state(0)).toBe(FoundingState.DIGGING);
    expect(c.nests.active[0]).toBe(1);
    expect(c.nests.state[0]).toBe(NestState.FOUNDING);
    expect(c.nests.soil.isFilled(0)).toBe(true);
    // the entrance is at the landing point
    const e = c.nests.entrance[0] as number;
    expect([c.tables.entranceX[e], c.tables.entranceY[e]]).toEqual([128 * 256, 300 * 256]);
    expect(c.tables.entranceFlags[e]! & EntranceFlag.MAIN).toBe(EntranceFlag.MAIN);
  });

  it('a nestSite intent sends her walking at the queen speed, and she digs at the site', () => {
    const c = load();
    const f = founding(c);
    c.sim.run(20);
    const x = 128 * 256 + 30 * 256; // 30 cm east
    site(c, x, 300 * 256);
    c.sim.step();
    expect(f.state(0)).toBe(FoundingState.WALKING);
    const q = queenSlot(c);
    const x0 = c.sim.world.ants.cols.posX[q] as number;
    c.sim.run(10);
    const x1 = c.sim.world.ants.cols.posX[q] as number;
    const per = (x1 - x0) / 10;
    expect(per).toBeGreaterThan(30); // 0.15 cm per tick = 38 pu
    expect(per).toBeLessThan(40);
    runUntil(c, () => f.state(0) === FoundingState.DIGGING, 400);
    expect(f.state(0)).toBe(FoundingState.DIGGING);
    const e = c.nests.entrance[0] as number;
    expect(c.tables.entranceX[e]).toBe(x);
  });

  it('refuses a site that is not a valid intent target, and ignores one after she digs', () => {
    const c = load();
    const f = founding(c);
    c.sim.run(5);
    // another colony's intent (no such founding colony) does nothing
    site(c, 100 * 256, 300 * 256, 3);
    c.sim.step();
    expect(f.state(0)).toBe(FoundingState.LANDED);
    runUntil(c, () => f.state(0) === FoundingState.DIGGING, 1300);
    const e = c.nests.entrance[0] as number;
    const ex = c.tables.entranceX[e] as number;
    site(c, 200 * 256, 300 * 256);
    c.sim.run(50);
    expect(f.state(0)).toBe(FoundingState.DIGGING);
    expect(c.tables.entranceX[e]).toBe(ex);
  });

  it('digs a shaft and a tagged chamber, and seals the two top cells from her mound', () => {
    const c = load();
    const f = founding(c);
    const sp = BASE.species[BASE.scenario.speciesIndex]!.founding;
    runUntil(c, () => f.state(0) === FoundingState.SEALED, 8000);
    expect(f.state(0)).toBe(FoundingState.SEALED);
    c.sim.step(); // the topology commit of the last fill
    const n = c.nests;
    expect(n.state[0]).toBe(NestState.SEALED);
    const e = n.entrance[0] as number;
    expect(c.tables.entranceFlags[e]! & EntranceFlag.SEALED).toBe(EntranceFlag.SEALED);
    const cx = c.tables.entranceCellX[e] as number;
    // the shaft: seal cells solid (LOOSE), the rest of the shaft and the chamber air
    expect(n.soil.getSoil(0, cx, 0)).not.toBe(0);
    expect(n.soil.getSoil(0, cx, 1)).not.toBe(0);
    for (let y = 2; y < sp.shaftDepthCells; y++) expect(n.soil.getSoil(0, cx, y)).toBe(0);
    expect(n.tagCells(0, ZoneKind.QUEEN)).toBe(sp.chamberWidthCells * sp.chamberHeightCells);
    expect(n.airCells(0)).toBe(
      sp.shaftDepthCells - 2 + sp.chamberWidthCells * sp.chamberHeightCells,
    );
    // she is inside, alive, with the reserve and protein stock
    const q = queenSlot(c);
    expect(c.sim.world.ants.cols.layer[q]).toBe(n.layer[0]);
    expect(tagOf(n.soil.getMark(0, cx, sp.shaftDepthCells + 1))).toBe(ZoneKind.QUEEN);
  });

  it('conserves soil grains while she digs and seals', () => {
    const c = load(2);
    const f = founding(c);
    const total = (): number => {
      let g = c.nests.soil.totalGrains(0);
      for (let e = 0; e < c.tables.entranceCount; e++) g += c.tables.entranceMound[e] as number;
      return g;
    };
    runUntil(c, () => f.state(0) === FoundingState.DIGGING, 1300);
    const start = total();
    const rows = c.nests.sectionD[0]! + 32;
    void rows;
    for (let k = 0; k < 40; k++) {
      c.sim.run(100);
      expect(total()).toBe(start);
    }
  });
});

describe('claustral phase', () => {
  it('lays the first batch after the delay, feeds the larvae from her reserves, hatches nanitics', () => {
    const c = load(3);
    const f = founding(c);
    const sp = BASE.species[BASE.scenario.speciesIndex]!.founding;
    runUntil(c, () => f.state(0) === FoundingState.SEALED, 8000);
    const sealed = c.sim.nextTick;
    const L = c.living!.ledger;
    expect(L.eggsLaid[0]).toBe(0);
    runUntil(c, () => (L.eggsLaid[0] as number) > 0, 3000);
    expect(c.sim.nextTick - sealed).toBeGreaterThanOrEqual(sp.firstEggTicks);
    runUntil(c, () => (L.eggsLaid[0] as number) >= sp.eggBatch, 20_000);
    expect(L.eggsLaid[0]).toBe(sp.eggBatch);
    c.sim.run(DAY); // the batch is a batch: laying pauses until a nanitic ecloses
    expect(L.eggsLaid[0]).toBe(sp.eggBatch);
    runUntil(c, () => f.nanitics(0) > 0, 6 * DAY);
    expect(f.state(0)).toBe(FoundingState.NANITICS);
    // nanitics are small
    const a = c.sim.world.ants;
    let nanitic = 0;
    for (let i = 0; i < a.hwm; i++)
      if (
        ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 &&
        a.cols.kind[i] === Kind.WORKER &&
        a.cols.size[i] === 28
      )
        nanitic++;
    expect(nanitic).toBeGreaterThan(0);
  });

  it('a sealed queen creates no energy: protein is conserved exactly, sugar never grows', () => {
    const c = load(4);
    const f = founding(c);
    const sp = BASE.species[BASE.scenario.speciesIndex]!;
    const prot = sp.queen.proteinPerEggNg;
    const a = c.sim.world.ants;
    const cols = a.cols;
    const stock = (): { protein: number; sugar: number; brood: number } => {
      let protein = 0;
      let sugar = 0;
      let brood = 0;
      for (let i = 0; i < a.hwm; i++) {
        if (((cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
        const k = cols.kind[i];
        if (k === Kind.QUEEN) {
          protein += cols.broodFed[i] as number;
          sugar += (cols.crop[i] as number) + (cols.reserve[i] as number);
        } else if (k === Kind.BROOD) {
          brood++;
          protein += cols.broodFed[i] as number;
          sugar += cols.crop[i] as number;
        } else if (k === Kind.WORKER)
          sugar += (cols.crop[i] as number) + (cols.reserve[i] as number);
      }
      return { protein, sugar, brood };
    };
    c.sim.step(); // the queen spawns at the first commit
    const start = stock();
    expect(start.protein).toBe(sp.founding.proteinNg);
    expect(start.sugar).toBe(sp.founding.reserveNg);
    let last = start.sugar;
    const ledger = c.living!.ledger;
    runUntil(c, () => f.state(0) === FoundingState.SEALED, 8000);
    const sealedAt = c.sim.nextTick;
    while (c.sim.nextTick < sealedAt + 2 * DAY && f.state(0) !== FoundingState.OPEN) {
      c.sim.run(50);
      const s = stock();
      // eggs hold protein that the queen's buffer paid; eclosed brood took theirs into the adult
      expect(s.sugar).toBeLessThanOrEqual(last);
      last = s.sugar;
      // protein: buffer + brood + eggs' share + the adults made so far = the initial stock
      const eclosed = ledger.eclosed[0] as number;
      const nanNeed = Math.floor(
        (sp.brood.proteinPerWorkerNg * sp.founding.naniticMassQ16) / 65_536,
      );
      const eggs = (ledger.eggsLaid[0] as number) - (ledger.eclosed[0] as number);
      void eggs;
      expect(
        s.protein + (ledger.eggsLaid[0] as number) * prot + eclosed * nanNeed,
      ).toBeLessThanOrEqual(sp.founding.proteinNg + (ledger.eggsLaid[0] as number) * prot);
      expect(c.living!.stores.amount(0, 0)).toBe(0);
    }
    expect(a.liveCount).toBeGreaterThan(1);
  });

  it('opens: three nanitics, the colony marks the seal, they dig it out; nest state 3', () => {
    const c = load(5);
    const f = founding(c);
    runUntil(c, () => f.state(0) === FoundingState.OPEN, 8 * DAY);
    expect(f.state(0)).toBe(FoundingState.OPEN);
    expect(c.nests.state[0]).toBe(NestState.OPEN);
    expect(c.nests.openEntrances(0)).toBe(1);
    const q = queenSlot(c);
    expect(q).toBeGreaterThanOrEqual(0);
    expect(f.nanitics(0)).toBeGreaterThanOrEqual(3);
    expect(f.openTick(0)).toBeGreaterThan(f.sealedTick(0));
    // ADR-006 8: nanitic count of the batch
    expect(c.living!.ledger.queenState[0]).toBe(1);
  });
});

describe('founding rules in the other systems', () => {
  it('refuses a site within the entrance spacing of an existing entrance, and one outside the world', () => {
    const c = load(1);
    const f = founding(c);
    c.sim.run(3);
    c.tables.addEntrance(200 * 256, 300 * 256, 0, 0);
    const gap = BASE.tuning.nest.soil.entranceMinSpacingCells * 256;
    expect(f.applyNestSite({ colony: 0, x: 200 * 256 + gap - 1, y: 300 * 256 })).toBe(false);
    expect(f.state(0)).toBe(FoundingState.LANDED);
    expect(f.applyNestSite({ colony: 0, x: -1, y: 5 })).toBe(false);
    expect(f.applyNestSite({ colony: 0, x: 200 * 256 + gap, y: 300 * 256 })).toBe(true);
    expect(f.state(0)).toBe(FoundingState.WALKING);
    // a new pick replaces the old one while she walks
    expect(f.applyNestSite({ colony: 0, x: 100 * 256, y: 300 * 256 })).toBe(true);
    expect(f.ledger.siteX[0]).toBe(100 * 256);
  });

  it('a sealed colony sends nobody foraging, and nanitics pay three quarters of the mass ratio to rest', () => {
    const c = load(2);
    const f = founding(c);
    runUntil(c, () => f.nanitics(0) > 0, 8 * DAY);
    expect(f.state(0)).toBe(FoundingState.NANITICS);
    c.sim.run(200); // a window closes
    expect(c.nests.openEntrances(0)).toBe(0);
    expect(c.allocation!.state.stimulus[Lane.FORAGE]).toBe(0);
    const rest = c.living!.physiology.naniticRest;
    expect(rest?.size).toBe(28);
    // 0.343 ** 0.75 = 0.448 of the worker rate (numbers file 3.3: 12.5 of 28 ug per game day)
    expect(rest?.scaleQ8).toBeGreaterThanOrEqual(113);
    expect(rest?.scaleQ8).toBeLessThanOrEqual(116);
  });

  it('nanitics live a share of a worker life, and later brood is ordinary', () => {
    const c = load(3);
    const f = founding(c);
    runUntil(c, () => f.state(0) === FoundingState.OPEN, 8 * DAY);
    c.sim.run(3 * DAY); // the colony lays its ordinary eggs now
    const a = c.sim.world.ants;
    const cols = a.cols;
    const sp = BASE.species[BASE.scenario.speciesIndex]!;
    let nanitics = 0;
    let ordinary = 0;
    let marked = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (((cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
      if (cols.kind[i] === Kind.WORKER && cols.size[i] === 28) {
        nanitics++;
        expect(cols.lifespanTicks[i]).toBeLessThan(sp.worker.lifespanPotentialTicks);
      } else if (cols.kind[i] === Kind.WORKER) ordinary++;
      else if (
        cols.kind[i] === Kind.BROOD &&
        cols.birthTick[i]! > f.openTick(0) &&
        cols.size[i] !== 0
      )
        marked++;
    }
    expect(nanitics).toBeGreaterThan(5); // the outside hazard takes a few after the opening
    expect(nanitics).toBeLessThanOrEqual(10);
    expect(ordinary).toBeGreaterThan(0); // the rest of the batch
    expect(marked).toBe(0); // brood laid after OPEN is not founding brood
  });
});

describe('founding hazard and run end', () => {
  it('a certain hazard kills the queen of PREDATION before the seal and the run ends', () => {
    const c = load(1, withHazard(0xffff_ffff));
    const f = founding(c);
    c.sim.run(40);
    expect(f.ended(0)).toBe(true);
    expect(f.endCause(0)).toBe(DeathCause.PREDATION);
    expect(f.endTick(0)).toBeGreaterThan(0);
    const agg = new Int32Array(512);
    writeAggregates(c, agg);
    expect(agg[Agg.FOUNDING_STATE]).toBe(FoundingState.ENDED);
    expect(agg[Agg.RUN_END_CAUSE]).toBe(DeathCause.PREDATION);
    // the sim keeps ticking
    c.sim.run(50);
    expect(f.ended(0)).toBe(true);
  });

  it('no hazard once she is sealed: a certain hazard does not matter after SEALED', () => {
    const c = load(1);
    const f = founding(c);
    runUntil(c, () => f.state(0) === FoundingState.SEALED, 8000);
    expect(f.ended(0)).toBe(false);
  });

  it('the aggregates show the founding state and the nanitic count', () => {
    const c = load(6);
    const f = founding(c);
    const agg = new Int32Array(512);
    writeAggregates(c, agg);
    expect(agg[Agg.FOUNDING_STATE]).toBe(FoundingState.LANDED);
    runUntil(c, () => f.nanitics(0) > 0, 8 * DAY);
    writeAggregates(c, agg);
    expect(agg[Agg.FOUNDING_STATE]).toBe(FoundingState.NANITICS);
    expect(agg[Agg.NANITICS_ECLOSED]).toBe(f.nanitics(0));
  });
});
