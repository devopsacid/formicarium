import { describe, expect, it, vi } from 'vitest';
import {
  CorpseVisual,
  DeathCause,
  KindCode,
  WorkerVisual,
  decodeVisual,
} from '@formicarium/protocol';
import { Lane } from './allocation.ts';
import { CorpseState } from './death.ts';
import type { Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';
import { Carried, TaskId } from './tasks.ts';
import { UndertakeState } from './undertaker.ts';
import { colonyOf, run, slotsOf, variant, workersOf } from './nest-test-util.ts';

vi.setConfig({ testTimeout: 120_000 });

/** Workers only, stimuli frozen, a full store; `dead` workers are corpses with the cue active. */
function morgue(workers: number, dead: number): { c: Colony; corpses: number[]; live: number[] } {
  const c = colonyOf(variant({ workers, queens: 0, eggs: 0, larvae: 0, pupae: 0, piles: false }));
  c.allocation!.freezeStimuli = true;
  c.allocation!.setStimulus(0, Lane.UNDERTAKE, 255);
  c.nests.storeSugar[0] = 1_000_000_000;
  const ws = workersOf(c);
  const corpses = ws.slice(0, dead);
  for (const i of corpses) {
    c.death!.die(i, DeathCause.AGE);
    c.sim.world.ants.cols.taskState[i] = CorpseState.CUE; // as if 60 s had passed
  }
  return { c, corpses, live: ws.slice(dead) };
}
const dist2 = (ax: number, ay: number, bx: number, by: number): number =>
  (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

describe('an undertaker clears a corpse to the midden', () => {
  it('finds it, carries it through the portal, drops it at the midden and comes home', () => {
    const { c, corpses, live } = morgue(2, 1);
    const [dead] = corpses;
    const [u] = live;
    const cols = c.sim.world.ants.cols;
    c.tasks!.setTask(u!, TaskId.UNDERTAKE, UndertakeState.SEEK);
    const seen = new Set<number>();
    let carriedVisual = false;
    let done = -1;
    for (let t = 0; t < 6000 && done < 0; t++) {
      c.sim.step();
      seen.add(cols.taskState[u!] as number);
      if (cols.carriedType[u!] === Carried.CORPSE) {
        expect(cols.flags[dead!]! & Flag.CARRIED).toBeTruthy();
        expect(cols.layer[dead!]).toBe(cols.layer[u!]);
        expect(cols.posX[dead!]).toBe(cols.posX[u!]);
        expect(decodeVisual(c.tasks!.visualCode(u!))).toEqual({
          kind: KindCode.WORKER,
          detail: WorkerVisual.UNDERTAKER_WITH_CORPSE,
        });
        expect(decodeVisual(c.tasks!.visualCode(dead!))).toEqual({
          kind: KindCode.CORPSE,
          detail: CorpseVisual.CARRIED,
        });
        carriedVisual = true;
      }
      if (cols.taskState[dead!] === CorpseState.MIDDEN && cols.layer[u!] !== 0) done = t;
    }
    expect(done).toBeGreaterThan(0);
    expect(carriedVisual).toBe(true);
    for (const s of [0, 1, 2, 3, 4]) expect(seen.has(s), `state ${s}`).toBe(true);
    // on the surface at the midden, 30 cm or more from the entrance, no longer carried
    const n = c.nests;
    expect(cols.layer[dead!]).toBe(0);
    expect(cols.flags[dead!]! & Flag.CARRIED).toBe(0);
    const e = c.tables.entranceX[0] as number;
    const ey = c.tables.entranceY[0] as number;
    expect(dist2(cols.posX[dead!]!, cols.posY[dead!]!, e, ey)).toBeGreaterThanOrEqual(7680 * 7680);
    expect(
      dist2(cols.posX[dead!]!, cols.posY[dead!]!, n.middenX[0]!, n.middenY[0]!),
    ).toBeLessThanOrEqual(c.tuning.ant.entranceRadiusPu * c.tuning.ant.entranceRadiusPu);
    expect(decodeVisual(c.tasks!.visualCode(dead!)).detail).toBe(CorpseVisual.AT_MIDDEN);
    expect(cols.carriedType[u!]).toBe(Carried.NONE);
    expect(cols.task[u!]).toBe(TaskId.UNDERTAKE);
    expect(cols.layer[u!]).toBe(2);
  });

  it('ignores a corpse whose cue is not active yet', () => {
    const { c, corpses, live } = morgue(2, 1);
    const cols = c.sim.world.ants.cols;
    cols.taskState[corpses[0]!] = CorpseState.FRESH;
    c.tasks!.setTask(live[0]!, TaskId.UNDERTAKE, UndertakeState.SEEK);
    run(c, 300); // far from 600 ticks: the physiology cue is not due either
    expect(cols.carriedType[live[0]!]).toBe(Carried.NONE);
    expect(cols.taskTarget[corpses[0]!]).toBe(0);
  });

  it('two undertakers clear two corpses without taking the same one', () => {
    const { c, corpses, live } = morgue(4, 2);
    const cols = c.sim.world.ants.cols;
    for (const u of live) c.tasks!.setTask(u, TaskId.UNDERTAKE, UndertakeState.SEEK);
    for (let t = 0; t < 8000; t++) {
      c.sim.step();
      const claims = live
        .filter((u) => cols.task[u] === TaskId.UNDERTAKE && cols.taskTarget[u] !== 0)
        .map((u) => cols.taskTarget[u]);
      expect(new Set(claims).size).toBe(claims.length);
    }
    for (const d of corpses) expect(cols.taskState[d]).toBe(CorpseState.MIDDEN);
  });

  it('an undertaker that dies on the way drops nothing more: the corpse is free again', () => {
    const { c, corpses, live } = morgue(3, 1);
    const cols = c.sim.world.ants.cols;
    const [u, v] = live;
    c.tasks!.allocationEnabled = false; // only the undertakers of the test
    c.tasks!.setTask(u!, TaskId.UNDERTAKE, UndertakeState.SEEK);
    for (let t = 0; t < 12_000 && cols.carriedType[u!] !== Carried.CORPSE; t++) c.sim.step();
    expect(cols.carriedType[u!]).toBe(Carried.CORPSE);
    c.death!.die(u!, DeathCause.COMBAT);
    expect(cols.flags[corpses[0]!]! & Flag.CARRIED).toBe(0);
    expect(cols.kind[corpses[0]!]).toBe(Kind.CORPSE);
    expect(slotsOf(c, Kind.CORPSE)).toContain(u);
    // another undertaker may take it, if it is still in the nest
    c.tasks!.setTask(v!, TaskId.UNDERTAKE, UndertakeState.SEEK);
    run(c, 100);
    expect(cols.taskTarget[corpses[0]!]).not.toBe(c.sim.world.ants.idOf(u!));
  });
});

describe('undertakers emerge from the corpses (allocation on)', () => {
  it('a nest with corpses recruits undertakers and is clear within a bounded time', () => {
    const c = colonyOf(
      variant({ workers: 30, queens: 0, eggs: 0, larvae: 0, pupae: 0, piles: false }),
    );
    c.nests.storeSugar[0] = 5_000_000_000;
    const ws = workersOf(c);
    const cols = c.sim.world.ants.cols;
    const dead = ws.slice(0, 4);
    for (const i of dead) c.death!.die(i, DeathCause.OUTSIDE);
    let engaged = 0;
    let clear = -1;
    for (let t = 0; t < 12_000 && clear < 0; t++) {
      c.sim.step();
      engaged = Math.max(engaged, ws.filter((i) => cols.task[i] === TaskId.UNDERTAKE).length);
      if (dead.every((d) => cols.taskState[d] === CorpseState.MIDDEN)) clear = t;
    }
    expect(engaged).toBeGreaterThan(0);
    expect(clear).toBeGreaterThan(600); // not before the 60 s cue delay
    expect(clear).toBeLessThan(10_000);
    for (const d of dead) expect(cols.layer[d]).toBe(0);
    // with nothing left in the nest the stimulus is 0 and the undertakers go back to rest
    run(c, 3000);
    expect(c.allocation!.stimulus(0, Lane.UNDERTAKE)).toBe(0);
  });
});
