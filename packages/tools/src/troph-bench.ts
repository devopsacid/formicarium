/**
 * Cost of the trophallaxis system alone at a large living colony (ADR-008 section h: target
 * 0.3 ms per tick at 20,000 adults and about 26,000 brood, all adults on a nest layer).
 *
 * This is a measurement harness, not shipped data: it builds a variant of `m1-colony` with a
 * larger chamber (about one worker per cm2), founders of the requested size and a mixed crop
 * fill so that about 40 % of the workers pass the offer/solicit filter, then times the system's
 * `run` through a wrapper. The host reads the clock; the sim never does. Run it on an idle
 * machine and quote the load average with the numbers (CLAUDE.md).
 */
import {
  TICK_PHASES,
  createScenarioSim,
  loadDefaultRuntime,
  Kind,
  type Runtime,
} from '@formicarium/sim';

export interface TrophBenchOptions {
  workers: number;
  /** Brood slots (eggs, larvae and pupae in thirds); they sit in the store and cost a skip. */
  brood: number;
  /** Ticks timed after `warmupTicks`. */
  ticks: number;
  warmupTicks?: number;
  seed?: number;
}

export interface TrophBenchResult {
  workers: number;
  brood: number;
  ticks: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  /** Mean CPU time (user + system) of the same calls: steadier than wall time on a busy host. */
  cpuMeanMs: number;
  /** Mean exchanges per tick in the timed window. */
  exchangesPerTick: number;
  /**
   * Mean wall time of the hash's lazy second pass (`order()`, the counting sort), timed apart
   * and not in `meanMs`: the first system to query the hash pays it, now this one.
   */
  sortMeanMs: number;
  /** Mean whole-tick time over the same window, for context. */
  tickMeanMs: number;
  /**
   * Mean of the `sensing` phase (the hash rebuild, ADR budget 0.7 ms) in the same window: a load
   * yardstick. The cost scaled to an idle host is `meanMs * 0.7 / sensingMeanMs`.
   */
  sensingMeanMs: number;
}

const PU_PER_CM = 256;
const SENSING_PHASE = TICK_PHASES.indexOf('sensing');

/** `m1-colony` with a chamber of about `workers` cm2 and these founders. */
export function benchRuntime(workers: number, brood: number): Runtime {
  const base = loadDefaultRuntime('m1-colony');
  const f = base.scenario.founders as NonNullable<typeof base.scenario.founders>;
  const nest = base.scenario.nest as NonNullable<typeof base.scenario.nest>;
  const area = Math.max(1200, workers);
  const widthCm = Math.max(40, Math.round(Math.sqrt(area * 2)));
  const heightCm = Math.max(30, Math.round(area / widthCm));
  const third = Math.floor(brood / 3);
  return {
    ...base,
    scenario: {
      ...base.scenario,
      events: [],
      founders: { ...f, workers, eggs: third, larvae: third, pupae: brood - 2 * third },
      nest: { ...nest, wPu: widthCm * PU_PER_CM, hPu: heightCm * PU_PER_CM },
    },
  };
}

const percentile = (v: Float64Array, p: number): number =>
  Float64Array.from(v).sort()[Math.min(v.length - 1, Math.floor(p * v.length))] as number;

export function runTrophBench(o: TrophBenchOptions): TrophBenchResult {
  const rt = benchRuntime(o.workers, o.brood);
  const capacity = Math.max(8192, Math.ceil((o.workers + o.brood + 1) * 1.25));
  const c = createScenarioSim({ seed: o.seed ?? 1, scenario: 'm1-colony', runtime: rt, capacity });
  c.sim.step(); // commit the founders
  const living = c.living;
  if (living === null) throw new Error('not a living colony');
  const cols = c.sim.world.ants.cols;
  const cap = rt.species[0]?.worker.cropCapNg as number;
  // fills 0.1, 0.45, 0.5, 0.8, 0.45: two in five pass the filter at the start
  const fills = [26, 115, 128, 205, 115];
  let n = 0;
  for (let i = 0; i < c.sim.world.ants.hwm; i++)
    if (cols.kind[i] === Kind.WORKER)
      cols.crop[i] = Math.floor((cap * (fills[n++ % 5] as number)) / 256);

  const times = new Float64Array(o.ticks);
  let cpu = 0;
  let sort = 0;
  let at = -1;
  const t = living.trophallaxis;
  const run = t.run;
  t.run = (ctx, w) => {
    const s0 = performance.now();
    c.hash.order();
    if (at >= 0 && at < o.ticks) sort += performance.now() - s0;
    const c0 = process.cpuUsage();
    const t0 = performance.now();
    run(ctx, w);
    if (at >= 0 && at < o.ticks) {
      times[at] = performance.now() - t0;
      const c1 = process.cpuUsage(c0);
      cpu += (c1.user + c1.system) / 1000;
    }
  };
  for (let k = 0, w = o.warmupTicks ?? 0; k < w; k++) c.sim.step();
  const ex0 = living.book.troph?.exchangesCum[0] as number;
  const tick0 = performance.now();
  let sensing = 0;
  let p0 = 0;
  c.sim.phaseHook = (phase, begin) => {
    if (phase !== SENSING_PHASE) return;
    if (begin) p0 = performance.now();
    else sensing += performance.now() - p0;
  };
  for (at = 0; at < o.ticks; at++) c.sim.step();
  const total = performance.now() - tick0;
  const ex1 = living.book.troph?.exchangesCum[0] as number;
  let sum = 0;
  let max = 0;
  for (const x of times) {
    sum += x;
    if (x > max) max = x;
  }
  return {
    workers: o.workers,
    brood: o.brood,
    ticks: o.ticks,
    meanMs: sum / o.ticks,
    p95Ms: percentile(times, 0.95),
    maxMs: max,
    cpuMeanMs: cpu / o.ticks,
    sortMeanMs: sort / o.ticks,
    exchangesPerTick: (ex1 - ex0) / o.ticks,
    tickMeanMs: total / o.ticks,
    sensingMeanMs: sensing / o.ticks,
  };
}

export function formatTrophBench(r: TrophBenchResult, load: string): string {
  const f = (x: number): string => x.toFixed(3);
  return (
    `trophallaxis, ${r.workers} workers + ${r.brood} brood, ${r.ticks} ticks: ` +
    `mean ${f(r.meanMs)} ms wall, ${f(r.cpuMeanMs)} ms cpu, p95 ${f(r.p95Ms)} ms, max ${f(r.maxMs)} ms ` +
    `(${r.exchangesPerTick.toFixed(1)} exchanges per tick; whole tick ${f(r.tickMeanMs)} ms; ` +
    `hash sort ${f(r.sortMeanMs)} ms apart; sensing ${f(r.sensingMeanMs)} ms, so the system is ` +
    `${f((r.meanMs * 0.7) / r.sensingMeanMs)} ms and the sort ${f((r.sortMeanMs * 0.7) / r.sensingMeanMs)} ms scaled to an idle host; ` +
    `load average ${load}; budget 0.3 ms)`
  );
}

// `tsx packages/tools/src/troph-bench.ts [workers] [brood]`: the 20,000-adult measurement.
// (Under vitest the same code runs about 4x slower on this host, so quote the tsx numbers.)
if (process.argv[1]?.endsWith('troph-bench.ts') === true) {
  const workers = Number(process.argv[2] ?? 20_000);
  const brood = Number(process.argv[3] ?? 26_000);
  const load = (await import('node:os')).loadavg()[0]?.toFixed(1) ?? '?';
  for (const warmup of [0, 600]) {
    const r = runTrophBench({ workers, brood, ticks: 100, warmupTicks: warmup });
    process.stdout.write(`warmup ${warmup}: ${formatTrophBench(r, load)}\n`);
  }
}
