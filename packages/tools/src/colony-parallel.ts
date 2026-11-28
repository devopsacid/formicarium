/**
 * Parallel `fm colony` (CLI only; tests use the sequential path). One child process of this same
 * CLI (`fm colony-seed`) per seed, `jobs` at a time; each prints its `SeedMeasure` as JSON. The
 * measurement of a seed does not depend on the others, so the report equals the sequential one.
 */
import { spawn } from 'node:child_process';
import {
  buildColonyReport,
  type ColonyOptions,
  type ColonyReport,
  type SeedMeasure,
} from './colony.ts';

function runJob(scenario: string, seed: number, days: number): Promise<SeedMeasure> {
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
        'colony-seed',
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
      else resolve(JSON.parse(out) as SeedMeasure);
    });
  });
}

export async function runColonyParallel(
  o: ColonyOptions,
  jobs: number,
): Promise<{ code: number; report: ColonyReport }> {
  const results: SeedMeasure[] = [];
  let next = 1;
  async function lane(): Promise<void> {
    for (let seed = next++; seed <= o.seeds; seed = next++)
      results.push(await runJob(o.scenario, seed, o.days));
  }
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => lane()));
  return buildColonyReport(o, results);
}
