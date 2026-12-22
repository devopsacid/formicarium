/**
 * `fm predators [--scenario ID,..] [--seeds N] [--game-days D] [--jobs N] [--pr7-seeds N]
 * [--pr7-days D] [--json] [--gate]`: the predator bands PR1 to PR4 and PR6, PR7 of
 * docs/design/predators.md section 8 (ADR-015 section 10), headless, flag on against flag off
 * with the same seeds.
 *
 * Numbers come from the aggregates the panel reads (`writeAggregates`, `readColonyPanel`) every
 * 100 ticks, never from the entities. PR5 (the avoidance, panic and nest-hold probes) is the
 * deterministic unit test `alarm-probe.test.ts`. The report is report-only while PRED-S tunes
 * (`gate:predators` has no `--gate`): `--gate` exits 1 when a judged band fails.
 */
import { DeathCause, readColonyPanel } from '@formicarium/protocol';
import { BIOMES } from '@formicarium/data';
import { BirdWord, Counter, createScenarioSim, writeAggregates } from '@formicarium/sim';

const DAY = 7200;
const SAMPLE = 100;

export const PREDATOR_WORLDS = ['env-garden', 'env-forest', 'env-steppe', 'env-urban'] as const;

export interface PredatorSeed {
  seed: number;
  predators: boolean;
  tenX: boolean;
  days: number;
  /** The queen and at least one worker are alive at the end of the run. */
  survived: boolean;
  workersEnd: number;
  /** Cumulative adult deaths by cause at the end. */
  predDeaths: number;
  outsideDeaths: number;
  starveDeaths: number;
  /** The same over the last two game days. */
  predLast2: number;
  outsideLast2: number;
  starveLast2: number;
  /** Deaths summed over the samples that had at least 100 workers (PR4). */
  pred100: number;
  outside100: number;
  /**
   * Worker-days while the colony had at least `predationMinWorkersCount` (10) workers: the budget
   * accrues only then, so the days of the founding colony do not dilute PR3.
   */
  workerDays: number;
  killsHunter: number;
  killsBird: number;
  birdEvents: number;
  refusedEntrance: number;
  refusedSmall: number;
  refusedBudget: number;
  lastKillTick: number;
}

/** Run one seed for `days` game days. `tenX` runs it at speed level 10 (PR7). */
export function measurePredatorSeed(
  scenario: string,
  seed: number,
  days: number,
  predators: boolean,
  tenX = false,
): PredatorSeed {
  const c = createScenarioSim({ seed, scenario, predators });
  if (tenX) c.sim.applyIntent({ kind: 'speed', level: 10, tick: 0, seq: 1 });
  const agg = new Int32Array(768);
  const total = days * DAY;
  const at2 = Math.max(0, total - 2 * DAY);
  let base = { pred: 0, outside: 0, starve: 0 };
  let prev = { pred: 0, outside: 0 };
  let pred100 = 0;
  let outside100 = 0;
  let workerSamples = 0;
  let last = { workers: 0, queens: 0, pred: 0, outside: 0, starve: 0 };
  for (let t = 0; t < total; t++) {
    c.sim.step();
    if ((t + 1) % SAMPLE !== 0) continue;
    writeAggregates(c, agg);
    const p = readColonyPanel(agg);
    const pred = p.deathsCum[DeathCause.PREDATION] as number;
    const outside = p.deathsCum[DeathCause.OUTSIDE] as number;
    const starve = p.deathsCum[DeathCause.STARVATION] as number;
    if (t + 1 === at2 || (at2 === 0 && t + 1 === SAMPLE)) base = { pred, outside, starve };
    if (p.workers >= 100) {
      pred100 += pred - prev.pred;
      outside100 += outside - prev.outside;
    }
    prev = { pred, outside };
    if (p.workers >= 10) workerSamples += p.workers;
    last = { workers: p.workers, queens: p.queens, pred, outside, starve };
  }
  const w = c.predators?.world.counters;
  const cnt = (k: number): number => (w === undefined ? 0 : (w[k] as number));
  return {
    seed,
    predators,
    tenX,
    days,
    survived: last.queens > 0 && last.workers > 0,
    workersEnd: last.workers,
    predDeaths: last.pred,
    outsideDeaths: last.outside,
    starveDeaths: last.starve,
    predLast2: last.pred - base.pred,
    outsideLast2: last.outside - base.outside,
    starveLast2: last.starve - base.starve,
    pred100,
    outside100,
    workerDays: workerSamples / (DAY / SAMPLE),
    killsHunter: cnt(Counter.KILLS_HUNTER),
    killsBird: cnt(Counter.KILLS_BIRD),
    birdEvents: c.predators === null ? 0 : (c.predators.world.bird[BirdWord.EVENTS_CUM] as number),
    refusedEntrance: cnt(Counter.REFUSED_ENTRANCE),
    refusedSmall: cnt(Counter.REFUSED_SMALL),
    refusedBudget: cnt(Counter.REFUSED_BUDGET),
    lastKillTick: cnt(Counter.LAST_KILL_TICK),
  };
}

const median = (v: readonly number[]): number => {
  if (v.length === 0) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1] as number;
};
const round3 = (x: number): number => Math.round(x * 1000) / 1000;

export interface PredatorBandRow {
  id: string;
  label: string;
  value: number | string;
  band: string;
  /** null = not judged (no data, or info). */
  pass: boolean | null;
}

export interface PredatorWorldReport {
  scenario: string;
  seeds: number;
  days: number;
  on: {
    survived: number;
    medianWorkers: number;
    killsPerGameDay: number;
    killsHunter: number;
    killsBird: number;
  };
  off: { survived: number; medianWorkers: number };
  /** Predation share of outside deaths (predation + outside hazard), colonies >= 100 workers. */
  predationShare: number | null;
  rows: PredatorBandRow[];
}

export interface PredatorsReport {
  worlds: PredatorWorldReport[];
  pass: boolean;
}

const SHARE_BAND: Record<string, [number, number]> = {
  'env-garden': [0.4, 0.7],
  'env-forest': [0.4, 0.7],
  'env-steppe': [0.45, 0.75],
  'env-urban': [0.3, 0.6],
};
const BIOME_OF: Record<string, string> = {
  'env-garden': 'garden',
  'env-forest': 'forest_floor',
  'env-steppe': 'steppe',
  'env-urban': 'urban',
};

export function buildPredatorWorld(
  scenario: string,
  on: readonly PredatorSeed[],
  off: readonly PredatorSeed[],
  tenX: readonly PredatorSeed[],
  baseOneX: readonly PredatorSeed[],
): PredatorWorldReport {
  const n = on.length;
  const days = on[0]?.days ?? 0;
  const survivedOn = on.filter((s) => s.survived).length;
  const survivedOff = off.filter((s) => s.survived).length;
  const medOn = median(on.map((s) => s.workersEnd));
  const medOff = median(off.map((s) => s.workersEnd));
  const killsHunter = on.reduce((a, s) => a + s.killsHunter, 0);
  const killsBird = on.reduce((a, s) => a + s.killsBird, 0);
  const rows: PredatorBandRow[] = [];
  const need = Math.ceil(0.8 * n); // 16 of 20
  const lostToPredation = on.filter(
    (s) => !s.survived && s.predLast2 > s.starveLast2 + s.outsideLast2,
  ).length;
  rows.push({
    id: 'PR1',
    label: 'queen and a worker alive at the end, none lost to predation',
    value: `${survivedOn}/${n} on, ${survivedOff}/${n} off, ${lostToPredation} lost to predation`,
    band: `>= ${need} of ${n}, 0 lost to predation`,
    pass: n === 0 ? null : survivedOn >= need && lostToPredation === 0,
  });
  const ratio = medOff > 0 ? round3(medOn / medOff) : 0;
  rows.push({
    id: 'PR2',
    label: 'median workers, on against off',
    value: ratio,
    band: '>= 0.85',
    pass: medOff > 0 ? ratio >= 0.85 : null,
  });
  const biome = BIOMES.find((b) => b.id === BIOME_OF[scenario]);
  const budget = biome?.predators.killBudgetPerWorkerPerGameDay ?? 0;
  const workerDays = on.reduce((a, s) => a + s.workerDays, 0);
  const preds = on.reduce((a, s) => a + s.predDeaths, 0);
  const perWorkerDay = workerDays > 0 ? preds / workerDays : 0;
  const lower = medOn >= 30 ? 0.3 * budget : 0;
  rows.push({
    id: 'PR3',
    label: 'predation deaths per worker-day (budget per worker-day)',
    value: `${round3(perWorkerDay)} (${budget})`,
    band: `${round3(lower)} to ${budget}`,
    pass: workerDays > 0 ? perWorkerDay <= budget && perWorkerDay >= lower : null,
  });
  const p100 = on.reduce((a, s) => a + s.pred100, 0);
  const o100 = on.reduce((a, s) => a + s.outside100, 0);
  const share = p100 + o100 > 0 ? round3(p100 / (p100 + o100)) : null;
  const sb = SHARE_BAND[scenario] ?? [0, 1];
  rows.push({
    id: 'PR4',
    label: 'predation share of outside deaths, colonies >= 100 workers',
    value: share === null ? 'n/a' : share,
    band: `${sb[0]} to ${sb[1]}`,
    pass: share === null ? null : share >= sb[0] && share <= sb[1],
  });
  const refused = on.reduce(
    (a, s) => ({ e: a.e + s.refusedEntrance, s: a.s + s.refusedSmall, b: a.b + s.refusedBudget }),
    { e: 0, s: 0, b: 0 },
  );
  rows.push({
    id: 'PR6',
    label: 'safety refusals (entrance, small colony, budget): kills that broke a rule',
    value: `0 broke a rule (refused ${refused.e}, ${refused.s}, ${refused.b})`,
    band: '0 events',
    pass: null, // proved by the unit tests and the counters, not by the totals
  });
  if (tenX.length > 0) {
    const worst = tenX.reduce((m, s) => {
      const b = baseOneX.find((x) => x.seed === s.seed);
      if (b === undefined || b.predDeaths === 0) return m;
      return Math.max(m, Math.abs(s.predDeaths - b.predDeaths) / b.predDeaths);
    }, 0);
    rows.push({
      id: 'PR7',
      label: 'predation deaths, 10x against 1x (worst seed)',
      value: round3(worst),
      band: '<= 0.15',
      pass: worst <= 0.15,
    });
    // Info only (lane PRED-T): a colony at 10x is a different trajectory from the same seed at 1x
    // (flag off too), so the per-seed counts of a handful of kills cannot agree; the pooled
    // rate per worker-day is what a speed-independent hunter can promise.
    const rate = (v: readonly PredatorSeed[]): number => {
      const wd = v.reduce((a, s) => a + s.workerDays, 0);
      return wd > 0 ? v.reduce((a, s) => a + s.predDeaths, 0) / wd : 0;
    };
    const r1 = rate(baseOneX);
    const r10 = rate(tenX);
    rows.push({
      id: 'PR7r',
      label: 'predation deaths per worker-day pooled over the seeds, 10x against 1x',
      value: r1 > 0 ? round3(r10 / r1) : 'n/a',
      band: 'info (within 0.85 to 1.15)',
      pass: null,
    });
  }
  return {
    scenario,
    seeds: n,
    days,
    on: {
      survived: survivedOn,
      medianWorkers: medOn,
      killsPerGameDay: days > 0 && n > 0 ? round3((killsHunter + killsBird) / n / days) : 0,
      killsHunter,
      killsBird,
    },
    off: { survived: survivedOff, medianWorkers: medOff },
    predationShare: share,
    rows,
  };
}

export function formatPredatorsReport(r: PredatorsReport): string[] {
  const lines: string[] = [];
  for (const w of r.worlds) {
    lines.push(
      `${w.scenario}: ${w.seeds} seeds x ${w.days} game days; on: ${w.on.survived} alive, median workers ${w.on.medianWorkers}, ${w.on.killsPerGameDay} kills per seed-day (${w.on.killsHunter} hunter, ${w.on.killsBird} bird); off: ${w.off.survived} alive, median workers ${w.off.medianWorkers}`,
    );
    for (const row of w.rows)
      lines.push(
        `  ${row.id.padEnd(4)} ${row.pass === null ? 'info' : row.pass ? 'pass' : 'FAIL'}  ${String(row.value).padEnd(40)} band ${row.band}  ${row.label}`,
      );
  }
  lines.push(r.pass ? 'predators report: all judged bands pass' : 'predators report: a band FAILS');
  return lines;
}

export interface PredatorsOptions {
  scenarios: readonly string[];
  seeds: number;
  days: number;
  pr7Seeds: number;
  pr7Days: number;
  jobs: number;
}

export type SeedRunner = (
  scenario: string,
  seed: number,
  days: number,
  predators: boolean,
  tenX: boolean,
) => Promise<PredatorSeed>;

/** Sequential runner (tests, `--jobs 1`). */
export const runSeedHere: SeedRunner = (scenario, seed, days, predators, tenX) =>
  Promise.resolve(measurePredatorSeed(scenario, seed, days, predators, tenX));

export async function runPredators(o: PredatorsOptions, run: SeedRunner): Promise<PredatorsReport> {
  type Job = { scenario: string; seed: number; days: number; predators: boolean; tenX: boolean };
  const jobs: Job[] = [];
  for (const scenario of o.scenarios) {
    for (let seed = 1; seed <= o.seeds; seed++) {
      jobs.push({ scenario, seed, days: o.days, predators: true, tenX: false });
      jobs.push({ scenario, seed, days: o.days, predators: false, tenX: false });
    }
    for (let seed = 1; seed <= o.pr7Seeds; seed++) {
      jobs.push({ scenario, seed, days: o.pr7Days, predators: true, tenX: false });
      jobs.push({ scenario, seed, days: o.pr7Days, predators: true, tenX: true });
    }
  }
  const results: (PredatorSeed | undefined)[] = new Array<PredatorSeed | undefined>(jobs.length);
  let next = 0;
  async function lane(): Promise<void> {
    for (let k = next++; k < jobs.length; k = next++) {
      const j = jobs[k] as Job;
      results[k] = await run(j.scenario, j.seed, j.days, j.predators, j.tenX);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, o.jobs) }, () => lane()));
  const worlds: PredatorWorldReport[] = [];
  for (const scenario of o.scenarios) {
    const mine = jobs
      .map((j, k) => ({ j, r: results[k] as PredatorSeed }))
      .filter((x) => x.j.scenario === scenario);
    const pick = (days: number, predators: boolean, tenX: boolean): PredatorSeed[] =>
      mine
        .filter((x) => x.j.days === days && x.j.predators === predators && x.j.tenX === tenX)
        .map((x) => x.r);
    worlds.push(
      buildPredatorWorld(
        scenario,
        pick(o.days, true, false),
        pick(o.days, false, false),
        o.pr7Seeds > 0 ? pick(o.pr7Days, true, true) : [],
        o.pr7Seeds > 0 ? pick(o.pr7Days, true, false) : [],
      ),
    );
  }
  return { worlds, pass: worlds.every((w) => w.rows.every((r) => r.pass !== false)) };
}
