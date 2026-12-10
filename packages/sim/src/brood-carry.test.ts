/**
 * Brood carrying (ADR-006 section 10.3, lane M2-C): nurses take eggs, larvae and pupae that lie
 * outside their preferred room to it, the carried item follows its carrier, and the nest-layer
 * speed drops with the CO2 index of the room.
 */
import { describe, expect, it, vi } from 'vitest';
import { WorkerVisual, ZoneKind, packVisual, KindCode, BroodVisual } from '@formicarium/protocol';
import { Field } from './flowfield.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Mark, markByte } from './soil.ts';
import { Flag, Kind, idIndex as idIndexOf } from './store.ts';
import { Carried, TaskId } from './tasks.ts';
import { NurseState } from './nurse.ts';
import { captureSave, restoreSave } from './save/index.ts';
import { validateState } from './save/validate-state.ts';

vi.setConfig({ testTimeout: 180_000 });

const CM = 256;

interface TwoRooms {
  c: Colony;
  roomA: number;
  roomB: number;
}

/**
 * m1-colony with a second room B (20 x 20 cells at x 80) joined to the chamber A by a tunnel. The
 * chamber loses its BROOD and PUPA tags, so B is the only BROOD room and the preferred one.
 */
function twoRooms(seed: number, tagB: number = ZoneKind.BROOD): TwoRooms {
  const c = createScenarioSim({ seed, scenario: 'm1-colony' });
  c.sim.step();
  const g = c.nests.soil;
  for (let cy = 0; cy < 30; cy++)
    for (let cx = 0; cx < 40; cx++)
      if (g.getSoil(0, cx, cy) === 0) {
        const tag = g.getMark(0, cx, cy) >> 4;
        if (tag === ZoneKind.BROOD || tag === ZoneKind.PUPA) g.setMark(0, cx, cy, 0);
      }
  g.carve(0, 80, 10, 20, 20, tagB);
  g.carve(0, 40, 15, 40, 1, 0);
  g.commitTopology();
  const nav = c.nav!;
  return { c, roomA: nav.rooms.roomAt(0, 10, 10), roomB: nav.rooms.roomAt(0, 90, 20) };
}

function broodRooms(c: Colony): { inRoom: Map<number, number>; total: number; carried: number } {
  const a = c.sim.world.ants;
  const inRoom = new Map<number, number>();
  let total = 0;
  let carried = 0;
  for (let i = 0; i < a.hwm; i++) {
    if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== Kind.BROOD) continue;
    total++;
    if ((a.cols.flags[i] as number) & Flag.CARRIED) carried++;
    const r = c.nav!.rooms.roomAt(
      0,
      (a.cols.posX[i] as number) >> 8,
      (a.cols.posY[i] as number) >> 8,
    );
    inRoom.set(r, (inRoom.get(r) ?? 0) + 1);
  }
  return { inRoom, total, carried };
}

describe('brood carrying to the preferred room', () => {
  it('eggs, larvae and pupae of the chamber end up in the preferred BROOD room', () => {
    const { c, roomA, roomB } = twoRooms(3);
    expect(c.nav!.climate.preferredBrood(0)).toBe(roomB);
    const before = broodRooms(c);
    expect(before.inRoom.get(roomA) ?? 0).toBeGreaterThan(20);
    for (let t = 0; t < 6000; t++) c.sim.step();
    const after = broodRooms(c);
    const inB = after.inRoom.get(roomB) ?? 0;
    // a few items are in a nurse's arms or a tunnel on the way
    expect(inB / after.total).toBeGreaterThan(0.9);
    expect(after.inRoom.get(roomA) ?? 0).toBeLessThan(after.total * 0.05);
  });

  it('a pupa goes to the PUPA room when there is one, an egg or larva to the BROOD room', () => {
    const { c, roomB } = twoRooms(5);
    const g = c.nests.soil;
    g.carve(0, 80, 40, 20, 20, ZoneKind.PUPA);
    g.carve(0, 90, 30, 1, 10, 0);
    g.commitTopology();
    const roomP = c.nav!.rooms.roomAt(0, 90, 50);
    expect(c.nav!.climate.preferredPupa(0)).toBe(roomP);
    for (let t = 0; t < 9000; t++) c.sim.step();
    const a = c.sim.world.ants;
    let pupae = 0;
    let pupaeHome = 0;
    let young = 0;
    let youngHome = 0;
    for (let i = 0; i < a.hwm; i++) {
      if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== Kind.BROOD)
        continue;
      const r = c.nav!.rooms.roomAt(
        0,
        (a.cols.posX[i] as number) >> 8,
        (a.cols.posY[i] as number) >> 8,
      );
      if (a.cols.broodStage[i] === 2) {
        pupae++;
        if (r === roomP) pupaeHome++;
      } else {
        young++;
        if (r === roomB) youngHome++;
      }
    }
    expect(pupae).toBeGreaterThan(5);
    expect(pupaeHome / pupae).toBeGreaterThan(0.7);
    expect(youngHome / young).toBeGreaterThan(0.7);
  });

  it('eggs laid in the queen room (no BROOD room yet) leave it once a BROOD room exists', () => {
    const c = createScenarioSim({ seed: 7, scenario: 'm1-colony' });
    c.sim.step();
    const g = c.nests.soil;
    for (let cy = 0; cy < 30; cy++)
      for (let cx = 0; cx < 40; cx++)
        if (g.getSoil(0, cx, cy) === 0) {
          const tag = g.getMark(0, cx, cy) >> 4;
          if (tag === ZoneKind.BROOD || tag === ZoneKind.PUPA) g.setMark(0, cx, cy, 0);
        }
    g.carve(0, 40, 15, 40, 1, 0);
    g.commitTopology();
    // no BROOD tag anywhere: the queen's eggs stay where the queen lays them
    for (let t = 0; t < 3000; t++) c.sim.step();
    const roomA = c.nav!.rooms.roomAt(0, 10, 10);
    const eggsIn = (room: number, stage = 0): number => {
      const a = c.sim.world.ants;
      let n = 0;
      for (let i = 0; i < a.hwm; i++)
        if (
          ((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 &&
          a.cols.kind[i] === Kind.BROOD &&
          (stage < 0 || a.cols.broodStage[i] === stage) &&
          c.nav!.rooms.roomAt(
            0,
            (a.cols.posX[i] as number) >> 8,
            (a.cols.posY[i] as number) >> 8,
          ) === room
        )
          n++;
      return n;
    };
    expect(eggsIn(roomA)).toBeGreaterThan(3);
    g.carve(0, 80, 10, 20, 20, ZoneKind.BROOD);
    g.commitTopology();
    const roomB = c.nav!.rooms.roomAt(0, 90, 20);
    for (let t = 0; t < 5000; t++) c.sim.step();
    // the queen now lays in B; the eggs that were in A went there too
    expect(eggsIn(roomA, -1)).toBeLessThanOrEqual(2);
    expect(eggsIn(roomB, -1)).toBeGreaterThan(10);
  });

  it('brood leaves a flooding room', () => {
    // the chamber A is the only BROOD room; the brood settles there. Then room B becomes a BROOD
    // room too and A floods (its lower rows are WET): B is the preferred room and the brood goes.
    const { c, roomA, roomB } = twoRooms(11, 0);
    const nav = c.nav!;
    const g = c.nests.soil;
    for (let cy = 0; cy < 30; cy++)
      for (let cx = 0; cx < 40; cx++)
        if (g.getSoil(0, cx, cy) === 0 && cx < 20 && cy < 20)
          g.setMark(0, cx, cy, markByte(ZoneKind.BROOD, 0));
    g.commitTopology();
    expect(nav.climate.preferredBrood(0)).toBe(roomA);
    const rooms = nav.rooms;
    const y0 = rooms.minY(0, roomA);
    const y1 = rooms.maxY(0, roomA);
    const cut = y0 + Math.floor((y1 - y0 + 1) * 0.4);
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++)
      if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.kind[i] === Kind.BROOD) {
        if ((a.cols.posY[i] as number) >> 8 > cut) a.cols.posY[i] = cut * CM + 128; // the dry part
      }
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++)
        if (g.getSoil(0, x, y) === 0 && rooms.roomAt(0, x, y) === roomA && y > cut)
          g.setMark(0, x, y, markByte(g.getMark(0, x, y) >> 4, Mark.WET));
    for (let y = 10; y < 30; y++)
      for (let x = 80; x < 100; x++) g.setMark(0, x, y, markByte(ZoneKind.BROOD, 0));
    g.commitTopology();
    nav.environment(0);
    expect(nav.climate.preferredBrood(0)).toBe(roomB);
    for (let t = 0; t < 8000; t++) c.sim.step();
    const after = broodRooms(c);
    expect(after.total).toBeGreaterThan(20);
    expect((after.inRoom.get(roomA) ?? 0) / after.total).toBeLessThan(0.1);
    expect((after.inRoom.get(roomB) ?? 0) / after.total).toBeGreaterThan(0.85);
  });
});

describe('a carried brood item', () => {
  it('follows its carrier, is flagged CARRIED and its carrier shows the BROOD load', () => {
    const { c } = twoRooms(3);
    const a = c.sim.world.ants;
    let seen = 0;
    for (let t = 0; t < 3000 && seen < 20; t++) {
      c.sim.step();
      for (let i = 0; i < a.hwm; i++) {
        if (a.cols.kind[i] !== Kind.WORKER || a.cols.carriedType[i] !== Carried.BROOD) continue;
        expect(a.cols.task[i]).toBe(TaskId.NURSE);
        expect(a.cols.taskState[i]).toBe(NurseState.CARRY_BROOD);
        const id = a.cols.taskTarget[i] as number;
        expect(a.isAlive(id)).toBe(true);
        const b = [...Array(a.hwm).keys()].find((k) => a.idOf(k) === id) as number;
        expect(a.cols.kind[b]).toBe(Kind.BROOD);
        expect((a.cols.flags[b] as number) & Flag.CARRIED).toBe(Flag.CARRIED);
        expect(a.cols.posX[b]).toBe(a.cols.posX[i]);
        expect(a.cols.posY[b]).toBe(a.cols.posY[i]);
        expect(a.cols.layer[b]).toBe(a.cols.layer[i]);
        expect(a.cols.carriedAmount[i]).toBe(id | 0);
        expect(c.tasks!.visualCode(b) & BroodVisual.CARRIED).toBe(BroodVisual.CARRIED);
        expect(c.tasks!.visualCode(i)).toBe(packVisual(KindCode.WORKER, WorkerVisual.NURSE));
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('is put down where it lies when its carrier changes task or dies, and never stays CARRIED', () => {
    const { c } = twoRooms(3);
    const a = c.sim.world.ants;
    let carrier = -1;
    for (let t = 0; t < 3000 && carrier < 0; t++) {
      c.sim.step();
      for (let i = 0; i < a.hwm; i++)
        if (a.cols.kind[i] === Kind.WORKER && a.cols.carriedType[i] === Carried.BROOD) {
          carrier = i;
          break;
        }
    }
    expect(carrier).toBeGreaterThanOrEqual(0);
    const id = a.cols.taskTarget[carrier] as number;
    const b = [...Array(a.hwm).keys()].find((k) => a.idOf(k) === id) as number;
    const lostBefore = c.death!.counters.foodLostNg[0] as number;
    const own = (a.cols.crop[carrier] as number) + (a.cols.reserve[carrier] as number);
    c.death!.die(carrier, 3 /* any adult cause */);
    expect(a.cols.carriedType[carrier]).toBe(Carried.NONE);
    expect((a.cols.flags[b] as number) & Flag.CARRIED).toBe(0);
    // only the crop and the reserve are lost: the brood id in `carriedAmount` is not food
    expect((c.death!.counters.foodLostNg[0] as number) - lostBefore).toBe(own);
  });
});

describe('nest-layer speed and the CO2 index (ADR-006 section 10.2)', () => {
  it('the speed table is 1 up to the onset and falls linearly to the minimum at 255', () => {
    const { c } = twoRooms(3);
    const cl = c.nav!.climate;
    const t = c.runtime!.tuning.nest.climate;
    expect(cl.co2SpeedQ8ForIndex(0)).toBe(256);
    expect(cl.co2SpeedQ8ForIndex(t.co2OnsetQ8)).toBe(256);
    expect(cl.co2SpeedQ8ForIndex(255)).toBe(t.co2MinSpeedQ8);
    const mid = Math.floor((t.co2OnsetQ8 + 255) / 2);
    expect(cl.co2SpeedQ8ForIndex(mid)).toBeLessThan(256);
    expect(cl.co2SpeedQ8ForIndex(mid)).toBeGreaterThan(t.co2MinSpeedQ8);
  });

  it('nav.speedQ8At reads the room of the cell: tunnels and rock are 256', () => {
    const { c, roomB } = twoRooms(3);
    const nav = c.nav!;
    const co2 = nav.climate.co2Q8(0, roomB);
    expect(nav.speedQ8At(0, 90 * CM, 20 * CM)).toBe(nav.climate.co2SpeedQ8ForIndex(co2));
    expect(nav.speedQ8At(0, 60 * CM, 15 * CM + 128)).toBe(256); // tunnel
    expect(nav.speedQ8At(0, 0, 0)).toBe(256);
    void Field;
  });
});

describe('save and load while a nurse carries brood (ADR-007)', () => {
  const hashOf = (c: Colony): string => {
    const l = c.sim.hash();
    return `${l[0]}:${l[1]}`;
  };
  const carriedBrood = (c: Colony): number => {
    const a = c.sim.world.ants;
    for (let i = 0; i < a.hwm; i++)
      if (
        ((a.cols.flags[i] as number) & (Flag.ALIVE | Flag.CARRIED)) === (Flag.ALIVE | Flag.CARRIED) &&
        a.cols.kind[i] === Kind.BROOD
      )
        return i;
    return -1;
  };
  const midCarry = (): Colony => {
    const { c } = twoRooms(3);
    for (let t = 0; t < 3000 && carriedBrood(c) < 0; t++) c.sim.step();
    expect(carriedBrood(c)).toBeGreaterThanOrEqual(0);
    return c;
  };

  it('a save taken mid-carry validates, loads and continues with the straight-run hash', () => {
    const c = midCarry();
    expect(validateState(c)).toBeNull();
    const cap = captureSave(c, { antCount: c.scenario.antCount, log: null });
    const b = createScenarioSim({ seed: 3, scenario: 'm1-colony' });
    restoreSave(b, cap);
    expect(hashOf(b)).toBe(hashOf(c));
    expect(carriedBrood(b)).toBe(carriedBrood(c));
    for (let t = 0; t < 600; t++) {
      b.sim.step();
      c.sim.step();
    }
    expect(hashOf(b)).toBe(hashOf(c));
    expect(validateState(b)).toBeNull();
  });

  it('rejects carried brood whose carrier is dead, missing or not carrying it', () => {
    const c = midCarry();
    const cols = c.sim.world.ants.cols;
    const j = carriedBrood(c);
    const carrier = cols.taskTarget[j] as number;
    const ci = Number(carrier) & 0xfffff;
    void ci;
    const saved = cols.taskTarget[j] as number;
    cols.taskTarget[j] = 0;
    expect(validateState(c)).toMatch(/carried/);
    cols.taskTarget[j] = saved;
    expect(validateState(c)).toBeNull();
    const a = c.sim.world.ants;
    const k = idIndexOf(saved);
    const keepFlags = cols.flags[k] as number;
    cols.flags[k] = keepFlags & ~Flag.ALIVE;
    expect(validateState(c)).toMatch(/carried/);
    cols.flags[k] = keepFlags;
    // a carrier that does not hold the item
    const keepType = cols.carriedType[k] as number;
    cols.carriedType[k] = Carried.NONE;
    expect(validateState(c)).toMatch(/carried/);
    cols.carriedType[k] = keepType;
    expect(validateState(c)).toBeNull();
    void a;
  });
});
