/**
 * Tick benchmark: mean and p95 tick time at several ant counts over many ticks after a warm-up,
 * with a per-phase breakdown taken through the sim's `phaseHook`. The host (this file) reads the
 * clock; the sim never does.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TICK_PHASES, createScenarioSim } from '@formicarium/sim';

/** Plan decision threshold: mean tick over this at 20,000 ants means prototyping Rust/WASM. */
export const BENCH_THRESHOLD_MS = 10;
export const BENCH_THRESHOLD_ANTS = 20_000;

export interface BenchOptions {
  scenario: string;
  antCounts: number[];
  warmupTicks: number;
  measureTicks: number;
  seed?: number;
  /** Measure at speed 10 (reduced detail, ADR-003) after the 1x warm-up. */
  reducedDetail?: boolean;
  /** Focus chunk rectangle `[cx0, cy0, cx1, cy1]` on the surface for the 10x run (default: all near). */
  focus?: [number, number, number, number];
  /** Force the rain clock on after the warm-up (ENV: measures the runoff, wading and sweep cost). */
  rain?: boolean;
  /** Run a biome scenario without its terrain systems: the control of the paired terrain bench. */
  noTerrain?: boolean;
  /** Run with the predators flag on (ADR-015): the variant of the paired predator bench. */
  predators?: boolean;
}

export interface PhaseStat {
  phase: string;
  meanMs: number;
  p95Ms: number;
}

export interface BenchRun {
  ants: number;
  ticks: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  phases: PhaseStat[];
  /** Mean of tick time minus the sum of phase times: checkpoint hashing and hook overhead. */
  otherMeanMs: number;
  chunks: number;
  reducedDetail: boolean;
  focus: [number, number, number, number] | null;
}

export interface BenchResult {
  scenario: string;
  warmupTicks: number;
  runs: BenchRun[];
}

function percentile(values: Float64Array, p: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] as number;
}
const mean = (v: Float64Array): number => v.reduce((a, b) => a + b, 0) / v.length;

export function runBench(options: BenchOptions): BenchResult {
  const runs: BenchRun[] = [];
  const phaseCount = TICK_PHASES.length;
  for (const ants of options.antCounts) {
    const c = createScenarioSim({
      seed: options.seed ?? 1,
      scenario: options.scenario,
      antCount: ants,
      ...(options.noTerrain === true ? { noTerrain: true } : {}),
      ...(options.predators === true ? { predators: true } : {}),
    });
    c.sim.run(options.warmupTicks);
    const reduced = options.reducedDetail === true;
    if (reduced) {
      // what a logged `speed 10` and `focus` intent set; the host may write them between ticks
      const w = c.sim.world;
      w.reducedDetail = true;
      if (options.focus !== undefined) {
        const [cx0, cy0, cx1, cy1] = options.focus;
        Object.assign(w.focus, { layer: 0, cx0, cy0, cx1, cy1 });
      }
    }
    if (options.rain === true) {
      const rain = c.living?.rain;
      if (rain === null || rain === undefined)
        throw new Error('--rain needs a scenario with a soil block');
      rain.active = 1;
      rain.startTick = c.sim.nextTick;
      rain.endTick = 10_000_000;
      rain.intensityQ8 = 256;
    }
    const n = options.measureTicks;
    const phaseMs = Array.from({ length: phaseCount }, () => new Float64Array(n));
    const tickMs = new Float64Array(n);
    let k = 0;
    let p0 = 0;
    c.sim.phaseHook = (phase, begin) => {
      if (begin) p0 = performance.now();
      else (phaseMs[phase] as Float64Array)[k] = performance.now() - p0;
    };
    for (; k < n; k++) {
      const t0 = performance.now();
      c.sim.step();
      tickMs[k] = performance.now() - t0;
    }
    c.sim.phaseHook = null;
    const phases = TICK_PHASES.map((phase, i) => ({
      phase,
      meanMs: mean(phaseMs[i] as Float64Array),
      p95Ms: percentile(phaseMs[i] as Float64Array, 0.95),
    }));
    const meanMs = mean(tickMs);
    runs.push({
      ants,
      ticks: n,
      meanMs,
      p95Ms: percentile(tickMs, 0.95),
      maxMs: tickMs.reduce((a, b) => (b > a ? b : a), 0),
      phases,
      otherMeanMs: meanMs - phases.reduce((a, p) => a + p.meanMs, 0),
      chunks: c.fields.chunkCount,
      reducedDetail: reduced,
      focus: reduced && options.focus !== undefined ? options.focus : null,
    });
  }
  return { scenario: options.scenario, warmupTicks: options.warmupTicks, runs };
}

const ms = (v: number): string => v.toFixed(3).padStart(8);

export function formatBench(r: BenchResult): string {
  const lines: string[] = [];
  for (const run of r.runs) {
    lines.push(
      `bench ${r.scenario}: ${run.ants} ants, ${run.ticks} ticks after ${r.warmupTicks} warm-up ticks, ${run.chunks} field chunks` +
        (run.reducedDetail
          ? `, reduced detail (10x), focus ${run.focus === null ? 'whole surface' : `chunks ${run.focus.join(',')}`}`
          : ''),
    );
    lines.push(
      `  tick   mean ${ms(run.meanMs)} ms   p95 ${ms(run.p95Ms)} ms   max ${ms(run.maxMs)} ms`,
    );
    for (const p of run.phases) {
      if (p.meanMs < 0.0005 && p.p95Ms < 0.0005) continue;
      lines.push(`  ${p.phase.padEnd(13)} mean ${ms(p.meanMs)} ms   p95 ${ms(p.p95Ms)} ms`);
    }
    lines.push(`  ${'hash+other'.padEnd(13)} mean ${ms(run.otherMeanMs)} ms`);
  }
  const big = r.runs.find((x) => x.ants >= BENCH_THRESHOLD_ANTS);
  if (big !== undefined) {
    const over = big.meanMs > BENCH_THRESHOLD_MS;
    lines.push(
      `decision threshold: ${BENCH_THRESHOLD_MS} ms mean at ${BENCH_THRESHOLD_ANTS} ants: measured ${big.meanMs.toFixed(2)} ms -> ${over ? 'OVER (prototype Rust/WASM)' : 'within budget'}`,
    );
  } else {
    lines.push(
      `decision threshold: ${BENCH_THRESHOLD_MS} ms mean at ${BENCH_THRESHOLD_ANTS} ants (not measured in this run)`,
    );
  }
  return `${lines.join('\n')}\n`;
}

export interface PairOptions {
  baseline: string;
  variant: string;
  ants: number;
  rounds: number;
  warmupTicks: number;
  measureTicks: number;
  rain: boolean;
  /** The baseline is the variant scenario with its terrain systems off (diagnostic control). */
  baselineNoTerrain?: boolean;
  /** The variant runs with the predators flag on (the paired predator bench, ADR-015 section 7). */
  variantPredators?: boolean;
}

export interface PairRound {
  baselineMeanMs: number;
  variantMeanMs: number;
  deltaMs: number;
  baselineMaxMs: number;
  variantMaxMs: number;
  /** Variant minus baseline mean per phase, ms (phases are steadier than the whole tick under load). */
  phaseDeltaMs: Record<string, number>;
}

export interface PairResult {
  options: PairOptions;
  rounds: PairRound[];
  medianDeltaMs: number;
  medianBaselineMs: number;
  medianVariantMs: number;
  /** Median over the rounds of the per-phase delta, ms. */
  medianPhaseDeltaMs: Record<string, number>;
  /** Largest single tick of the variant over the rounds, and of the baseline. */
  worstVariantMs: number;
  worstBaselineMs: number;
}

const median = (v: number[]): number => {
  const a = [...v].sort((x, y) => x - y);
  return a[a.length >> 1] as number;
};

/**
 * Paired delta of two scenarios, ABBA order (docs/design/spike-two-nest.md section 1): round 0
 * runs baseline then variant, round 1 variant then baseline, and so on, so a drifting host load
 * hits both. Reports the median of the per-round deltas. The caller quotes the load average.
 */
export function runPair(
  o: PairOptions,
  progress: (line: string) => void = () => undefined,
  /** Measure one scenario; the default is a fresh child process, so neither run sees the other's JIT feedback. */
  measureOne: (
    scenario: string,
    rain: boolean,
    noTerrain: boolean,
    predators: boolean,
  ) => BenchRun = (scenario, rain, noTerrain, predators) =>
    measureInChild(o, scenario, rain, noTerrain, predators),
): PairResult {
  const rounds: PairRound[] = [];
  for (let k = 0; k < o.rounds; k++) {
    let a: BenchRun;
    let b: BenchRun;
    if (k % 2 === 0) {
      a = measureOne(
        o.baseline,
        o.baselineNoTerrain === true ? o.rain : false,
        o.baselineNoTerrain === true,
        false,
      );
      b = measureOne(o.variant, o.rain, false, o.variantPredators === true);
    } else {
      b = measureOne(o.variant, o.rain, false, o.variantPredators === true);
      a = measureOne(
        o.baseline,
        o.baselineNoTerrain === true ? o.rain : false,
        o.baselineNoTerrain === true,
        false,
      );
    }
    const round = {
      baselineMeanMs: a.meanMs,
      variantMeanMs: b.meanMs,
      deltaMs: b.meanMs - a.meanMs,
      baselineMaxMs: a.maxMs,
      variantMaxMs: b.maxMs,
      phaseDeltaMs: Object.fromEntries(
        b.phases.map((p, i) => [p.phase, p.meanMs - (a.phases[i]?.meanMs ?? 0)]),
      ),
    };
    rounds.push(round);
    progress(
      `round ${k + 1}/${o.rounds}: ${o.baseline} ${a.meanMs.toFixed(3)} ms, ${o.variant} ${b.meanMs.toFixed(3)} ms, delta ${round.deltaMs.toFixed(3)} ms`,
    );
  }
  return {
    options: o,
    rounds,
    medianDeltaMs: median(rounds.map((r) => r.deltaMs)),
    medianBaselineMs: median(rounds.map((r) => r.baselineMeanMs)),
    medianVariantMs: median(rounds.map((r) => r.variantMeanMs)),
    medianPhaseDeltaMs: Object.fromEntries(
      Object.keys(rounds[0]?.phaseDeltaMs ?? {}).map((ph) => [
        ph,
        median(rounds.map((r) => r.phaseDeltaMs[ph] ?? 0)),
      ]),
    ),
    worstVariantMs: Math.max(...rounds.map((r) => r.variantMaxMs)),
    worstBaselineMs: Math.max(...rounds.map((r) => r.baselineMaxMs)),
  };
}

/**
 * One measurement in a fresh process: `fm bench <scenario>` in a child with this process's node
 * flags, its report parsed back. A shared process would let the first scenario's type feedback
 * (a null terrain, say) shape the code the second one runs.
 */
function measureInChild(
  o: PairOptions,
  scenario: string,
  rain: boolean,
  noTerrain: boolean,
  predators: boolean,
): BenchRun {
  const cli = fileURLToPath(new URL('./cli.ts', import.meta.url));
  const args = [
    ...process.execArgv,
    cli,
    'bench',
    scenario,
    '--ants',
    String(o.ants),
    '--warmup',
    String(o.warmupTicks),
    '--ticks',
    String(o.measureTicks),
    ...(rain ? ['--rain'] : []),
    ...(noTerrain ? ['--no-terrain'] : []),
    ...(predators ? ['--predators', 'on'] : []),
  ];
  const r = spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 24 });
  if (r.status !== 0) throw new Error(`bench ${scenario} failed: ${r.stderr}${r.stdout}`);
  const tick = /tick\s+mean\s+([\d.]+) ms\s+p95\s+([\d.]+) ms\s+max\s+([\d.]+) ms/.exec(r.stdout);
  if (tick === null) throw new Error(`bench ${scenario}: no tick line in ${r.stdout}`);
  const phases: PhaseStat[] = [];
  for (const phase of TICK_PHASES) {
    const m = new RegExp(`^\\s+${phase}\\s+mean\\s+([\\d.]+) ms\\s+p95\\s+([\\d.]+) ms`, 'm').exec(
      r.stdout,
    );
    phases.push({
      phase,
      meanMs: m === null ? 0 : Number(m[1]),
      p95Ms: m === null ? 0 : Number(m[2]),
    });
  }
  return {
    ants: o.ants,
    ticks: o.measureTicks,
    meanMs: Number(tick[1]),
    p95Ms: Number(tick[2]),
    maxMs: Number(tick[3]),
    phases,
    otherMeanMs: 0,
    chunks: 0,
    reducedDetail: false,
    focus: null,
  };
}
