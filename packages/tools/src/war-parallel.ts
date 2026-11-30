/**
 * Parallel `fm war` (CLI only): one child process of this same CLI (`fm war-seed`) per seed,
 * `jobs` at a time, each printing its `WarSeedResult` as JSON. A seed does not depend on the
 * others, so the report equals the sequential one.
 */
import { spawn } from 'node:child_process';
import { finishWar, type WarOptions, type WarSeedResult } from './war.ts';

function runJob(scenario: string, seed: number, mirror: boolean): Promise<WarSeedResult> {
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
        'war-seed',
        scenario,
        '--seed',
        String(seed),
        ...(mirror ? ['--mirror'] : []),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) reject(new Error(`seed job ${scenario}/${seed} exited with ${code}`));
      else resolve(JSON.parse(out) as WarSeedResult);
    });
  });
}

export async function runWarParallel(o: WarOptions, jobs: number) {
  const rows: WarSeedResult[] = [];
  let next = 1;
  async function lane(): Promise<void> {
    for (let seed = next++; seed <= o.seeds; seed = next++)
      rows.push(await runJob(o.scenario, seed, o.mirror === true));
  }
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => lane()));
  return finishWar(o, rows);
}
