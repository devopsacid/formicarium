/**
 * The save-continue guarantee (ADR-007 section 4): load(save(state at T)) followed by n ticks gives
 * the checkpoint hashes of the uninterrupted run for every tick after T, through the full file
 * path (header, deflate, checksum). Save points sit mid-window, on checkpoints and in the middle
 * of the first dig/rain of the nest scenarios; one variant runs at speed 10 with a focus rectangle
 * (reduced detail) and intents that are still pending at the save.
 */
import { describe, expect, it } from 'vitest';
import { SaveFlag, type Intent } from '@formicarium/protocol';
import {
  InputLogWriter,
  applyAndLogIntent,
  captureSave,
  hex16,
  type Colony,
} from '@formicarium/sim';
import { buildColony } from './run.ts';
import { loadSaveFile } from './load.ts';
import { packSave } from './save.ts';

const TOTAL = 3000;
const SAVE_TICKS = [1, 99, 100, 437, 1009, 2222];

const hashOf = (c: Colony): string => {
  const l = c.sim.hash();
  return hex16(l[0] as number, l[1] as number);
};

function runTo(
  c: Colony,
  until: number,
  into: Map<number, string>,
  at: (t: number) => void = () => undefined,
  log: InputLogWriter | null = null,
): void {
  c.sim.onCheckpoint = (t, a, b) => {
    into.set(t, hex16(a, b));
    log?.appendCheckpoint(t, a, b);
  };
  while (c.sim.nextTick < until) {
    at(c.sim.nextTick);
    c.sim.step();
  }
}

const boundsOf = (c: Colony) => ({
  widthPu: c.tables.widthPu,
  heightPu: c.tables.heightPu,
  colonyCount: c.scenario.colonyCount,
  predators: c.predators !== null,
});

interface Variant {
  name: string;
  scenario: string;
  seed: number;
  script?: Intent[];
  /** The run's predators flag (ADR-015). */
  predators?: boolean;
  /** Run length and save points when the variant needs more than the default 3,000 ticks. */
  total?: number;
  saves?: number[];
}

const REDUCED: Intent[] = [
  { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 3, cy1: 3, tick: 50, seq: 1 },
  { kind: 'speed', level: 10, tick: 50, seq: 2 },
  { kind: 'speed', level: 1, tick: 1500, seq: 3 },
  { kind: 'speed', level: 10, tick: 2300, seq: 4 },
];

/** A dig, a seal and an unmark (ADR-006 section 7.5): saves land mid-dig, with grains in the mandibles. */
const DIGGING: Intent[] = [
  { kind: 'blueprint', nest: 0, op: 0, tag: 2, x0: 54, y0: 4, x1: 62, y1: 8, tick: 20, seq: 1 },
  { kind: 'blueprint', nest: 0, op: 4, tag: 0, x0: 90, y0: 0, x1: 91, y1: 1, tick: 600, seq: 2 },
  { kind: 'blueprint', nest: 0, op: 1, tag: 0, x0: 58, y0: 4, x1: 62, y1: 8, tick: 1800, seq: 3 },
];

/**
 * A whole founding (ADR-006 section 8): the player picks a site, the queen walks, digs, seals herself
 * in, lays the batch, the nanitics hatch and dig the seal out. Saves land while she walks, digs and
 * seals, with the batch in the egg, larva and pupa stages, when the first nanitic has eclosed, with
 * the seal marked and after it is open.
 */
const FOUNDING: Intent[] = [
  { kind: 'nestSite', colony: 0, x: 150 * 256, y: 310 * 256, tick: 30, seq: 1 },
];

/**
 * ENV (ADR-012 section 8): `env-golden` is a small garden run with a rain event on game day 1 (ticks
 * 7,200 to 8,640). The saves land before it rains, while the water plane fills and the puddles form,
 * and after it ends, so the TERRAIN section (water, ledger, counters) is exercised mid-storm.
 */
const ENV_GARDEN: Intent[] = [
  { kind: 'nestSite', colony: 0, x: 150 * 256, y: 310 * 256, tick: 30, seq: 1 },
];

/**
 * ADR-015: the predator world. A wolf spider is placed on the trail area (tick 1,500), a bird at 3,000
 * (CIRCLING 3,000 to 3,030, STRIKING to 3,480), a jumping spider at 3,600; the golden's span at 3x and
 * 10x follows. The saves land before the first drop, while the bird circles and strikes, during and
 * after a spider's handling of a kill, and inside the 10x span, so the ANIMALS section (animal columns,
 * bird record, budget, counters) and the world flag are exercised.
 */
const PREDATORS: Intent[] = [
  { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 8, cy1: 8, tick: 10, seq: 1 },
  { kind: 'placePredator', animal: 1, x: 296 * 256, y: 298 * 256, tick: 1500, seq: 2 },
  { kind: 'placePredator', animal: 4, x: 317 * 256, y: 318 * 256, tick: 3000, seq: 3 },
  { kind: 'placePredator', animal: 2, x: 340 * 256, y: 302 * 256, tick: 3600, seq: 4 },
  { kind: 'speed', level: 3, tick: 4000, seq: 5 },
  { kind: 'speed', level: 10, tick: 4600, seq: 6 },
  { kind: 'speed', level: 1, tick: 5200, seq: 7 },
];

const VARIANTS: Variant[] = [
  { name: 'trail-toy', scenario: 'trail-toy', seed: 7 },
  { name: 'war-duel', scenario: 'war-duel', seed: 7 },
  { name: 'm1-colony', scenario: 'm1-colony', seed: 3 },
  { name: 'm2-nest', scenario: 'm2-nest', seed: 3 },
  { name: 'm2-rain-collapse', scenario: 'm2-rain-collapse', seed: 3 },
  { name: 'm2-founding', scenario: 'm2-founding', seed: 3 },
  {
    name: 'm2-rain-collapse with a dig, a seal and an unmark',
    scenario: 'm2-rain-collapse',
    seed: 3,
    script: DIGGING,
  },
  {
    name: 'm2-founding from the nestSite pick to OPEN',
    scenario: 'm2-founding',
    seed: 3,
    script: FOUNDING,
    total: 30_000,
    saves: [100, 700, 2900, 3250, 7000, 15_000, 25_500, 26_300, 27_400, 28_300],
  },
  {
    name: 'env-golden with saves before, during and after the rain',
    scenario: 'env-golden',
    seed: 3,
    script: ENV_GARDEN,
    total: 9400,
    saves: [7000, 7425, 7900, 8700],
  },
  {
    name: 'env-predators with placed predators, a bird and a 10x span',
    scenario: 'env-predators',
    seed: 7,
    predators: true,
    script: PREDATORS,
    total: 6000,
    saves: [1499, 1600, 3010, 3300, 3700, 4399, 4500, 4800, 5300],
  },
  { name: 'm1-colony at 10x reduced detail', scenario: 'm1-colony', seed: 3, script: REDUCED },
  { name: 'm2-nest at 10x reduced detail', scenario: 'm2-nest', seed: 3, script: REDUCED },
  { name: 'trail-toy at 10x reduced detail', scenario: 'trail-toy', seed: 7, script: REDUCED },
];

/** Queue the script into a fresh colony and its log, as the worker does at the start. */
function prepare(v: Variant): { colony: Colony; log: InputLogWriter } {
  const colony = buildColony({
    seed: v.seed,
    scenario: v.scenario,
    ...(v.predators === true ? { predators: true } : {}),
  });
  const log = new InputLogWriter({
    worldFlags: colony.worldFlags,
    seed: v.seed,
    dataHash: colony.sim.world.dataHash,
    capacity: colony.sim.world.ants.capacity,
    antCount: colony.scenario.antCount,
    scenario: v.scenario,
  });
  for (const i of v.script ?? []) applyAndLogIntent(colony.sim, log, i, boundsOf(colony));
  return { colony, log };
}

describe('save-continue through the file path', () => {
  for (const v of VARIANTS) {
    it(
      `${v.name}: a loaded save continues to the uninterrupted checkpoint hashes`,
      { timeout: 240_000 },
      () => {
        // the uninterrupted reference
        const total = v.total ?? TOTAL;
        const saveTicks = v.saves ?? SAVE_TICKS;
        const ref = prepare(v);
        const refCp = new Map<number, string>();
        runTo(ref.colony, total, refCp);
        const refEnd = hashOf(ref.colony);

        // the same run, saving at each point (saving must not disturb it)
        const run = prepare(v);
        const cp = new Map<number, string>();
        const files = new Map<number, Uint8Array>();
        runTo(
          run.colony,
          total,
          cp,
          (t) => {
            if (saveTicks.includes(t))
              files.set(
                t,
                packSave(
                  captureSave(run.colony, { antCount: run.colony.scenario.antCount, log: run.log }),
                ),
              );
          },
          run.log,
        );
        run.colony.sim.onCheckpoint = null;
        expect(hashOf(run.colony)).toBe(refEnd);
        expect([...cp]).toEqual([...refCp]);
        expect([...files.keys()]).toEqual(saveTicks);

        for (const t of saveTicks) {
          const loaded = loadSaveFile(files.get(t) as Uint8Array);
          expect(loaded.colony.sim.nextTick).toBe(t);
          expect(hex16(loaded.result.hashA, loaded.result.hashB)).toBe(hashOf(loaded.colony));
          const got = new Map<number, string>();
          runTo(loaded.colony, total, got);
          const want = [...refCp].filter(([tick]) => tick >= t);
          expect([...got], `save at ${t}`).toEqual(want);
          expect(hashOf(loaded.colony), `save at ${t}`).toBe(refEnd);
        }
      },
    );
  }

  it('the file is compressed, its header names the run, and the log is not rebased', () => {
    const { colony, log } = prepare({ name: 'x', scenario: 'm1-colony', seed: 3 });
    colony.sim.onCheckpoint = (t, a, b) => log.appendCheckpoint(t, a, b);
    colony.sim.run(250);
    const snapshot = captureSave(colony, { antCount: colony.scenario.antCount, log });
    const file = packSave(snapshot);
    const raw = packSave(snapshot, { compress: false });
    expect(file.length).toBeLessThan(raw.length);
    const loaded = loadSaveFile(file);
    expect(loaded.header).toMatchObject({ id: 'm1-colony', seed: 3, tick: 250 });
    expect(loaded.header.flags & SaveFlag.LOG_REBASED).toBe(0);
    expect(loadSaveFile(raw).result.hashA).toBe(loaded.result.hashA);
  });
});
