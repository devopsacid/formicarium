import { describe, expect, it, vi } from 'vitest';
import { DeathCause } from '@formicarium/protocol';
import { handles } from './colony-test-util.ts';
import { colonyOf, run, slotsOf, variant } from './nest-test-util.ts';
import type { Colony } from './scenario.ts';
import { Kind } from './store.ts';
import { loadDefaultRuntime } from './runtime/index.ts';

vi.setConfig({ testTimeout: 120_000 });

const rt = loadDefaultRuntime('m1-colony');
const sp = rt.species[0]!;

/** A colony with `n` larvae that are past their stage length and short of protein. */
function stalled(n: number, timer: number, prey: number): { c: Colony; larvae: number[] } {
  const c = colonyOf(
    variant({ workers: 5, queens: 0, eggs: 0, larvae: n, pupae: 0, piles: false }),
  );
  c.nests.storePrey[0] = prey;
  c.nests.storeSugar[0] = 1_000_000_000;
  const cols = c.sim.world.ants.cols;
  const larvae = slotsOf(c, Kind.BROOD);
  for (const l of larvae) {
    cols.birthTick[l] = c.sim.nextTick - 30_000;
    cols.broodFed[l] = 20_000;
    cols.taskTimer[l] = timer;
  }
  return { c, larvae };
}

describe('D2.2 c: triage and the famine trigger', () => {
  it('has the data: 6 real days of stall, famine under one 15 ug portion', () => {
    expect(sp.brood.larvaTriageStallTicks).toBe(3314);
    expect(rt.tuning.colony.cannibalismStartStoreNg).toBe(15_000);
  });

  it('eats a larva stalled for the triage limit even though the store is full, and returns 50 %', () => {
    const { c, larvae } = stalled(3, 3300, 1_000_000_000);
    const cols = c.sim.world.ants.cols;
    const prey0 = c.nests.storePrey[0] as number;
    run(c, 40);
    expect(handles(c).ledger.cannibalised[0]).toBe(3);
    for (const l of larvae) expect(cols.deathCause[l]).toBe(DeathCause.CANNIBALISED);
    expect((c.nests.storePrey[0] as number) - prey0).toBe(3 * 10_000);
  });

  it('spares a larva below the triage limit while the store is full', () => {
    const { c } = stalled(3, 1_700, 1_000_000_000);
    run(c, 40);
    expect(handles(c).ledger.cannibalised[0]).toBe(0);
  });

  it('eats at most cannibalPerEvalCount larvae per colony per period', () => {
    const { c } = stalled(8, 3300, 1_000_000_000);
    run(c, 10);
    expect(handles(c).ledger.cannibalised[0]).toBeLessThanOrEqual(4);
    run(c, 300);
    expect(handles(c).ledger.cannibalised[0]).toBe(8);
  });

  it('famine starts only when the store holds less than one portion', () => {
    const low = stalled(2, 1_700, 10_000);
    run(low.c, 20);
    expect(handles(low.c).ledger.famine[0]).toBe(1);
    const ok = stalled(2, 1_700, 20_000);
    run(ok.c, 20);
    expect(handles(ok.c).ledger.famine[0]).toBe(0);
    expect(handles(ok.c).ledger.cannibalised[0]).toBe(0);
  });
});
