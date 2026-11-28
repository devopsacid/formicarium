/**
 * Time to first delivery and to the Nth delivery of a scenario (sim seconds at 1x), over seeds.
 * `fm first-delivery <scenario> [--seeds N] [--max-s N] [--ants N]`.
 */
import { createScenarioSim } from '@formicarium/sim';

export interface DeliveryTimes {
  seed: number;
  /** Sim seconds until the first / 100th delivered load; -1 if not reached within `maxSeconds`. */
  firstS: number;
  hundredthS: number;
}

export function deliveryTimes(
  scenario: string,
  seed: number,
  maxSeconds: number,
  antCount?: number,
): DeliveryTimes {
  const c = createScenarioSim({
    seed,
    scenario,
    ...(antCount === undefined ? {} : { antCount }),
  });
  let first = -1;
  let hundred = -1;
  for (let t = 0; t < maxSeconds * 10; t++) {
    c.sim.step();
    const d = c.stats.totalDelivered();
    if (first < 0 && d >= 1) first = (t + 1) / 10;
    if (hundred < 0 && d >= 100) {
      hundred = (t + 1) / 10;
      break;
    }
  }
  return { seed, firstS: first, hundredthS: hundred };
}

export function median(values: number[]): number {
  const v = values.filter((x) => x >= 0).sort((a, b) => a - b);
  if (v.length === 0) return -1;
  return v[v.length >> 1] as number;
}

export function formatDelivery(scenario: string, rows: DeliveryTimes[]): string {
  const f = rows.map((r) => r.firstS);
  const h = rows.map((r) => r.hundredthS);
  const miss = (xs: number[]): number => xs.filter((x) => x < 0).length;
  return [
    `first-delivery ${scenario}: ${rows.length} seeds, sim seconds at 1x`,
    ...rows.map((r) => `  seed ${r.seed}: first ${r.firstS} s, 100th ${r.hundredthS} s`),
    `  median first delivery ${median(f)} s (${miss(f)} seeds never), median 100th delivery ${median(h)} s (${miss(h)} seeds never)`,
  ]
    .join('\n')
    .concat('\n');
}
