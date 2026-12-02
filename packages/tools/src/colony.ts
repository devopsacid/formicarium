/**
 * `fm colony <scenario> [--seeds N] [--days D] [--gate]`: the M1 exit-test measurements of
 * ADR-008 section k (numbers file section 10) as a table, headless.
 *
 * Each seed runs `D` game days. The numbers are read from the aggregates the panel shows
 * (`writeAggregates` and `readColonyPanel`), every 100 ticks, never from the entities. The event
 * based tests (S, P, Q) are measured from the tick the scenario's first event fires (`t` is game
 * days after it) and are listed only when the scenario has such an event. A value that the run
 * did not reach (too few days, a band that needs 1,000 workers) is `n/a`, and so is B9 until the
 * trophallaxis system exists.
 *
 * A band passes when the median over seeds is inside the band and, where the table has a wide
 * band, at least 90 % of the seeds (18 of 20) are inside it. `--gate` exits 1 when a judged row
 * fails.
 */
import { getScenario } from '@formicarium/data';
import { DeathCause, readColonyPanel, TaskId, type ColonyPanel } from '@formicarium/protocol';
import {
  EventKind,
  Kind,
  PILE_RENEW_PERIOD,
  createScenarioSim,
  writeAggregates,
  type Colony,
  type WorldTables,
} from '@formicarium/sim';

const DAY = 7200;
const SAMPLE = 100;
const INF = Number.POSITIVE_INFINITY;

export type BandGroup = 'growth' | 'sugar' | 'prey' | 'queen';

export interface Band {
  id: string;
  label: string;
  /** Band on the median. */
  lo: number;
  hi: number;
  /** Wide band that 90 % of the seeds must be in; none means the median alone is judged. */
  wideLo?: number;
  wideHi?: number;
  /** Event the test needs, none for the growth tests. */
  group?: BandGroup;
  /** Reported only, never judged. */
  info?: boolean;
  /**
   * Run length (game days) from which a seed without a value counts as a miss (it never reached the
   * milestone), instead of being skipped. Shorter runs cannot say.
   */
  reachByDays?: number;
}

const g = (
  id: string,
  label: string,
  lo: number,
  hi: number,
  wideLo?: number,
  wideHi?: number,
) => ({
  id,
  label,
  lo,
  hi,
  ...(wideLo === undefined || wideHi === undefined ? {} : { wideLo, wideHi }),
});

/** ADR-008 section k, one row per measured number. */
export const BANDS: readonly Band[] = [
  { ...g('B1', 'game days to 100 workers', 6.5, 10.5, 5.5, 12), reachByDays: 12 },
  { ...g('B2', 'game days to 1,000 workers', 17, 25, 15, 28), reachByDays: 28 },
  { ...g('B3', 'doubling time 100 to 1,000 (gd)', 3.0, 4.6, 2.6, 5.5), reachByDays: 28 },
  g('B4', 'idle share (>= 300 workers, 1 gd)', 0.3, 0.45, 0.25, 0.5),
  { ...g('B5', 'forager share at 1,000 (task FORAGE)', 0.15, 0.3, 0.12, 0.35), reachByDays: 28 },
  { ...g('B6', 'brood : worker at 1,000', 1.0, 1.6, 0.8, 1.9), reachByDays: 28 },
  { ...g('B7e', 'egg share of brood at 1,000', 0.28, 0.4, 0.24, 0.44), reachByDays: 28 },
  { ...g('B7l', 'larva share of brood at 1,000', 0.32, 0.44, 0.28, 0.48), reachByDays: 28 },
  { ...g('B7p', 'pupa share of brood at 1,000', 0.21, 0.33, 0.17, 0.37), reachByDays: 28 },
  {
    ...g('B8', 'sugar : prey net intake at the piles, last 2 gd before 1,000', 1.8, 2.8, 1.5, 3.3),
    reachByDays: 28,
  },
  {
    ...g(
      'Wburn',
      'info: implied sugar burn per worker, ug per gd (rest 28), 2 gd to 1,000',
      0,
      INF,
    ),
    info: true,
  },
  {
    ...g('B8cum', 'info: sugar : prey deliveries, cumulative to 1,000 (old B8)', 0, INF),
    info: true,
  },
  {
    ...g(
      'B9',
      'info: trophallaxis spread (proved by the sim test trophallaxis.test.ts, B9 mechanism)',
      0.5,
      INF,
      0.4,
      INF,
    ),
    info: true,
  },
  g('B10', 'workers, last game day mean (run >= 40 gd)', 1300, 2300, 1100, 2600),
  { ...g('S1', 'sugar cut: first starvation death (t)', 0.5, 2.5), group: 'sugar' as const },
  {
    ...g('S2', 'info: sugar cut: surface share of the first 2 % starvation deaths', 0.5, INF),
    group: 'sugar' as const,
    info: true,
  },
  { ...g('S3a', 'sugar cut: workers alive at t = 5', 0, 0.5), group: 'sugar' as const },
  { ...g('S3b', 'sugar cut: workers alive at t = 9', 0, 0.1), group: 'sugar' as const },
  { ...g('S4', 'sugar cut: eclosions t = 0-2 vs before', 0.7, INF), group: 'sugar' as const },
  { ...g('P1', 'protein cut: lay rate at t = 1 vs before', 0, 0.2), group: 'prey' as const },
  { ...g('P2a', 'protein cut: eclosions t = 2-3 vs before', 0, 0.1), group: 'prey' as const },
  { ...g('P2b', 'protein cut: eclosions t = 4.5-5.5 vs before', 0, 0.02), group: 'prey' as const },
  { ...g('P3', 'protein cut: brood at t = 2 vs at the cut', 0, 0.5), group: 'prey' as const },
  {
    ...g('P4a', 'protein cut: starvation deaths / workers, t = 0-5', 0, 0.01),
    group: 'prey' as const,
  },
  {
    ...g('P4b', 'protein cut: workers at t = 5 vs at the cut', 0, INF),
    group: 'prey' as const,
    info: true,
  },
  { ...g('Q1', 'queen removed: eggs laid after the removal', 0, 0), group: 'queen' as const },
  { ...g('Q2', 'queen removed: last eclosion (t)', 0, 4.5), group: 'queen' as const },
  { ...g('Q3', 'queen removed: workers at t = 10 vs peak', 0.8, 0.95), group: 'queen' as const },
  { ...g('Q4', 'queen removed: orphan flag set by (t)', 0, 0.5), group: 'queen' as const },
];

export interface Judgement {
  median: number | null;
  /** Seeds with a value, and how many of them are inside the wide band. */
  n: number;
  inWide: number;
  /** null: nothing measured, or an info row. */
  pass: boolean | null;
}

/** Median in the band and, with a wide band, at least 90 % of the seeds inside it. */
export function judge(
  band: Band,
  values: readonly (number | null)[],
  days = Number.POSITIVE_INFINITY,
): Judgement {
  const miss = band.reachByDays !== undefined && days >= band.reachByDays;
  const v = values
    .filter((x): x is number => x !== null || miss)
    .map((x) => (x === null ? INF : x))
    .sort((a, b) => a - b);
  if (v.length === 0) return { median: null, n: 0, inWide: 0, pass: null };
  const median = v[v.length >> 1] as number;
  const wlo = band.wideLo ?? band.lo;
  const whi = band.wideHi ?? band.hi;
  const inWide = v.filter((x) => x >= wlo && x <= whi).length;
  if (band.info === true) return { median, n: v.length, inWide, pass: null };
  const medianOk = median >= band.lo && median <= band.hi;
  const wideOk = band.wideLo === undefined || inWide >= Math.ceil(0.9 * v.length);
  return { median, n: v.length, inWide, pass: medianOk && wideOk };
}

export interface SeedMeasure {
  seed: number;
  workersEnd: number;
  broodEnd: number;
  values: Record<string, number | null>;
}

const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;

interface Series {
  workers: number[];
  brood: number[];
  eggs: number[];
  larvae: number[];
  pupae: number[];
  idle: number[];
  forage: number[];
  eclosed: number[];
  laid: number[];
  layRate: number[];
  starve: number[];
  starveSurface: number[];
  /** Cumulative starvation deaths of ants that were foragers at the previous sample or on the surface. */
  starveForager: number[];
  orphan: number[];
  loadsSugar: number[];
  loadsPrey: number[];
  /** Cumulative ng that left a sugar pile / a prey pile (every pile take, into a load or a crop). */
  takenSugar: number[];
  takenPrey: number[];
  /** Sugar the colony holds (store, crops, reserves, loads in hand) and prey (store, loads), in ug. */
  heldSugar: number[];
  heldPrey: number[];
}

/**
 * B8 (D3.1): sugar : prey net intake over the `windowSamples` samples that end at sample `e`.
 * Intake is the cumulative pile takes in ng (`taken*`), net means minus the growth of what the
 * colony holds in ug (`held*`). Null when the window starts before the run or no net prey came in.
 */
export function netIntakeRatio(
  takenS: readonly number[],
  takenP: readonly number[],
  heldS: readonly number[],
  heldP: readonly number[],
  e: number,
  windowSamples: number,
): number | null {
  const a = e - windowSamples;
  if (a < 0) return null;
  const netS =
    ((takenS[e] as number) - (takenS[a] as number)) / 1000 -
    ((heldS[e] as number) - (heldS[a] as number));
  const netP =
    ((takenP[e] as number) - (takenP[a] as number)) / 1000 -
    ((heldP[e] as number) - (heldP[a] as number));
  return netP > 0 ? round4(netS / netP) : null;
}

/**
 * Sugar burn per worker and game day implied by the net sugar intake of a window (ug): what is
 * left after the larvae (`larvalUg` per eclosion) and the queen (`queenUgPerGd`) are paid. It
 * reads the colony's mean activity factor against the rest burn (D3.1 side finding). Null with
 * no workers.
 */
export function impliedBurn(
  netSugarUg: number,
  eclosions: number,
  meanWorkers: number,
  days: number,
  larvalUg: number,
  queenUgPerGd: number,
): number | null {
  if (meanWorkers <= 0) return null;
  return (netSugarUg / days - (eclosions * larvalUg) / days - queenUgPerGd) / meanWorkers;
}

/**
 * Counts what leaves the piles, per nutrient, in ng (tools only, no sim state). Call `before()`
 * ahead of a step and `after(tick, eventFired)` after it. The env phase renews the piles before
 * any forager takes from them, so the renewal of that tick is added back before the difference.
 */
export class PileTakeCounter {
  /** Cumulative ng taken, by nutrient (0 sugar, 1 prey). */
  readonly taken = new Float64Array(2);
  readonly #t: WorldTables;
  readonly #stock: Float64Array;
  constructor(tables: WorldTables) {
    this.#t = tables;
    this.#stock = new Float64Array(tables.pileCount);
  }
  before(): void {
    const t = this.#t;
    for (let p = 0; p < t.pileCount; p++) this.#stock[p] = t.pileStock[p] as number;
  }
  /** `tick` is the tick the step ran; `eventFired` skips the tick (cutNutrient zeroes a stock). */
  after(tick: number, eventFired: boolean): void {
    if (eventFired) return;
    const t = this.#t;
    const renewTick = tick % PILE_RENEW_PERIOD === 0;
    for (let p = 0; p < t.pileCount; p++) {
      const before = this.#stock[p] as number;
      const cap = t.pileCap[p] as number;
      const r = t.pileRenewQ8[p] as number;
      let renewed = 0;
      if (renewTick && r > 0 && before < cap) {
        const next = before + ((r * PILE_RENEW_PERIOD) >> 8);
        renewed = (next < cap ? next : cap) - before;
      }
      const d = before + renewed - (t.pileStock[p] as number);
      if (d > 0) {
        const k = t.pileNutrient[p] as number;
        this.taken[k] = (this.taken[k] as number) + d;
      }
    }
  }
}

/** Ng of one trip of the first pile of a nutrient (the intake mass of B8). */
function loadNgOf(c: Colony, nutrient: number): number {
  const rt = c.runtime;
  if (rt === null) return 1;
  const sp = rt.species[rt.scenario.speciesIndex];
  for (const p of rt.scenario.piles)
    if (p.nutrient === nutrient) return (sp?.worker.loadNg[p.food] as number) ?? 1;
  return 1;
}

/**
 * S2 (D2 revision): the share of foragers or surface ants among the first `ceil(0.02 x workersAtCut)`
 * starvation deaths after the cut. `starve` and `surface` (foragers or on the surface) are the cumulative counts per sample,
 * `cut` the sample at the cut. The share is read at the first sample that holds that many deaths
 * (the sample is 100 ticks; deaths of one sample are not told apart). Null when too few died.
 */
export function earlyStarvationSurfaceShare(
  starve: readonly number[],
  surface: readonly number[],
  cut: number,
  workersAtCut: number,
): number | null {
  const need = Math.max(1, Math.ceil(0.02 * workersAtCut));
  for (let j = cut + 1; j < starve.length; j++) {
    const dead = (starve[j] as number) - (starve[cut] as number);
    if (dead >= need)
      return (
        Math.round((((surface[j] as number) - (surface[cut] as number)) / dead) * 10_000) / 10_000
      );
  }
  return null;
}

/** Run one seed and take the measurements (`days` game days). */
export function measureSeed(scenario: string, seed: number, days: number): SeedMeasure {
  const c = createScenarioSim({ seed, scenario });
  if (c.living === null) throw new Error(`fm colony needs a living scenario, got ${scenario}`);
  const agg = new Int32Array(217);
  const s: Series = {
    workers: [],
    brood: [],
    eggs: [],
    larvae: [],
    pupae: [],
    idle: [],
    forage: [],
    eclosed: [],
    laid: [],
    layRate: [],
    starve: [],
    starveSurface: [],
    starveForager: [],
    orphan: [],
    loadsSugar: [],
    loadsPrey: [],
    takenSugar: [],
    takenPrey: [],
    heldSugar: [],
    heldPrey: [],
  };
  const piles = new PileTakeCounter(c.tables);
  const prevTask = new Uint8Array(c.sim.world.ants.capacity);
  let forager = 0;
  let evTick = -1;
  let last: ColonyPanel | null = null;
  const total = days * DAY;
  for (let t = 0; t < total; t++) {
    const evBefore = c.events === null ? 0 : c.events.next;
    piles.before();
    c.sim.step();
    piles.after(t, c.events !== null && c.events.next !== evBefore);
    if (evTick < 0 && c.events !== null && c.events.next > 0) evTick = t;
    if ((t + 1) % SAMPLE !== 0) continue;
    writeAggregates(c, agg);
    const p = readColonyPanel(agg);
    last = p;
    s.workers.push(p.workers);
    s.brood.push(p.brood);
    s.eggs.push(p.eggs);
    s.larvae.push(p.larvae);
    s.pupae.push(p.pupae);
    s.idle.push(p.taskCount[TaskId.IDLE] as number);
    s.forage.push(p.taskCount[TaskId.FORAGE] as number);
    s.eclosed.push(p.eclosedCum);
    s.laid.push(p.eggsLaidCum);
    s.layRate.push(p.queen.layRatePerGameDay);
    s.starve.push(p.deathsCum[DeathCause.STARVATION] as number);
    s.starveSurface.push(p.starveDeathsSurfaceCum);
    // S2 needs the task of the ants that starve: the corpse has none, so read the task each ant
    // had at the previous sample (D2: foragers, wherever they die, and anything on the surface)
    const ants = c.sim.world.ants;
    const cols = ants.cols;
    for (let i = 0; i < ants.hwm; i++) {
      if (
        cols.kind[i] === Kind.CORPSE &&
        cols.deathCause[i] === DeathCause.STARVATION &&
        ((cols.deathTick[i] as number) - (t + 1 - SAMPLE)) >>> 0 < SAMPLE &&
        (cols.layer[i] === 0 || prevTask[i] === TaskId.FORAGE)
      )
        forager++;
    }
    for (let i = 0; i < ants.hwm; i++) prevTask[i] = cols.task[i] as number;
    s.starveForager.push(forager);
    s.orphan.push((p.flags & 8) !== 0 ? 1 : 0);
    s.loadsSugar.push(p.loadsSugarCum);
    s.loadsPrey.push(p.loadsPreyCum);
    s.takenSugar.push(piles.taken[0] ?? 0);
    s.takenPrey.push(piles.taken[1] ?? 0);
    s.heldSugar.push(p.storeSugarUg + p.cropsSugarUg + p.reservesSugarUg + p.carriedSugarUg);
    s.heldPrey.push(p.storePreyUg + p.carriedPreyUg);
  }
  const n = s.workers.length;
  /** Sample index at or after tick `tick`; -1 when the run ended before it. */
  const at = (tick: number): number => {
    const i = Math.max(0, Math.ceil(Math.max(0, tick) / SAMPLE) - 1);
    return i < n ? i : -1;
  };
  const firstWorkers = (k: number): number => {
    for (let i = 0; i < n; i++) if ((s.workers[i] as number) >= k) return i;
    return -1;
  };
  const gd = (i: number): number => ((i + 1) * SAMPLE) / DAY;
  const v: Record<string, number | null> = {};
  for (const b of BANDS) v[b.id] = null;

  const i100 = firstWorkers(100);
  const i1000 = firstWorkers(1000);
  const i300 = firstWorkers(300);
  if (i100 >= 0) v['B1'] = round4(gd(i100));
  if (i1000 >= 0) v['B2'] = round4(gd(i1000));
  if (i100 >= 0 && i1000 >= 0) v['B3'] = round4((gd(i1000) - gd(i100)) / (Math.log(10) / Math.LN2));
  if (i300 >= 0 && i300 + DAY / SAMPLE <= n) {
    let sum = 0;
    let k = 0;
    for (let j = i300; j <= i300 + DAY / SAMPLE - 1; j += 600 / SAMPLE, k++)
      sum += (s.idle[j] as number) / Math.max(1, s.workers[j] as number);
    v['B4'] = round4(sum / k);
  }
  if (i1000 >= 0) {
    const w = s.workers[i1000] as number;
    const b = Math.max(1, s.brood[i1000] as number);
    v['B5'] = round4((s.forage[i1000] as number) / w);
    v['B6'] = round4((s.brood[i1000] as number) / w);
    v['B7e'] = round4((s.eggs[i1000] as number) / b);
    v['B7l'] = round4((s.larvae[i1000] as number) / b);
    v['B7p'] = round4((s.pupae[i1000] as number) / b);
    const sugar = (s.loadsSugar[i1000] as number) * loadNgOf(c, 0);
    const prey = (s.loadsPrey[i1000] as number) * loadNgOf(c, 1);
    {
      const a = i1000 - (2 * DAY) / SAMPLE;
      const sp = c.runtime?.species[c.runtime.scenario.speciesIndex];
      if (a >= 0 && sp !== undefined) {
        let sum = 0;
        for (let j = a + 1; j <= i1000; j++) sum += s.workers[j] as number;
        const netS =
          ((s.takenSugar[i1000] as number) - (s.takenSugar[a] as number)) / 1000 -
          ((s.heldSugar[i1000] as number) - (s.heldSugar[a] as number));
        const burn = impliedBurn(
          netS,
          (s.eclosed[i1000] as number) - (s.eclosed[a] as number),
          sum / (i1000 - a),
          2,
          sp.brood.larvaSugarPerWorkerNg / 1000,
          130,
        );
        v['Wburn'] = burn === null ? null : round4(burn);
      }
    }
    if (prey > 0) v['B8cum'] = round4(sugar / prey);
    v['B8'] = netIntakeRatio(
      s.takenSugar,
      s.takenPrey,
      s.heldSugar,
      s.heldPrey,
      i1000,
      (2 * DAY) / SAMPLE,
    );
  }
  if (days >= 40 && n >= 40 * (DAY / SAMPLE)) {
    let sum = 0;
    for (let j = n - DAY / SAMPLE; j < n; j++) sum += s.workers[j] as number;
    v['B10'] = round4(sum / (DAY / SAMPLE));
  }

  const rt = c.runtime;
  const ev = rt?.scenario.events[0];
  if (ev !== undefined && evTick >= 0) {
    const e = at(evTick);
    const rel = (x: number): number => at(evTick + Math.round(x * DAY));
    const ratio = (num: number, den: number): number | null => (den > 0 ? round4(num / den) : null);
    // eclosions per game day before the event, over the 2 game days before it (or since the start)
    const before = Math.min(2 * DAY, evTick);
    const eclosedAt = (i: number): number => (i < 0 ? 0 : (s.eclosed[i] as number));
    const preEclosed = eclosedAt(e) - eclosedAt(at(evTick - before));
    const prePerGd = before > 0 ? (preEclosed * DAY) / before : 0;
    const window = (a: number, b: number): number | null => {
      const ia = rel(a);
      const ib = rel(b);
      if (ia < 0 || ib < 0) return null;
      return ratio((eclosedAt(ib) - eclosedAt(ia)) / (b - a), prePerGd);
    };
    const workersAt = (x: number): number | null =>
      rel(x) < 0 ? null : (s.workers[rel(x)] as number);
    const w0 = s.workers[e] as number;
    if (ev.kind === EventKind.CUT_NUTRIENT && ev.nutrient === 0) {
      let first = -1;
      for (let j = e; j < n && first < 0; j++)
        if ((s.starve[j] as number) > (s.starve[e] as number)) first = j;
      if (first >= 0) {
        v['S1'] = round4(((first + 1) * SAMPLE - evTick) / DAY);
        v['S2'] = earlyStarvationSurfaceShare(s.starve, s.starveForager, e, w0);
      }
      const w5 = workersAt(5);
      const w9 = workersAt(9);
      if (w5 !== null) v['S3a'] = ratio(w5, w0);
      if (w9 !== null) v['S3b'] = ratio(w9, w0);
      const post = rel(2) < 0 ? null : eclosedAt(rel(2)) - eclosedAt(e);
      if (post !== null) v['S4'] = ratio(post, (prePerGd * 2 * DAY) / DAY);
    }
    if (ev.kind === EventKind.CUT_NUTRIENT && ev.nutrient === 1) {
      if (rel(1) >= 0) v['P1'] = ratio(s.layRate[rel(1)] as number, s.layRate[e] as number);
      v['P2a'] = window(2, 3);
      v['P2b'] = window(4.5, 5.5);
      if (rel(2) >= 0) v['P3'] = ratio(s.brood[rel(2)] as number, s.brood[e] as number);
      if (rel(5) >= 0) {
        v['P4a'] = ratio((s.starve[rel(5)] as number) - (s.starve[e] as number), w0);
        v['P4b'] = ratio(s.workers[rel(5)] as number, w0);
      }
    }
    if (ev.kind === EventKind.REMOVE_QUEEN) {
      v['Q1'] = (s.laid[n - 1] as number) - (s.laid[e] as number);
      let lastEclosion = e;
      for (let j = e + 1; j < n; j++)
        if ((s.eclosed[j] as number) > (s.eclosed[j - 1] as number)) lastEclosion = j;
      // a run that ends inside 0.5 gd of the last eclosion cannot say it was the last
      if (n - lastEclosion > DAY / 2 / SAMPLE)
        v['Q2'] = round4(((lastEclosion + 1) * SAMPLE - evTick) / DAY);
      const i10 = rel(10);
      if (i10 >= 0) {
        let peak = 0;
        for (let j = 0; j <= i10; j++) peak = Math.max(peak, s.workers[j] as number);
        v['Q3'] = ratio(s.workers[i10] as number, peak);
      }
      for (let j = e; j < n; j++)
        if (s.orphan[j] === 1) {
          v['Q4'] = round4(((j + 1) * SAMPLE - evTick) / DAY);
          break;
        }
    }
  }
  return { seed, workersEnd: last?.workers ?? 0, broodEnd: last?.brood ?? 0, values: v };
}

export interface ColonyReportRow {
  band: Band;
  values: (number | null)[];
  judgement: Judgement;
}

export interface ColonyReport {
  scenario: string;
  seeds: number;
  days: number;
  seedMeasures: SeedMeasure[];
  rows: ColonyReportRow[];
}

export interface ColonyOptions {
  scenario: string;
  seeds: number;
  days: number;
  gate?: boolean;
}

/** Groups the scenario's first event makes measurable. */
function groupsOf(scenario: string): Set<BandGroup | undefined> {
  const groups = new Set<BandGroup | undefined>([undefined]);
  const def = getScenario(scenario);
  for (const e of def.events ?? []) {
    if (e.kind === 'removeQueen') groups.add('queen');
    else if (e.kind === 'cutNutrient') groups.add(e.nutrient === 'prey' ? 'prey' : 'sugar');
  }
  return groups;
}

/** Assemble the report from the per-seed measurements (any order, any runner). */
export function buildColonyReport(
  o: ColonyOptions,
  seedMeasures: readonly SeedMeasure[],
): { code: number; report: ColonyReport } {
  const groups = groupsOf(o.scenario);
  const sorted = [...seedMeasures].sort((a, b) => a.seed - b.seed);
  // A cut run reads the growth rows (B...) at the event, at the cut's colony size: they are context,
  // not the gate (the growth run judges them).
  const cut = groups.size > 1;
  const rows = BANDS.filter((b) => groups.has(b.group)).map((b) => {
    const band = cut && b.group === undefined ? { ...b, info: true } : b;
    const values = sorted.map((m) => m.values[band.id] ?? null);
    return { band, values, judgement: judge(band, values, o.days) };
  });
  const failed = rows.some((r) => r.judgement.pass === false);
  return {
    code: o.gate === true && failed ? 1 : 0,
    report: { scenario: o.scenario, seeds: o.seeds, days: o.days, seedMeasures: sorted, rows },
  };
}

export function colonyCommand(o: ColonyOptions): { code: number; report: ColonyReport } {
  const def = getScenario(o.scenario);
  if (def.colonyModel !== 'living')
    throw new Error(`fm colony needs a living scenario, got ${o.scenario} (toy)`);
  const seedMeasures: SeedMeasure[] = [];
  for (let seed = 1; seed <= o.seeds; seed++)
    seedMeasures.push(measureSeed(o.scenario, seed, o.days));
  return buildColonyReport(o, seedMeasures);
}

const num = (x: number): string => (x === INF ? 'inf' : String(x));
const range = (lo: number, hi: number): string =>
  hi === INF
    ? `>= ${lo}`
    : lo === 0 && hi !== 0 && hi < 1
      ? `<= ${hi}`
      : lo === hi
        ? `= ${lo}`
        : `${num(lo)} - ${num(hi)}`;

export function formatColony(r: ColonyReport): string {
  const lines = [
    `colony ${r.scenario}: ${r.seeds} seeds, ${r.days} game days`,
    `  workers at the end: ${r.seedMeasures.map((m) => m.workersEnd).join(', ')}; brood: ${r.seedMeasures.map((m) => m.broodEnd).join(', ')}`,
    `  ${'id'.padEnd(4)} ${'measure'.padEnd(52)} ${'median'.padStart(8)} ${'band'.padEnd(14)} ${'wide'.padEnd(14)} in wide  result`,
  ];
  for (const { band, judgement: j } of r.rows) {
    const median = j.median === null ? 'n/a' : String(j.median);
    const wide = band.wideLo === undefined ? '-' : range(band.wideLo, band.wideHi as number);
    const inWide = j.n === 0 ? '-' : `${j.inWide}/${j.n}`;
    const result = j.pass === null ? (j.n === 0 ? 'n/a' : 'info') : j.pass ? 'pass' : 'FAIL';
    lines.push(
      `  ${band.id.padEnd(4)} ${band.label.padEnd(52)} ${median.padStart(8)} ${range(band.lo, band.hi).padEnd(14)} ${wide.padEnd(14)} ${inWide.padEnd(7)} ${result}`,
    );
  }
  return `${lines.join('\n')}\n`;
}
