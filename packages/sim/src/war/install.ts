/**
 * Installs a war into a toy colony (ADR-011 sections 3.1 and 3.7): spawns the colonies
 * interleaved A, B, A, B, registers the COMBAT, WAR and WAR_AI systems after the toy systems of
 * the same phase, the WAR hash section and the brush policy.
 */
import type { WarDef } from '@formicarium/data';
import type { BrushIntent } from '@formicarium/protocol';
import { PheromoneType } from '@formicarium/protocol';
import { cosQ14At, sinQ14At } from '../detmath/angle.ts';
import { isqrt } from '../detmath/fixed.ts';
import { rand, systemKey, SystemId } from '../rng.ts';
import type { Sim } from '../sim.ts';
import { Kind } from '../store.ts';
import { ExploreState, Task } from '../tasks.ts';
import type { FieldSet } from '../fields.ts';
import type { LayeredSpatialHash } from '../spatial-hash.ts';
import type { RuntimeTuning } from '../runtime/tuning.ts';
import type { ColonyStats, WorldTables } from '../world.ts';
import type { ScenarioDef } from '@formicarium/data';
import { WarAi } from './ai.ts';
import type { WarEnv } from './env.ts';
import { WarEvaluator } from './evaluate.ts';
import type { WarRuntime } from './runtime.ts';
import { WarCol, WarState } from './state.ts';
import { ToyWar } from './toy-adapter.ts';
import { NO_COLONY } from './tasks.ts';

const PU_PER_CM = 256;

/** What the rest of the sim and the worker see of a war (ADR-011 section 10.2). */
export class WarHandles {
  readonly colonyCount: number;
  readonly playerColony: number;
  readonly state: WarState;
  readonly rt: WarRuntime;
  readonly combat: ToyWar;
  readonly ai: WarAi;
  readonly env: WarEnv;

  constructor(env: WarEnv, combat: ToyWar, ai: WarAi) {
    this.env = env;
    this.rt = env.rt;
    this.state = env.state;
    this.colonyCount = env.rt.colonyCount;
    this.playerColony = env.rt.playerColony;
    this.combat = combat;
    this.ai = ai;
  }
}

export interface WarInstallParts {
  sim: Sim;
  scenario: ScenarioDef;
  tuning: RuntimeTuning;
  tables: WorldTables;
  stats: ColonyStats;
  fields: FieldSet;
  hash: LayeredSpatialHash;
  war: WarDef;
  rt: WarRuntime;
}

export function installWar(p: WarInstallParts): WarHandles {
  const { sim, scenario, tuning, tables, stats, fields, hash, rt } = p;
  const n = rt.colonyCount;
  const state = new WarState(n, rt.playerColony);
  for (let c = 0; c < n; c++) state.set(c, WarCol.START_ANTS, rt.colonyAnts[c] as number);
  const homeField = new Int32Array(n);
  const alarmField = new Int32Array(n);
  const noEntryField = new Int32Array(n);
  const colonyEntrance = new Int32Array(n).fill(-1);
  for (let c = 0; c < n; c++) {
    homeField[c] = fields.fieldIndex(c, PheromoneType.Home);
    alarmField[c] = fields.fieldIndex(c, PheromoneType.Alarm);
    noEntryField[c] = fields.fieldIndex(c, PheromoneType.NoEntry);
  }
  for (let e = tables.entranceCount - 1; e >= 0; e--)
    colonyEntrance[tables.entranceColony[e] as number] = e;
  const ants = sim.world.ants;
  const env: WarEnv = {
    ants,
    cols: ants.cols,
    hash,
    fields,
    tables,
    stats,
    tuning,
    rt,
    state,
    homeField,
    alarmField,
    noEntryField,
    colonyEntrance,
    seed: sim.world.seed,
  };
  fields.reserveBrushScratch();
  const toy = new ToyWar(env);
  const evaluator = new WarEvaluator(env, toy.alarm);
  const ai = new WarAi(env);
  sim.registerHashSection(state.hashSection());
  sim.register('decision', toy.decisionSystem());
  sim.register('interactions', toy.interactionSystem());
  sim.register('physiology', {
    id: SystemId.WAR,
    run: (ctx) => evaluator.decay(ctx.tick),
  });
  sim.register('colony', {
    id: SystemId.WAR,
    run: (ctx) => evaluator.colonyPhase(ctx.tick),
  });
  sim.register('colony', { id: SystemId.WAR_AI, run: (ctx) => ai.run(ctx.tick) });
  // brush policy (section 3.7): the sim is the authority; only the player's colony is painted
  sim.setIntentHandler('brush', (intent: BrushIntent) => {
    if (intent.colony === rt.playerColony) fields.applyBrush(intent, sim.nextTick);
  });
  spawnWar(env, scenario);
  return new WarHandles(env, toy, ai);
}

/** The worker pre-check (ADR-011 section 6): may a brush for `colony` be applied? */
export function brushColonyAllowed(
  c: { readonly war: WarHandles | null },
  colony: number,
): boolean {
  return c.war === null || (c.war.playerColony !== NO_COLONY && colony === c.war.playerColony);
}

/** Queue the initial workers, round-robin over the colonies (A, B, A, B, then the remainder). */
function spawnWar(env: WarEnv, scenario: ScenarioDef): void {
  const { ants, tables, rt } = env;
  const seed = env.seed;
  const key = systemKey(SystemId.WORLDGEN, 0);
  const scatterPu = Math.round(scenario.spawn.scatterRadiusCm * PU_PER_CM);
  const scatter = (scenario.spawn.mode === 'scatter' || rt.arena) && scatterPu > 0;
  ants.onSpawn = (i, q) => {
    const cols = ants.cols;
    const e = ants.spawnArgs[q * 4] as number;
    const prof = rt.colonyProfile[cols.colony[i] as number] as number;
    cols.hp[i] = rt.profile.hp[prof] as number;
    if (scatter && ants.spawnArgs[q * 4 + 1] === 1) {
      cols.task[i] = Task.EXPLORE;
      cols.taskState[i] = ExploreState.SEARCH;
      cols.homeX[i] = (tables.entranceX[e] as number) - (cols.posX[i] as number);
      cols.homeY[i] = (tables.entranceY[e] as number) - (cols.posY[i] as number);
    }
  };
  const n = rt.colonyCount;
  const entrancesOf: number[][] = [];
  for (let c = 0; c < n; c++) entrancesOf.push([]);
  for (let e = 0; e < tables.entranceCount; e++)
    (entrancesOf[tables.entranceColony[e] as number] as number[]).push(e);
  const left = Int32Array.from(rt.colonyAnts);
  const done = new Int32Array(n);
  let ord = 0;
  let remaining = left.reduce((a, b) => a + b, 0);
  while (remaining > 0) {
    for (let c = 0; c < n; c++) {
      if ((left[c] as number) === 0) continue;
      left[c] = (left[c] as number) - 1;
      remaining--;
      const mine = entrancesOf[c] as number[];
      const e = mine[(done[c] as number) % mine.length] as number;
      done[c] = (done[c] as number) + 1;
      let x = tables.entranceX[e] as number;
      let y = tables.entranceY[e] as number;
      if (scatter) {
        const r = isqrt(
          Math.floor((rand(seed, key, 0, ord, 0) * (scatterPu * scatterPu)) / 4294967296),
        );
        const a = rand(seed, key, 0, ord, 1) >>> 20;
        x += (r * cosQ14At(a) + 8192) >> 14;
        y += (r * sinQ14At(a) + 8192) >> 14;
        x = x < 0 ? 0 : x >= tables.widthPu ? tables.widthPu - 1 : x;
        y = y < 0 ? 0 : y >= tables.heightPu ? tables.heightPu - 1 : y;
      }
      const heading = rand(seed, key, 0, ord, 2) >>> 16;
      const speed = rt.profile.speedUnits[rt.colonyProfile[c] as number] as number;
      const q = ants.spawn(Kind.WORKER, x, y, 0, heading, speed, c);
      if (q >= 0) {
        ants.spawnArgs[q * 4] = e;
        ants.spawnArgs[q * 4 + 1] = 1;
      }
      ord++;
    }
  }
}
