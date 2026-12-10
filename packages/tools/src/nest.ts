/**
 * `fm nest-rain [scenario] [--seeds N] [--days D] [--jobs N] [--gate]`: the rain and collapse
 * bands of docs/design/m2-nest-numbers.md sections 9 and 15.3 on a founded nest over `D` game days
 * (default 28, one game year). M2-E builds the full year gate on the same per-seed measurement.
 *
 * - F12: adults buried by colony-marked rooms and tunnels: 0 in at least 90 % of the seeds (18 of
 *   20) and at most 5 in every seed.
 * - F12b: the colony is alive at the end (a queen and at least one worker) in at least 95 % of the
 *   seeds (19 of 20).
 * - A3 (report only): game days in which a tagged room has no path to an entrance, and the
 *   longest such span (sampled every 72 ticks, 0.01 gd, from the opening of a founding colony).
 *
 * Per seed it also reports the cells fallen, the collapse triggers that changed cells, the debris
 * cells the colony has re-dug (cells fallen minus debris still marked at the end) and the workers.
 */
import { DeathCause, FoundingState } from '@formicarium/protocol';
import { Flag, Kind, Material, Mark, createScenarioSim, type Colony } from '@formicarium/sim';

export const DAY = 7200;
export const SAMPLE = 72;
/** EXIT cost of a room with no path to an entrance (`RoomMap.exitDistance`). */
const NO_PATH = 65_535;
const MARK_AUTO = 8;

export interface NestSeed {
  seed: number;
  days: number;
  /** A queen and at least one worker are alive at the end. */
  alive: boolean;
  workers: number;
  queens: number;
  /** Cells that fell, collapse passes that changed cells, adults and brood buried. */
  fallen: number;
  collapses: number;
  buriedAdults: number;
  buriedBrood: number;
  /** Debris cells re-dug by the colony: cells fallen minus debris still marked at the end. */
  redug: number;
  /** A3: game days with a cut-off tagged room, and the longest span. */
  cutoffDays: number;
  cutoffMaxDays: number;
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

export function count(c: Colony): { workers: number; queens: number } {
  const a = c.sim.world.ants;
  let workers = 0;
  let queens = 0;
  for (let i = 0; i < a.hwm; i++) {
    if (((a.cols.flags[i] as number) & Flag.ALIVE) === 0) continue;
    const k = a.cols.kind[i];
    if (k === Kind.WORKER) workers++;
    else if (k === Kind.QUEEN) queens++;
  }
  return { workers, queens };
}

/** True when some tagged room of nest row 0 has no path to an entrance. */
export function cutOff(c: Colony): boolean {
  const rooms = c.nav?.rooms;
  if (rooms === undefined) return false;
  for (let r = 1, n = rooms.count(0); r <= n; r++)
    if (rooms.dominantTag(0, r) !== 0 && rooms.exitDistance(0, r) >= NO_PATH) return true;
  return false;
}

/** Debris (LOOSE) cells inside the section that still carry the colony's dig mark. */
export function pendingDebris(c: Colony): number {
  const g = c.nests.soil;
  let n = 0;
  for (let y = 0; y < g.depth(0); y++)
    for (let x = 0; x < g.width(0); x++)
      if (
        g.getSoil(0, x, y) >> 4 === Material.LOOSE &&
        (g.getMark(0, x, y) & (Mark.DIG | MARK_AUTO)) === (Mark.DIG | MARK_AUTO)
      )
        n++;
  return n;
}

/** The rain-side fields of a seed from a colony that has run `days` game days. */
export function nestSeedOf(
  c: Colony,
  seed: number,
  days: number,
  cutoffTicks: number,
  longest: number,
): NestSeed {
  if (c.death === null) throw new Error('a nest seed needs a living colony');
  const { workers, queens } = count(c);
  const fallen = c.nests.cellsCollapsed[0] as number;
  return {
    seed,
    days,
    alive: queens > 0 && workers > 0,
    workers,
    queens,
    fallen,
    collapses: c.nests.collapses[0] as number,
    buriedAdults: c.death.counters.adultCum[DeathCause.BURIED] as number,
    buriedBrood: c.death.counters.broodCum[DeathCause.BURIED] as number,
    redug: Math.max(0, fallen - pendingDebris(c)),
    cutoffDays: round3(cutoffTicks / DAY),
    cutoffMaxDays: round3(longest / DAY),
  };
}

/** A3 bookkeeping: call after every tick; it samples every `SAMPLE` ticks once a founding colony is open. */
export class CutoffTracker {
  ticks = 0;
  longest = 0;
  #spanStart = -1;

  sample(c: Colony): void {
    const t = c.sim.nextTick;
    if (t % SAMPLE !== 0) return;
    // a sealed founding chamber has no path to an entrance by design: count from the opening
    const f = c.living?.founding;
    if (f !== null && f !== undefined && f.state(0) !== FoundingState.OPEN) return;
    if (cutOff(c)) {
      this.ticks += SAMPLE;
      if (this.#spanStart < 0) this.#spanStart = t - SAMPLE;
      if (t - this.#spanStart > this.longest) this.longest = t - this.#spanStart;
    } else this.#spanStart = -1;
  }
}

export function measureNestSeed(scenario: string, seed: number, days: number): NestSeed {
  const c = createScenarioSim({ seed, scenario });
  if (c.nests.count === 0 || c.death === null) throw new Error(`${scenario} has no nest`);
  const end = days * DAY;
  const cut = new CutoffTracker();
  while (c.sim.nextTick < end) {
    c.sim.step();
    cut.sample(c);
  }
  return nestSeedOf(c, seed, days, cut.ticks, cut.longest);
}

export interface NestGate {
  id: string;
  label: string;
  pass: boolean | null;
  detail: string;
}

export interface NestRainReport {
  scenario: string;
  seeds: number;
  days: number;
  measures: NestSeed[];
  gates: NestGate[];
}

export interface NestRainOptions {
  scenario: string;
  seeds: number;
  days: number;
  gate?: boolean;
}

export function buildNestRainReport(
  o: NestRainOptions,
  measures: readonly NestSeed[],
): { code: number; report: NestRainReport } {
  const m = [...measures].sort((a, b) => a.seed - b.seed);
  const n = m.length;
  const needZero = Math.ceil(0.9 * n);
  const needAlive = Math.ceil(0.95 * n);
  const zero = m.filter((s) => s.buriedAdults === 0).length;
  const worst = m.reduce((p, s) => Math.max(p, s.buriedAdults), 0);
  const alive = m.filter((s) => s.alive).length;
  const cut = m.filter((s) => s.cutoffDays > 0).length;
  const cutMax = m.reduce((p, s) => Math.max(p, s.cutoffMaxDays), 0);
  const gates: NestGate[] = [
    {
      id: 'F12',
      label: 'adults buried by colony rooms and tunnels: 0 in 90 % of seeds, at most 5 in each',
      pass: n > 0 && zero >= needZero && worst <= 5,
      detail: `0 in ${zero}/${n} (need ${needZero}), worst ${worst}`,
    },
    {
      id: 'F12b',
      label: 'colony alive at the end (queen and a worker) in 95 % of seeds',
      pass: n > 0 && alive >= needAlive,
      detail: `alive in ${alive}/${n} (need ${needAlive})`,
    },
    {
      id: 'A3',
      label: 'info: tagged rooms cut off from the entrance (expected none, spans under 0.1 gd)',
      pass: null,
      detail: `${cut}/${n} seeds, longest span ${cutMax} gd`,
    },
  ];
  const failed = gates.some((g) => g.pass === false);
  return {
    code: o.gate === true && failed ? 1 : 0,
    report: { scenario: o.scenario, seeds: o.seeds, days: o.days, measures: m, gates },
  };
}

export function nestRainCommand(o: NestRainOptions): { code: number; report: NestRainReport } {
  const measures: NestSeed[] = [];
  for (let seed = 1; seed <= o.seeds; seed++)
    measures.push(measureNestSeed(o.scenario, seed, o.days));
  return buildNestRainReport(o, measures);
}

export function formatNestRain(r: NestRainReport): string {
  const lines = [
    `nest-rain ${r.scenario}: ${r.seeds} seeds, ${r.days} game days`,
    `  ${'seed'.padStart(4)} ${'alive'.padEnd(5)} ${'workers'.padStart(7)} ${'fallen'.padStart(6)} ${'passes'.padStart(6)} ${'buried'.padStart(6)} ${'brood'.padStart(5)} ${'re-dug'.padStart(6)} ${'cutoff gd'.padStart(9)} ${'longest'.padStart(7)}`,
  ];
  for (const s of r.measures)
    lines.push(
      `  ${String(s.seed).padStart(4)} ${(s.alive ? 'yes' : 'NO').padEnd(5)} ${String(s.workers).padStart(7)} ${String(s.fallen).padStart(6)} ${String(s.collapses).padStart(6)} ${String(s.buriedAdults).padStart(6)} ${String(s.buriedBrood).padStart(5)} ${String(s.redug).padStart(6)} ${String(s.cutoffDays).padStart(9)} ${String(s.cutoffMaxDays).padStart(7)}`,
    );
  for (const g of r.gates)
    lines.push(
      `  ${g.id.padEnd(4)} ${g.pass === null ? 'info' : g.pass ? 'pass' : 'FAIL'}  ${g.label}: ${g.detail}`,
    );
  return `${lines.join('\n')}\n`;
}
