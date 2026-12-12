/**
 * The real agent's tick path allocates (almost) nothing per tick, at 1x and at 10x far steps.
 * The probe counts only new_space + old_space bytes per tick, not `used_heap_size`: code_space and
 * trusted_space grow when V8 installs compiled code, which is JIT output and not a tick-path
 * allocation (ADR-003 addendum 11).
 */
import { getHeapSpaceStatistics, getHeapStatistics } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { createScenarioSim, SystemId } from '@formicarium/sim';

/** Cost of one `getHeapStatistics()` call on the heap it measures (it allocates its result). */
const SAMPLER_BYTES = 600;

/**
 * Bytes in the two spaces the tick path allocates its objects in. `used_heap_size` also counts
 * code_space and trusted_space (bytecode, optimised code, code-pointer objects), which grow by 3 to
 * 60 KB on the tick where V8 installs a freshly compiled function (measured on Node 26.14: 62 KB on
 * war-bench-10k, 33 KB on bench-20k-living). That is JIT output, not a tick-path allocation, and
 * Node 26 CI runs failed with p90 16 to 200 KB while the median stayed under 300. Left out.
 */
function youngOldBytes(): number {
  let n = 0;
  for (const s of getHeapSpaceStatistics())
    if (s.space_name === 'new_space' || s.space_name === 'old_space') n += s.space_used_size;
  return n;
}

/** What one `youngOldBytes()` call allocates itself (about 3.3 KB), measured on the running heap. */
function samplerCost(): number {
  const d: number[] = [];
  let prev = youngOldBytes();
  for (let i = 0; i < 301; i++) {
    const v = youngOldBytes();
    d.push(Math.max(0, v - prev)); // a scavenge in between reads 0 and is ignored by the median
    prev = v;
  }
  d.sort((a, b) => a - b);
  return d[d.length >> 1] as number;
}

/** Median and 90th percentile of extra new+old space bytes per tick (a GC tick reads 0). */
function allocatedPerTick(
  reduced: boolean,
  windowTicks: number,
  windows: number,
  leak = 0,
  scenario = 'bench-20k',
  antCount = 5000,
  warmupTicks = 1200,
  setup?: (c: ReturnType<typeof createScenarioSim>) => void,
  done?: (c: ReturnType<typeof createScenarioSim>) => void,
): { median: number; p90: number } {
  const c = createScenarioSim(
    antCount > 0 ? { seed: 1, scenario, antCount } : { seed: 1, scenario },
  );
  if (reduced) {
    c.sim.applyIntent({
      kind: 'focus',
      layer: 0,
      cx0: 0,
      cy0: 0,
      cx1: 3,
      cy1: 3,
      tick: 50,
      seq: 1,
    });
    c.sim.applyIntent({ kind: 'speed', level: 10, tick: 50, seq: 2 });
  }
  setup?.(c);
  const cost = samplerCost();
  let last = 0;
  let samples: number[] = [];
  let sampling = false;
  const sink: object[] = [];
  // the mutant of the probe: `leak` small objects per tick, one per entity, kept reachable briefly
  if (leak > 0)
    c.sim.register('publish', {
      id: SystemId.SPAWN,
      run: () => {
        sink.length = 0;
        for (let k = 0; k < leak; k++) sink.push({ k });
      },
    });
  c.sim.register('publish', {
    id: SystemId.SPAWN,
    run: () => {
      const used = youngOldBytes();
      if (sampling) samples.push(Math.max(0, used - last - cost));
      last = used;
    },
  });
  // warm-up: JIT, first deposits and chunk allocations, first checkpoint hashes. A small colony
  // calls its per-ant code so rarely that V8 needs far more ticks to optimise it (code that is
  // still interpreted boxes every double), hence `warmupTicks`. 900 was enough until the walker steer
  // cadence (2026-12-09) halved the calls of `#goHome`: the boxing then lasted until about tick 920.
  c.sim.run(warmupTicks);
  sampling = true;
  // Several windows, the quietest one is reported: a concurrent GC or JIT burst under machine load
  // (or JIT tier-up still finishing right after warm-up, seen on Node 26.13) lands in one window,
  // a per-entity allocation lands in every window.
  let best = { median: Infinity, p90: Infinity };
  for (let w = 0; w < windows; w++) {
    samples = [];
    c.sim.run(windowTicks);
    samples.sort((a, b) => a - b);
    const median = samples[samples.length >> 1] as number;
    const p90 = samples[Math.floor(samples.length * 0.9)] as number;
    // the quietest window: lowest median, and on a tie (steady ticks all measure 0) the lowest p90,
    // so the first window after warm-up does not win a tie just by coming first
    if (median < best.median || (median === best.median && p90 < best.p90)) best = { median, p90 };
  }
  done?.(c);
  return best;
}

describe('zero allocation in the agent tick path', () => {
  it('allocates (almost) nothing per tick for 5,000 ants, at 1x and at 10x', () => {
    for (const reduced of [false, true]) {
      // 3,500 ticks of warm-up, not 1,200: this scenario still meets first-time branches until about
      // tick 3,100 (V8 deopts "insufficient type feedback" in #interact, #decide, #move, #goHome at
      // ticks ~1,200, 1,700, 2,200, 2,900-3,100), and a deoptimised per-ant function boxes every
      // double until its concurrent recompile lands. On a loaded 4-core CI runner (Node 22.23.5)
      // that lasted into the sampled windows: p90 3,200-4,400 in every window. Settled, median is 0.
      const r = allocatedPerTick(reduced, 150, 5, 0, 'bench-20k', 5000, 3500);
      expect(r.median, `reduced=${reduced}`).toBeLessThan(300);
      // the odd JIT or GC tick may spike; steady ticks do not
      expect(r.p90, `reduced=${reduced}`).toBeLessThan(3000);
    }
  }, 240_000);

  it('the probe catches a per-entity allocation (mutant)', () => {
    const r = allocatedPerTick(false, 150, 3, 5000);
    expect(r.median).toBeGreaterThan(300);
  }, 120_000);

  it('combat allocates (almost) nothing: war-duel and a 2,000-ant melee (ADR-011 G7)', () => {
    for (const [scenario, ants] of [
      ['war-duel', 40],
      ['war-bench-10k', 2000],
    ] as const) {
      const r = allocatedPerTick(false, 150, 5, 0, scenario, ants);
      expect(r.median, scenario).toBeLessThan(300);
      expect(r.p90, scenario).toBeLessThan(3000);
    }
  }, 240_000);

  it('the probe catches a per-entity allocation in a war (mutant)', () => {
    const r = allocatedPerTick(false, 150, 3, 2000, 'war-bench-10k', 2000);
    expect(r.median).toBeGreaterThan(300);
  }, 120_000);

  it('the living colony allocates (almost) nothing: m1-colony at 1x and 10x, bench-20k-living', () => {
    for (const [scenario, reduced, warmup] of [
      ['m1-colony', false, 4000],
      ['m1-colony', true, 4000],
      ['bench-20k-living', false, 2500],
      ['bench-20k-living', true, 2500],
    ] as const) {
      const r = allocatedPerTick(reduced, 150, 4, 0, scenario, 0, warmup);
      expect(r.median, `${scenario} reduced=${reduced}`).toBeLessThan(300);
      expect(r.p90, `${scenario} reduced=${reduced}`).toBeLessThan(3000);
    }
  }, 600_000);

  it('an M2 nest with the disease system on allocates (almost) nothing: bench-20k-nest', () => {
    const r = allocatedPerTick(false, 150, 4, 0, 'bench-20k-nest', 0, 2500);
    expect(r.median).toBeLessThan(300);
    expect(r.p90).toBeLessThan(3000);
  }, 600_000);

  it('an M2 nest allocates (almost) nothing while it digs: bench-20k-nest with 264 cells marked', () => {
    let dug = 0;
    const r = allocatedPerTick(
      false,
      150,
      4,
      0,
      'bench-20k-nest',
      0,
      2500,
      (c) =>
        c.sim.applyIntent({
          kind: 'blueprint',
          nest: 0,
          op: 0,
          tag: 0,
          x0: 40,
          y0: 24,
          x1: 48,
          y1: 57,
          tick: 5,
          seq: 1,
        }),
      (c) => {
        dug = c.nests.cellsDug[0] as number;
      },
    );
    expect(dug).toBeGreaterThan(0); // the probe covers a digging nest, not an idle one
    expect(r.median).toBeLessThan(300);
    expect(r.p90).toBeLessThan(3000);
  }, 600_000);

  it('founding allocates (almost) nothing: m2-founding from the landing to the seal, and the activation tick', () => {
    // sampled ticks 1000 to 5200: the pick timeout ends at 1200, the dig and the seal follow
    const r = allocatedPerTick(false, 700, 6, 0, 'm2-founding', 0, 1000);
    expect(r.median).toBeLessThan(300);
    expect(r.p90).toBeLessThan(3000);
    // the tick that generates the soil section, registers the entrance and starts the dig
    const c = createScenarioSim({ seed: 1, scenario: 'm2-founding' });
    const f = c.living?.founding;
    expect(f).toBeTruthy();
    c.sim.run(1150);
    const spent: number[] = [];
    let last = getHeapStatistics().used_heap_size;
    let activation = -1;
    for (let k = 0; k < 120; k++) {
      c.sim.step();
      const used = getHeapStatistics().used_heap_size;
      spent.push(Math.max(0, used - last - SAMPLER_BYTES));
      last = used;
      if (activation < 0 && c.nests.active[0] === 1) activation = k;
    }
    expect(activation).toBeGreaterThanOrEqual(0); // the window covers the activation
    // generating 51,200 cells happens once per founding: a boxed 32-bit draw per cell is about 0.5 MB
    // transient on that one tick (measured 0.48 MB), but never a per-cell object or array (several MB)
    expect(Math.max(...spent)).toBeLessThan(2_000_000);
  }, 120_000);

  /** ENV (ADR-012 7): the rain clock is forced on, so the runoff, wading, sweep and deposit drop all run. */
  const RAINING = (c: ReturnType<typeof createScenarioSim>): void => {
    const rain = c.living?.rain;
    expect(rain).toBeTruthy();
    if (rain === null || rain === undefined) return;
    rain.active = 1;
    rain.startTick = 0;
    rain.endTick = 10_000_000;
    rain.intensityQ8 = 256;
  };

  it('terrain allocates (almost) nothing in the rain: the four environments and bench-20k-terrain', () => {
    for (const [scenario, warmup] of [
      ['env-garden', 1500],
      ['env-forest', 1500],
      ['env-steppe', 1500],
      ['env-urban', 1500],
      ['bench-20k-terrain', 2500],
    ] as const) {
      let wet = 0;
      const r = allocatedPerTick(false, 150, 4, 0, scenario, 0, warmup, RAINING, (c) => {
        wet = c.terrain?.wetCellCount ?? 0;
      });
      expect(wet, `${scenario}: water stands on the terrain`).toBeGreaterThan(0);
      expect(r.median, scenario).toBeLessThan(300);
      expect(r.p90, scenario).toBeLessThan(3000);
    }
  }, 600_000);

  it('the probe catches a per-entity allocation on a terrain run (mutant)', () => {
    const r = allocatedPerTick(false, 150, 3, 5000, 'bench-20k-terrain', 0, 1500, RAINING);
    expect(r.median).toBeGreaterThan(300);
  }, 240_000);
});
