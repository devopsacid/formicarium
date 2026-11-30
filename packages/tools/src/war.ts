/**
 * `fm war <scenario> [--seeds N=20] [--jobs N] [--gate] [--json]` (ADR-011 section 7): runs a
 * `-watch` (AI against AI) war scenario to its outcome for N seeds and reports the win rate per
 * colony with a 95 % Wilson interval, the draw rate, the median and p90 of the time to first
 * contact and of the battle length, the casualties and the survivors of the larger colony against
 * the square-law prediction. With `--gate` the scenario's gate (G1, G1', G2, G3) decides the exit
 * code. The tool reads the war state of the sim, never an entity, and the clock is the tick count.
 */
import { getScenario, type ScenarioDef } from '@formicarium/data';
import {
  WarCol,
  WarHeader,
  WarPhase,
  createScenarioSim,
  type Colony,
  type WarState,
} from '@formicarium/sim';

export const TICKS_PER_S = 10;

export interface WarSeedResult {
  seed: number;
  /** Winning colony, 255 = draw. */
  winner: number;
  /** 0 not ended, 1 elimination, 2 raided out, 3 timeout. */
  reason: number;
  endTick: number;
  /** First tick with a contact between colonies, -1 when none. */
  firstContactTick: number;
  start: number[];
  alive: number[];
  deaths: number[];
  kills: number[];
  corpses: number[];
}

/**
 * The scenario with the nests changed over: colony 0 takes the place of the last entrance, and so
 * on, while the entrance order (index = colony) stays. A result that follows the colony id (slot
 * order, spawn order, RNG streams, AI phase) stays with it; one that follows the side is the map.
 */
export function mirrorScenario(s: ScenarioDef): ScenarioDef {
  const n = s.entrances.length;
  return {
    ...s,
    entrances: s.entrances.map((e, i) => {
      const o = s.entrances[n - 1 - i] as (typeof s.entrances)[number];
      return { ...e, xCm: o.xCm, yCm: o.yCm };
    }),
  };
}

export function runWarSeed(
  scenarioId: string,
  seed: number,
  maxTicks?: number,
  tweak?: (c: Colony) => void,
  mirror = false,
): WarSeedResult {
  const scenario = mirror ? mirrorScenario(getScenario(scenarioId)) : getScenario(scenarioId);
  if (scenario.war === undefined) throw new Error(`${scenarioId} is not a war scenario`);
  if (scenario.war.control.includes('player'))
    throw new Error(`${scenarioId} has a player colony; use its -watch twin`);
  const c = createScenarioSim({ seed, scenario: mirror ? scenario : scenarioId });
  tweak?.(c);
  const war = c.war;
  if (war === null) throw new Error('no war installed');
  const s = war.state;
  const n = war.colonyCount;
  const limit = maxTicks ?? war.rt.outcome.maxTicks + 20;
  let first = -1;
  for (let t = 0; t < limit; t++) {
    c.sim.step();
    if (first < 0) {
      for (let k = 0; k < n; k++) if (s.get(k, WarCol.RING_HEAD) > 0) first = t;
    }
    if (s.words[WarHeader.STATE] === WarPhase.ENDED) break;
  }
  return snapshotResult(seed, s, n, first, war.rt.colonyAnts);
}

function snapshotResult(
  seed: number,
  s: WarState,
  n: number,
  first: number,
  start: Int32Array,
): WarSeedResult {
  const col = (k: number): number[] => Array.from({ length: n }, (_, c) => s.get(c, k));
  return {
    seed,
    winner: s.winner,
    reason: s.reason,
    endTick: s.phase === WarPhase.ENDED ? s.endTick : -1,
    firstContactTick: first,
    start: Array.from(start),
    alive: col(WarCol.ALIVE),
    deaths: col(WarCol.DEATHS),
    kills: col(WarCol.KILLS),
    corpses: col(WarCol.CORPSES_RETRIEVED),
  };
}

/** Wilson 95 % interval of `k` successes in `n` trials. */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return Number.NaN;
  const v = [...values].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.floor(q * v.length))] as number;
}

export interface WarSummary {
  scenario: string;
  seeds: number;
  colonies: number;
  /** Wins per colony, then draws (last entry). */
  wins: number[];
  winRate: number[];
  wilson: [number, number][];
  draws: number;
  decisive: number;
  /** Win share of colony 0 among decisive seeds. */
  decisiveWinRate0: number;
  firstContactS: { median: number; p90: number; missing: number };
  battleS: { median: number; p90: number };
  endS: { median: number; p90: number };
  timeouts: number;
  /** Seeds per end reason. */
  reasons: { elimination: number; raidedOut: number; timeout: number };
  /** Share of the seeds that ended by elimination or a raided-out nest, before the time cap. */
  decisiveShare: number;
  meanDeaths: number[];
  meanKills: number[];
  meanCorpses: number[];
  /** Survivors of the larger colony against the square law, with its start counts. */
  squareLaw: {
    larger: number;
    start: number[];
    predicted: number;
    medianSurvivors: number;
    medianFraction: number;
    medianRatio: number;
  } | null;
}

const mean = (xs: number[]): number =>
  xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length;

export function summariseWar(scenario: string, rows: readonly WarSeedResult[]): WarSummary {
  const n = rows[0]?.start.length ?? 0;
  const wins = new Array<number>(n + 1).fill(0);
  for (const r of rows)
    wins[r.winner < n ? r.winner : n] = (wins[r.winner < n ? r.winner : n] as number) + 1;
  const draws = wins[n] as number;
  const decisive = rows.length - draws;
  const sec = (ticks: number): number => ticks / TICKS_PER_S;
  const contact = rows.filter((r) => r.firstContactTick >= 0).map((r) => sec(r.firstContactTick));
  const ended = rows.filter((r) => r.endTick >= 0);
  const battle = ended
    .filter((r) => r.firstContactTick >= 0)
    .map((r) => sec(r.endTick - r.firstContactTick));
  const end = ended.map((r) => sec(r.endTick));
  const per = (pick: (r: WarSeedResult) => number[]): number[] =>
    Array.from({ length: n }, (_, c) => mean(rows.map((r) => pick(r)[c] as number)));
  let squareLaw: WarSummary['squareLaw'] = null;
  const start = rows[0]?.start ?? [];
  if (n === 2 && start[0] !== start[1]) {
    const larger = (start[0] as number) > (start[1] as number) ? 0 : 1;
    const big = start[larger] as number;
    const small = start[1 - larger] as number;
    const predicted = Math.sqrt(big * big - small * small);
    const surv = rows.map((r) => r.alive[larger] as number);
    const med = quantile(surv, 0.5);
    squareLaw = {
      larger,
      start,
      predicted,
      medianSurvivors: med,
      medianFraction: med / big,
      medianRatio: med / predicted,
    };
  }
  return {
    scenario,
    seeds: rows.length,
    colonies: n,
    wins,
    winRate: wins.map((w) => (rows.length === 0 ? 0 : w / rows.length)),
    wilson: wins.map((w) => wilson(w, rows.length)),
    draws,
    decisive,
    decisiveWinRate0: decisive === 0 ? 0.5 : (wins[0] as number) / decisive,
    firstContactS: {
      median: quantile(contact, 0.5),
      p90: quantile(contact, 0.9),
      missing: rows.length - contact.length,
    },
    battleS: { median: quantile(battle, 0.5), p90: quantile(battle, 0.9) },
    endS: { median: quantile(end, 0.5), p90: quantile(end, 0.9) },
    timeouts: rows.filter((r) => r.reason === 3).length,
    reasons: {
      elimination: rows.filter((r) => r.reason === 1).length,
      raidedOut: rows.filter((r) => r.reason === 2).length,
      timeout: rows.filter((r) => r.reason === 3).length,
    },
    decisiveShare:
      rows.length === 0
        ? 0
        : rows.filter((r) => r.reason === 1 || r.reason === 2).length / rows.length,
    meanDeaths: per((r) => r.deaths),
    meanKills: per((r) => r.kills),
    meanCorpses: per((r) => r.corpses),
    squareLaw,
  };
}

export interface WarGateResult {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * Gate bands (ADR-011 section 7; the bands follow WAR-D's W1, W4 and W5 of
 * docs/design/war-numbers.md). Fairness: with p = 0.5, 40 seeds fall in 35..65 % about 96 % of
 * the time; with 10 seeds the CI band is 10..90 % (WAR-D: 1-9 of 10).
 */
export const WAR_BANDS = {
  fairness10: [0.1, 0.9],
  fairness40: [0.35, 0.65],
  /** The larger side wins at least this share of the decisive seeds. */
  arenaWinMin: 0.95,
  /** The survivor fraction of the larger side is nearer the square law (0.87) than the linear (0.5). */
  squareSurvivorBand: [0.78, 0.95],
  outnumberedWinMin: 0.9,
  /** Battle length from first contact to the end, median (WAR-D W3, tightened by WAR-B). */
  durationBandS: [180, 600],
  /** Share of the symmetric seeds that end by elimination or a raided-out nest. */
  decisiveShareMin: 0.6,
  /** Share of the decisive symmetric seeds that end by a raided-out nest (raids happen). */
  raidedShareMin: 0.2,
} as const;

export function gateFor(s: WarSummary): WarGateResult | null {
  const id = s.scenario;
  if (id.startsWith('war-symmetric')) {
    const [lo, hi] = s.seeds >= 40 ? WAR_BANDS.fairness40 : WAR_BANDS.fairness10;
    const p = s.decisiveWinRate0;
    const enough = s.decisive >= Math.ceil(s.seeds * 0.7);
    return {
      name: s.seeds >= 40 ? 'G1p fairness (40 seeds)' : 'G1 fairness',
      ok: enough && p >= lo && p <= hi,
      detail: `colony 0 wins ${(100 * p).toFixed(0)} % of ${s.decisive} decisive seeds (band ${100 * lo}-${100 * hi} %, needs ${Math.ceil(s.seeds * 0.7)} decisive)`,
    };
  }
  if (id.startsWith('war-arena-2to1') && s.squareLaw !== null) {
    const l = s.squareLaw.larger;
    const decisiveShare = s.decisive === 0 ? 0 : (s.wins[l] as number) / s.decisive;
    const [lo, hi] = WAR_BANDS.squareSurvivorBand;
    const f = s.squareLaw.medianFraction;
    return {
      name: 'G2 square law',
      ok: decisiveShare >= WAR_BANDS.arenaWinMin && f >= lo && f <= hi,
      detail: `larger side wins ${(100 * decisiveShare).toFixed(0)} % (needs ${100 * WAR_BANDS.arenaWinMin} %), surviving fraction ${f.toFixed(2)} (band ${lo}-${hi}; square law 0.87, linear 0.50)`,
    };
  }
  if (id.startsWith('war-outnumbered')) {
    const share = s.seeds === 0 ? 0 : (s.wins[1] as number) / s.seeds;
    return {
      name: 'G3 visible asymmetry',
      ok: share >= WAR_BANDS.outnumberedWinMin,
      detail: `the larger colony wins ${(100 * share).toFixed(0)} % (needs ${100 * WAR_BANDS.outnumberedWinMin} %)`,
    };
  }
  return null;
}

/** All gates of a scenario: the fairness (or arena, outnumbered) gate, then for the symmetric ones the decisive share, the battle length and the raid mix. */
export function gatesFor(s: WarSummary): WarGateResult[] {
  const first = gateFor(s);
  if (first === null) return [];
  const out = [first];
  if (!s.scenario.startsWith('war-symmetric')) return out;
  const pct = (x: number): string => `${(100 * x).toFixed(0)} %`;
  out.push({
    name: 'G4 decisive share',
    ok: s.decisiveShare >= WAR_BANDS.decisiveShareMin,
    detail: `${pct(s.decisiveShare)} of ${s.seeds} seeds end by elimination or raid (needs ${pct(WAR_BANDS.decisiveShareMin)}); timeouts ${s.reasons.timeout}`,
  });
  const [lo, hi] = WAR_BANDS.durationBandS;
  out.push({
    name: 'G5 battle length',
    ok: s.battleS.median >= lo && s.battleS.median <= hi,
    detail: `median ${s.battleS.median.toFixed(0)} s from first contact (band ${lo}-${hi} s)`,
  });
  const decisive = s.reasons.elimination + s.reasons.raidedOut;
  const raided = decisive === 0 ? 0 : s.reasons.raidedOut / decisive;
  out.push({
    name: 'G6 end-reason mix',
    ok: raided >= WAR_BANDS.raidedShareMin,
    detail: `elimination ${s.reasons.elimination}, raided out ${s.reasons.raidedOut}, timeout ${s.reasons.timeout}; raided out ${pct(raided)} of decisive (needs ${pct(WAR_BANDS.raidedShareMin)})`,
  });
  return out;
}

const f1 = (x: number): string => (Number.isNaN(x) ? 'n/a' : x.toFixed(1));

export function formatWar(s: WarSummary, gates: WarGateResult | WarGateResult[] | null): string {
  const L: string[] = [];
  L.push(`fm war ${s.scenario}: ${s.seeds} seeds`);
  for (let c = 0; c < s.colonies; c++) {
    const [lo, hi] = s.wilson[c] as [number, number];
    L.push(
      `  colony ${c}: ${s.wins[c]} wins (${(100 * (s.winRate[c] as number)).toFixed(0)} %, 95 % CI ${(100 * lo).toFixed(0)}-${(100 * hi).toFixed(0)} %)   deaths ${f1(s.meanDeaths[c] as number)}  kills ${f1(s.meanKills[c] as number)}  corpses home ${f1(s.meanCorpses[c] as number)}`,
    );
  }
  L.push(
    `  draws: ${s.draws} (${(100 * (s.winRate[s.colonies] as number)).toFixed(0)} %), timeouts ${s.timeouts}`,
  );
  L.push(
    `  end reasons: elimination ${s.reasons.elimination}, raided out ${s.reasons.raidedOut}, timeout ${s.reasons.timeout} (decisive ${(100 * s.decisiveShare).toFixed(0)} %)`,
  );
  L.push(
    `  first contact: median ${f1(s.firstContactS.median)} s, p90 ${f1(s.firstContactS.p90)} s (${s.firstContactS.missing} seeds without)`,
  );
  L.push(
    `  battle length (end - first contact): median ${f1(s.battleS.median)} s (${f1(s.battleS.median / 60)} min), p90 ${f1(s.battleS.p90)} s; end at median ${f1(s.endS.median)} s`,
  );
  if (s.squareLaw !== null) {
    const q = s.squareLaw;
    L.push(
      `  larger colony ${q.larger} (${q.start[q.larger]} v ${q.start[1 - q.larger]}): median survivors ${f1(q.medianSurvivors)}, fraction ${q.medianFraction.toFixed(2)}, square-law prediction ${f1(q.predicted)}, ratio ${q.medianRatio.toFixed(2)} (1.00 square law, 0.58 linear)`,
    );
  }
  const list = gates === null ? [] : Array.isArray(gates) ? gates : [gates];
  for (const g of list) L.push(`${g.ok ? 'PASS' : 'FAIL'} ${g.name}: ${g.detail}`);
  return `${L.join('\n')}\n`;
}

export interface WarOptions {
  scenario: string;
  seeds: number;
  gate: boolean;
  /** Run the mirrored map (the nests changed over); see `mirrorScenario`. */
  mirror?: boolean;
}

/** Sequential `fm war` (tests and `--jobs 1`). */
export function warCommand(o: WarOptions): {
  code: number;
  summary: WarSummary;
  gate: WarGateResult | null;
  gates: WarGateResult[];
} {
  const rows: WarSeedResult[] = [];
  for (let seed = 1; seed <= o.seeds; seed++)
    rows.push(runWarSeed(o.scenario, seed, undefined, undefined, o.mirror === true));
  return finishWar(o, rows);
}

export function finishWar(
  o: WarOptions,
  rows: WarSeedResult[],
): { code: number; summary: WarSummary; gate: WarGateResult | null; gates: WarGateResult[] } {
  rows.sort((a, b) => a.seed - b.seed);
  const summary = summariseWar(o.scenario, rows);
  const gate = gateFor(summary);
  const gates = gatesFor(summary);
  return { code: o.gate && gates.some((g) => !g.ok) ? 1 : 0, summary, gate, gates };
}
