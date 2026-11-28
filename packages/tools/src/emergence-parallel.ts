/** Parallel emergence run over worker threads (CLI only; tests use the sequential path). */
import { Worker } from 'node:worker_threads';
import { getScenario } from '@formicarium/data';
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
    const w = new Worker(new URL('./emergence-worker.ts', import.meta.url), {
      workerData: { scenario, seed, warmupTicks: o.warmupTicks, measureTicks: o.measureTicks },
    });
    w.once('message', (r: SeedResult) => resolve(r));
    w.once('error', reject);
    w.once('exit', (code) => {
      if (code !== 0) reject(new Error(`worker exited with code ${code}`));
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
      const sc = scenarios[job.layout]!;
      const r = await runJob(getScenario(sc.id).id, job.seed, options);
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
