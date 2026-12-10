/**
 * `fm founding [scenario] [--seeds N] [--days D] [--gate]`: the founding bands F1 to F6 of
 * docs/design/m2-nest-numbers.md section 9, headless, from the founding system's own ledger and the
 * queen's columns (the bands F7 to F16 are year runs of `fm nest`, M2-E).
 *
 * Each seed runs `m2-founding` (no player intent: the queen digs where she lands after the pick
 * timeout) until one game day after the colony opens, the run ends, or `D` game days. A value the
 * run did not reach is `n/a`. A band passes when the median over seeds is inside it and, where
 * the table has a wide band, at least 90 % of the seeds (18 of 20) are inside it.
 */
import { DeathCause, FoundingState } from '@formicarium/protocol';
import { Flag, Kind, createScenarioSim, sizeTenthMm } from '@formicarium/sim';
import { judge, type Band, type Judgement } from './colony.ts';

const DAY = 7200;
const round4 = (x: number): number => Math.round(x * 10_000) / 10_000;

const band = (
  id: string,
  label: string,
  lo: number,
  hi: number,
  wideLo?: number,
  wideHi?: number,
  info = false,
): Band => ({
  id,
  label,
  lo,
  hi,
  ...(wideLo === undefined || wideHi === undefined ? {} : { wideLo, wideHi }),
  ...(info ? { info: true } : {}),
});

/** Numbers file section 9: the founding rows. */
export const FOUNDING_BANDS: readonly Band[] = [
  band('F1', 'founding success: the queen reaches OPEN (1 = yes)', 1, 1, 1, 1),
  band('F2', 'landing to SEALED, headless (gd)', 0.5, 0.65, 0.45, 0.75),
  band('F3', 'SEALED to the first nanitic (gd)', 2.9, 3.3, 2.75, 3.55),
  band('F4', 'nanitics eclosed (first 10 eclosions)', 8, 12, 5, 15),
  band(
    'F4a',
    'info: adults one gd after OPEN (band assumes brood losses, M1 has none)',
    8,
    12,
    5,
    15,
    true,
  ),
  band('F5', 'SEALED to OPEN (gd)', 3.0, 3.7, 2.8, 4.2),
  band('F6s', 'queen sugar left at OPEN, share of the start', 0.1, 1, 0.05, 1),
  band('F6p', 'queen protein buffer left at OPEN, share of the start', 0.1, 1, 0.05, 1),
  band('F6q', 'queen deaths of starvation (none in any seed)', 0, 0, 0, 0),
  band('F6w', 'info: workers dead of starvation before the end of the run', 0, 0, 0, 0, true),
];

export interface FoundingSeed {
  seed: number;
  values: Record<string, number | null>;
  /** The run ended (no queen, workers or brood): the cause, else null. */
  endedCause: number | null;
  /** The state the seed was in when it stopped. */
  state: number;
}

export function measureFoundingSeed(scenario: string, seed: number, days: number): FoundingSeed {
  const c = createScenarioSim({ seed, scenario });
  const f = c.living?.founding;
  if (f === null || f === undefined) throw new Error(`${scenario} has no founding colony`);
  const sp = c.runtime?.species[c.runtime.scenario.speciesIndex];
  if (sp === undefined) throw new Error('no species');
  const ants = c.sim.world.ants;
  const cols = ants.cols;
  const v: Record<string, number | null> = {};
  for (const b of FOUNDING_BANDS) v[b.id] = null;
  let firstNanitic = -1;
  let sugarLeft: number | null = null;
  let proteinLeft: number | null = null;
  let adults: number | null = null;
  let starved = 0;
  const limit = days * DAY;
  let stop = limit;
  while (c.sim.nextTick < stop) {
    c.sim.step();
    const t = c.sim.nextTick;
    if (firstNanitic < 0 && f.nanitics(0) > 0) firstNanitic = t;
    if (f.state(0) === FoundingState.OPEN && sugarLeft === null) {
      // the queen at the opening
      for (let i = 0; i < ants.hwm; i++)
        if (((cols.flags[i] as number) & Flag.ALIVE) !== 0 && cols.kind[i] === Kind.QUEEN) {
          sugarLeft =
            ((cols.reserve[i] as number) + (cols.crop[i] as number)) / sp.founding.reserveNg;
          proteinLeft = (cols.broodFed[i] as number) / sp.founding.proteinNg;
        }
      stop = Math.min(limit, t + DAY);
    }
    if (f.ended(0)) break;
  }
  const open = f.state(0) === FoundingState.OPEN;
  if (open) {
    let n = 0;
    for (let i = 0; i < ants.hwm; i++)
      if (((cols.flags[i] as number) & Flag.ALIVE) !== 0 && cols.kind[i] === Kind.WORKER) n++;
    adults = n;
  }
  // a queen's corpse keeps her size column; the adult starvation counter also holds workers
  const queenSize = sizeTenthMm(sp.queen.size005Mm);
  for (let i = 0; i < ants.hwm; i++)
    if (
      ((cols.flags[i] as number) & Flag.ALIVE) !== 0 &&
      cols.kind[i] === Kind.CORPSE &&
      cols.deathCause[i] === DeathCause.STARVATION &&
      cols.size[i] === queenSize
    )
      starved++;
  const adultStarved = c.living?.book.deaths.adultCum[DeathCause.STARVATION] ?? 0;
  v['F1'] = open ? 1 : 0;
  const sealed = f.sealedTick(0);
  if (sealed > 0) v['F2'] = round4(sealed / DAY);
  if (sealed > 0 && firstNanitic > 0) v['F3'] = round4((firstNanitic - sealed) / DAY);
  if (open) {
    v['F4'] = f.nanitics(0);
    v['F4a'] = adults;
    v['F5'] = round4((f.openTick(0) - sealed) / DAY);
    v['F6s'] = sugarLeft === null ? null : round4(sugarLeft);
    v['F6p'] = proteinLeft === null ? null : round4(proteinLeft);
  }
  v['F6q'] = starved;
  v['F6w'] = adultStarved - starved;
  return {
    seed,
    values: v,
    endedCause: f.ended(0) ? f.endCause(0) : null,
    state: f.state(0),
  };
}

export interface FoundingOptions {
  scenario: string;
  seeds: number;
  days: number;
  gate?: boolean;
}

export interface FoundingReport {
  scenario: string;
  seeds: number;
  days: number;
  seedMeasures: FoundingSeed[];
  rows: { band: Band; values: (number | null)[]; judgement: Judgement }[];
}

export function buildFoundingReport(
  o: FoundingOptions,
  measures: readonly FoundingSeed[],
): { code: number; report: FoundingReport } {
  const sorted = [...measures].sort((a, b) => a.seed - b.seed);
  const rows = FOUNDING_BANDS.map((b) => {
    const values = sorted.map((m) => m.values[b.id] ?? null);
    return { band: b, values, judgement: judge(b, values) };
  });
  const failed = rows.some((r) => r.judgement.pass === false);
  return {
    code: o.gate === true && failed ? 1 : 0,
    report: { scenario: o.scenario, seeds: o.seeds, days: o.days, seedMeasures: sorted, rows },
  };
}

export function foundingCommand(o: FoundingOptions): { code: number; report: FoundingReport } {
  const measures: FoundingSeed[] = [];
  for (let seed = 1; seed <= o.seeds; seed++)
    measures.push(measureFoundingSeed(o.scenario, seed, o.days));
  return buildFoundingReport(o, measures);
}

const range = (lo: number, hi: number): string => (lo === hi ? `= ${lo}` : `${lo} - ${hi}`);

export function formatFounding(r: FoundingReport): string {
  const open = r.seedMeasures.filter((m) => m.state === FoundingState.OPEN).length;
  const lost = r.seedMeasures.filter((m) => m.endedCause !== null);
  const lines = [
    `founding ${r.scenario}: ${r.seeds} seeds, up to ${r.days} game days; ${open} reached OPEN`,
    lost.length === 0
      ? '  no run ended'
      : `  runs ended: ${lost.map((m) => `seed ${m.seed} (cause ${m.endedCause})`).join(', ')}`,
    `  ${'id'.padEnd(4)} ${'measure'.padEnd(72)} ${'median'.padStart(8)} ${'band'.padEnd(11)} ${'wide'.padEnd(11)} in wide  result`,
  ];
  for (const { band: b, judgement: j } of r.rows) {
    const median = j.median === null ? 'n/a' : String(j.median);
    const wide = b.wideLo === undefined ? '-' : range(b.wideLo, b.wideHi as number);
    const inWide = j.n === 0 ? '-' : `${j.inWide}/${j.n}`;
    const result = j.pass === null ? (j.n === 0 ? 'n/a' : 'info') : j.pass ? 'pass' : 'FAIL';
    lines.push(
      `  ${b.id.padEnd(4)} ${b.label.padEnd(72)} ${median.padStart(8)} ${range(b.lo, b.hi).padEnd(11)} ${wide.padEnd(11)} ${inWide.padEnd(7)} ${result}`,
    );
  }
  return `${lines.join('\n')}\n`;
}
