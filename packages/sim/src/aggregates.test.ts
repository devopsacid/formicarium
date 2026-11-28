import { describe, expect, it, vi } from 'vitest';
import {
  Agg,
  ColonyFlag,
  QueenState,
  decodeInspectWords,
  INSPECT_WORDS,
  readColonyPanel,
} from '@formicarium/protocol';
import { writeAggregates } from './aggregates.ts';
import { colonyOf, handles, run, variant } from './colony-test-util.ts';
import { readInspect } from './inspect.ts';
import { createScenarioSim, type Colony } from './scenario.ts';
import { Flag, Kind } from './store.ts';
import { Carried, TaskId } from './tasks.ts';

vi.setConfig({ testTimeout: 120_000 });

function slotsOf(c: Colony, kind: number, stage = -1): number[] {
  const a = c.sim.world.ants;
  const out: number[] = [];
  for (let i = 0; i < a.hwm; i++) {
    if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== kind) continue;
    if (stage >= 0 && a.cols.broodStage[i] !== stage) continue;
    out.push(i);
  }
  return out;
}

/** A hand-built colony: 12 workers, 3 eggs, 4 larvae, 2 pupae and the queen, columns set by hand. */
function built() {
  const rt = variant({ workers: 12, eggs: 3, larvae: 4, pupae: 2 });
  const c = colonyOf(rt);
  for (let k = 0; k < 11; k++) c.sim.step(); // commits the founders; the queen is found at tick 10
  const cols = c.sim.world.ants.cols;
  const { stores, brood } = handles(c);
  const workers = slotsOf(c, Kind.WORKER);
  const larvae = slotsOf(c, Kind.BROOD, 1);
  const queen = slotsOf(c, Kind.QUEEN)[0] as number;
  for (const w of workers) {
    cols.crop[w] = 10_000;
    cols.reserve[w] = 20_000;
    cols.layer[w] = 2;
    cols.task[w] = TaskId.IDLE;
    cols.flags[w] = (cols.flags[w] as number) & ~Flag.STARVING;
  }
  for (const w of workers.slice(0, 2)) cols.layer[w] = 0;
  cols.task[workers[0] as number] = TaskId.FORAGE;
  cols.task[workers[1] as number] = TaskId.FORAGE;
  cols.task[workers[2] as number] = TaskId.NURSE;
  cols.task[workers[3] as number] = TaskId.UNDERTAKE;
  cols.task[workers[4] as number] = TaskId.UNDERTAKE;
  cols.carriedType[workers[0] as number] = Carried.SUGAR_LOAD;
  cols.carriedAmount[workers[0] as number] = 5000;
  cols.carriedType[workers[1] as number] = Carried.PREY_LOAD;
  cols.carriedAmount[workers[1] as number] = 7000;
  cols.flags[workers[5] as number] = (cols.flags[workers[5] as number] as number) | Flag.STARVING;
  for (const l of larvae) {
    cols.broodFed[l] = 1000;
    cols.broodProgress[l] = 60_000;
    cols.taskTimer[l] = 0;
  }
  cols.taskTimer[larvae[0] as number] = rt.species[0]!.brood.larvaStallLimitTicks;
  cols.broodFed[queen] = 9000;
  cols.reserve[queen] = 128_000;
  stores.depositNutrient(0, 0, 3_000_000 - stores.amount(0, 0));
  stores.depositNutrient(0, 1, 2_000_000 - stores.amount(0, 1));
  handles(c).colonySystem.recount(c.sim.nextTick);
  return { c, rt, workers, larvae, queen, brood };
}

describe('aggregates layout 2 of a living colony', () => {
  const { c, rt, workers, larvae, queen, brood } = built();
  const out = new Int32Array(217);
  writeAggregates(c, out);
  const p = readColonyPanel(out);
  const sp = rt.species[0]!;

  it('counts, tasks and flags match the hand-built colony', () => {
    expect(p.colony).toBe(0);
    expect(p.flags).toBe(ColonyFlag.LIVING_MODEL | ColonyFlag.QUEEN_ALIVE);
    expect(p.gameDay).toBe(0);
    expect([p.workers, p.queens, p.brood]).toEqual([12, 1, 9]);
    expect([p.eggs, p.larvae, p.pupae]).toEqual([3, 4, 2]);
    expect(p.workersOutside).toBe(2);
    expect(p.taskCount.slice(0, 4)).toEqual([7, 2, 1, 2]);
    expect(p.taskCount.reduce((a, b) => a + b, 0)).toBe(12);
    expect(p.ageBands.reduce((a, b) => a + b, 0)).toBe(12);
    expect(p.ageDecile.reduce((a, b) => a + b, 0)).toBe(12);
    expect(p.workersStarving).toBe(1);
    expect(out[Agg.ANTS_ALIVE]).toBe(c.sim.world.ants.liveCount);
    expect(out[Agg.ANTS_CARRYING]).toBe(2);
  });

  it('stores and holdings are in micrograms', () => {
    expect(p.storeSugarUg).toBe(3000);
    expect(p.storePreyUg).toBe(2000);
    expect(p.cropsSugarUg).toBe(120);
    expect(p.reservesSugarUg).toBe(240);
    expect(p.carriedSugarUg).toBe(5);
    expect(p.carriedPreyUg).toBe(7);
    expect(p.broodPreyUg).toBe(4);
    expect(p.queenPreyUg).toBe(9);
    const nestWorkers = 10;
    expect(p.meanCropFillQ8).toBe(
      Math.floor((nestWorkers * 10_000 * 256) / (nestWorkers * sp.worker.cropCapNg)),
    );
  });

  it('brood pipeline and queen words', () => {
    expect(p.larvaeHungry).toBe(4);
    expect(p.larvaeStalled).toBe(1);
    expect(brood.hungry(larvae[0] as number)).toBe(true);
    expect(p.queen.state).toBe(QueenState.ALIVE);
    expect(p.queen.reserveQ8).toBe(
      Math.floor((128_000 * 256) / rt.tuning.colony.queenReserveCapNg),
    );
    expect(p.queen.satietyQ8).toBeGreaterThan(240);
    expect(p.queen.satietyQ8).toBeLessThanOrEqual(256);
    expect(p.queen.layRatePerGameDay).toBeGreaterThan(0);
    expect(p.queen.ageGameDays).toBe(0);
    expect(p.targetSugarUg).toBeGreaterThan(0);
    expect(p.targetPreyUg).toBeGreaterThan(0);
    expect(workers.length).toBe(12);
    expect(queen).toBeGreaterThanOrEqual(0);
  });

  it('reserved words and the checkpoint words are written; unwired blocks are 0', () => {
    for (const k of [31, 65, 66, 67, 68, 69, 125, 126, 127, 143, 160, 199]) expect(out[k]).toBe(0);
    expect(out[Agg.CHECKPOINT_TICK]).toBe(c.sim.lastCheckpoint.tick);
    expect(p.stimulusQ8).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(p.loadMultiplierSugar).toBeGreaterThanOrEqual(1);
    expect(p.loadMultiplierPrey).toBeGreaterThanOrEqual(1);
  });

  it('the pile words and food remaining are the living piles in micrograms', () => {
    expect(out[Agg.PILE_COUNT]).toBe(c.tables.pileCount);
    expect(out[Agg.FOOD_REMAINING_UG]).toBe(Math.floor(c.tables.foodRemaining() / 1000));
    expect(out[Agg.PILE_STOCK_UG_FIRST]).toBe(Math.floor((c.tables.pileStock[0] as number) / 1000));
  });
});

describe('aggregates of a toy scenario are the M0 words', () => {
  it('words 27..199 stay 0', () => {
    const c = createScenarioSim({ seed: 1, scenario: 'trail-toy', antCount: 30 });
    c.sim.run(50);
    const out = new Int32Array(217).fill(7);
    writeAggregates(c, out);
    expect(out[Agg.ANTS_ALIVE]).toBe(30);
    for (let k = 27; k < 200; k++) expect(out[k]).toBe(0);
    expect(out[200]).toBe(7);
  });
});

describe('inspect words', () => {
  it('a worker', () => {
    const { c, rt, workers } = built();
    const i = workers[0] as number;
    const a = c.sim.world.ants;
    const cols = a.cols;
    cols.crop[i] = 1234;
    cols.reserve[i] = 4321;
    const words = new Int32Array(INSPECT_WORDS);
    expect(readInspect(c, a.idOf(i), words)).toBe(true);
    const w = decodeInspectWords(words);
    expect(w.kind).toBe(Kind.WORKER);
    expect(w.colony).toBe(0);
    expect(w.layer).toBe(0);
    expect(w.posX).toBe(cols.posX[i]);
    expect(w.posY).toBe(cols.posY[i]);
    expect(w.task).toBe(TaskId.FORAGE);
    expect(w.ageTicks).toBe((c.sim.nextTick - (cols.birthTick[i] as number)) >>> 0);
    expect(w.lifespanTicks).toBe(cols.lifespanTicks[i]);
    expect([w.crop, w.cropCap]).toEqual([1234, rt.species[0]!.worker.cropCapNg]);
    expect([w.reserve, w.reserveCap]).toEqual([4321, rt.species[0]!.worker.reserveCapNg]);
    expect([w.carriedType, w.carriedAmount]).toEqual([Carried.SUGAR_LOAD, 5000]);
    expect(w.thetaInd).toEqual(Array.from(cols.thresholds.subarray(i * 8, i * 8 + 8)));
    expect(w.thetaEff).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7].map((lane) => c.allocation!.theta(i, lane, c.sim.nextTick)),
    );
    expect(w.deathCause).toBe(0);
  });

  it('a larva', () => {
    const { c, rt, larvae } = built();
    const i = larvae[1] as number;
    const a = c.sim.world.ants;
    const words = new Int32Array(INSPECT_WORDS);
    expect(readInspect(c, a.idOf(i), words)).toBe(true);
    const w = decodeInspectWords(words);
    expect(w.kind).toBe(Kind.BROOD);
    expect(w.broodStage).toBe(1);
    expect(w.broodProgressQ16).toBe(60_000);
    expect(w.broodFed).toBe(1000);
    expect(w.broodNeed).toBe(rt.species[0]!.brood.proteinPerWorkerNg);
    expect(w.lifespanTicks).toBe(a.cols.lifespanTicks[i]);
  });

  it('the queen', () => {
    const { c, rt, queen } = built();
    const a = c.sim.world.ants;
    const words = new Int32Array(INSPECT_WORDS);
    expect(readInspect(c, a.idOf(queen), words)).toBe(true);
    const w = decodeInspectWords(words);
    expect(w.kind).toBe(Kind.QUEEN);
    expect(w.reserve).toBe(128_000);
    expect(w.reserveCap).toBe(rt.tuning.colony.queenReserveCapNg);
    expect(w.cropCap).toBe(rt.tuning.colony.queenCropCapNg);
    expect(w.broodFed).toBe(9000);
  });

  it('a dead or unknown id reports false and 0 stops', () => {
    const { c } = built();
    const words = new Int32Array(INSPECT_WORDS);
    expect(readInspect(c, 0, words)).toBe(false);
    expect(readInspect(c, 0x3ffff, words)).toBe(false);
    expect(readInspect(c, c.sim.world.ants.idOf(0) + 262_144, words)).toBe(false); // stale generation
  });

  it('works on a running colony without allocation and reports a corpse cause', () => {
    const c = colonyOf(variant({ workers: 10 }));
    run(c, 50);
    const w = slotsOf(c, Kind.WORKER)[0] as number;
    const a = c.sim.world.ants;
    a.cols.kind[w] = Kind.CORPSE;
    a.cols.deathCause[w] = 9;
    const words = new Int32Array(INSPECT_WORDS);
    expect(readInspect(c, a.idOf(w), words)).toBe(true);
    expect(decodeInspectWords(words).deathCause).toBe(9);
  });
});
