/**
 * `fm emergence-env` (ADR-012 section 8, E-ENV): the emergence test on garden terrain, report
 * only. A small living colony with a prebuilt nest, two equal sugar piles at unequal distances
 * from the nest entrances. After a warm-up the stock taken from each pile is counted, and the
 * share of the nearer pile is reported for the garden terrain (hills, paving, water, walls) and
 * for the same world without the terrain systems (`noTerrain`, the flat control). Nothing is
 * gated: the terrain adds obstacles and slow ground, so the shortest-path share may drop, and
 * the point is to see by how much.
 */
import { dataFilesFor, getScenario, type ScenarioDef } from '@formicarium/data';
import { createScenarioSim, loadRuntime } from '@formicarium/sim';

export interface EnvEmergenceOptions {
  seeds: number;
  warmupTicks: number;
  measureTicks: number;
  workers: number;
}

export interface EnvSeed {
  seed: number;
  nearUg: number;
  farUg: number;
  share: number;
}

export interface EnvRow {
  label: string;
  seeds: EnvSeed[];
  /** Near stock over all stock taken, pooled over the seeds. */
  pooledShare: number;
  meanShare: number;
  /** Seeds in which the near pile gave more than the far one. */
  nearWins: number;
  /** Seeds that took nothing in the window. */
  idle: number;
}

export interface EnvEmergenceResult {
  warmupTicks: number;
  measureTicks: number;
  workers: number;
  nearDistanceCm: number;
  farDistanceCm: number;
  terrain: EnvRow;
  flat: EnvRow;
}

// the prebuilt nest of bench-20k-terrain opens to the surface at these x (anchor 44 + entranceXCm), y 300
const NEAR = { xCm: 144, yCm: 220 };
const FAR = { xCm: 272, yCm: 460 };
const ENTRANCE_Y = 300;

const pile = (p: { xCm: number; yCm: number }, food: string, quality: number) => ({
  xCm: p.xCm,
  yCm: p.yCm,
  radiusCm: 8,
  food,
  stockUg: 1_000_000_000,
  qualityQ8: quality,
  renewUgPerGameDay: 0,
  capUg: 1_000_000_000,
});

/** bench-20k-terrain with `workers` workers and no brood, and two sugar piles to measure. */
export function envEmergenceScenario(workers: number): ScenarioDef {
  const base = getScenario('bench-20k-terrain') as unknown as Record<string, unknown>;
  return {
    ...base,
    id: 'emergence-garden',
    antCount: workers,
    capacityAnts: Math.max(1024, workers * 2),
    piles: [pile(NEAR, 'sugar', 255), pile(FAR, 'sugar', 255)],
    founders: {
      queenCount: 1,
      workerCount: workers,
      workerAgeMinRealDays: 5,
      workerAgeMaxRealDays: 90,
      eggCount: 0,
      larvaCount: 0,
      pupaCount: 0,
    },
    events: [],
  } as unknown as ScenarioDef;
}

function oneSeed(o: EnvEmergenceOptions, seed: number, noTerrain: boolean): EnvSeed {
  const scenario = envEmergenceScenario(o.workers);
  const bundle = { ...dataFilesFor('bench-20k-terrain'), scenarios: [scenario] };
  const runtime = loadRuntime(bundle, scenario.id, { seed });
  const c = createScenarioSim({
    seed,
    scenario,
    runtime,
    ...(noTerrain ? { noTerrain: true } : {}),
  });
  c.sim.run(o.warmupTicks);
  const before = [c.tables.pileStock[0] as number, c.tables.pileStock[1] as number];
  c.sim.run(o.measureTicks);
  const nearUg = before[0]! - (c.tables.pileStock[0] as number);
  const farUg = before[1]! - (c.tables.pileStock[1] as number);
  const total = nearUg + farUg;
  return { seed, nearUg, farUg, share: total <= 0 ? 0 : nearUg / total };
}

function row(label: string, seeds: EnvSeed[]): EnvRow {
  const near = seeds.reduce((a, s) => a + s.nearUg, 0);
  const all = seeds.reduce((a, s) => a + s.nearUg + s.farUg, 0);
  const active = seeds.filter((s) => s.nearUg + s.farUg > 0);
  return {
    label,
    seeds,
    pooledShare: all <= 0 ? 0 : near / all,
    meanShare: active.length === 0 ? 0 : active.reduce((a, s) => a + s.share, 0) / active.length,
    nearWins: seeds.filter((s) => s.nearUg > s.farUg).length,
    idle: seeds.length - active.length,
  };
}

export function runEnvEmergence(o: EnvEmergenceOptions): EnvEmergenceResult {
  const terrain: EnvSeed[] = [];
  const flat: EnvSeed[] = [];
  for (let seed = 1; seed <= o.seeds; seed++) {
    terrain.push(oneSeed(o, seed, false));
    flat.push(oneSeed(o, seed, true));
  }
  const d = (p: { yCm: number }): number => Math.abs(p.yCm - ENTRANCE_Y);
  return {
    warmupTicks: o.warmupTicks,
    measureTicks: o.measureTicks,
    workers: o.workers,
    nearDistanceCm: d(NEAR),
    farDistanceCm: d(FAR),
    terrain: row('garden terrain', terrain),
    flat: row('flat control', flat),
  };
}

const pct = (v: number): string => `${(v * 100).toFixed(0)}%`;

export function formatEnvEmergence(r: EnvEmergenceResult): string {
  const lines = [
    `emergence-env (report only): ${r.workers} workers, warm-up ${r.warmupTicks} ticks, measure ${r.measureTicks} ticks`,
    `piles: near ${r.nearDistanceCm} cm and far ${r.farDistanceCm} cm from the entrance line on the same x (ratio ${(r.farDistanceCm / r.nearDistanceCm).toFixed(2)})`,
  ];
  for (const x of [r.terrain, r.flat]) {
    for (const s of x.seeds)
      lines.push(
        `  ${x.label} seed ${s.seed}: near ${s.nearUg} ug far ${s.farUg} ug share ${pct(s.share)}`,
      );
    lines.push(
      `${x.label}: pooled share ${pct(x.pooledShare)}, mean ${pct(x.meanShare)}, near pile wins ${x.nearWins}/${x.seeds.length}, idle seeds ${x.idle}`,
    );
  }
  lines.push(
    `shortest-path share on garden terrain ${pct(r.terrain.pooledShare)} against ${pct(r.flat.pooledShare)} on the flat control (${((r.terrain.pooledShare - r.flat.pooledShare) * 100).toFixed(0)} points)`,
    'emergence-env -> REPORTED',
  );
  return `${lines.join('\n')}\n`;
}
