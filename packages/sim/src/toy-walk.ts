/**
 * Toy random walk used by kernel tests and the headless CLI until the real ant agent (M0.6)
 * exists. It exercises the kernel contracts: RNG keyed by (seed, system, tick, entity, draw),
 * `due()` staggering, `stepDt` scaling, spawn at commit. Not game behaviour.
 */
import { addHeading, dispX, dispY } from './detmath/angle.ts';
import { triangular, uniform } from './detmath/fixed.ts';
import { rand, systemKey, SystemId } from './rng.ts';
import { due } from './scheduler.ts';
import type { Sim } from './sim.ts';
import { Kind, makeId } from './store.ts';

/** Side of the toy arena in pu (4 m: chunks 0..3). */
export const TOY_ARENA_PU = 102_400;
const WORKER_SPEED = 1229; // 3 cm/s

export function installToyWalk(sim: Sim): void {
  sim.register('decision', {
    id: SystemId.DECISION,
    run(ctx, w) {
      const { stepDt, heading, gen } = w.ants.cols;
      const key = systemKey(SystemId.DECISION, 0);
      for (let i = 0, n = w.ants.hwm; i < n; i++) {
        const dt = stepDt[i] as number;
        if (dt === 0 || !due(i, ctx.tick, dt, 10)) continue;
        const u = rand(ctx.seed, key, ctx.tick, makeId(gen[i] as number, i), 0);
        heading[i] = addHeading(heading[i] as number, triangular(u) >> 3);
      }
    },
  });
  sim.register('movement', {
    id: SystemId.MOVEMENT,
    run(_ctx, w) {
      const { stepDt, heading, speed, posX, posY } = w.ants.cols;
      for (let i = 0, n = w.ants.hwm; i < n; i++) {
        const dt = stepDt[i] as number;
        if (dt === 0) continue;
        const h = heading[i] as number;
        const s = speed[i] as number;
        let x = (posX[i] as number) + dispX(s, h) * dt;
        let y = (posY[i] as number) + dispY(s, h) * dt;
        let turned = false;
        if (x < 0) {
          x = 0;
          turned = true;
        } else if (x >= TOY_ARENA_PU) {
          x = TOY_ARENA_PU - 1;
          turned = true;
        }
        if (y < 0) {
          y = 0;
          turned = true;
        } else if (y >= TOY_ARENA_PU) {
          y = TOY_ARENA_PU - 1;
          turned = true;
        }
        posX[i] = x;
        posY[i] = y;
        if (turned) heading[i] = addHeading(h, 32768);
      }
    },
  });
}

/** Queue `count` workers at seeded positions; they appear at the first commit. */
export function spawnToyAnts(sim: Sim, count: number): void {
  const seed = sim.world.seed;
  const key = systemKey(SystemId.WORLDGEN, 0);
  for (let k = 0; k < count; k++) {
    const x = uniform(rand(seed, key, 0, k, 0), TOY_ARENA_PU);
    const y = uniform(rand(seed, key, 0, k, 1), TOY_ARENA_PU);
    const heading = rand(seed, key, 0, k, 2) >>> 16;
    sim.world.ants.spawn(Kind.WORKER, x, y, 0, heading, WORKER_SPEED, 0);
  }
}
