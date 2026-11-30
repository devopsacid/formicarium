import { describe, expect, it, vi } from 'vitest';
import { Lane } from './allocation.ts';
import { NurseState } from './nurse.ts';
import { Kind } from './store.ts';
import { Carried, TaskId } from './tasks.ts';
import { colonyOf, slotsOf, variant, workersOf, type Variant } from './nest-test-util.ts';
import type { Colony } from './scenario.ts';

vi.setConfig({ testTimeout: 120_000 });

const CROP_CAP = 150_000; // 150 ug

function nest(v: Variant): Colony {
  const c = colonyOf(variant({ piles: false, ...v }));
  c.allocation!.freezeStimuli = true;
  c.nests.storePrey[0] = 1_000_000_000;
  c.nests.storeSugar[0] = 1_000_000_000;
  c.allocation!.setStimulus(0, Lane.NURSE, 255);
  return c;
}

/** Step until the nurse carries a portion; returns the tick count. */
function untilCarrying(c: Colony, w: number): void {
  const cols = c.sim.world.ants.cols;
  for (let t = 0; t < 3000 && cols.carriedType[w] !== Carried.PREY_PORTION; t++) c.sim.step();
  expect(cols.carriedType[w]).toBe(Carried.PREY_PORTION);
}

describe('D2.3: a nurse drinks at the store when it fetches', () => {
  it('tops its crop up to capacity from the sugar store at FETCH', () => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    const [w] = workersOf(c);
    const cols = c.sim.world.ants.cols;
    cols.crop[w!] = 0;
    cols.reserve[w!] = 15_000; // full: the physiology visit must not do the drinking
    const sugar0 = c.nests.storeSugar[0] as number;
    c.tasks!.setTask(w!, TaskId.NURSE, NurseState.FETCH);
    untilCarrying(c, w!);
    expect(cols.crop[w!]).toBeGreaterThan(CROP_CAP - 2_000);
    expect(sugar0 - (c.nests.storeSugar[0] as number)).toBeGreaterThan(CROP_CAP - 2_000);
  });
});

describe('D2.3: larval sugar only from a crop above 0.6 of capacity', () => {
  const larvaSugar = (crop: number): number => {
    const c = nest({ workers: 1, queens: 0, eggs: 0, larvae: 1, pupae: 0 });
    const [w] = workersOf(c);
    const [larva] = slotsOf(c, Kind.BROOD);
    const cols = c.sim.world.ants.cols;
    c.tasks!.setTask(w!, TaskId.NURSE, NurseState.FETCH);
    untilCarrying(c, w!);
    cols.crop[w!] = crop;
    const fed0 = cols.broodFed[larva!] as number;
    for (let t = 0; t < 3000 && (cols.broodFed[larva!] as number) === fed0; t++) {
      cols.crop[w!] = Math.min(cols.crop[w!] as number, crop);
      c.sim.step();
    }
    expect(cols.broodFed[larva!]).toBeGreaterThan(fed0);
    return cols.crop[larva!] as number; // larval sugar is its crop column
  };
  it('a crop at 0.53 gives the larva protein but no sugar', () =>
    expect(larvaSugar(80_000)).toBe(0));
  it('a crop at 0.8 gives the larva sugar too', () =>
    expect(larvaSugar(120_000)).toBeGreaterThan(0));
});
