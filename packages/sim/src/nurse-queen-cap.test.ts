/**
 * M2-NQ (ADR-006 addendum 2026-12-10 section 2): in a nest of several rooms nurses commit to the
 * hungry queen only up to her buffer shortfall, not all at once.
 */
import { describe, expect, it, vi } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { NurseState } from './nurse.ts';
import { queenBufferCapNg } from './queen.ts';
import { colonyOf, slotsOf, variant, workersOf } from './nest-test-util.ts';
import type { Colony } from './scenario.ts';
import { Carried } from './tasks.ts';
import { Kind } from './store.ts';
import { TaskId } from './tasks.ts';
import { Lane } from './allocation.ts';

vi.setConfig({ testTimeout: 180_000 });

function setup(second: boolean): { c: Colony; queen: number; portion: number } {
  const rt = variant({ piles: false, workers: 60, queens: 1, eggs: 0, larvae: 0, pupae: 0 });
  const c = colonyOf(rt, 7);
  if (second) {
    c.nests.soil.carve(0, 80, 10, 24, 24, ZoneKind.BROOD);
    c.nests.soil.carve(0, 40, 15, 40, 1, 0);
    c.nests.soil.commitTopology();
  }
  c.allocation!.freezeStimuli = true;
  c.allocation!.setStimulus(0, Lane.NURSE, 255);
  const cols = c.sim.world.ants.cols;
  const queen = slotsOf(c, Kind.QUEEN)[0] as number;
  const portion = rt.tuning.colony.larvaFeedPortionNg;
  c.nests.storePrey[0] = 1_000_000_000;
  c.nests.storeSugar[0] = 1_000_000_000;
  for (let t = 0; t < 12; t++) c.sim.step(); // the colony system sets the target rate and the cap
  // every worker a nurse in SEEK with one portion, next to the queen
  for (const w of workersOf(c)) {
    c.tasks!.setTask(w, TaskId.NURSE, NurseState.SEEK);
    cols.carriedType[w] = Carried.PREY_PORTION;
    cols.carriedAmount[w] = portion;
    cols.posX[w] = cols.posX[queen] as number;
    cols.posY[w] = cols.posY[queen] as number;
  }
  return { c, queen, portion };
}

function capOf(c: Colony): number {
  const rt = c.runtime!;
  return queenBufferCapNg(
    c.living!.ledger.targetRateQ24[0] as number,
    rt.tuning.colony.queenLayingSatietyWindowTicks,
    rt.species[rt.scenario.speciesIndex]!.queen.proteinPerEggNg,
  );
}

/** Hold her buffer at a share of its cap: the colony system rewrites the target rate on its own. */
function hold(c: Colony, queen: number, share: number): void {
  c.sim.world.ants.cols.broodFed[queen] = Math.floor(capOf(c) * share);
}

function goToQueen(c: Colony, queen: number): number {
  const cols = c.sim.world.ants.cols;
  const qid = c.sim.world.ants.idOf(queen);
  let n = 0;
  for (const w of workersOf(c))
    if (cols.taskState[w] === NurseState.GO && cols.taskTarget[w] === qid) n++;
  return n;
}

const hooksOf = (c: Colony) => c.allocation!.nurse!.queen!;

describe('the queen hunger threshold (S7a)', () => {
  it('a multi-room nest: hungry under 0.75 of the cap, not above', () => {
    const { c, queen } = setup(true);
    expect(c.nav!.rooms.count(0)).toBeGreaterThan(1);
    c.sim.world.ants.cols.taskTarget[queen] = 0;
    hold(c, queen, 0.74);
    expect(hooksOf(c).hungry(queen)).toBe(true);
    hold(c, queen, 0.76);
    expect(hooksOf(c).hungry(queen)).toBe(false);
  });
  it('a one-room nest keeps one half', () => {
    const { c, queen } = setup(false);
    c.sim.world.ants.cols.taskTarget[queen] = 0;
    hold(c, queen, 0.74);
    expect(hooksOf(c).hungry(queen)).toBe(false);
    hold(c, queen, 0.49);
    expect(hooksOf(c).hungry(queen)).toBe(true);
  });
});

describe('the queen draws only the nurses the horizon needs (S7b)', () => {
  it('a multi-room nest: the most nurses in GO equals the horizon limit in portions, not the shortfall', () => {
    const { c, queen, portion } = setup(true);
    expect(c.nav!.rooms.count(0)).toBeGreaterThan(1);
    let max = 0;
    let allowed = 0;
    for (let t = 0; t < 12; t++) {
      hold(c, queen, 0.25); // a shortfall of three quarters of the cap
      allowed = Math.max(allowed, Math.ceil(hooksOf(c).inboundLimit(queen) / portion));
      c.sim.step();
      max = Math.max(max, goToQueen(c, queen));
    }
    expect(allowed).toBeGreaterThanOrEqual(1);
    expect(allowed).toBeLessThan(Math.ceil((capOf(c) * 0.75) / portion));
    expect(max).toBe(allowed);
  });

  it('a one-room nest: no limit (legacy behaviour)', () => {
    const { c, queen } = setup(false);
    expect(c.nav!.rooms.count(0)).toBeLessThanOrEqual(1);
    let max = 0;
    for (let t = 0; t < 12; t++) {
      hold(c, queen, 0.25);
      c.sim.step();
      max = Math.max(max, goToQueen(c, queen));
    }
    expect(max).toBeGreaterThan(5);
  });

  it('the limit is one portion at least and never more than her shortfall', () => {
    const { c, queen, portion } = setup(true);
    hold(c, queen, 0.25);
    expect(hooksOf(c).inboundLimit(queen)).toBeGreaterThanOrEqual(portion);
    hold(c, queen, 0.99); // her shortfall is under a portion: it bounds the limit
    expect(hooksOf(c).inboundLimit(queen)).toBe(capOf(c) - Math.floor(capOf(c) * 0.99));
  });
});
