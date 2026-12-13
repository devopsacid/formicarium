/**
 * The optimised occupancy pass (row plane, unsigned bounds, table-driven food flag) equals a plain
 * per-ant reference built on `RoomMap.roomAt` and the sim columns, word for word, on a real nest.
 */
import {
  CarriedType,
  MAX_ROOMS_PER_NEST,
  OCCUPANCY_ROW_WORDS,
  OccWord,
  TaskId,
} from '@formicarium/protocol';
import {
  ENTITY_INDEX_BITS,
  Flag,
  IdleState,
  Kind,
  NEST_LAYER_BASE,
  type Colony,
} from '@formicarium/sim';
import { describe, expect, it, vi } from 'vitest';
import { OccupancyStream } from './occupancy-stream.ts';
import { SimBackendReal } from './real-backend.ts';

vi.setConfig({ testTimeout: 120_000 });

const W = OCCUPANCY_ROW_WORDS;
const FOOD = new Set<number>([
  CarriedType.SUGAR_LOAD,
  CarriedType.PREY_LOAD,
  CarriedType.PREY_PORTION,
  CarriedType.SEED,
]);

function referenceCount(c: Colony, row: number): { rows: number; words: number[] } {
  const nav = c.nav!;
  const rooms = nav.rooms;
  const rowOf = new Map<number, number>([[0, 0]]);
  let rows = 1;
  for (let id = 1; id <= Math.min(rooms.count(row), MAX_ROOMS_PER_NEST); id++)
    if (rooms.cellCount(row, id) > 0) rowOf.set(id, rows++);
  const words = new Array<number>(rows * W).fill(0);
  for (const [id, r] of rowOf) {
    if (id === 0) continue;
    words[r * W + OccWord.ROOM_ID] = id;
    words[r * W + OccWord.CELLS] = rooms.cellCount(row, id);
    let mask = 0;
    for (let t = 0; t < 16; t++) if (rooms.tagCount(row, id, t) > 0) mask |= 1 << t;
    words[r * W + OccWord.TAG_MASK] = mask;
  }
  const k = c.sim.world.ants.cols;
  const n = c.sim.world.ants.hwm;
  const own = c.nests.colony[row] as number;
  for (let i = 0; i < n; i++) {
    if (((k.flags[i] as number) & Flag.ALIVE) === 0 || k.layer[i] !== NEST_LAYER_BASE + row)
      continue;
    const id = rooms.roomAt(row, (k.posX[i] as number) >> 8, (k.posY[i] as number) >> 8);
    const at = (rowOf.get(id) ?? 0) * W;
    const add = (w: number): void => {
      words[at + w] = (words[at + w] as number) + 1;
    };
    const kind = k.kind[i];
    if (kind === Kind.CORPSE) add(OccWord.CORPSES);
    else if (k.colony[i] !== own) continue;
    else if (kind === Kind.WORKER) {
      const task = k.task[i] as number;
      if (task <= TaskId.FIGHT) add(OccWord.TASK_FIRST + task);
      if (task === TaskId.IDLE) {
        if (k.taskState[i] === IdleState.REST) add(OccWord.IDLE_REST);
        else if (k.taskState[i] === IdleState.MILL) add(OccWord.IDLE_MILL);
        else if (k.taskState[i] === IdleState.FEED) add(OccWord.IDLE_FEED);
      }
      if (FOOD.has(k.carriedType[i] as number)) add(OccWord.CARRYING_FOOD);
      if (task === TaskId.NURSE) {
        const target = k.taskTarget[i] as number;
        const slot = target & ((1 << ENTITY_INDEX_BITS) - 1);
        if (
          target !== 0 &&
          slot < n &&
          ((k.flags[slot] as number) & Flag.ALIVE) !== 0 &&
          k.kind[slot] === Kind.QUEEN &&
          k.gen[slot] === target >>> ENTITY_INDEX_BITS
        )
          add(OccWord.QUEEN_ATTENDANTS);
      }
    } else if (kind === Kind.QUEEN) add(OccWord.QUEENS);
    else if (kind === Kind.MALE || kind === Kind.GYNE) add(OccWord.ALATES);
    else if (kind === Kind.BROOD) {
      const stage = k.broodStage[i];
      if (stage === 0) add(OccWord.EGGS);
      else if (stage === 1) add(OccWord.LARVAE);
      else if (stage === 2) add(OccWord.PUPAE);
      if (((k.flags[i] as number) & Flag.CARRIED) !== 0) add(OccWord.BROOD_CARRIED);
    }
  }
  return { rows, words };
}

describe('OccupancyStream equals the per-ant reference count', () => {
  for (const [scenario, capacity, checkpoints] of [
    ['bench-20k-nest', 60_000, [300, 600]],
    ['m1-colony', 8192, [300, 900]],
  ] as const) {
    it(`${scenario}: every word of every row, at ${checkpoints.join(' and ')} ticks`, () => {
      const b = new SimBackendReal();
      b.init({ seed: 7, scenario, data: new ArrayBuffer(0), capacity });
      const c = (b as unknown as { c: Colony }).c;
      const stream = new OccupancyStream(c);
      let tick = 0;
      for (const target of checkpoints) {
        while (tick < target) {
          b.step();
          tick++;
        }
        const got = stream.snapshot(0)!;
        const want = referenceCount(c, 0);
        expect(got.rows).toBe(want.rows);
        expect(Array.from(got.words)).toEqual(want.words);
        // something real was counted
        let live = 0;
        for (let r = 0; r < got.rows; r++)
          for (let w = OccWord.TASK_FIRST; w <= OccWord.TASK_LAST; w++)
            live += got.words[r * W + w] as number;
        expect(live).toBeGreaterThan(0);
        // a second pass over the same state is identical (the plane and counters are reset)
        expect(Array.from(stream.snapshot(0)!.words)).toEqual(want.words);
      }
    });
  }
});
