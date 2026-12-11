/**
 * `fm nest [scenario] [--seeds N] [--days D] [--jobs N] [--save-seeds K] [--gate]`: the year bands
 * F7 to F16 of docs/design/m2-nest-numbers.md section 9 on `m2-nest` (founding start, scheduled
 * rain, rich supply, constant 25 C), the rain gates F12 and F12b of `fm nest-rain` on the same
 * seeds, the conservation identity of F10 and the ADR-007 save-continue gate over a year.
 *
 * - F7-F10, F13-F16 are `Band` rows: the median of the seeds inside the band and at least 90 % of
 *   the seeds (18 of 20) inside the wide band. F11 is the `m2-rain-collapse` test of
 *   `exit-scenarios.test.ts`, not a year run.
 * - F10c: soil grains (planes + carried + the entrances' accumulators) are exactly what they were
 *   when the soil was generated, in every seed ("a bug, not a balance issue").
 * - SC: in the first `K` seeds (default 3) the run is saved at half the days (one game year: gd
 *   14, usually inside the rain season), loaded through the file path and continued; the end hash
 *   and every checkpoint hash after the save must equal the straight run's. Reported `n/a` for
 *   seeds that did not run it; a gate when any did.
 * - A1 (nest scaling exponent between half and end), A2 (share of air above a quarter of the
 *   deepest cell) and A4 (the smallest air growth over 4 consecutive fully crowded game days in gd
 *   14-28, expected at least 100; numbers file 20.5) are advisory; per seed collapses, re-dug debris and A3 come from `nest.ts`.
 */
import {
  Carried,
  Flag,
  InputLogWriter,
  Kind,
  RoomFlag,
  SOIL_HEADROOM,
  captureSave,
  hex16,
  type Colony,
} from '@formicarium/sim';
import { TUNING } from '@formicarium/data';
import { DeathCause } from '@formicarium/protocol';
import { judge, type Band, type Judgement } from './colony.ts';
import { loadSaveFile } from './load.ts';
import { buildColony } from './run.ts';
import { packSave } from './save.ts';
import {
  CutoffTracker,
  DAY,
  SAMPLE,
  buildNestRainReport,
  nestSeedOf,
  type NestGate,
  type NestSeed,
} from './nest.ts';

const round3 = (x: number): number => Math.round(x * 1000) / 1000;
/** After this long with a flooded room the brood still in flooded rooms is counted (F13: 0.25 gd). */
const FLOOD_WAIT = DAY / 4;

const band = (
  id: string,
  label: string,
  lo: number,
  hi: number,
  wLo: number,
  wHi: number,
): Band => ({
  id,
  label,
  lo,
  hi,
  wideLo: wLo,
  wideHi: wHi,
});

/** Numbers file section 9: the year rows (F11 is a separate test; F12 and F12b are the rain gates). */
export const YEAR_BANDS: readonly Band[] = [
  band('F7', 'workers one game year after landing', 1300, 2300, 800, 3000),
  band('F8', 'nest air cells (cm2) after one game year', 1000, 2500, 800, 3500),
  band('F9', 'deepest cell (cm) after one game year', 25, 70, 15, 100),
  band('F10', 'mound cells + moundGrains / 8, per worker', 0.5, 1.1, 0.4, 1.5),
  band('F13', 'brood in flooded rooms 0.25 gd after flooding starts (share)', 0, 0.05, 0, 0.15),
  band('F14', 'rooms after one game year', 4, 10, 3, 15),
  band('F15', 'max CO2 index (Q8, 0-255) at one game year', 0, 128, 0, 160),
  band('F16', 'disease deaths, share of all deaths', 0, 0.01, 0, 0.02),
];

export interface YearSeed extends NestSeed {
  values: Record<string, number | null>;
  advisory: Record<string, number | null>;
  /** Soil grains equal the count at generation (F10 conservation). */
  conserved: boolean;
  /** The saved-and-loaded run reached the straight run's hashes; null when this seed did not save. */
  saveContinue: boolean | null;
  /** Final state hash (16 hex digits). */
  hash?: string;
}

export interface YearMeasureOptions {
  /** Run the save-continue check in this seed. */
  saveContinue: boolean;
}

interface Snapshot {
  air: number;
  deepest: number;
  top: number;
  workers: number;
  rooms: number;
  co2: number;
  mound: number;
}

/** Air cells (cm2) of the section below the ground line, the deepest one, and the share above a quarter of it. */
function airStats(c: Colony): { air: number; deepest: number; above: number; mound: number } {
  const g = c.nests.soil;
  let air = 0;
  let deepest = 0;
  let mound = 0;
  const w = g.width(0);
  const d = g.depth(0);
  for (let y = -SOIL_HEADROOM; y < 0; y++)
    for (let x = 0; x < w; x++) if (g.getSoil(0, x, y) !== 0) mound++;
  for (let y = 0; y < d; y++)
    for (let x = 0; x < w; x++)
      if (g.getSoil(0, x, y) === 0) {
        air++;
        if (y + 1 > deepest) deepest = y + 1;
      }
  let above = 0;
  const limit = deepest / 4;
  for (let y = 0; y < d && y < limit; y++)
    for (let x = 0; x < w; x++) if (g.getSoil(0, x, y) === 0) above++;
  return { air, deepest, above, mound };
}

/** Grains in the planes of row 0, carried by workers and in the entrances' accumulators. */
function grainTotal(c: Colony): number {
  const a = c.sim.world.ants;
  let n = c.nests.soil.totalGrains(0);
  for (let i = 0; i < a.hwm; i++)
    if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.carriedType[i] === Carried.SOIL)
      n++;
  const w = c.nests.world;
  for (let e = 0; e < w.entranceCount; e++) n += w.entranceMound[e] as number;
  return n;
}

function moundGrains(c: Colony): number {
  const w = c.nests.world;
  let n = 0;
  for (let e = 0; e < w.entranceCount; e++) n += w.entranceMound[e] as number;
  return n;
}

function snapshot(c: Colony, workers: number): Snapshot {
  const rooms = c.nav?.rooms;
  const climate = c.nav?.climate;
  const s = airStats(c);
  let co2 = 0;
  let count = 0;
  if (rooms !== undefined && climate !== undefined) {
    count = rooms.count(0);
    for (let r = 1; r <= count; r++) co2 = Math.max(co2, climate.co2Q8(0, r));
  }
  return {
    air: s.air,
    deepest: s.deepest,
    top: s.above,
    workers,
    rooms: count,
    co2,
    mound: s.mound,
  };
}

/** Brood of the nest layer that lies in a flooded room, and all of it. */
function floodedBrood(c: Colony): { inFlood: number; all: number } {
  const a = c.sim.world.ants;
  const rooms = (c.nav as NonNullable<typeof c.nav>).rooms;
  const climate = (c.nav as NonNullable<typeof c.nav>).climate;
  const layer = c.nests.layer[0] as number;
  let inFlood = 0;
  let all = 0;
  for (let i = 0; i < a.hwm; i++) {
    if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0 || a.cols.kind[i] !== Kind.BROOD) continue;
    if (a.cols.layer[i] !== layer) continue;
    all++;
    const room = rooms.roomAt(0, (a.cols.posX[i] as number) >> 8, (a.cols.posY[i] as number) >> 8);
    if (room !== 0 && ((climate.roomFlags(0, room) as number) & RoomFlag.FLOODED) !== 0) inFlood++;
  }
  return { inFlood, all };
}

function anyFlooded(c: Colony): boolean {
  const nav = c.nav;
  if (nav === null) return false;
  for (let r = 1, n = nav.rooms.count(0); r <= n; r++)
    if ((nav.climate.roomFlags(0, r) & RoomFlag.FLOODED) !== 0) return true;
  return false;
}

const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

export function measureYearSeed(
  scenario: string,
  seed: number,
  days: number,
  opt: YearMeasureOptions = { saveContinue: false },
): YearSeed {
  const c = buildColony({ seed, scenario });
  if (c.nests.count === 0 || c.death === null || c.nav === null)
    throw new Error(`${scenario} has no nest`);
  const end = days * DAY;
  const half = Math.floor(days / 2) * DAY;
  const log = opt.saveContinue
    ? new InputLogWriter({
        seed,
        dataHash: c.sim.world.dataHash,
        capacity: c.sim.world.ants.capacity,
        antCount: c.scenario.antCount,
        scenario,
      })
    : null;
  const checkpoints = new Map<number, string>();
  c.sim.onCheckpoint = (t, a, b) => {
    checkpoints.set(t, hex16(a, b));
    log?.appendCheckpoint(t, a, b);
  };
  const cut = new CutoffTracker();
  let baseline = -1;
  let file: Uint8Array | null = null;
  let halfSnap: Snapshot | null = null;
  let floodStart = -1;
  let floodShare = 0;
  const areaQ16 = Math.round(TUNING.colony.nestAreaPerEntityCm2 * 65_536);
  const airEnd: number[] = [airStats(c).air];
  const crowdedDay: boolean[] = [false];
  while (c.sim.nextTick < end) {
    if (baseline < 0 && c.nests.soil.isFilled(0)) baseline = grainTotal(c);
    if (c.sim.nextTick === half && half > 0) {
      halfSnap = snapshot(c, workersOf(c));
      if (opt.saveContinue && log !== null)
        file = packSave(captureSave(c, { antCount: c.scenario.antCount, log }));
    }
    c.sim.step();
    cut.sample(c);
    const t = c.sim.nextTick;
    if (t % SAMPLE === 0) {
      const day = Math.ceil(t / DAY);
      const now = isCrowded(c, areaQ16);
      crowdedDay[day] = crowdedDay[day] === undefined ? now : crowdedDay[day] && now;
      if (anyFlooded(c)) {
        if (floodStart < 0) floodStart = t;
        if (t - floodStart >= FLOOD_WAIT) {
          const f = floodedBrood(c);
          if (f.all > 0) floodShare = Math.max(floodShare, f.inFlood / f.all);
        }
      } else floodStart = -1;
    }
    if (t % DAY === 0) airEnd[t / DAY] = airStats(c).air;
  }
  c.sim.onCheckpoint = null;
  const rain = nestSeedOf(c, seed, days, cut.ticks, cut.longest);
  const snap = snapshot(c, rain.workers);
  const d = c.death.counters;
  let deaths = 0;
  for (let k = 0; k < d.adultCum.length; k++)
    deaths += (d.adultCum[k] as number) + (d.broodCum[k] as number);
  const disease =
    (d.adultCum[DeathCause.DISEASE] as number) + (d.broodCum[DeathCause.DISEASE] as number);
  const moundCells = snap.mound + moundGrains(c) / 8;
  const values: Record<string, number | null> = {
    F7: rain.workers,
    F8: snap.air,
    F9: snap.deepest,
    F10: rain.workers > 0 ? round3(moundCells / rain.workers) : null,
    F13: round3(floodShare),
    F14: snap.rooms,
    F15: snap.co2,
    F16: deaths > 0 ? round3(disease / deaths) : 0,
  };
  const advisory: Record<string, number | null> = { A1: null, A2: null, A4: null };
  advisory['A4'] = crowdedGrowth(airEnd, crowdedDay);
  if (halfSnap !== null && halfSnap.air > 0 && halfSnap.workers > 0 && snap.workers > 0)
    advisory['A1'] = round3(
      Math.log(snap.air / halfSnap.air) / Math.log(snap.workers / halfSnap.workers),
    );
  if (snap.air > 0) advisory['A2'] = round3(snap.top / snap.air);
  const out: YearSeed = {
    ...rain,
    values,
    advisory,
    conserved: baseline < 0 || grainTotal(c) === baseline,
    saveContinue: null,
    hash: hashOf(c),
  };
  if (opt.saveContinue && file !== null) {
    const loaded = loadSaveFile(file);
    const got = new Map<number, string>();
    loaded.colony.sim.onCheckpoint = (t, a, b) => got.set(t, hex16(a, b));
    while (loaded.colony.sim.nextTick < end) loaded.colony.sim.step();
    loaded.colony.sim.onCheckpoint = null;
    let same = hashOf(loaded.colony) === out.hash;
    for (const [t, h] of got) if (checkpoints.get(t) !== h) same = false;
    out.saveContinue = same && got.size > 0;
  }
  return out;
}

/** First game day of the A4 window range (numbers file 20.5). */
const A4_FIRST_DAY = 14;
/** Consecutive crowded game days of an A4 window. */
const A4_WINDOW = 4;

/**
 * A4: the smallest growth of the air over {@link A4_WINDOW} consecutive game days in gd 14 to the
 * last, every one fully crowded. `airEnd[d]` is the air at the end of game day d (`airEnd[0]` at
 * the start); `crowded[d]` is true when the colony was above the comfort ratio at every sample of
 * game day d. A window of days k to k+3 grows `airEnd[k + 3] - airEnd[k - 1]`; null without such a window.
 */
export function crowdedGrowth(
  airEnd: readonly number[],
  crowded: readonly boolean[],
): number | null {
  let best: number | null = null;
  for (let k = A4_FIRST_DAY; k + A4_WINDOW - 1 < airEnd.length; k++) {
    let all = true;
    for (let d = k; d < k + A4_WINDOW && all; d++) all = crowded[d] === true;
    if (!all) continue;
    const g = (airEnd[k + A4_WINDOW - 1] as number) - (airEnd[k - 1] as number);
    if (best === null || g < best) best = g;
  }
  return best;
}

/** Entities inside the nest times `nestAreaPerEntityCm2` over the tagged air is above `expandAboveRatio` (as `DigSystem#autoMark`). */
function isCrowded(c: Colony, areaQ16: number): boolean {
  const a = c.sim.world.ants;
  const layer = c.nests.layer[0] as number;
  let inside = 0;
  for (let i = 0; i < a.hwm; i++) {
    if (a.cols.layer[i] !== layer) continue;
    if (((a.cols.flags[i] as number) & (Flag.ALIVE | Flag.DYING)) !== Flag.ALIVE) continue;
    const k = a.cols.kind[i];
    if (k === Kind.WORKER || k === Kind.QUEEN || k === Kind.BROOD) inside++;
  }
  let tagged = 0;
  for (let t = 1; t < 16; t++) tagged += c.nests.tagCells(0, t);
  if (tagged === 0) return false;
  return Math.floor((inside * areaQ16) / tagged) > c.tuning.nest.dig.expandAboveQ16;
}

function workersOf(c: Colony): number {
  const a = c.sim.world.ants;
  let n = 0;
  for (let i = 0; i < a.hwm; i++)
    if (((a.cols.flags[i] as number) & Flag.ALIVE) !== 0 && a.cols.kind[i] === Kind.WORKER) n++;
  return n;
}

export interface YearOptions {
  scenario: string;
  seeds: number;
  days: number;
  gate?: boolean;
  /** Seeds 1..K run the save-continue check (default 3). */
  saveSeeds?: number;
}

export interface YearReport {
  scenario: string;
  seeds: number;
  days: number;
  measures: YearSeed[];
  rows: { band: Band; values: (number | null)[]; judgement: Judgement }[];
  gates: NestGate[];
  advisory: { id: string; label: string; median: number | null }[];
}

const medianOf = (xs: readonly (number | null)[]): number | null => {
  const v = xs.filter((x): x is number => x !== null).sort((a, b) => a - b);
  return v.length === 0 ? null : (v[v.length >> 1] as number);
};

export function buildYearReport(
  o: YearOptions,
  measures: readonly YearSeed[],
): { code: number; report: YearReport } {
  const m = [...measures].sort((a, b) => a.seed - b.seed);
  const n = m.length;
  const rows = YEAR_BANDS.map((b) => {
    const values = m.map((s) => s.values[b.id] ?? null);
    return { band: b, values, judgement: judge(b, values) };
  });
  const rain = buildNestRainReport({ ...o, gate: false }, m).report.gates;
  const bad = m.filter((s) => !s.conserved).map((s) => s.seed);
  const ran = m.filter((s) => s.saveContinue !== null);
  const diverged = ran.filter((s) => s.saveContinue === false).map((s) => s.seed);
  const gates: NestGate[] = [
    ...rain,
    {
      id: 'F10c',
      label: 'soil grains conserved exactly (planes + carried + mound accumulators)',
      pass: n > 0 && bad.length === 0,
      detail: bad.length === 0 ? `all ${n} seeds` : `broken in seeds ${bad.join(', ')}`,
    },
    {
      id: 'SC',
      label: 'save mid-year, load, continue: hashes equal the straight run (ADR-007)',
      pass: ran.length === 0 ? null : diverged.length === 0,
      detail:
        ran.length === 0
          ? 'not run'
          : diverged.length === 0
            ? `${ran.length} seeds equal`
            : `diverged in seeds ${diverged.join(', ')}`,
    },
  ];
  const failed =
    rows.some((r) => r.judgement.pass === false) || gates.some((g) => g.pass === false);
  return {
    code: o.gate === true && failed ? 1 : 0,
    report: {
      scenario: o.scenario,
      seeds: o.seeds,
      days: o.days,
      measures: m,
      rows,
      gates,
      advisory: [
        {
          id: 'A1',
          label: 'nest scaling exponent, half year to end (0.6-1.2)',
          median: medianOf(m.map((s) => s.advisory['A1'] ?? null)),
        },
        {
          id: 'A2',
          label: 'share of air above a quarter of the deepest cell (report only)',
          median: medianOf(m.map((s) => s.advisory['A2'] ?? null)),
        },
        {
          id: 'A4',
          label:
            'smallest air growth over 4 fully crowded game days in gd 14-28, expected at least 100 (report only)',
          median: medianOf(m.map((s) => s.advisory['A4'] ?? null)),
        },
      ],
    },
  };
}

const range = (lo: number, hi: number): string => `${lo} - ${hi}`;

export function formatYear(r: YearReport): string {
  const ids = YEAR_BANDS.map((b) => b.id);
  const lines = [
    `nest ${r.scenario}: ${r.seeds} seeds, ${r.days} game days`,
    `  ${'seed'.padStart(4)} ${'alive'.padEnd(5)} ${ids.map((i) => i.padStart(7)).join(' ')} ${'fallen'.padStart(6)} ${'passes'.padStart(6)} ${'buried'.padStart(6)} ${'re-dug'.padStart(6)} ${'grains'.padEnd(6)} ${'save'.padEnd(5)} ${'A1'.padStart(6)} ${'A2'.padStart(5)} ${'A4'.padStart(5)}`,
  ];
  for (const s of r.measures)
    lines.push(
      `  ${String(s.seed).padStart(4)} ${(s.alive ? 'yes' : 'NO').padEnd(5)} ${ids.map((i) => String(s.values[i] ?? 'n/a').padStart(7)).join(' ')} ${String(s.fallen).padStart(6)} ${String(s.collapses).padStart(6)} ${String(s.buriedAdults).padStart(6)} ${String(s.redug).padStart(6)} ${(s.conserved ? 'ok' : 'BROKEN').padEnd(6)} ${(s.saveContinue === null ? '-' : s.saveContinue ? 'same' : 'DIFF').padEnd(5)} ${String(s.advisory['A1'] ?? 'n/a').padStart(6)} ${String(s.advisory['A2'] ?? 'n/a').padStart(5)} ${String(s.advisory['A4'] ?? 'n/a').padStart(5)}`,
    );
  lines.push(
    `  ${'id'.padEnd(4)} ${'measure'.padEnd(62)} ${'median'.padStart(8)} ${'band'.padEnd(12)} ${'wide'.padEnd(12)} in wide  result`,
  );
  for (const { band: b, judgement: j } of r.rows) {
    const result = j.pass === null ? 'info' : j.pass ? 'pass' : 'FAIL';
    lines.push(
      `  ${b.id.padEnd(4)} ${b.label.padEnd(62)} ${String(j.median ?? 'n/a').padStart(8)} ${range(b.lo, b.hi).padEnd(12)} ${range(b.wideLo ?? b.lo, b.wideHi ?? b.hi).padEnd(12)} ${(j.n === 0 ? '-' : `${j.inWide}/${j.n}`).padEnd(7)} ${result}`,
    );
  }
  for (const g of r.gates)
    lines.push(
      `  ${g.id.padEnd(4)} ${g.pass === null ? 'info' : g.pass ? 'pass' : 'FAIL'}  ${g.label}: ${g.detail}`,
    );
  for (const a of r.advisory)
    lines.push(`  ${a.id.padEnd(4)} info  ${a.label}: median ${a.median ?? 'n/a'}`);
  return `${lines.join('\n')}\n`;
}

export function yearCommand(o: YearOptions): { code: number; report: YearReport } {
  const measures: YearSeed[] = [];
  for (let seed = 1; seed <= o.seeds; seed++)
    measures.push(
      measureYearSeed(o.scenario, seed, o.days, { saveContinue: seed <= (o.saveSeeds ?? 3) }),
    );
  return buildYearReport(o, measures);
}
