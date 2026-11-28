/**
 * Parallel emergence run (CLI only; tests use the sequential path). Each (layout, seed) runs in
 * a child process of this same CLI (`fm emergence-seed`), which inherits the TypeScript loader
 * flags of the parent.
 */
import { spawn } from 'node:child_process';
import {
  finish,
  groupScenarios,
  summarise,
  type EmergenceOptions,
  type EmergenceResult,
  type SeedResult,
} from './emergence.ts';

function runJob(scenario: string, seed: number, o: EmergenceOptions): Promise<SeedResult> {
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
        'emergence-seed',
        scenario,
        '--seed',
        String(seed),
        '--warmup',
        String(o.warmupTicks),
        '--measure',
        String(o.measureTicks),
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) reject(new Error(`seed job ${scenario}/${seed} exited with ${code}`));
      else resolve(JSON.parse(out) as SeedResult);
    });
  });
}

export async function runEmergenceParallel(
  options: EmergenceOptions,
  jobs: number,
  onProgress?: (done: number, total: number) => void,
): Promise<EmergenceResult> {
  const scenarios = groupScenarios(options.group);
  const queue: { layout: number; seed: number }[] = [];
  for (let l = 0; l < scenarios.length; l++)
    for (let seed = 1; seed <= options.seeds; seed++) queue.push({ layout: l, seed });
  const results: SeedResult[][] = scenarios.map(() => []);
  let next = 0;
  let done = 0;
  async function lane(): Promise<void> {
    for (let job = queue[next++]; job !== undefined; job = queue[next++]) {
      const sc = scenarios[job.layout] as { id: string };
      const r = await runJob(sc.id, job.seed, options);
      (results[job.layout] as SeedResult[]).push(r);
      onProgress?.(++done, queue.length);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => lane()));
  const layouts = scenarios.map((sc, l) =>
    summarise(
      sc,
      (results[l] as SeedResult[]).sort((a, b) => a.seed - b.seed),
    ),
  );
  return finish(options, layouts);
}
