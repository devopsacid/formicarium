/**
 * Parallel `fm nest-rain` (CLI only; tests use the sequential path). One child process of this
 * same CLI (`fm nest-seed`) per seed, `jobs` at a time; each prints its `NestSeed` as JSON. The
 * measurement of a seed does not depend on the others, so the report equals the sequential one.
 */
import { spawn } from 'node:child_process';
import { buildNestRainReport, type NestRainOptions, type NestSeed } from './nest.ts';

function runJob(scenario: string, seed: number, days: number): Promise<NestSeed> {
  return new Promise((resolve, reject) => {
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
        'nest-seed',
        scenario,
        '--seed',
        String(seed),
        '--days',
        String(days),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) reject(new Error(`seed job ${scenario}/${seed} exited with ${code}`));
      else resolve(JSON.parse(out) as NestSeed);
    });
  });
}

export async function runNestRainParallel(o: NestRainOptions, jobs: number) {
  const results: NestSeed[] = [];
  let next = 1;
  async function lane(): Promise<void> {
    for (let seed = next++; seed <= o.seeds; seed = next++)
      results.push(await runJob(o.scenario, seed, o.days));
  }
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => lane()));
  return buildNestRainReport(o, results);
}
