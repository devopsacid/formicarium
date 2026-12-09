import { describe, expect, it } from 'vitest';
import { Nutrient, ZoneKind } from '@formicarium/protocol';
import { StateHasher } from './hash.ts';
import { createSim } from './sim.ts';
import { ScenarioEvents, eventsSection } from './events.ts';
import { EventKind, type RuntimeEvent, type RuntimePile } from './runtime/scenario.ts';
import { NestTable, addLegacyNest } from './nest.ts';
import { SoilGrid } from './soil.ts';
import { Flag, Kind } from './store.ts';
import { WorldTables } from './world.ts';

const CM = 256;

type EventDef = RuntimeEvent;
const none = { atTick: -1, whenWorkersAtLeast: 0, nutrient: 0, colony: 0, pile: null } as const;
const cut = (trigger: { atTick?: number; workers?: number }, nutrient: number): EventDef => ({
  ...none,
  kind: EventKind.CUT_NUTRIENT,
  atTick: trigger.atTick ?? -1,
  whenWorkersAtLeast: trigger.workers ?? 0,
  nutrient: nutrient as 0 | 1,
});
const removeQueen = (atTick: number, colony: number): EventDef => ({
  ...none,
  kind: EventKind.REMOVE_QUEEN,
  atTick,
  colony,
});
const addPile = (atTick: number, pile: RuntimePile): EventDef => ({
  ...none,
  kind: EventKind.ADD_PILE,
  atTick,
  pile,
});

function setup(defs: EventDef[], capacity = 64) {
  const sim = createSim({ seed: 1, capacity });
  const tables = new WorldTables(1000 * CM, 1000 * CM, 2);
  tables.addEntrance(300 * CM, 400 * CM, 0, 0);
  tables.addPile(0, 0, 0, 10, 5000, 255, { nutrient: Nutrient.SUGAR, renewQ8: 256 });
  tables.addPile(1, 1, 0, 10, 4000, 255, { nutrient: Nutrient.PREY, renewQ8: 256 });
  const nests = new NestTable(tables, new SoilGrid(1, 256, 64));
  addLegacyNest(nests, {
    colony: 0,
    entrance: 0,
    widthPu: 40 * CM,
    heightPu: 20 * CM,
    portalXPu: 20 * CM,
    middenOffsetXPu: 40 * CM,
    middenOffsetYPu: 0,
    zones: [{ kind: ZoneKind.STORE, x0: 0, y0: 0, x1: 8 * CM, y1: 8 * CM }],
  });
  nests.storeSugar[0] = 111;
  nests.storePrey[0] = 222;
  const events = new ScenarioEvents(defs, { tables, nests, ants: sim.world.ants });
  return { sim, tables, nests, events, ants: sim.world.ants };
}

describe('time-triggered events', () => {
  it('fire at their tick, in array order, once', () => {
    const { tables, events } = setup([
      cut({ atTick: 5 }, Nutrient.SUGAR),
      cut({ atTick: 9 }, Nutrient.PREY),
    ]);
    for (let t = 0; t < 5; t++) events.update(t);
    expect(tables.pileStock[0]).toBe(5000);
    expect(events.next).toBe(0);
    events.update(5);
    expect(events.next).toBe(1);
    expect([tables.pileStock[0], tables.pileStock[1]]).toEqual([0, 4000]);
    events.update(8);
    expect(events.next).toBe(1);
    events.update(9);
    expect(events.next).toBe(2);
    expect(tables.pileStock[1]).toBe(0);
    events.update(10_000);
    expect(events.next).toBe(2);
  });

  it('a later event waits for an earlier one even when its own time has come', () => {
    const { events } = setup([cut({ atTick: 50 }, 0), cut({ atTick: 10 }, 1)]);
    events.update(20);
    expect(events.next).toBe(0);
    events.update(50);
    expect(events.next).toBe(2); // both are due now and fire in array order
  });

  it('cutNutrient zeroes stock and renewal of that nutrient; a prey cut empties the nest prey store', () => {
    const { tables, nests, events } = setup([cut({ atTick: 0 }, Nutrient.PREY)]);
    events.update(0);
    expect(tables.pileStock[1]).toBe(0);
    expect(tables.pileRenewQ8[1]).toBe(0);
    expect(tables.pileStock[0]).toBe(5000); // sugar untouched
    expect(nests.storePrey[0]).toBe(0);
    expect(nests.storeSugar[0]).toBe(111);
  });

  it('a sugar cut keeps the nest stores (they drain by use, ADR-008 section k)', () => {
    const { nests, events } = setup([cut({ atTick: 0 }, Nutrient.SUGAR)]);
    events.update(0);
    expect([nests.storeSugar[0], nests.storePrey[0]]).toEqual([111, 222]);
  });

  it('addPile appends a pile row with all its format-2 fields', () => {
    const { tables, events } = setup([
      addPile(3, {
        xPu: 7,
        yPu: 8,
        radiusPu: 9,
        stockNg: 12_345,
        capNg: 20_000,
        renewNgPerTickQ8: 33,
        qualityQ8: 200,
        nutrient: 1,
        food: 4,
      }),
    ]);
    events.update(3);
    expect(tables.pileCount).toBe(3);
    expect([tables.pileX[2], tables.pileY[2], tables.pileRadiusPu[2], tables.pileStock[2]]).toEqual(
      [7, 8, 9, 12_345],
    );
    expect([tables.pileQualityQ8[2], tables.pileNutrient[2], tables.pileFood[2]]).toEqual([
      200, 1, 4,
    ]);
    expect([tables.pileCap[2], tables.pileRenewQ8[2]]).toEqual([20_000, 33]);
  });
});

describe('removeQueen', () => {
  function withQueen() {
    const s = setup([removeQueen(0, 0)]);
    s.ants.spawn(Kind.WORKER, 0, 0, 2, 0, 0, 0);
    s.ants.spawn(Kind.QUEEN, 0, 0, 2, 0, 0, 0);
    s.ants.spawn(Kind.QUEEN, 0, 0, 3, 0, 0, 1); // another colony's queen
    s.ants.commit(0);
    return s;
  }

  it('marks the colony queen REMOVED (cause 11, tick) and kills only her', () => {
    const s = withQueen();
    s.events.update(7);
    const c = s.ants.cols;
    expect([c.deathCause[0], c.deathCause[1], c.deathCause[2]]).toEqual([0, 11, 0]);
    expect(c.deathTick[1]).toBe(7);
    expect((c.flags[1] as number) & Flag.DYING).toBe(Flag.DYING);
    expect((c.flags[2] as number) & Flag.DYING).toBe(0);
  });

  it('calls a replaced hook instead (the death system of a later lane)', () => {
    const s = withQueen();
    const seen: number[][] = [];
    s.events.onRemoveQueen = (index, tick) => void seen.push([index, tick]);
    s.events.update(4);
    expect(seen).toEqual([[1, 4]]);
    expect((s.ants.cols.flags[1] as number) & Flag.DYING).toBe(0);
  });

  it('does nothing when the colony has no queen', () => {
    const s = setup([removeQueen(0, 0)]);
    s.events.update(0);
    expect(s.events.next).toBe(1);
  });
});

describe('worker-count triggers', () => {
  function withWorkers(n: number) {
    const s = setup([cut({ workers: 5 }, 0)]);
    for (let k = 0; k < n; k++) s.ants.spawn(Kind.WORKER, 0, 0, 2, 0, 0, 0);
    s.ants.spawn(Kind.BROOD, 0, 0, 2, 0, 0, 0); // brood and queens are not workers
    s.ants.spawn(Kind.QUEEN, 0, 0, 2, 0, 0, 0);
    s.ants.commit(0);
    return s;
  }

  it('fires once at least that many workers are alive, checked on ticks divisible by 10', () => {
    const s = withWorkers(5);
    s.events.update(3); // not a window tick
    expect(s.events.next).toBe(0);
    s.events.update(10);
    expect(s.events.next).toBe(1);
  });

  it('does not fire below the count; dying workers do not count', () => {
    const s = withWorkers(5);
    s.ants.kill(0);
    s.events.update(10);
    expect(s.events.next).toBe(0);
  });
});

describe('EVENTS hash section', () => {
  it('has tag 7 and hashes the index of the next event', () => {
    const defs: EventDef[] = [cut({ atTick: 1 }, 0), cut({ atTick: 2 }, 1)];
    const hashAfter = (ticks: number): string => {
      const { events } = setup(defs);
      for (let t = 0; t <= ticks; t++) events.update(t);
      const sec = eventsSection(events);
      expect(sec.tag).toBe(7);
      const h = new StateHasher();
      h.word(sec.wordCount({} as never));
      sec.write(h, {} as never);
      expect(h.wordCount).toBe(1 + sec.wordCount({} as never));
      const l = h.lanes();
      return `${l[0]}:${l[1]}`;
    };
    expect(hashAfter(0)).not.toBe(hashAfter(1));
    expect(hashAfter(1)).not.toBe(hashAfter(2));
    expect(hashAfter(2)).toBe(hashAfter(50));
  });
});
