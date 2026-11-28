/** Worker thread entry for `fm emergence --jobs N`: one (layout, seed) run. */
import { parentPort, workerData } from 'node:worker_threads';
import { getScenario } from '@formicarium/data';
import { runSeed } from './emergence.ts';

interface Job {
  scenario: string;
  seed: number;
  warmupTicks: number;
  measureTicks: number;
}
const job = workerData as Job;
parentPort?.postMessage(
  runSeed(getScenario(job.scenario), job.seed, job.warmupTicks, job.measureTicks),
);
