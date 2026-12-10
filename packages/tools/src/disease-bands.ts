/**
 * `fm disease-bands [--seeds N] [--gate]`: the disease bands D3 (grooming pulse) and D3b (the
 * old corpse-room ratio, report only) of docs/design/m2-nest-numbers.md sections 7.3 and 14.2.
 *
 * Both run a colony of 200 founder workers (`m1-colony` with its rooms and the M2 disease
 * system on). D3: undertakers on, no corpses, warm-up 600 ticks, then the 20 lowest-index
 * workers that stand in a room are exposed (room route) and their DISEASE deaths are counted to
 * tick 4,200. Arm A is default tuning; arm B has `groomingClearFraction` and
 * `nurseBroodGroomClearFraction` at 0. D3b: undertakers off, 10 corpses in the brood room, 2
 * game days, deaths A against B.
 */
import { DeathCause, ZoneKind } from '@formicarium/protocol';
import {
  Flag,
  Kind,
  createScenarioSim,
  loadDefaultRuntime,
  type Colony,
  type Runtime,
} from '@formicarium/sim';

const DAY = 7200;
const WORKERS = 200;
const COHORT = 20;
const PULSE_TICK = 600;
const END_TICK = 4_200;

export type Arm = 'A' | 'B';

function runtimeOf(arm: Arm, undertakers: boolean): Runtime {
  const rt = loadDefaultRuntime('m1-colony');
  const founders = rt.scenario.founders as NonNullable<typeof rt.scenario.founders>;
  const colony = undertakers
    ? rt.tuning.colony
    : { ...rt.tuning.colony, deathCueDelayTicks: 1_000_000_000 };
  const disease =
    arm === 'A'
      ? rt.tuning.nest.disease
      : { ...rt.tuning.nest.disease, groomClearQ32: 0, nurseBroodGroomClearQ32: 0 };
  return {
    ...rt,
    scenario: { ...rt.scenario, founders: { ...founders, workers: WORKERS } },
    tuning: { ...rt.tuning, colony, nest: { ...rt.tuning.nest, disease } },
  };
}

function colonyOf(seed: number, arm: Arm, undertakers: boolean): Colony {
  const c = createScenarioSim({
    seed,
    scenario: 'm1-colony',
    runtime: runtimeOf(arm, undertakers),
    disease: true,
  });
  c.sim.step();
  return c;
}

function aliveWorkers(c: Colony): number[] {
  const { kind, flags } = c.sim.world.ants.cols;
  const out: number[] = [];
  for (let i = 0, n = c.sim.world.ants.hwm; i < n; i++)
    if (kind[i] === Kind.WORKER && ((flags[i] as number) & Flag.ALIVE) !== 0) out.push(i);
  return out;
}

/** Deaths by disease among the cohort of one seed of D3. */
export function pulseDeaths(seed: number, arm: Arm): { deaths: number; cohort: number } {
  const c = colonyOf(seed, arm, true);
  const d = c.living!.disease!;
  const cols = c.sim.world.ants.cols;
  while (c.sim.nextTick < PULSE_TICK) c.sim.step();
  const cohort: number[] = [];
  for (const i of aliveWorkers(c)) {
    if (cohort.length === COHORT) break;
    const nest = c.nests.nestOfLayer(cols.layer[i] as number);
    if (nest < 0 || d.roomOf(nest, cols.posX[i] as number, cols.posY[i] as number) < 0) continue;
    cohort.push(i);
  }
  const ids = cohort.map((i) => c.sim.world.ants.idOf(i));
  for (const i of cohort) d.expose(i, false);
  while (c.sim.nextTick < END_TICK) c.sim.step();
  let deaths = 0;
  ids.forEach((id, k) => {
    const i = cohort[k] as number;
    // a dead ant keeps its slot as a corpse until it is freed: compare the id too
    if (
      c.sim.world.ants.idOf(i) === id &&
      cols.kind[i] === Kind.CORPSE &&
      cols.deathCause[i] === DeathCause.DISEASE
    )
      deaths++;
  });
  return { deaths, cohort: cohort.length };
}

export interface CorpseRoomRun {
  /** DISEASE deaths in 2 game days. */
  deaths: number;
  /** Workers that stood in the brood room at some tick. */
  occupants: number;
  /** Of those, workers that were exposed (or infected) at some tick. */
  exposed: number;
}

/**
 * The D2 set-up (also the arm of D3b): undertakers off, 10 infectious corpses in the brood room,
 * 2 game days. Counts DISEASE deaths, the workers that stood in the brood room and, of those, the
 * ones that were exposed at some tick.
 */
export function corpseRoomRun(seed: number, arm: Arm): CorpseRoomRun {
  const c = colonyOf(seed, arm, false);
  const cols = c.sim.world.ants.cols;
  const out = new Int32Array(2);
  const ws = aliveWorkers(c).slice(-10);
  ws.forEach((w, k) => {
    c.death!.die(w, DeathCause.STARVATION);
    c.nests.pointInZoneHalves(0, ZoneKind.BROOD, 9_000 + 700 * k, 20_000 + 500 * k, out);
    cols.posX[w] = out[0] as number;
    cols.posY[w] = out[1] as number;
    cols.layer[w] = c.nests.layer[0] as number;
    cols.nest[w] = 0;
    cols.deathTick[w] = (c.sim.nextTick - 2_000) >>> 0;
  });
  const hwm = c.sim.world.ants.hwm;
  const inRoom = new Uint8Array(hwm);
  const exposed = new Uint8Array(hwm);
  for (let t = 0; t < 2 * DAY; t++) {
    c.sim.step();
    for (let i = 0; i < hwm; i++) {
      if (cols.kind[i] !== Kind.WORKER || ((cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
      if (
        inRoom[i] === 0 &&
        c.nests.nestOfLayer(cols.layer[i] as number) >= 0 &&
        c.nests.zoneAt(0, cols.posX[i] as number, cols.posY[i] as number) === ZoneKind.BROOD
      )
        inRoom[i] = 1;
      if (inRoom[i] === 1 && ((cols.infection[i] as number) & 3) !== 0) exposed[i] = 1;
    }
  }
  let occupants = 0;
  let nExposed = 0;
  for (let i = 0; i < hwm; i++) {
    occupants += inRoom[i] as number;
    nExposed += exposed[i] as number;
  }
  return {
    deaths: c.death!.counters.adultCum[DeathCause.DISEASE] as number,
    occupants,
    exposed: nExposed,
  };
}

/** D3b: DISEASE deaths of a nest with 10 infectious corpses in the brood room, 2 game days. */
export function corpseRoomDeaths(seed: number, arm: Arm): number {
  return corpseRoomRun(seed, arm).deaths;
}

export interface D2Result {
  seeds: number;
  runs: CorpseRoomRun[];
  /** Workers exposed over workers that stood in the brood room, pooled over the seeds. */
  share: number;
  withDeath: number;
  pass: boolean;
}

/** D2: arm A of the corpse-room run; at least 10 % of the room occupants exposed, a disease death in 18 of 20 seeds. */
export function runD2(seeds: number): D2Result {
  const runs: CorpseRoomRun[] = [];
  for (let s = 1; s <= seeds; s++) runs.push(corpseRoomRun(s, 'A'));
  const occ = runs.reduce((p, r) => p + r.occupants, 0);
  const exp = runs.reduce((p, r) => p + r.exposed, 0);
  const share = occ === 0 ? 0 : exp / occ;
  const withDeath = runs.filter((r) => r.deaths >= 1).length;
  const need = Math.ceil((18 * seeds) / 20);
  return { seeds, runs, share, withDeath, pass: share >= 0.1 && withDeath >= need };
}

export interface D3Result {
  seeds: number;
  a: number[];
  b: number[];
  cohort: number;
  pooledRatio: number;
  bGreater: number;
  perAntA: number;
  perAntB: number;
  pass: boolean;
}

export function runD3(seeds: number): D3Result {
  const a: number[] = [];
  const b: number[] = [];
  let cohort = 0;
  for (let s = 1; s <= seeds; s++) {
    const ra = pulseDeaths(s, 'A');
    const rb = pulseDeaths(s, 'B');
    a.push(ra.deaths);
    b.push(rb.deaths);
    cohort += ra.cohort;
  }
  const sum = (x: number[]): number => x.reduce((p, q) => p + q, 0);
  const pooledRatio = sum(a) === 0 ? Number.POSITIVE_INFINITY : sum(b) / sum(a);
  const bGreater = a.filter((v, i) => (b[i] as number) > v).length;
  const perAntA = sum(a) / cohort;
  const perAntB = sum(b) / cohort;
  // the seeds floor of the 16 of 20 rule, scaled
  const need = Math.ceil((16 * seeds) / 20);
  const pass =
    pooledRatio >= 2 &&
    bGreater >= need &&
    perAntA >= 0.04 &&
    perAntA <= 0.18 &&
    perAntB >= 0.28 &&
    perAntB <= 0.45;
  return { seeds, a, b, cohort, pooledRatio, bGreater, perAntA, perAntB, pass };
}

export interface D3bResult {
  a: number[];
  b: number[];
  ratio: number;
}

export function runD3b(seeds: number, d2?: D2Result): D3bResult {
  const a: number[] = [];
  const b: number[] = [];
  for (let s = 1; s <= seeds; s++) {
    // arm A is the D2 run: reuse it when it was made
    a.push(d2?.runs[s - 1]?.deaths ?? corpseRoomDeaths(s, 'A'));
    b.push(corpseRoomDeaths(s, 'B'));
  }
  const sum = (x: number[]): number => x.reduce((p, q) => p + q, 0);
  return { a, b, ratio: sum(a) === 0 ? Number.POSITIVE_INFINITY : sum(b) / sum(a) };
}

const f2 = (x: number): string => (Number.isFinite(x) ? x.toFixed(2) : 'inf');

/** The report: D3 with its verdict, then D3b (report only) when it was run. */
export function formatDiseaseBands(
  d3: D3Result,
  d3b: D3bResult | null,
  d2: D2Result | null = null,
): string {
  const need = Math.ceil((16 * d3.seeds) / 20);
  const lines = [
    `D3 grooming pulse, ${d3.seeds} seeds, cohort ${COHORT} exposed at tick ${PULSE_TICK}, deaths to tick ${END_TICK}`,
    `  arm A (default)      deaths per seed: ${d3.a.join(' ')}`,
    `  arm B (no grooming)  deaths per seed: ${d3.b.join(' ')}`,
    `  pooled B/A ${f2(d3.pooledRatio)} (>= 2.0)   B > A in ${d3.bGreater}/${d3.seeds} (>= ${need})`,
    `  deaths per cohort ant: A ${f2(d3.perAntA)} (0.04-0.18)   B ${f2(d3.perAntB)} (0.28-0.45)`,
    `  D3 ${d3.pass ? 'PASS' : 'FAIL'}`,
  ];
  if (d2 !== null) {
    const need = Math.ceil((18 * d2.seeds) / 20);
    lines.push(
      `D2 corpse room, arm A, ${d2.seeds} seeds, 10 corpses, 2 game days`,
      `  deaths per seed: ${d2.runs.map((r) => r.deaths).join(' ')}`,
      `  exposed share of the brood-room occupants ${f2(d2.share)} (>= 0.10)   a death in ${d2.withDeath}/${d2.seeds} (>= ${need})`,
      `  D2 ${d2.pass ? 'PASS' : 'FAIL'}`,
    );
  }
  if (d3b !== null)
    lines.push(
      `D3b corpse room (report only), ${d3b.a.length} seeds, 10 corpses, 2 game days`,
      `  A deaths: ${d3b.a.join(' ')}`,
      `  B deaths: ${d3b.b.join(' ')}`,
      `  B/A ${f2(d3b.ratio)} (designer expects about 4-10, report only)`,
    );
  return `${lines.join('\n')}\n`;
}
