/**
 * `fm` headless CLI skeleton. Run with `pnpm fm <command>` (tsx).
 *
 *   fm run [--scenario ID] --seed N --ticks N [--ants N] [--capacity N]
 *          [--script intents.json] [--log out.flg]
 *   fm replay <log.flg>
 *   fm emergence <group> [--seeds N] [--warmup N] [--measure N] [--jobs N] [--no-controls]
  fm emergence-env [--seeds N] [--warmup N] [--measure N] [--workers N]   shortest-path traffic share on garden terrain against a flat control (report only, ADR-012)
 *   fm first-delivery <scenario> [--seeds N] [--max-s N] [--ants N]
  fm bench <scenario> [--ants 5000,20000] [--ticks N] [--warmup N] [--gate] [--max-ms N]
 *   fm colony <living-scenario> [--seeds N] [--days D] [--jobs N] [--gate]   exit-test bands of ADR-008 k
 *   fm disease-bands [--seeds N] [--no-d2] [--no-d3b] [--gate]   disease bands D2 (corpse room), D3 (grooming pulse) and report-only D3b (numbers file 14.2, 15.4)
 *   fm founding [scenario] [--seeds N] [--days D] [--gate]   founding bands F1-F6 of the M2 numbers file
 *   fm nest [scenario] [--seeds N] [--days D] [--jobs N] [--save-seeds K] [--gate]   year bands F7-F16, F10 conservation, save-continue over a year
 *   fm nest-rain [scenario] [--seeds N] [--days D] [--jobs N] [--gate]   rain bands F12, F12b and A3 on m2-nest
 *   fm budget [living-scenario]   exits 1 when the forager share needed exceeds the share available
 *   fm bench-pair <baseline> <variant> [--ants N] [--rounds N] [--warmup N] [--ticks N] [--rain]   paired ABBA delta of two bench scenarios, median of rounds, with the load average
  fm terrain <env-scenario> [--seed N] [--pgm out]   terrain digest, statistics and the heavy-storm numbers of a biome (ADR-012)
 *   fm data-report                review list from the sources and verify flags
 *
 * `replay` prints the final hash; it exits 0 when every checkpoint and the end hash match, 1 on the first mismatch, 2 on bad input.
 * The FLG1 header (version 2) stores the seed, data hash, scenario id, capacity and initial ant
 * count, so `replay` needs nothing but the file. `run --log out.flg` also writes `out.flg.json`
 * (a human-readable summary, not read by `replay`).
 * `emergence` exits 0 when the gate passes, 1 when not. `bench` exits 1 only with `--gate`
 * when the 20,000-ant mean tick is over `--max-ms` (default 10; CI runners use 25).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  BENCH_THRESHOLD_ANTS,
  BENCH_THRESHOLD_MS,
  formatBench,
  runBench,
  runPair,
} from './bench.ts';
import { loadavg } from 'node:os';
import { getScenario } from '@formicarium/data';
import { budgetCommand } from './budget.ts';
import { colonyCommand, formatColony, measureSeed } from './colony.ts';
import { runColonyParallel } from './colony-parallel.ts';
import {
  PREDATOR_WORLDS,
  formatPredatorsReport,
  measurePredatorSeed,
  runPredators,
  runSeedHere,
} from './predators-report.ts';
import { runSeedChild } from './predators-parallel.ts';
import { foundingCommand, formatFounding } from './founding.ts';
import { formatNestRain, measureNestSeed, nestRainCommand } from './nest.ts';
import { runNestRainParallel, runYearParallel } from './nest-parallel.ts';
import { formatYear, measureYearSeed, yearCommand } from './nest-year.ts';
import { formatWar, runWarSeed, warCommand } from './war.ts';
import { runWarParallel } from './war-parallel.ts';
import { formatDiseaseBands, runD2, runD3, runD3b } from './disease-bands.ts';
import { dataReportCommand } from './data-report.ts';
import { formatEmergence, noTrailTuning, runEmergence, runSeed } from './emergence.ts';
import { runEmergenceParallel } from './emergence-parallel.ts';
import { formatEnvEmergence, runEnvEmergence } from './emergence-env.ts';
import { deliveryTimes, formatDelivery } from './first-delivery.ts';
import { parseScript, replayCommand, runCommand } from './run.ts';
import { continueCommand } from './load.ts';
import { replayWithBase } from './replay.ts';
import { saveCommand } from './save.ts';
import { terrainCommand } from './terrain.ts';

const USAGE = `usage:
  fm run [--scenario ID] --seed N --ticks N [--ants N] [--capacity N] [--script intents.json] [--log out.flg]
  fm replay <log.flg> [--base file.fmsave]
  fm save [--scenario ID] --seed N --ticks N --out file.fmsave [--ants N] [--capacity N] [--script intents.json] [--continue-ticks N]
  fm load <file.fmsave> [--continue N] [--log out.flg]
  fm emergence <group> [--seeds N] [--warmup N] [--measure N] [--jobs N] [--no-controls]
  fm bench <scenario> [--ants 5000,20000] [--ticks N] [--warmup N] [--gate] [--max-ms N] [--gate-ants N] [--reduced-detail [--focus cx0,cy0,cx1,cy1]]
  fm colony <living-scenario> [--seeds N] [--days D] [--jobs N] [--gate]   M1 exit-test measurements (ADR-008 k)
  fm founding [scenario] [--seeds N] [--days D] [--gate]   M2 founding bands F1 to F6 (ADR-006 section 8)
  fm nest [scenario] [--seeds N] [--days D] [--jobs N] [--save-seeds K] [--gate]   M2 year bands F7-F16, grain conservation, save-continue over a year (numbers file 9)
  fm nest-rain [scenario] [--seeds N] [--days D] [--jobs N] [--gate]   M2 rain bands F12, F12b, A3 (numbers file 9, 15.3)
  fm predators [--scenario ID,..] [--seeds N] [--game-days D] [--jobs N] [--pr7-seeds N] [--pr7-days D] [--json] [--gate]   predator bands PR1-PR4, PR6, PR7, flag on against off
  fm war <watch-scenario> [--seeds N] [--jobs N] [--gate] [--json] [--mirror]   two-colony war win rates and gates (ADR-011)
  fm disease-bands [--seeds N] [--no-d2] [--no-d3b] [--gate]   disease bands D2 (corpse room), D3 (grooming pulse) and report-only D3b (numbers file 14.2, 15.4)
  fm budget [living-scenario]   forager share needed against available (exit 1 on failure)
  fm bench-pair <baseline> <variant> [--ants N] [--rounds N] [--warmup N] [--ticks N] [--rain] [--baseline-no-terrain] [--predators on]   paired ABBA delta of two bench scenarios (median of the rounds, load average printed)
  fm terrain <env-scenario> [--seed N] [--pgm out]   ENV terrain digest, statistics and heavy-storm puddle numbers (ADR-012)
  fm data-report                myrmecologist review list from the sources and verify flags
`;

class UsageError extends Error {}

const BOOLEAN_FLAGS = new Set([
  'gate',
  'save-continue',
  'no-trail',
  'no-controls',
  'no-d2',
  'no-d3b',
  'json',
  'mirror',
  'reduced-detail',
  'rain',
  'no-terrain',
  'baseline-no-terrain',
]);

interface Parsed {
  positional: string[];
  flags: Map<string, string>;
}

function parse(args: readonly string[]): Parsed {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a.startsWith('--')) {
      const value = args[i + 1];
      if (BOOLEAN_FLAGS.has(a.slice(2))) {
        flags.set(a.slice(2), 'true');
        continue;
      }
      if (value === undefined) throw new UsageError(`${a} needs a value`);
      flags.set(a.slice(2), value);
      i++;
    } else positional.push(a);
  }
  return { positional, flags };
}

/** `--focus cx0,cy0,cx1,cy1`: chunk rectangle (128 cm chunks) of the near area at 10x. */
function focusFlag(raw: string): [number, number, number, number] {
  const parts = raw.split(',');
  if (parts.length !== 4 || !parts.every((v) => /^\d+$/.test(v)))
    throw new UsageError('--focus must be cx0,cy0,cx1,cy1 (chunk indexes)');
  return parts.map(Number) as [number, number, number, number];
}

function intFlag(flags: Map<string, string>, name: string, fallback?: number): number {
  const raw = flags.get(name);
  if (raw === undefined) {
    if (fallback === undefined) throw new UsageError(`--${name} is required`);
    return fallback;
  }
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n))
    throw new UsageError(`--${name} must be a non-negative integer`);
  return n;
}

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

/** `--predators on|off` (default off): the run's world flag (ADR-015). */
function predatorsFlag(flags: Map<string, string>): boolean {
  const v = flags.get('predators');
  if (v === undefined || v === 'off') return false;
  if (v === 'on') return true;
  throw new UsageError('--predators must be on or off');
}

function optInt(flags: Map<string, string>, name: string): number | undefined {
  return flags.has(name) ? intFlag(flags, name) : undefined;
}

/** Summary written next to a log (informational). */
interface Sidecar {
  scenario: string;
  capacity: number;
  antCount: number;
  seed: number;
  ticks: number;
  finalHash: string;
  /** Present (true) only for a run with the predators flag. */
  predators: boolean;
}

export function main(args: readonly string[], io: Io): number | Promise<number> {
  try {
    const [command, ...rest] = args;
    const { positional, flags } = parse(rest);
    if (command === 'run') {
      const scriptPath = flags.get('script');
      const script =
        scriptPath === undefined ? [] : parseScript(JSON.parse(readFileSync(scriptPath, 'utf8')));
      const scenario = flags.get('scenario') ?? 'trail-toy';
      const capacity = optInt(flags, 'capacity');
      const antCount = optInt(flags, 'ants');
      const seed = intFlag(flags, 'seed');
      const ticks = intFlag(flags, 'ticks');
      const predators = predatorsFlag(flags);
      const result = runCommand({
        scenario,
        seed,
        ticks,
        script,
        ...(predators ? { predators } : {}),
        ...(capacity === undefined ? {} : { capacity }),
        ...(antCount === undefined ? {} : { antCount }),
      });
      for (const line of result.lines) io.out(`${line}\n`);
      const logPath = flags.get('log');
      if (logPath !== undefined) {
        writeFileSync(logPath, result.log);
        const finalHash = (result.lines.at(-1) ?? '').split(' ')[2] ?? '';
        const sidecar: Partial<Sidecar> = { scenario, seed, ticks, finalHash };
        if (predators) sidecar.predators = true;
        if (capacity !== undefined) sidecar.capacity = capacity;
        if (antCount !== undefined) sidecar.antCount = antCount;
        writeFileSync(`${logPath}.json`, `${JSON.stringify(sidecar, null, 2)}\n`);
      }
      return 0;
    }
    if (command === 'save') {
      const outPath = flags.get('out');
      if (outPath === undefined) throw new UsageError('save needs --out file.fmsave');
      const scriptPath = flags.get('script');
      const script =
        scriptPath === undefined ? [] : parseScript(JSON.parse(readFileSync(scriptPath, 'utf8')));
      const capacity = optInt(flags, 'capacity');
      const antCount = optInt(flags, 'ants');
      const continueTicks = optInt(flags, 'continue-ticks');
      const maxLog = optInt(flags, 'max-log-bytes');
      const savePredators = predatorsFlag(flags);
      const result = saveCommand({
        scenario: flags.get('scenario') ?? 'trail-toy',
        ...(savePredators ? { predators: true } : {}),
        seed: intFlag(flags, 'seed'),
        ticks: intFlag(flags, 'ticks'),
        script,
        ...(capacity === undefined ? {} : { capacity }),
        ...(antCount === undefined ? {} : { antCount }),
        ...(continueTicks === undefined ? {} : { continueTicks }),
        ...(maxLog === undefined ? {} : { maxEmbeddedLogBytes: maxLog }),
      });
      writeFileSync(outPath, result.file);
      if (continueTicks !== undefined)
        writeFileSync(`${outPath}.json`, `${JSON.stringify(result.sidecar, null, 2)}\n`);
      for (const line of result.lines) io.out(`${line}\n`);
      return 0;
    }
    if (command === 'load') {
      const [file] = positional;
      if (file === undefined) throw new UsageError('load needs a .fmsave file');
      const outcome = continueCommand(
        new Uint8Array(readFileSync(file)),
        intFlag(flags, 'continue', 0),
      );
      for (const line of outcome.lines) io.out(`${line}\n`);
      const logPath = flags.get('log');
      if (logPath !== undefined && outcome.log !== null) writeFileSync(logPath, outcome.log);
      return outcome.code;
    }
    if (command === 'replay') {
      const [file] = positional;
      if (file === undefined) throw new UsageError('replay needs a log file');
      const basePath = flags.get('base');
      const logBytes = new Uint8Array(readFileSync(file));
      const outcome =
        basePath === undefined
          ? replayCommand(logBytes)
          : replayWithBase(logBytes, new Uint8Array(readFileSync(basePath)));
      for (const line of outcome.lines) io.out(`${line}\n`);
      return outcome.code;
    }
    if (command === 'emergence') {
      const [group] = positional;
      if (group === undefined) throw new UsageError('emergence needs a group, e.g. two-sources');
      const options = {
        group,
        seeds: intFlag(flags, 'seeds', 20),
        warmupTicks: intFlag(flags, 'warmup', 3000),
        measureTicks: intFlag(flags, 'measure', 3000),
        controls: !flags.has('no-controls'),
      };
      const jobs = intFlag(flags, 'jobs', 1);
      if (jobs <= 1) {
        const r = runEmergence(options);
        io.out(formatEmergence(r));
        return r.ok ? 0 : 1;
      }
      return runEmergenceParallel(options, jobs).then((r) => {
        io.out(formatEmergence(r));
        return r.ok ? 0 : 1;
      });
    }
    if (command === 'emergence-env') {
      io.out(
        formatEnvEmergence(
          runEnvEmergence({
            seeds: intFlag(flags, 'seeds', 10),
            warmupTicks: intFlag(flags, 'warmup', 3000),
            measureTicks: intFlag(flags, 'measure', 3000),
            workers: intFlag(flags, 'workers', 600),
          }),
        ),
      );
      return 0;
    }
    if (command === 'emergence-seed') {
      // internal: one (layout, seed) job of `emergence --jobs N`; prints JSON
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('emergence-seed needs a scenario');
      const r = runSeed(
        getScenario(scenario),
        intFlag(flags, 'seed'),
        intFlag(flags, 'warmup', 3000),
        intFlag(flags, 'measure', 3000),
        flags.has('no-trail') ? noTrailTuning() : undefined,
      );
      io.out(JSON.stringify(r));
      return 0;
    }
    if (command === 'first-delivery') {
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('first-delivery needs a scenario');
      const ants = optInt(flags, 'ants');
      const rows = [];
      for (let seed = 1; seed <= intFlag(flags, 'seeds', 20); seed++)
        rows.push(deliveryTimes(scenario, seed, intFlag(flags, 'max-s', 1200), ants));
      io.out(formatDelivery(scenario, rows));
      return 0;
    }
    if (command === 'disease-bands') {
      const seeds = intFlag(flags, 'seeds', 20);
      const d3 = runD3(seeds);
      const d2 = flags.has('no-d2') ? null : runD2(seeds);
      const d3b = flags.has('no-d3b') ? null : runD3b(Math.min(seeds, 5), d2 ?? undefined);
      io.out(formatDiseaseBands(d3, d3b, d2));
      return flags.has('gate') && (!d3.pass || (d2 !== null && !d2.pass)) ? 1 : 0;
    }
    if (command === 'colony') {
      const [scenario] = positional;
      if (scenario === undefined)
        throw new UsageError('colony needs a living scenario, e.g. m1-colony');
      const options = {
        scenario,
        seeds: intFlag(flags, 'seeds', 1),
        days: intFlag(flags, 'days', 12),
        gate: flags.has('gate'),
      };
      const jobs = intFlag(flags, 'jobs', 1);
      if (jobs <= 1) {
        const out = colonyCommand(options);
        io.out(formatColony(out.report));
        return out.code;
      }
      getScenario(scenario); // fail early on an unknown id, before spawning
      return runColonyParallel(options, jobs).then((out) => {
        io.out(formatColony(out.report));
        return out.code;
      });
    }
    if (command === 'founding') {
      const out = foundingCommand({
        scenario: positional[0] ?? 'm2-founding',
        seeds: intFlag(flags, 'seeds', 20),
        days: intFlag(flags, 'days', 8),
        gate: flags.has('gate'),
      });
      io.out(formatFounding(out.report));
      return out.code;
    }
    if (command === 'nest') {
      const options = {
        scenario: positional[0] ?? 'm2-nest',
        seeds: intFlag(flags, 'seeds', 20),
        days: intFlag(flags, 'days', 28),
        gate: flags.has('gate'),
        saveSeeds: intFlag(flags, 'save-seeds', 3),
      };
      getScenario(options.scenario); // fail early on an unknown id, before spawning
      const jobs = intFlag(flags, 'jobs', 1);
      if (jobs <= 1) {
        const out = yearCommand(options);
        io.out(formatYear(out.report));
        return out.code;
      }
      return runYearParallel(options, jobs).then((out) => {
        io.out(formatYear(out.report));
        return out.code;
      });
    }
    if (command === 'year-seed') {
      // internal: one seed of `nest --jobs N`; prints the YearSeed as JSON
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('year-seed needs a scenario');
      io.out(
        JSON.stringify(
          measureYearSeed(scenario, intFlag(flags, 'seed'), intFlag(flags, 'days', 28), {
            saveContinue: flags.has('save-continue'),
          }),
        ),
      );
      return 0;
    }
    if (command === 'nest-rain') {
      const options = {
        scenario: positional[0] ?? 'm2-nest',
        seeds: intFlag(flags, 'seeds', 20),
        days: intFlag(flags, 'days', 28),
        gate: flags.has('gate'),
      };
      getScenario(options.scenario); // fail early on an unknown id, before spawning
      const jobs = intFlag(flags, 'jobs', 1);
      if (jobs <= 1) {
        const out = nestRainCommand(options);
        io.out(formatNestRain(out.report));
        return out.code;
      }
      return runNestRainParallel(options, jobs).then((out) => {
        io.out(formatNestRain(out.report));
        return out.code;
      });
    }
    if (command === 'nest-seed') {
      // internal: one seed of `nest-rain --jobs N`; prints the NestSeed as JSON
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('nest-seed needs a scenario');
      io.out(
        JSON.stringify(
          measureNestSeed(scenario, intFlag(flags, 'seed'), intFlag(flags, 'days', 28)),
        ),
      );
      return 0;
    }
    if (command === 'predators-seed') {
      // internal: one run of `predators --jobs N`; prints the PredatorSeed as JSON
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('predators-seed needs a scenario');
      io.out(
        JSON.stringify(
          measurePredatorSeed(
            scenario,
            intFlag(flags, 'seed'),
            intFlag(flags, 'days', 28),
            predatorsFlag(flags),
            flags.get('ten-x') === 'true',
          ),
        ),
      );
      return 0;
    }
    if (command === 'predators') {
      const list = flags.get('scenario');
      const scenarios = list === undefined ? [...PREDATOR_WORLDS] : list.split(',');
      for (const id of scenarios) getScenario(id); // fail early on an unknown id
      const jobs = intFlag(flags, 'jobs', 1);
      const options = {
        scenarios,
        seeds: intFlag(flags, 'seeds', 20),
        days: intFlag(flags, 'game-days', 28),
        pr7Seeds: intFlag(flags, 'pr7-seeds', 0),
        pr7Days: intFlag(flags, 'pr7-days', 7),
        jobs,
      };
      return runPredators(options, jobs > 1 ? runSeedChild : runSeedHere).then((report) => {
        if (flags.has('json')) io.out(`${JSON.stringify(report, null, 2)}\n`);
        else for (const line of formatPredatorsReport(report)) io.out(`${line}\n`);
        return flags.has('gate') && !report.pass ? 1 : 0;
      });
    }
    if (command === 'colony-seed') {
      // internal: one seed of `colony --jobs N`; prints the SeedMeasure as JSON
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('colony-seed needs a scenario');
      io.out(
        JSON.stringify(measureSeed(scenario, intFlag(flags, 'seed'), intFlag(flags, 'days', 12))),
      );
      return 0;
    }
    if (command === 'war') {
      const [scenario] = positional;
      if (scenario === undefined)
        throw new UsageError('war needs a watch scenario, e.g. war-symmetric-watch');
      getScenario(scenario); // fail early on an unknown id
      const options = {
        scenario,
        seeds: intFlag(flags, 'seeds', 20),
        gate: flags.has('gate'),
        mirror: flags.has('mirror'),
      };
      const jobs = intFlag(flags, 'jobs', 1);
      const show = (r: ReturnType<typeof warCommand>): number => {
        io.out(
          flags.has('json') ? `${JSON.stringify(r.summary)}\n` : formatWar(r.summary, r.gates),
        );
        return r.code;
      };
      if (jobs <= 1) return show(warCommand(options));
      return runWarParallel(options, jobs).then(show);
    }
    if (command === 'war-seed') {
      // internal: one seed of `war --jobs N`; prints the WarSeedResult as JSON
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('war-seed needs a scenario');
      io.out(
        JSON.stringify(
          runWarSeed(scenario, intFlag(flags, 'seed'), undefined, undefined, flags.has('mirror')),
        ),
      );
      return 0;
    }
    if (command === 'budget') {
      const outcome = budgetCommand(positional);
      for (const line of outcome.lines) io.out(`${line}\n`);
      return outcome.code;
    }
    if (command === 'bench-pair') {
      const [baseline, variant] = positional;
      if (baseline === undefined || variant === undefined)
        throw new UsageError(
          'bench-pair needs two scenarios, e.g. bench-20k-nest bench-20k-terrain',
        );
      const load = (): string =>
        loadavg()
          .map((v) => v.toFixed(2))
          .join(' ');
      io.out(`load average before: ${load()}\n`);
      const r = runPair(
        {
          baseline,
          variant,
          ants: intFlag(flags, 'ants', 20_000),
          rounds: intFlag(flags, 'rounds', 3),
          warmupTicks: intFlag(flags, 'warmup', 1500),
          measureTicks: intFlag(flags, 'ticks', 1000),
          rain: flags.has('rain'),
          baselineNoTerrain: flags.has('baseline-no-terrain'),
          variantPredators: predatorsFlag(flags),
        },
        (line) => io.out(`${line}\n`),
      );
      io.out(
        `median over ${r.rounds.length} ABBA rounds: ${baseline} ${r.medianBaselineMs.toFixed(3)} ms, ${variant} ${r.medianVariantMs.toFixed(3)} ms, delta ${r.medianDeltaMs.toFixed(3)} ms; worst tick ${r.worstVariantMs.toFixed(2)} ms (baseline ${r.worstBaselineMs.toFixed(2)} ms)${flags.has('rain') ? ' with the rain forced on' : ''}\n`,
      );
      io.out(
        `median phase deltas (ms): ${Object.entries(r.medianPhaseDeltaMs)
          .map(([k, v]) => `${k} ${v.toFixed(3)}`)
          .join(', ')}\n`,
      );
      io.out(`load average after: ${load()}\n`);
      return 0;
    }
    if (command === 'terrain') {
      const [scenario] = positional;
      if (scenario === undefined)
        throw new UsageError('terrain needs an env scenario, e.g. env-garden');
      const outcome = terrainCommand(scenario, intFlag(flags, 'seed', 1), flags.get('pgm'));
      for (const line of outcome.lines) io.out(`${line}\n`);
      return outcome.code;
    }
    if (command === 'data-report') {
      const outcome = dataReportCommand(positional);
      for (const line of outcome.lines) io.out(`${line}\n`);
      return outcome.code;
    }
    if (command === 'bench') {
      const [scenario] = positional;
      if (scenario === undefined) throw new UsageError('bench needs a scenario, e.g. bench-20k');
      const counts = (flags.get('ants') ?? '5000,20000').split(',').map((v) => {
        if (!/^\d+$/.test(v)) throw new UsageError('--ants must be a comma list of integers');
        return Number(v);
      });
      const r = runBench({
        scenario,
        antCounts: counts,
        warmupTicks: intFlag(flags, 'warmup', 1500),
        measureTicks: intFlag(flags, 'ticks', 1000),
        reducedDetail: flags.has('reduced-detail'),
        ...(flags.has('rain') ? { rain: true } : {}),
        ...(flags.has('no-terrain') ? { noTerrain: true } : {}),
        ...(predatorsFlag(flags) ? { predators: true } : {}),
        ...(flags.has('focus') ? { focus: focusFlag(flags.get('focus') as string) } : {}),
      });
      io.out(formatBench(r));
      const big = r.runs.find((x) => x.ants >= intFlag(flags, 'gate-ants', BENCH_THRESHOLD_ANTS));
      const maxMs = intFlag(flags, 'max-ms', BENCH_THRESHOLD_MS);
      if (flags.has('gate') && big !== undefined && big.meanMs > maxMs) {
        io.out(
          `GATE FAILED: ${big.meanMs.toFixed(2)} ms mean at ${big.ants} ants is over the ${maxMs} ms limit\n`,
        );
        return 1;
      }
      return 0;
    }
    throw new UsageError(command === undefined ? 'missing command' : `unknown command ${command}`);
  } catch (error) {
    if (error instanceof UsageError || error instanceof SyntaxError) {
      io.err(`${error.message}\n${USAGE}`);
      return 2;
    }
    io.err(`${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void Promise.resolve(
    main(process.argv.slice(2), {
      out: (t) => void process.stdout.write(t),
      err: (t) => void process.stderr.write(t),
    }),
  ).then((code) => {
    process.exitCode = code;
  });
}
