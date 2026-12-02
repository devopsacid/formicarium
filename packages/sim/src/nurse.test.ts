import { describe, expect, it, vi } from 'vitest';
import { KindCode, WorkerVisual, ZoneKind, decodeVisual } from '@formicarium/protocol';
import { Lane } from './allocation.ts';
import { NurseState } from './nurse.ts';
import { Nutrient } from './runtime/index.ts';
import { Flag, Kind } from './store.ts';
import { Carried, IdleState, TaskId } from './tasks.ts';
import { colonyOf, run, slotsOf, variant, workersOf, type Variant } from './nest-test-util.ts';
import type { Colony } from './scenario.ts';
import { handles } from './colony-test-util.ts';

vi.setConfig({ testTimeout: 120_000 });

const PORTION = 15_000; // larvaFeedPortionUgPrey 15 ug

/** A nest with `v` founders; stimuli frozen so that the tasks of the test stay as set. */
function nest(v: Variant): Colony {
  const c = colonyOf(variant({ piles: false, ...v }));
  c.allocation!.freezeStimuli = true;
  c.nests.storePrey[0] = 1_000_000_000;
  c.nests.storeSugar[0] = 1_000_000_000;
  return c;
}
const nurseStim = (c: Colony, q8 = 255): void => c.allocation!.setStimulus(0, Lane.NURSE, q8);
const startNurse = (c: Colony, i: number): void =>
  c.tasks!.setTask(i, TaskId.NURSE, NurseState.FETCH);

describe('a nurse feeds a hungry larva', () => {
  it('fetches a portion at the store, carries it to the larva and credits the protein', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    nurseStim(c);
    const [w] = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    startNurse(c, w!);
    const prey0 = c.nests.storePrey[0] as number;
    const fed0 = cols.broodFed[larva!] as number;
    let carried = false;
    let fedAt = -1;
    for (let t = 0; t < 3000 && fedAt < 0; t++) {
      c.sim.step();
      if (cols.carriedType[w!] === Carried.PREY_PORTION) {
        carried = true;
        expect(cols.carriedAmount[w!]).toBeGreaterThan(0);
        expect(cols.layer[w!]).toBe(2);
        expect(decodeVisual(c.tasks!.visualCode(w!))).toEqual({
          kind: KindCode.WORKER,
          detail: WorkerVisual.NURSE_WITH_PORTION,
        });
      }
      if ((cols.broodFed[larva!] as number) > fed0) fedAt = t;
    }
    expect(carried).toBe(true);
    expect(fedAt).toBeGreaterThan(0);
    const gain = (cols.broodFed[larva!] as number) - fed0;
    expect(gain).toBeGreaterThan(0);
    expect(gain).toBeLessThanOrEqual(PORTION);
    // the portion left the store (and the larva took what it needed of it)
    expect(prey0 - (c.nests.storePrey[0] as number)).toBe(4 * PORTION); // 4 portions per trip (D2.2 a)
    run(c, 5);
    // back for the next portion (or the leftover returned): the nurse holds no claim on the larva
    expect(cols.taskTarget[larva!]).toBe(0);
  });

  it('feeds the larva again while it stays hungry, and leaves the nurse engaged', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    nurseStim(c);
    const [w] = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    startNurse(c, w!);
    run(c, 6000);
    expect(cols.task[w!]).toBe(TaskId.NURSE);
    expect(cols.broodFed[larva!]).toBeGreaterThanOrEqual(2 * PORTION);
  });

  it('takes a sugar portion from its own crop to the larva with the protein', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    nurseStim(c);
    const [w] = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    const crop0 = cols.crop[w!] as number;
    startNurse(c, w!);
    run(c, 3000);
    const sugar = cols.crop[larva!] as number;
    expect(sugar).toBeGreaterThan(0);
    // the nurse drank at the store (D2.3), so its crop is not below where it started
    expect(cols.crop[w!]).toBeGreaterThanOrEqual(crop0 - 20_000);
  });

  it('two nurses never carry to the same larva at once', () => {
    const c = nest({ workers: 2, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    nurseStim(c);
    const ws = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    for (const w of ws) startNurse(c, w);
    let goes = 0;
    for (let t = 0; t < 3000; t++) {
      c.sim.step();
      const both = ws.filter(
        (w) => cols.task[w] === TaskId.NURSE && cols.taskState[w] === NurseState.GO,
      );
      if (both.length > 0) goes++;
      expect(both.length).toBeLessThanOrEqual(1);
    }
    expect(goes).toBeGreaterThan(0);
    expect(larva).toBeDefined();
  });
});

describe('a nurse feeds the queen', () => {
  it('brings her a portion of protein when her buffer is low', () => {
    const c = nest({ workers: 1, queens: 1, eggs: 0, larvae: 0, pupae: 0 });
    nurseStim(c);
    const [w] = workersOf(c);
    const [q] = slotsOf(c, Kind.QUEEN);
    const cols = c.sim.world.ants.cols;
    run(c, 20); // the queen system sizes her buffer
    cols.broodFed[q!] = 0;
    startNurse(c, w!);
    let carried = false;
    for (let t = 0; t < 4000 && (cols.broodFed[q!] as number) === 0; t++) {
      c.sim.step();
      if (cols.carriedType[w!] === Carried.PREY_PORTION) carried = true;
    }
    expect(carried).toBe(true);
    expect(cols.broodFed[q!]).toBeGreaterThan(0);
    expect(cols.broodFed[q!]).toBeLessThanOrEqual(PORTION);
    expect(cols.taskTarget[q!]).toBe(0);
  });
});

describe('several nurses feed the queen at once', () => {
  it('two nurses walk to the hungry queen in the same tick', () => {
    const c = nest({ workers: 2, queens: 1, eggs: 0, larvae: 0, pupae: 0 });
    nurseStim(c);
    const ws = workersOf(c);
    const [q] = slotsOf(c, Kind.QUEEN);
    const cols = c.sim.world.ants.cols;
    run(c, 20);
    cols.broodFed[q!] = 0;
    for (const w of ws) startNurse(c, w);
    const qid = c.sim.world.ants.idOf(q!);
    let both = false;
    for (let t = 0; t < 4000 && !both; t++) {
      c.sim.step();
      both = ws.every(
        (w) => cols.taskState[w] === NurseState.GO && (cols.taskTarget[w] as number) === qid,
      );
    }
    expect(both).toBe(true);
    expect(cols.taskTarget[q!]).toBe(0);
  });
});

describe('what a nurse does when it cannot feed', () => {
  it('quits to rest when the prey store is empty', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    c.nests.storePrey[0] = 0;
    nurseStim(c);
    const [w] = workersOf(c);
    const cols = c.sim.world.ants.cols;
    startNurse(c, w!);
    run(c, 1500);
    expect(cols.task[w!]).toBe(TaskId.IDLE);
    expect(cols.taskState[w!]).toBe(IdleState.REST);
    expect(cols.carriedType[w!]).toBe(Carried.NONE);
  });

  it('returns a portion to the store when no hungry larva turns up', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 0, pupae: 0 });
    nurseStim(c);
    const [w] = workersOf(c);
    const cols = c.sim.world.ants.cols;
    const prey0 = c.nests.storePrey[0] as number;
    startNurse(c, w!);
    let returning = false;
    let minStore = prey0;
    for (let t = 0; t < 3000; t++) {
      c.sim.step();
      if (cols.taskState[w!] === NurseState.RETURN_PORTION) returning = true;
      minStore = Math.min(minStore, c.nests.storePrey[0] as number);
    }
    expect(returning).toBe(true);
    expect(minStore).toBeLessThan(prey0);
    // the portion is conserved: back in the store, or still on its way back
    const held =
      cols.carriedType[w!] === Carried.PREY_PORTION ? (cols.carriedAmount[w!] as number) : 0;
    expect((c.nests.storePrey[0] as number) + held).toBe(prey0);
  });

  it('a claim of a dead nurse does not block the larva', () => {
    const c = nest({ workers: 2, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    nurseStim(c);
    const [a, b] = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    startNurse(c, a!);
    for (
      let t = 0;
      t < 3000 && !(cols.task[a!] === TaskId.NURSE && cols.taskState[a!] === NurseState.GO);
      t++
    )
      c.sim.step();
    expect(cols.taskState[a!]).toBe(NurseState.GO);
    expect(cols.taskTarget[larva!]).not.toBe(0);
    c.death!.die(a!, 2);
    expect(cols.kind[a!]).toBe(Kind.CORPSE);
    startNurse(c, b!);
    const fed0 = cols.broodFed[larva!] as number;
    run(c, 4000);
    expect(cols.broodFed[larva!]).toBeGreaterThan(fed0);
  });
});

describe('nurses and the brood system', () => {
  it('replace the larvae drawing from the store themselves', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 3, pupae: 0 });
    const h = c.living!;
    expect(h.brood.directFeeding).toBe(false);
    expect(h.queen.directFeeding).toBe(false);
    // no nurse, no feeding: the larvae are not fed by the store
    const cols = c.sim.world.ants.cols;
    const larvae = slotsOf(c, Kind.BROOD);
    const fed0 = larvae.map((l) => cols.broodFed[l] as number);
    run(c, 300);
    expect(larvae.map((l) => cols.broodFed[l] as number)).toEqual(fed0);
    // switching the allocation off restores the direct draw (tests of the brood lane)
    c.tasks!.allocationEnabled = false;
    expect(h.brood.directFeeding).toBe(true);
    expect(h.queen.directFeeding).toBe(true);
  });

  it('keep the store zone and the brood zone as the places to go', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    expect(c.nests.zoneIndexOfKind(0, ZoneKind.STORE)).toBeGreaterThanOrEqual(0);
    expect(c.nests.zoneIndexOfKind(0, ZoneKind.BROOD)).toBeGreaterThanOrEqual(0);
    expect(((c.sim.world.ants.cols.flags[0] as number) & Flag.ALIVE) !== 0).toBe(true);
    expect(Nutrient.PREY).toBeDefined();
  });
});

describe('D3.3: in a famine a nurse feeds only larvae near pupation', () => {
  /** One nurse, one stalled larva at `progress` (of 65,536), the famine flag as given. */
  function famineNest(progress: number, famine: boolean): { c: Colony; w: number; larva: number } {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    nurseStim(c);
    const [w] = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    // past its stage length and unfed: stalled, so the brood system leaves `broodProgress` alone
    cols.birthTick[larva!] = c.sim.nextTick - 30_000;
    cols.broodFed[larva!] = 0;
    cols.taskTimer[larva!] = 0;
    cols.broodProgress[larva!] = progress;
    handles(c).ledger.famine[0] = famine ? 1 : 0;
    startNurse(c, w!);
    return { c, w: w!, larva: larva! };
  }
  const Q = 65_536;
  /** Fed at all: a larva at the end of its stage is fed through and ecloses within the run. */
  const wasFed = (f: { c: Colony; larva: number }): boolean => {
    const cols = f.c.sim.world.ants.cols;
    return cols.kind[f.larva] !== Kind.BROOD || (cols.broodFed[f.larva] as number) > 0;
  };

  it('skips a hungry larva at progress 0.5 and feeds one at 0.9 (the fraction is 0.8)', () => {
    const early = famineNest(Q / 2, true);
    run(early.c, 2000);
    expect(wasFed(early)).toBe(false);
    expect(handles(early.c).ledger.famine[0]).toBe(1);
    const late = famineNest(Math.floor(0.9 * Q), true);
    run(late.c, 2000);
    expect(wasFed(late)).toBe(true);
  });

  it('the fraction is 0.8: a larva at 0.79 is skipped, one at 0.81 is fed', () => {
    const below = famineNest(Math.floor(0.79 * Q), true);
    run(below.c, 2000);
    expect(wasFed(below)).toBe(false);
    const above = famineNest(Math.ceil(0.81 * Q), true);
    run(above.c, 2000);
    expect(wasFed(above)).toBe(true);
  });

  it('outside a famine the nurse takes the larva at progress 0.5', () => {
    const f = famineNest(Q / 2, false);
    run(f.c, 2000);
    expect(wasFed(f)).toBe(true);
  });

  it('the census still counts the skipped larva as hungry', () => {
    const f = famineNest(Q / 2, true);
    run(f.c, 200);
    expect(f.c.living!.brood.hungry(f.larva)).toBe(true);
  });
});
