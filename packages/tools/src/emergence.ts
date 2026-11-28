/**
 * Emergence gate (spec section 13, plan M0 exit): two equal food piles at unequal distances from
 * one nest. After a warm-up, count the loads picked up from each pile; the share taken from the
 * nearer pile must exceed 80 %. Run per seed over every layout of the group.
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

export interface EmergenceOptions {
  group: string;
  seeds: number;
  warmupTicks: number;
  measureTicks: number;
  /** Mutate a private copy of the tuning (mutation checks in tests). Sequential runs only. */
  tune?: (t: Tuning) => void;
}

export interface SeedResult {
  seed: number;
  nearPickups: number;
  farPickups: number;
  share: number;
  pass: boolean;
}

export interface LayoutResult {
  scenario: string;
  /** Far / near distance from the entrance. */
  distanceRatio: number;
  seeds: SeedResult[];
  passed: number;
  /** Pooled share: sum of near pickups over all pickups. */
  pooledShare: number;
  meanShare: number;
  minShare: number;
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

export function summarise(scenario: ScenarioDef, seeds: SeedResult[]): LayoutResult {
  const passed = seeds.filter((s) => s.pass).length;
  const near = seeds.reduce((a, s) => a + s.nearPickups, 0);
  const all = seeds.reduce((a, s) => a + s.nearPickups + s.farPickups, 0);
  const pooledShare = all === 0 ? 0 : near / all;
  const meanShare = seeds.reduce((a, s) => a + s.share, 0) / seeds.length;
  const minShare = Math.min(...seeds.map((s) => s.share));
  return {
    scenario: scenario.id,
    distanceRatio: distanceRatio(scenario),
    seeds,
    passed,
    pooledShare,
    meanShare,
    minShare,
    ok:
      pooledShare > EMERGENCE_SHARE_GATE &&
      passed >= Math.ceil(EMERGENCE_SEED_FRACTION * seeds.length),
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
  const layouts = scenarios.map((sc) => {
    const seeds: SeedResult[] = [];
    for (let seed = 1; seed <= options.seeds; seed++)
      seeds.push(runSeed(sc, seed, options.warmupTicks, options.measureTicks, tuning));
    return summarise(sc, seeds);
  });
  return finish(options, layouts);
}

const pct = (v: number): string => `${(v * 100).toFixed(0)}%`;

export function formatEmergence(r: EmergenceResult): string {
  const lines: string[] = [];
  lines.push(
    `emergence ${r.group}: warm-up ${r.warmupTicks} ticks, measure ${r.measureTicks} ticks, gate: nearer pile > ${pct(EMERGENCE_SHARE_GATE)} of pickups`,
  );
  for (const l of r.layouts) {
    lines.push(`layout ${l.scenario} (far/near distance ${l.distanceRatio.toFixed(2)})`);
    for (const s of l.seeds) {
      lines.push(
        `  seed ${s.seed}: near ${s.nearPickups} far ${s.farPickups} share ${pct(s.share)} ${s.pass ? 'pass' : 'FAIL'}`,
      );
    }
    lines.push(
      `  ${l.scenario}: ${l.passed}/${l.seeds.length} seeds pass, pooled share ${pct(l.pooledShare)}, mean ${pct(l.meanShare)}, min ${pct(l.minShare)} -> ${l.ok ? 'OK' : 'FAILED'}`,
    );
  }
  lines.push(`emergence ${r.group}: ${r.ok ? 'PASS' : 'FAIL'}`);
  return `${lines.join('\n')}\n`;
}
