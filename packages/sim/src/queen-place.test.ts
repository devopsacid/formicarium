/**
 * The queen lives in the preferred BROOD room of a nest with several rooms (ADR-006 addendum
 * M2-BAL3, rule S2): she walks there after `queenMinStayTicks`, the QUEEN field seeds her room,
 * she lays nothing while walking and lays into the room she sits in.
 */
import { describe, expect, it, vi } from 'vitest';
import { DeathCause, ZoneKind } from '@formicarium/protocol';
import { RoomFlag } from './climate.ts';
import { Field } from './flowfield.ts';
import { Mark } from './soil.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';
import { loadDefaultRuntime } from './runtime/index.ts';
import { captureSave, restoreSave } from './save/index.ts';

vi.setConfig({ testTimeout: 180_000 });

const MIN_STAY = 1800; // queenMinStayGameDays 0.25 x 7,200 ticks

/** m1-colony whose BROOD and PUPA tags are removed from the chamber A, plus a BROOD room B (x 80, 20 x 20) joined by a tunnel. */
function twoRooms(seed: number): { c: Colony; roomA: number; roomB: number; q: number } {
  const rt = loadDefaultRuntime('m1-colony');
  const c = createScenarioSim({ seed, scenario: 'm1-colony', runtime: rt });
  c.sim.step();
  const g = c.nests.soil;
  for (let cy = 0; cy < 30; cy++)
    for (let cx = 0; cx < 40; cx++)
      if (g.getSoil(0, cx, cy) === 0) {
        const tag = g.getMark(0, cx, cy) >> 4;
        if (tag === ZoneKind.BROOD || tag === ZoneKind.PUPA) g.setMark(0, cx, cy, 0);
      }
  g.carve(0, 80, 10, 20, 20, ZoneKind.BROOD);
  g.carve(0, 40, 15, 40, 1, 0);
  g.commitTopology();
  const nav = c.nav!;
  const a = c.sim.world.ants;
  let q = -1;
  for (let i = 0; i < a.hwm; i++)
    if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.kind[i] === Kind.QUEEN) q = i;
  c.nests.storePrey[0] = 1_000_000_000;
  return {
    c,
    roomA: nav.rooms.roomAt(0, 10, 10),
    roomB: nav.rooms.roomAt(0, 90, 20),
    q,
  };
}

const roomOf = (c: Colony, q: number): number => {
  const k = c.sim.world.ants.cols;
  return c.nav!.rooms.roomAt(0, (k.posX[q] as number) >> 8, (k.posY[q] as number) >> 8);
};

describe('the queen walks to the preferred BROOD room', () => {
  it('stays the minimum stay, then walks through the tunnel on air cells, and sits in the room', () => {
    const { c, roomA, roomB, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    expect(c.nav!.climate.preferredBrood(0)).toBe(roomB);
    expect(roomOf(c, q)).toBe(roomA);
    let left = -1;
    let seated = -1;
    for (let t = 1; t <= 6000 && seated < 0; t++) {
      c.sim.step();
      const cx = (k.posX[q] as number) >> 8;
      const cy = (k.posY[q] as number) >> 8;
      expect(c.nests.soil.getSoil(0, cx, cy)).toBe(0); // air on every tick
      if (left < 0 && (k.taskTarget[q] as number) !== 0) left = t;
      if (left >= 0 && (k.taskTarget[q] as number) === 0) seated = t;
    }
    expect(left).toBeGreaterThanOrEqual(MIN_STAY - 20);
    expect(left).toBeLessThanOrEqual(MIN_STAY + 40);
    expect(seated).toBeGreaterThan(left);
    expect(seated - left).toBeLessThan(1500); // ~70 cm at 1.5 cm/s is about 470 ticks
    expect(roomOf(c, q)).toBe(roomB);
  });

  it('lays no egg while walking and lays inside the BROOD room afterwards', () => {
    const { c, roomB, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    const L = c.living!.ledger;
    let walkingEggs = 0;
    let prev = L.eggsLaid[0] as number;
    let arrived = -1;
    for (let t = 1; t <= 9000; t++) {
      c.sim.step();
      const now = L.eggsLaid[0] as number;
      if ((k.taskTarget[q] as number) !== 0 && now !== prev) walkingEggs++;
      prev = now;
      if (arrived < 0 && t > MIN_STAY && (k.taskTarget[q] as number) === 0) arrived = t;
    }
    expect(arrived).toBeGreaterThan(0);
    expect(walkingEggs).toBe(0);
    // eggs laid after she sat down lie in room B (a few are carried out or hatched: count the egg stage)
    const a = c.sim.world.ants;
    let inB = 0;
    let eggs = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== Kind.BROOD)
        continue;
      if (a.cols.broodStage[i] !== 0) continue;
      eggs++;
      if (roomOf(c, i) === roomB) inB++;
    }
    expect(eggs).toBeGreaterThan(5);
    expect(inB / eggs).toBeGreaterThan(0.9);
  });

  it('the QUEEN field seeds the air cells of the preferred room while she walks and after she sat', () => {
    const { c, roomA, roomB, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    const f = c.nav!.fields;
    const costOf = (x: number, y: number): number => f.cost(0, Field.QUEEN, x, y);
    for (let t = 1; t <= 2200; t++) c.sim.step();
    expect((k.taskTarget[q] as number) !== 0).toBe(true); // walking
    expect(costOf(90, 20)).toBe(0);
    expect(costOf(95, 25)).toBe(0);
    expect(costOf(10, 10)).toBeGreaterThan(0);
    for (let t = 1; t <= 4000; t++) c.sim.step();
    expect(roomOf(c, q)).toBe(roomB);
    expect(costOf(90, 20)).toBe(0);
    expect(costOf(10, 10)).toBeGreaterThan(0);
    expect(roomA).not.toBe(roomB);
  });

  it('a tunnel filled mid-walk: she sits where she stands, the field seeds her room, she retries later', () => {
    const { c, roomA, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    let t = 0;
    while ((k.taskTarget[q] as number) === 0 && t++ < 4000) c.sim.step();
    for (let i = 0; i < 60; i++) c.sim.step(); // a few cells into the walk
    expect((k.taskTarget[q] as number) !== 0).toBe(true);
    // close the tunnel (x 41..79, y 15) with rock
    const g = c.nests.soil;
    for (let x = 41; x < 80; x++) g.setSoil(0, x, 15, 0xf0 | 15);
    g.commitTopology();
    for (let i = 0; i < 60; i++) c.sim.step();
    expect(k.taskTarget[q]).toBe(0);
    const room = roomOf(c, q);
    expect(room).toBe(roomA);
    expect(
      c.nav!.fields.cost(0, Field.QUEEN, (k.posX[q] as number) >> 8, (k.posY[q] as number) >> 8),
    ).toBe(0);
  });

  it('a one-room nest is untouched: no walk, her columns stay 0', () => {
    const c = createScenarioSim({ seed: 3, scenario: 'm1-colony' });
    for (let t = 0; t < 4000; t++) c.sim.step();
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++)
      if (a.cols.kind[i] === Kind.QUEEN) {
        expect(a.cols.taskTarget[i]).toBe(0);
        expect(a.cols.taskTimer[i]).toBe(0);
      }
  });
});

describe('the queen field and the queen room edge cases', () => {
  it('her death reverts the QUEEN seeds to the tag rule in the same tick', () => {
    const { c, roomB, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    for (let t = 1; t <= 7000 && !(t > MIN_STAY && k.taskTarget[q] === 0); t++) c.sim.step();
    for (let t = 0; t < 200; t++) c.sim.step();
    expect(roomOf(c, q)).toBe(roomB);
    expect(c.nav!.fields.cost(0, Field.QUEEN, 90, 20)).toBe(0);
    expect(c.nav!.fields.cost(0, Field.QUEEN, 10, 10)).toBeGreaterThan(0);
    expect(c.death!.die(q, DeathCause.REMOVED)).toBe(true);
    // no step in between: the hook of the death path reseeded the row
    expect(c.nav!.fields.cost(0, Field.QUEEN, 90, 20)).toBeGreaterThan(0);
    const pt = new Int32Array(2);
    expect(c.nests.zoneCentre(0, ZoneKind.QUEEN, pt)).toBe(true);
    expect(c.nav!.fields.cost(0, Field.QUEEN, pt[0]! >> 8, pt[1]! >> 8)).toBe(0);
  });

  it('a flooded room waives the minimum stay', () => {
    const { c, roomA, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    for (let t = 0; t < 300; t++) c.sim.step();
    expect(k.taskTarget[q]).toBe(0);
    // the groundwater rises above chamber A: it floods, the queen leaves long before the minimum stay
    expect(roomOf(c, q)).toBe(roomA);
    // chamber A turns wet (pond cells): it floods, and the queen leaves long before the minimum stay
    const g = c.nests.soil;
    for (let cy = 0; cy < 30; cy++)
      for (let cx = 0; cx < 40; cx++)
        if (g.getSoil(0, cx, cy) === 0) g.setMark(0, cx, cy, g.getMark(0, cx, cy) | Mark.WET);
    c.nav!.environment(0);
    expect(c.nav!.climate.roomFlags(0, roomA) & RoomFlag.FLOODED).not.toBe(0);
    let t = 0;
    while (k.taskTarget[q] === 0 && t++ < 400) c.sim.step();
    expect(t).toBeLessThan(400);
    expect(300 + t).toBeLessThan(MIN_STAY);
  });
  it('every BROOD room flooded: she walks to the dry QUEEN room instead of staying to drown', () => {
    const { c, roomA, roomB, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    for (let t = 1; t <= 7000 && !(t > MIN_STAY && k.taskTarget[q] === 0); t++) c.sim.step();
    for (let t = 0; t < 100; t++) c.sim.step();
    expect(roomOf(c, q)).toBe(roomB);
    const g = c.nests.soil;
    for (let cy = 10; cy < 30; cy++)
      for (let cx = 80; cx < 100; cx++) g.setMark(0, cx, cy, g.getMark(0, cx, cy) | Mark.WET);
    c.nav!.environment(0);
    expect(c.nav!.climate.preferredBrood(0)).toBe(0);
    expect(c.nav!.queenTarget(0)).toBe(roomA);
    for (let t = 0; t < 2500 && roomOf(c, q) !== roomA; t++) c.sim.step();
    expect(roomOf(c, q)).toBe(roomA);
  });
  it('a full relocation (start, walk, seat, egg) and 100 reseeds allocate no buffers', () => {
    const { c, roomB, q } = twoRooms(3);
    const k = c.sim.world.ants.cols;
    for (let t = 0; t < 200; t++) c.sim.step();
    for (let r = 0; r < 20; r++) c.nav!.reseed(0); // warm up
    const before = process.memoryUsage();
    for (let t = 1; t <= 4500; t++) c.sim.step();
    for (let r = 0; r < 100; r++) c.nav!.reseed(0);
    const after = process.memoryUsage();
    expect(roomOf(c, q)).toBe(roomB);
    expect(k.taskTarget[q]).toBe(0);
    // living ants, eggs and the spawn queue grow the heap a little; the typed-array total must not move
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(65_536);
  });
});

describe('save and load around the queen walk (ADR-007)', () => {
  it('a save taken while she walks and one while she is seated continue with the same hashes', () => {
    const hashOf = (c: Colony): string => {
      const l = c.sim.hash();
      return `${l[0]}:${l[1]}`;
    };
    const a = createScenarioSim({ seed: 3, scenario: 'm2-nest' });
    const cols = a.sim.world.ants.cols;
    const queen = (): number => {
      const w = a.sim.world.ants;
      for (let i = 0; i < w.hwm; i++)
        if (((cols.flags[i] as number) & Flag.ALIVE) !== 0 && cols.kind[i] === Kind.QUEEN) return i;
      return -1;
    };
    const check = (c: Colony): void => {
      const cap = captureSave(c, { antCount: c.scenario.antCount, log: null });
      const b = createScenarioSim({ seed: 3, scenario: 'm2-nest' });
      restoreSave(b, cap);
      expect(hashOf(b)).toBe(hashOf(c));
      // continue the straight run and the loaded one over the same ticks
      const keep = captureSave(c, { antCount: c.scenario.antCount, log: null });
      for (let t = 0; t < 400; t++) {
        b.sim.step();
        c.sim.step();
      }
      expect(hashOf(b)).toBe(hashOf(c));
      void keep;
    };
    // a brood item in a nurse's arms makes `validateState` refuse the save (an M2-C gap, reported): wait for a clean tick
    const anyCarried = (): boolean => {
      const w = a.sim.world.ants;
      for (let i = 0; i < w.hwm; i++)
        if (((cols.flags[i] as number) & Flag.CARRIED) !== 0) return true;
      return false;
    };
    let walking = false;
    let seatedChecked = false;
    for (let t = 0; t < 60_000 && !(walking && seatedChecked); t++) {
      a.sim.step();
      const q = queen();
      if (q < 0) continue;
      if (anyCarried()) continue;
      if (!walking && (cols.taskTarget[q] as number) !== 0) {
        walking = true;
        check(a);
      } else if (walking && !seatedChecked && (cols.taskTarget[q] as number) === 0) {
        seatedChecked = true;
        check(a);
      }
    }
    expect(walking).toBe(true);
  });
});
