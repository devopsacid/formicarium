/**
 * `fm` headless CLI skeleton. Run with `pnpm fm <command>` (tsx).
 *
 *   fm run --seed N --ticks N [--ants N] [--capacity N] [--script intents.json] [--log out.flg]
 *   fm replay <log.flg> [--ants N] [--capacity N]
 *
 * `replay` exits 0 when every checkpoint matches, 1 on the first mismatch, 2 on bad input.
 * The scenario flags (`--ants`, `--capacity`) must equal those used by `run`: the FLG1 header
 * stores the seed and versions but not the scenario.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseScript, replayCommand, runCommand } from './run.ts';

const USAGE = `usage:
  fm run --seed N --ticks N [--ants N] [--capacity N] [--script intents.json] [--log out.flg]
  fm replay <log.flg> [--ants N] [--capacity N]
`;

class UsageError extends Error {}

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
      if (value === undefined) throw new UsageError(`${a} needs a value`);
      flags.set(a.slice(2), value);
      i++;
    } else positional.push(a);
  }
  return { positional, flags };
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

export function main(args: readonly string[], io: Io): number {
  try {
    const [command, ...rest] = args;
    const { positional, flags } = parse(rest);
    const scenario = {
      capacity: intFlag(flags, 'capacity', 32_768),
      ants: intFlag(flags, 'ants', 1000),
    };
    if (command === 'run') {
      const scriptPath = flags.get('script');
      const script =
        scriptPath === undefined ? [] : parseScript(JSON.parse(readFileSync(scriptPath, 'utf8')));
      const result = runCommand({
        ...scenario,
        seed: intFlag(flags, 'seed'),
        ticks: intFlag(flags, 'ticks'),
        script,
      });
      for (const line of result.lines) io.out(`${line}\n`);
      const logPath = flags.get('log');
      if (logPath !== undefined) writeFileSync(logPath, result.log);
      return 0;
    }
    if (command === 'replay') {
      const [file] = positional;
      if (file === undefined) throw new UsageError('replay needs a log file');
      const outcome = replayCommand(new Uint8Array(readFileSync(file)), scenario);
      for (const line of outcome.lines) io.out(`${line}\n`);
      return outcome.code;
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
  process.exitCode = main(process.argv.slice(2), {
    out: (t) => void process.stdout.write(t),
    err: (t) => void process.stderr.write(t),
  });
}
