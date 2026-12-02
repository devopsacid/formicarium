import { describe, expect, it, vi } from 'vitest';
import { handles } from './colony-test-util.ts';
import { DAY, colonyOf, hashOf, run, slotsOf, variant, workersOf } from './nest-test-util.ts';
import { ZoneKind } from '@formicarium/protocol';
import type { Colony } from './scenario.ts';
import { Kind } from './store.ts';
import { Carried, ForageState, TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 120_000 });

const PORTION = 15_000; // larvaFeedPortionNg
const CLEAR = PORTION * 20; // famineClearPortionsCount

/** A colony with `larvae` stalled larvae and `workers` workers, in a famine. */
function inFamine(larvae: number, workers = 5): Colony {
  const c = colonyOf(variant({ workers, queens: 0, eggs: 0, larvae, pupae: 0, piles: false }));
  c.nests.storeSugar[0] = 1_000_000_000;
  handles(c).ledger.famine[0] = 1;
  return c;
}

/** Put the first worker into the store zone, unloading one prey load of `ng`. */
function unloadPrey(c: Colony, ng: number): number {
  const cols = c.sim.world.ants.cols;
  const [w] = workersOf(c) as [number];
  const at = new Int32Array(2);
  expect(c.nests.zoneCentre(0, ZoneKind.STORE, at)).toBe(true);
  c.tasks!.setTask(w, TaskId.FORAGE, ForageState.UNLOAD);
  cols.posX[w] = at[0] as number;
  cols.posY[w] = at[1] as number;
  cols.carriedType[w] = Carried.PREY_LOAD;
  cols.carriedAmount[w] = ng;
  return w;
}

describe('D3.2: a famine ends only on protein from outside', () => {
  it('is a hashed ledger word, 17 per colony, that starts at 0', () => {
    const c = inFamine(0);
    const L = handles(c).ledger;
    expect(L.famineIncomeNg[0]).toBe(0);
    const base = hashOf(c);
    L.famineIncomeNg[0] = 1;
    expect(hashOf(c)).not.toBe(base);
  });

  it('stays set through 2 game days when cannibalism returns 20 portions and nothing is delivered', () => {
    const c = inFamine(6);
    const L = handles(c).ledger;
    c.nests.storePrey[0] = CLEAR + 10 * PORTION; // what the recycled brood puts back
    run(c, 2 * DAY);
    expect(L.famine[0]).toBe(1);
    expect(L.famineIncomeNg[0]).toBe(0);
  });

  it('stays set with no brood left and 1 mg in the store, inside the floor (the old second branch cleared it)', () => {
    const c = inFamine(0);
    c.nests.storePrey[0] = 1_000_000;
    run(c, 600);
    expect(handles(c).ledger.famine[0]).toBe(1);
  });

  it('clears after famineMaxDurationGameDays (3) with no prey delivered, and not a window before', () => {
    const c = inFamine(0);
    c.nests.storePrey[0] = 1_000_000;
    const L = handles(c).ledger;
    run(c, 3 * DAY - 20);
    expect(L.famine[0]).toBe(1);
    run(c, 40);
    expect(L.famine[0]).toBe(0);
    expect(L.famineIncomeNg[0]).toBe(0);
  });

  it('a prey-free colony clears the famine at the floor and its queen is fed again', () => {
    const c = colonyOf(
      variant({ workers: 8, queens: 1, eggs: 0, larvae: 0, pupae: 0, piles: false }),
    );
    const L = handles(c).ledger;
    const [queen] = slotsOf(c, Kind.QUEEN) as [number];
    const cols = c.sim.world.ants.cols;
    cols.broodFed[queen] = 0; // she is hungry; the store has prey; only the famine keeps her unfed
    c.nests.storePrey[0] = 50 * PORTION;
    c.nests.storeSugar[0] = 1_000_000_000; // the workers live
    L.famine[0] = 1;
    run(c, 3 * DAY - 200);
    expect(L.famine[0]).toBe(1);
    expect(cols.broodFed[queen]).toBe(0); // nobody fed her during the famine
    run(c, DAY / 2);
    expect(L.famine[0]).toBe(0);
    expect(cols.broodFed[queen]).toBeGreaterThan(0); // a nurse brought her protein after the floor
  });

  it('a forager unloading one prey load of 450 ug clears it at the next update', () => {
    const c = inFamine(0);
    const w = unloadPrey(c, 450_000);
    const L = handles(c).ledger;
    run(c, 3);
    expect(c.sim.world.ants.cols.carriedType[w]).toBe(Carried.NONE);
    expect(L.famineIncomeNg[0]).toBe(450_000);
    run(c, 150); // the colony phase runs every period
    expect(L.famine[0]).toBe(0);
  });

  it('a delivery smaller than 20 portions adds up but does not clear it', () => {
    const c = inFamine(0);
    unloadPrey(c, 100_000);
    run(c, 150);
    expect(handles(c).ledger.famineIncomeNg[0]).toBe(100_000);
    expect(handles(c).ledger.famine[0]).toBe(1);
  });

  it('outside a famine a delivery adds nothing', () => {
    const c = inFamine(0);
    handles(c).ledger.famine[0] = 0;
    unloadPrey(c, 450_000);
    run(c, 3);
    expect(handles(c).ledger.famineIncomeNg[0]).toBe(0);
  });

  it('is reset to 0 when the flag goes from 0 to 1', () => {
    const c = colonyOf(
      variant({ workers: 5, queens: 0, eggs: 0, larvae: 8, pupae: 0, piles: false }),
    );
    const L = handles(c).ledger;
    L.famineIncomeNg[0] = 123;
    c.nests.storePrey[0] = 10_000;
    const cols = c.sim.world.ants.cols;
    for (const l of slotsOf(c, Kind.BROOD)) {
      cols.birthTick[l] = c.sim.nextTick - 30_000;
      cols.broodFed[l] = 20_000;
      cols.taskTimer[l] = 1_700;
    }
    run(c, 20);
    expect(L.famine[0]).toBe(1);
    expect(L.famineIncomeNg[0]).toBe(0);
  });
});
