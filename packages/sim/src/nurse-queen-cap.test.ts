/**
 * M2-NQ (ADR-006 addendum 2026-12-10 section 2): in a nest of several rooms nurses commit to the
 * hungry queen only up to her buffer shortfall, not all at once.
 */
import { describe, expect, it, vi } from 'vitest';
import { ZoneKind } from '@formicarium/protocol';
import { NurseState, queenHooks } from './nurse.ts';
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

/** Hold her shortfall at one portion: the colony system rewrites the target rate on its own. */
function holdShortfall(c: Colony, queen: number, portion: number): void {
  const rt = c.runtime!;
  const egg = rt.species[rt.scenario.speciesIndex]!.queen.proteinPerEggNg;
  const cap = queenBufferCapNg(
    c.living!.ledger.targetRateQ24[0] as number,
    rt.tuning.colony.queenLayingSatietyWindowTicks,
    egg,
  );
  c.sim.world.ants.cols.broodFed[queen] = cap - portion;
}

function goToQueen(c: Colony, queen: number): number {
  const cols = c.sim.world.ants.cols;
  const qid = c.sim.world.ants.idOf(queen);
  let n = 0;
  for (const w of workersOf(c))
    if (cols.taskState[w] === NurseState.GO && cols.taskTarget[w] === qid) n++;
  return n;
}

describe('the queen draws only the nurses her shortfall needs', () => {
  it('a multi-room nest: one portion short, at most one nurse is committed', () => {
    const { c, queen, portion } = setup(true);
    expect(c.nav!.rooms.count(0)).toBeGreaterThan(1);
    let max = 0;
    for (let t = 0; t < 12; t++) {
      holdShortfall(c, queen, portion);
      c.sim.step();
      max = Math.max(max, goToQueen(c, queen));
    }
    expect(max).toBeGreaterThanOrEqual(1);
    expect(max).toBeLessThanOrEqual(1);
  });

  it('a one-room nest: no limit (legacy behaviour)', () => {
    const { c, queen, portion } = setup(false);
    expect(c.nav!.rooms.count(0)).toBeLessThanOrEqual(1);
    let max = 0;
    for (let t = 0; t < 12; t++) {
      holdShortfall(c, queen, portion);
      c.sim.step();
      max = Math.max(max, goToQueen(c, queen));
    }
    expect(max).toBeGreaterThan(1);
  });

  it('the hook reports her shortfall', () => {
    const { c, queen, portion } = setup(true);
    holdShortfall(c, queen, portion);
    const hooks = queenHooks(c.sim.world.ants, c.runtime!, c.living!.ledger);
    expect(hooks.shortfall(queen)).toBe(portion);
  });
});
