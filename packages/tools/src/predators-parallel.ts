/**
 * Parallel `fm predators` (CLI only): one child process of this same CLI (`fm predators-seed`) per
 * run, `jobs` at a time; each prints its `PredatorSeed` as JSON. A run does not depend on the
 * others, so the report equals the sequential one.
 */
import { spawn } from 'node:child_process';
import type { PredatorSeed, SeedRunner } from './predators-report.ts';

export const runSeedChild: SeedRunner = (scenario, seed, days, predators, tenX) =>
  new Promise((resolve, reject) => {
    const script = process.argv[1];
    if (script === undefined) {
      reject(new Error('cannot find the CLI entry point'));
      return;
    }
    const child = spawn(
      process.execPath,
      [
        ...process.execArgv,
        script,
        'predators-seed',
        scenario,
        '--seed',
        String(seed),
        '--days',
        String(days),
        '--predators',
        predators ? 'on' : 'off',
        ...(tenX ? ['--ten-x', 'true'] : []),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) reject(new Error(`seed job ${scenario}/${seed} exited with ${code}`));
      else resolve(JSON.parse(out) as PredatorSeed);
    });
  });
