/**
 * Emergence gate (spec section 13, plan M0 exit): two equal food piles at unequal distances from
 * one nest. After a warm-up, count the loads picked up from each pile; the share taken from the
 * nearer pile must exceed 80 %. Run per seed over every layout of the group.
 *
 * Controls (so that the gate cannot be passed by geometry alone): every layout is also run with
 * trail laying switched off (`foodDepositUnits = 0`, same windows), and the gate needs a minimum
 * lift of the pooled share over that control. An equal-distance layout must split roughly evenly
 * across seeds (reporting how often a seed locks onto one pile), and a ratio 1.2 layout is
 * reported without gating.
 *
 * "Traffic" is measured as pickups per pile (the pile table's remaining amount drops by one load
 * per pickup), which is exactly the food-carrying traffic that leaves each pile.
 */
import { SCENARIOS, TUNING, type ScenarioDef, type Tuning } from '@formicarium/data';
import { createScenarioSim } from '@formicarium/sim';

export const EMERGENCE_SHARE_GATE = 0.8;
/** At least this fraction of the seeds must individually exceed the gate. */
export const EMERGENCE_SEED_FRACTION = 0.9;
/** A seed needs this many pickups in the window to count (else the colony never got going). */
export const EMERGENCE_MIN_PICKUPS = 20;
/**
 * A gated layout's pooled share must beat the no-trail control by at least this much (absolute).
 * Measured with 20 seeds, 3000 + 3000 ticks: lift 38 points at ratio 2 (97 % against 59 %), 41 at
 * ratio 1.5 (96 % against 54 %), 31 at ratio 3 (95 % against 63 %). Distance alone already sends
 * 54-63 % of the traffic to the nearer pile, because a forager that wanders out at random meets
 * the nearer pile first more often. The smallest lift is 31; 20 leaves 11 points of headroom for
 * seed noise (the control's pooled share moves a few points between seed sets) and still fails
 * a colony whose trails add nothing (lift about 0).
 */
export const EMERGENCE_MIN_LIFT = 0.2;
/** Equal-distance layout: the pooled share of pile 0 must lie in this band. */
export const EMERGENCE_EQUAL_BAND: readonly [number, number] = [0.35, 0.65];

export interface EmergenceOptions {
  group: string;
  seeds: number;
  warmupTicks: number;
  measureTicks: number;
  /** Mutate a private copy of the tuning (mutation checks in tests). Sequential runs only. */
  tune?: (t: Tuning) => void;
  /** Also run every layout without trail laying (default true). */
  controls?: boolean;
}

/** `tuning` with trail laying switched off: the no-trail control. */
export function noTrailTuning(tuning: Tuning = TUNING): Tuning {
  const t = JSON.parse(JSON.stringify(tuning)) as Tuning;
  t.ant.foodDepositUnits = 0;
  return t;
}

export interface SeedResult {
  seed: number;
  nearPickups: number;
  farPickups: number;
  share: number;
  pass: boolean;
}

/** Summary of one set of seeds. */
export interface SeedStats {
  seeds: SeedResult[];
  /** Seeds over the gate (share above 80 % with enough pickups). */
  passed: number;
  /** Seeds where the near pile got more pickups than the far one. */
  nearWins: number;
  /** Seeds where one pile (either) got over 80 % of the pickups: locked onto one source. */
  lockedIn: number;
  /** Pooled share: sum of near pickups over all pickups. */
  pooledShare: number;
  meanShare: number;
  minShare: number;
}

export type EmergenceRole = 'gate' | 'reported' | 'equal';

export interface LayoutResult extends SeedStats {
  role: EmergenceRole;
  scenario: string;
  /** Far / near distance from the entrance. */
  distanceRatio: number;
  /** The same layout without trail laying; absent when controls are off. */
  control?: SeedStats;
  /** Pooled share minus the control's pooled share. */
  lift?: number;
  ok: boolean;
}

export interface EmergenceResult {
  group: string;
  warmupTicks: number;
  measureTicks: number;
  layouts: LayoutResult[];
  ok: boolean;
}

export function groupScenarios(group: string): ScenarioDef[] {
  const found = SCENARIOS.filter((s) => s.emergence?.group === group);
  if (found.length === 0) throw new Error(`no emergence scenarios in group ${group}`);
  return found;
}

/** One seed of one layout. */
export function runSeed(
  scenario: ScenarioDef,
  seed: number,
  warmupTicks: number,
  measureTicks: number,
  tuning: Tuning = TUNING,
): SeedResult {
  const emergence = scenario.emergence;
  if (emergence === undefined) throw new Error(`${scenario.id} is not an emergence scenario`);
  const c = createScenarioSim({ seed, scenario, tuning });
  c.sim.run(warmupTicks);
  const before = [c.tables.pileAmount[0] as number, c.tables.pileAmount[1] as number];
  c.sim.run(measureTicks);
  const taken = [
    before[0]! - (c.tables.pileAmount[0] as number),
    before[1]! - (c.tables.pileAmount[1] as number),
  ];
  const near = taken[emergence.nearPile] as number;
  const far = taken[1 - emergence.nearPile] as number;
  const total = near + far;
  const share = total === 0 ? 0 : near / total;
  return {
    seed,
    nearPickups: near,
    farPickups: far,
    share,
    pass: total >= EMERGENCE_MIN_PICKUPS && share > EMERGENCE_SHARE_GATE,
  };
}

function distanceRatio(s: ScenarioDef): number {
  const e = s.entrances[0] as { xCm: number; yCm: number };
  const d = (p: { xCm: number; yCm: number }) =>
    Math.sqrt((p.xCm - e.xCm) ** 2 + (p.yCm - e.yCm) ** 2);
  const near = s.foodPiles[(s.emergence as { nearPile: number }).nearPile] as {
    xCm: number;
    yCm: number;
  };
  const far = s.foodPiles[1 - (s.emergence as { nearPile: number }).nearPile] as {
    xCm: number;
    yCm: number;
  };
  return d(far) / d(near);
}

export function seedStats(seeds: SeedResult[]): SeedStats {
  const passed = seeds.filter((s) => s.pass).length;
  const near = seeds.reduce((a, s) => a + s.nearPickups, 0);
  const all = seeds.reduce((a, s) => a + s.nearPickups + s.farPickups, 0);
  return {
    seeds,
    passed,
    nearWins: seeds.filter((s) => s.nearPickups > s.farPickups).length,
    lockedIn: seeds.filter(
      (s) =>
        s.nearPickups + s.farPickups >= EMERGENCE_MIN_PICKUPS &&
        Math.max(s.share, 1 - s.share) > EMERGENCE_SHARE_GATE,
    ).length,
    pooledShare: all === 0 ? 0 : near / all,
    meanShare: seeds.reduce((a, s) => a + s.share, 0) / seeds.length,
    minShare: Math.min(...seeds.map((s) => s.share)),
  };
}

export function summarise(
  scenario: ScenarioDef,
  seeds: SeedResult[],
  controlSeeds?: SeedResult[],
): LayoutResult {
  const stats = seedStats(seeds);
  const role = (scenario.emergence?.role ?? 'gate') as EmergenceRole;
  const control = controlSeeds === undefined ? undefined : seedStats(controlSeeds);
  const lift = control === undefined ? undefined : stats.pooledShare - control.pooledShare;
  let ok: boolean;
  if (role === 'reported') ok = true;
  else if (role === 'equal')
    ok =
      stats.pooledShare >= EMERGENCE_EQUAL_BAND[0] && stats.pooledShare <= EMERGENCE_EQUAL_BAND[1];
  else
    ok =
      stats.pooledShare > EMERGENCE_SHARE_GATE &&
      stats.passed >= Math.ceil(EMERGENCE_SEED_FRACTION * seeds.length) &&
      (lift === undefined || lift >= EMERGENCE_MIN_LIFT);
  return {
    ...stats,
    role,
    scenario: scenario.id,
    distanceRatio: distanceRatio(scenario),
    ...(control === undefined ? {} : { control }),
    ...(lift === undefined ? {} : { lift }),
    ok,
  };
}

export function finish(options: EmergenceOptions, layouts: LayoutResult[]): EmergenceResult {
  return {
    group: options.group,
    warmupTicks: options.warmupTicks,
    measureTicks: options.measureTicks,
    layouts,
    ok: layouts.every((l) => l.ok),
  };
}

/** Sequential run (tests and `--jobs 1`). */
export function runEmergence(options: EmergenceOptions): EmergenceResult {
  const scenarios = groupScenarios(options.group);
  const tuning = JSON.parse(JSON.stringify(TUNING)) as Tuning;
  options.tune?.(tuning);
  const control = noTrailTuning(tuning);
  const layouts = scenarios.map((sc) => {
    const run = (t: Tuning): SeedResult[] => {
      const seeds: SeedResult[] = [];
      for (let seed = 1; seed <= options.seeds; seed++)
        seeds.push(runSeed(sc, seed, options.warmupTicks, options.measureTicks, t));
      return seeds;
    };
    return summarise(sc, run(tuning), options.controls === false ? undefined : run(control));
  });
  return finish(options, layouts);
}

const pct = (v: number): string => `${(v * 100).toFixed(0)}%`;

function statLine(label: string, l: SeedStats): string {
  const n = l.seeds.length;
  return `${label}: pooled share ${pct(l.pooledShare)}, seeds over ${pct(EMERGENCE_SHARE_GATE)} ${l.passed}/${n}, near pile wins ${l.nearWins}/${n}, locked onto one pile ${l.lockedIn}/${n}, mean ${pct(l.meanShare)}, min ${pct(l.minShare)}`;
}

export function formatEmergence(r: EmergenceResult): string {
  const lines: string[] = [];
  lines.push(
    `emergence ${r.group}: warm-up ${r.warmupTicks} ticks, measure ${r.measureTicks} ticks`,
    `gate (ratio >= 1.5 layouts): nearer pile > ${pct(EMERGENCE_SHARE_GATE)} pooled, >= ${pct(EMERGENCE_SEED_FRACTION)} of seeds over it, lift over the no-trail control >= ${(EMERGENCE_MIN_LIFT * 100).toFixed(0)} points`,
    `equal-distance control: pooled share of pile 0 within ${pct(EMERGENCE_EQUAL_BAND[0])}..${pct(EMERGENCE_EQUAL_BAND[1])}; ratio 1.2 is reported, not gated`,
  );
  for (const l of r.layouts) {
    lines.push(
      `layout ${l.scenario} [${l.role}] (far/near distance ${l.distanceRatio.toFixed(2)})`,
    );
    for (const s of l.seeds) {
      lines.push(
        `  seed ${s.seed}: near ${s.nearPickups} far ${s.farPickups} share ${pct(s.share)} ${s.pass ? 'pass' : 'FAIL'}`,
      );
    }
    lines.push(`  ${statLine('with trails', l)}`);
    if (l.control !== undefined) {
      lines.push(`  ${statLine('no-trail control', l.control)}`);
      lines.push(`  lift over control: ${((l.lift ?? 0) * 100).toFixed(0)} points`);
    }
    lines.push(`  ${l.scenario} -> ${l.role === 'reported' ? 'REPORTED' : l.ok ? 'OK' : 'FAILED'}`);
  }
  lines.push('');
  lines.push(
    '| layout | role | ratio | pooled | seeds over 80% | near wins | locked in | no-trail pooled | lift |',
  );
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const l of r.layouts) {
    const n = l.seeds.length;
    lines.push(
      `| ${l.scenario} | ${l.role} | ${l.distanceRatio.toFixed(2)} | ${pct(l.pooledShare)} | ${l.passed}/${n} | ${l.nearWins}/${n} | ${l.lockedIn}/${n} | ${l.control === undefined ? '-' : pct(l.control.pooledShare)} | ${l.lift === undefined ? '-' : `${(l.lift * 100).toFixed(0)} pts`} |`,
    );
  }
  lines.push(`emergence ${r.group}: ${r.ok ? 'PASS' : 'FAIL'}`);
  return `${lines.join('\n')}\n`;
}
