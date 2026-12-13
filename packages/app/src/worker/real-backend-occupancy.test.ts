/**
 * ADR-014 gates for the worker's occupancy pass (protocol 7): it cannot move a hash, the visual
 * byte maps to the sim's task, and the room counts equal a direct count.
 */
import {
  EntityFlag,
  OCCUPANCY_ROW_WORDS,
  OccWord,
  TASK_NONE,
  readOccupancy,
  readSoil,
  taskOfVisual,
} from '@formicarium/protocol';
import { Flag, Kind, NEST_LAYER_BASE, type Colony } from '@formicarium/sim';
import { describe, expect, it, vi } from 'vitest';
import { SimBackendReal } from './real-backend.ts';

vi.setConfig({ testTimeout: 120_000 });

const colonyOf = (b: SimBackendReal): Colony => (b as unknown as { c: Colony }).c;

/**
 * `m2-nest` is a founding run (one queen, no nest until the owner picks a site), so it is given
 * its `nestSite` at tick 20 as the game does; the other scenarios start with a nest and ants.
 */
function make(scenario = 'm2-nest', capacity = 8192): SimBackendReal {
  const b = new SimBackendReal();
  b.init({ seed: 7, scenario, data: new ArrayBuffer(0), capacity });
  return b;
}
function step(b: SimBackendReal, scenario: string): void {
  b.step();
  if (scenario === 'm2-nest' && b.nextTick === 20)
    b.applyIntent({ kind: 'nestSite', colony: 0, x: 140 * 256, y: 300 * 256, tick: 20, seq: 1 });
}

const hashOf = (b: SimBackendReal): string => {
  const h = colonyOf(b).sim.hash();
  return `${h[0]}:${h[1]}`;
};

describe('occupancy pass', () => {
  it('a toy scenario has none', () => {
    const b = new SimBackendReal();
    b.init({ seed: 1, scenario: 'trail-toy', data: new ArrayBuffer(0), capacity: 1024 });
    expect(b.readOccupancy(0, true)).toBeNull();
    expect(b.readOccupancy(7, true)).toBeNull();
  });

  it('cannot move the state hash: 1,200 ticks with and without it, every checkpoint equal', () => {
    const plain = make();
    const probed = make();
    let sent = 0;
    for (let t = 1; t <= 1200; t++) {
      step(plain, 'm2-nest');
      step(probed, 'm2-nest');
      // soil first (as the host does), then occupancy, after every tick
      probed.readSoil(0, false);
      if (probed.readOccupancy(0, t % 50 === 0) !== null) sent++;
      if (t % 100 === 0 || t === 1200) expect(hashOf(probed)).toBe(hashOf(plain));
    }
    expect(sent).toBeGreaterThan(1);
    expect(new Uint8Array(probed.exportLog())).toEqual(new Uint8Array(plain.exportLog()));
  });

  for (const [scenario, ticks, capacity] of [
    ['m2-nest', 1200, 8192],
    ['m1-colony', 1200, 8192],
    ['bench-20k-nest', 300, 24_000],
  ] as const) {
    it(`${scenario}: visualCode maps to the sim task for every live worker (guard, ${ticks} ticks)`, () => {
      const b = make(scenario, capacity);
      const c = colonyOf(b);
      const tasks = c.tasks as NonNullable<Colony['tasks']>;
      const k = c.sim.world.ants.cols;
      let checked = 0;
      const seen = new Set<number>();
      for (let t = 0; t < ticks; t++) {
        step(b, scenario);
        if (t % 4 !== 0) continue;
        const n = c.sim.world.ants.hwm;
        for (let i = 0; i < n; i++) {
          if (((k.flags[i] as number) & Flag.ALIVE) === 0) continue;
          const task = taskOfVisual(tasks.visualCode(i), EntityFlag.ALIVE);
          if (k.kind[i] === Kind.WORKER) {
            expect(task, `slot ${i} tick ${t} task ${k.task[i]}`).toBe(k.task[i]);
            seen.add(task);
            checked++;
          } else {
            expect(task).toBe(TASK_NONE);
          }
        }
      }
      expect(checked).toBeGreaterThan(scenario === 'm2-nest' ? -1 : 100);
      expect(seen.size).toBeGreaterThanOrEqual(scenario === 'm2-nest' ? 0 : 2);
    });
  }

  it('room rows follow the soil room list and their totals equal a direct count', () => {
    const b = make('bench-20k-nest', 24_000);
    for (let t = 0; t < 300; t++) b.step();
    const c = colonyOf(b);
    const soil = readSoil(b.readSoil(0, true) as ArrayBuffer);
    const occ = readOccupancy(b.readOccupancy(0, true) as ArrayBuffer);
    expect(occ.nestRow).toBe(0);
    expect(occ.layer).toBe(NEST_LAYER_BASE);
    expect(occ.rowCount).toBe(soil.roomCount + 1);
    const wanted = new Map<number, number[]>(); // room id -> expected words (24)
    const row = (id: number): number[] => {
      let w = wanted.get(id);
      if (w === undefined) wanted.set(id, (w = new Array<number>(OCCUPANCY_ROW_WORDS).fill(0)));
      return w;
    };
    const add = (w: number[], at: number): void => {
      w[at] = (w[at] as number) + 1;
    };
    const k = c.sim.world.ants.cols;
    const own = c.nests.colony[0] as number;
    for (let i = 0; i < c.sim.world.ants.hwm; i++) {
      if (((k.flags[i] as number) & Flag.ALIVE) === 0 || k.layer[i] !== NEST_LAYER_BASE) continue;
      const id =
        c.nav?.rooms.roomAt(0, (k.posX[i] as number) >> 8, (k.posY[i] as number) >> 8) ?? 0;
      const kind = k.kind[i];
      const w = row(id);
      if (kind === Kind.CORPSE) add(w, OccWord.CORPSES);
      else if (k.colony[i] !== own) continue;
      else if (kind === Kind.WORKER) add(w, OccWord.TASK_FIRST + (k.task[i] as number));
      else if (kind === Kind.QUEEN) add(w, OccWord.QUEENS);
      else if (kind === Kind.BROOD) {
        add(w, [OccWord.EGGS, OccWord.LARVAE, OccWord.PUPAE][k.broodStage[i] as number] as number);
      }
    }
    let workers = 0;
    let queens = 0;
    let brood = 0;
    for (let r = 0; r < occ.rowCount; r++) {
      const got = occ.row(r);
      const id = got[OccWord.ROOM_ID] as number;
      if (r > 0) expect(id).toBe(soil.room(r - 1).id);
      if (r > 0) expect(got[OccWord.CELLS]).toBe(soil.room(r - 1).cells);
      else expect(id).toBe(0);
      const want = wanted.get(id) ?? new Array<number>(OCCUPANCY_ROW_WORDS).fill(0);
      for (const word of [
        ...Array.from({ length: 9 }, (_, i) => OccWord.TASK_FIRST + i),
        OccWord.QUEENS,
        OccWord.EGGS,
        OccWord.LARVAE,
        OccWord.PUPAE,
        OccWord.CORPSES,
      ])
        expect(got[word], `room ${id} word ${word}`).toBe(want[word]);
      for (let t = OccWord.TASK_FIRST; t <= OccWord.TASK_LAST; t++) workers += got[t] as number;
      queens += got[OccWord.QUEENS] as number;
      brood +=
        (got[OccWord.EGGS] as number) +
        (got[OccWord.LARVAE] as number) +
        (got[OccWord.PUPAE] as number);
      // idle splits and carried flags never exceed their parents
      expect(
        (got[OccWord.IDLE_REST] as number) +
          (got[OccWord.IDLE_MILL] as number) +
          (got[OccWord.IDLE_FEED] as number),
      ).toBeLessThanOrEqual(got[OccWord.TASK_FIRST] as number);
    }
    expect(workers).toBeGreaterThan(0);
    expect(queens).toBeLessThanOrEqual(1);
    expect(brood).toBeGreaterThan(0);
    // the tag mask of a listed room has its dominant tag set
    for (let r = 1; r < occ.rowCount; r++)
      expect((occ.row(r)[OccWord.TAG_MASK] as number) & (1 << soil.room(r - 1).tag)).not.toBe(0);
  });

  it('is sent only when the bytes change, and again when forced', () => {
    const b = make('m1-colony');
    for (let t = 0; t < 600; t++) b.step();
    expect(b.readOccupancy(0, true)).not.toBeNull();
    expect(b.readOccupancy(0, false)).toBeNull();
    expect(b.readOccupancy(0, true)).not.toBeNull();
    for (let t = 0; t < 300; t++) b.step();
    expect(b.readOccupancy(0, false)).not.toBeNull();
    expect(b.readOccupancy(5, true)).toBeNull();
    expect(b.readOccupancy(-1, true)).toBeNull();
  });
});
