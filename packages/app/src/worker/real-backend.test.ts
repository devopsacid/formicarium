import {
  Agg,
  EntityFlag,
  FIELD_CHUNK_BYTES,
  HDR_FLAG_REDUCED_DETAIL,
  Hdr,
  INSPECT_WORDS,
  InspectWord,
  KindCode,
  PheromoneType,
  PHASE_COUNT,
  PHASE_NAMES,
  TICKS_PER_DAY,
  WorkerVisual,
  createSlotViews,
  readColonyPanel,
  readWarPanel,
  WAR_NONE_COLONY,
  WarState,
  decodeFieldKey,
  packVisual,
  slotByteLength,
  type Intent,
  type SlotViews,
} from '@formicarium/protocol';
import { interpolateAnts } from '@formicarium/render';
import {
  dataHashFor,
  createScenarioSim,
  readInputLog,
  replayLog,
  TICK_PHASES,
  type Colony,
} from '@formicarium/sim';
import { describe, expect, it, vi } from 'vitest';
import { STARVING_FLAG } from '../../../sim/src/physiology.ts';
import { SIM_STARVING_FLAG, SimBackendReal } from './real-backend.ts';
import { runReplay } from './replay-run.ts';

vi.setConfig({ testTimeout: 60_000 });

const CAP = 1024;

function make(
  scenario = 'trail-toy',
  ants = 200,
  seed = 7,
): { b: SimBackendReal; slot: SlotViews } {
  const b = new SimBackendReal();
  b.init({ seed, scenario, antCount: ants, data: new ArrayBuffer(0), capacity: CAP });
  const slot = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
  return { b, slot };
}

const run = (b: SimBackendReal, ticks: number): void => {
  for (let i = 0; i < ticks; i++) b.step();
};

const brushAt = (
  b: SimBackendReal,
  xCm: number,
  yCm: number,
  type: number,
  seq = 1,
  radiusCells = 3,
  strength = 255,
): Intent => ({
  kind: 'brush',
  pheromone: type as 0,
  colony: 0,
  layer: 0,
  strength,
  radiusCells,
  points: Int32Array.of(xCm * 256, yCm * 256, (xCm + 40) * 256, yCm * 256),
  tick: b.nextTick,
  seq,
});

describe('SimBackendReal snapshot', () => {
  it('writes header, positions and flags of the real colony', () => {
    const { b, slot } = make();
    expect(b.capacity).toBe(CAP);
    b.step(); // spawns are committed at the end of the first tick
    b.writeSnapshot(slot);
    const h = slot.header;
    expect(h[Hdr.TICK]).toBe(1);
    expect(h[Hdr.HWM]).toBe(200);
    expect(h[Hdr.LIVE_COUNT]).toBe(200);
    expect(h[Hdr.TICK_OF_DAY]).toBe(1 % TICKS_PER_DAY);
    expect((h[Hdr.FLAGS] as number) & HDR_FLAG_REDUCED_DETAIL).toBe(0);
    let alive = 0;
    for (let i = 0; i < 200; i++) {
      if (((slot.flags[i] as number) & EntityFlag.ALIVE) !== 0) alive++;
      expect(slot.posX[i]).toBeGreaterThan(0);
      expect(slot.gen[i]).toBeGreaterThanOrEqual(0);
    }
    expect(alive).toBe(200);
  });

  it('marks carrying ants and writes worker visual codes (carrying sugar or outbound)', () => {
    const { b, slot } = make('two-sources', 300);
    run(b, 800); // two-sources: the first carriers show up before tick 700
    b.writeSnapshot(slot);
    let carrying = 0;
    const tasks = new Set<number>();
    for (let i = 0; i < (slot.header[Hdr.HWM] as number); i++) {
      if (((slot.flags[i] as number) & EntityFlag.CARRYING) !== 0) {
        carrying++;
        expect(slot.visual[i]).toBe(packVisual(KindCode.WORKER, WorkerVisual.CARRYING_SUGAR));
      }
      tasks.add(slot.visual[i] as number);
    }
    expect(carrying).toBeGreaterThan(0);
    expect(tasks).toEqual(
      new Set([
        packVisual(KindCode.WORKER, WorkerVisual.CARRYING_SUGAR),
        packVisual(KindCode.WORKER, WorkerVisual.FORAGE_OUTBOUND),
      ]),
    );
    const agg = new Int32Array(256);
    b.writeAggregates(agg);
    expect(agg[Agg.ANTS_CARRYING]).toBe(carrying);
  });

  it('sets the reduced detail bit while speed 10 is in force', () => {
    const { b, slot } = make();
    expect(b.applyIntent({ kind: 'speed', level: 10, tick: 0, seq: 1 })).toBe(true);
    b.step();
    b.writeSnapshot(slot);
    expect((slot.header[Hdr.FLAGS] as number) & HDR_FLAG_REDUCED_DETAIL).toBe(1);
    b.applyIntent({ kind: 'speed', level: 1, tick: b.nextTick, seq: 2 });
    b.step();
    b.writeSnapshot(slot);
    expect((slot.header[Hdr.FLAGS] as number) & HDR_FLAG_REDUCED_DETAIL).toBe(0);
  });
});

describe('SimBackendReal heading convention', () => {
  it('an ant is drawn facing the direction it moves (0 = +x, 16384 = +y, y south)', () => {
    const { b, slot } = make('trail-toy', 200);
    run(b, 300);
    const prev = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
    b.writeSnapshot(prev);
    b.step();
    b.writeSnapshot(slot);
    const out = {
      x: new Float32Array(CAP),
      y: new Float32Array(CAP),
      rot: new Float32Array(CAP),
      carrying: new Uint8Array(CAP),
      colony: new Uint8Array(CAP),
      visual: new Uint8Array(CAP),
      flags: new Uint8Array(CAP),
    };
    const n = interpolateAnts(slot, null, 1, out, null, 0);
    expect(n).toBeGreaterThan(50);
    let moving = 0;
    let aligned = 0;
    const along = { x: 0, y: 0 };
    for (let i = 0; i < n; i++) {
      // slot indices equal drawn indices here: every slot is alive and on layer 0
      const dx = (slot.posX[i] as number) - (prev.posX[i] as number);
      const dy = (slot.posY[i] as number) - (prev.posY[i] as number);
      if (Math.hypot(dx, dy) < 40) continue; // not walking this tick
      moving++;
      const rot = out.rot[i] as number;
      if (Math.cos(Math.atan2(dy, dx) - rot) > 0.95) aligned++;
      if (Math.abs(dx) > 3 * Math.abs(dy)) along.x++;
      if (Math.abs(dy) > 3 * Math.abs(dx)) along.y++;
    }
    expect(moving).toBeGreaterThan(30);
    expect(aligned / moving).toBeGreaterThan(0.9);
    // both axes occur, so the check above covers +x and +y movers
    expect(along.x).toBeGreaterThan(0);
    expect(along.y).toBeGreaterThan(0);
  });

  it('draws heading 0 as rotation 0 (+x) and 16384 as a quarter turn towards +y', () => {
    const { slot } = make();
    for (const [i, h] of [
      [0, 0],
      [1, 16384],
      [2, 32768],
      [3, 49152],
    ] as const) {
      slot.posX[i] = 256 * 100;
      slot.posY[i] = 256 * 100;
      slot.heading[i] = h;
      slot.flags[i] = EntityFlag.ALIVE;
    }
    slot.header[Hdr.HWM] = 4;
    const out = {
      x: new Float32Array(8),
      y: new Float32Array(8),
      rot: new Float32Array(8),
      carrying: new Uint8Array(8),
      colony: new Uint8Array(8),
      visual: new Uint8Array(8),
      flags: new Uint8Array(8),
    };
    interpolateAnts(slot, null, 1, out, null, 0);
    expect(out.rot[0]).toBeCloseTo(0, 5);
    expect(out.rot[1]).toBeCloseTo(Math.PI / 2, 5); // Pixi rotation: +y is clockwise from +x
    expect(out.rot[2]).toBeCloseTo(Math.PI, 5);
    expect(out.rot[3]).toBeCloseTo((3 * Math.PI) / 2, 5);
  });
});

describe('SimBackendReal aggregates and world', () => {
  it('names the phases as the sim does', () => {
    expect([...PHASE_NAMES]).toEqual([...TICK_PHASES]);
  });

  it('reports food delivered growing, food remaining shrinking and the checkpoint hash', () => {
    const { b } = make('two-sources', 300);
    const agg = new Int32Array(256);
    b.writeAggregates(agg);
    expect(agg[Agg.PILE_COUNT]).toBeGreaterThan(0);
    const remaining0 = agg[Agg.FOOD_REMAINING] as number;
    run(b, 1500);
    b.writeAggregates(agg);
    expect(agg[Agg.FOOD_DELIVERED]).toBeGreaterThan(0);
    expect(agg[Agg.FOOD_REMAINING]).toBeLessThan(remaining0);
    expect(agg[Agg.ACTIVE_FIELD_CHUNKS]).toBeGreaterThan(0);
    expect(agg[Agg.CHECKPOINT_TICK]).toBe(1499);
    const world = b.readWorldObjects();
    expect(world.entrances).toHaveLength(1);
    expect(world.piles.reduce((s, p) => s + p.amount, 0)).toBe(agg[Agg.FOOD_REMAINING]);
    expect(world.widthPu).toBeGreaterThan(0);
  });

  it('measures the time per tick phase', () => {
    const { b } = make();
    run(b, 5);
    const us = b.phaseMicros();
    expect(us).not.toBeNull();
    expect(us?.length).toBe(PHASE_COUNT);
  });
});

describe('SimBackendReal field chunks', () => {
  it('a brush deposits a field that is enumerated and encoded with the sqrt scale', () => {
    const { b } = make('trail-toy', 20);
    expect(b.applyIntent(brushAt(b, 300, 300, PheromoneType.FoodTrail, 1, 3, 100))).toBe(true);
    b.step();
    const keys: number[] = [];
    let last = -1;
    b.forEachFieldChunk(0, [PheromoneType.FoodTrail], (key, lastUpdate) => {
      keys.push(key);
      last = lastUpdate;
    });
    expect(keys.length).toBeGreaterThan(0);
    expect(last).toBe(0);
    expect(keys.every((k) => decodeFieldKey(k).type === PheromoneType.FoodTrail)).toBe(true);
    expect([...keys].sort((x, y) => x - y)).toEqual(keys);
    const out = new Uint8Array(FIELD_CHUNK_BYTES);
    expect(b.encodeFieldChunk(keys[0] as number, out)).toBe(true);
    const peak0 = Math.max(...out);
    expect(peak0).toBeGreaterThan(20);
    run(b, 600); // lazy evaporation: values are decayed to nextTick when encoded
    const out2 = new Uint8Array(FIELD_CHUNK_BYTES);
    expect(b.encodeFieldChunk(keys[0] as number, out2)).toBe(true);
    expect(Math.max(...out2)).toBeLessThan(peak0);
    expect(b.encodeFieldChunk(1, out)).toBe(false);
    // other types are not reported
    let other = 0;
    b.forEachFieldChunk(0, [PheromoneType.NoEntry], () => other++);
    expect(other).toBe(0);
  });

  it('displays weak deposits clearly: a medium brush stroke is well above the ground, full strength saturates', () => {
    const peak = (type: number, strength: number): number => {
      const { b } = make('trail-toy', 5);
      b.applyIntent(brushAt(b, 300, 300, type, 1, 3, strength));
      b.step();
      let key = -1;
      b.forEachFieldChunk(0, [type as 0], (k) => (key = k));
      const out = new Uint8Array(FIELD_CHUNK_BYTES);
      b.encodeFieldChunk(key, out);
      return Math.max(...out);
    };
    expect(peak(PheromoneType.FoodTrail, 255)).toBe(255);
    expect(peak(PheromoneType.FoodTrail, 40)).toBeGreaterThan(110);
    expect(peak(PheromoneType.NoEntry, 40)).toBeGreaterThan(110);
  });

  it('chunk keys freed by the sim disappear from the enumeration and are drained', () => {
    const b = new SimBackendReal();
    b.init({
      seed: 3,
      scenario: 'trail-toy',
      antCount: 5,
      data: new ArrayBuffer(0),
      capacity: CAP,
    });
    b.applyIntent(brushAt(b, 200, 200, PheromoneType.NoEntry, 1, 1, 1));
    b.step();
    let n = 0;
    b.forEachFieldChunk(0, [PheromoneType.NoEntry], () => n++);
    expect(n).toBeGreaterThan(0);
    // a single weak deposit falls under the chunk free sum within a few evaporation passes
    run(b, 3000);
    let after = 0;
    b.forEachFieldChunk(0, [PheromoneType.NoEntry], () => after++);
    expect(after).toBe(0);
    expect(b.freedChunkCount).toBeGreaterThan(0);
  });
});

describe('SimBackendReal input log', () => {
  it('records accepted intents and exports a log that replays to the live hash', () => {
    const { b } = make('trail-toy', 150, 11);
    b.applyIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 3, cy1: 3, tick: 0, seq: 1 });
    run(b, 40);
    b.applyIntent(brushAt(b, 400, 500, PheromoneType.FoodTrail, 2));
    b.applyIntent({ kind: 'speed', level: 10, tick: b.nextTick, seq: 3 });
    run(b, 150);
    expect(b.applyIntent({ kind: 'speed', level: 1, tick: 3, seq: 4 })).toBe(false); // too late
    b.applyIntent({ kind: 'speed', level: 1, tick: b.nextTick, seq: 4 });
    run(b, 213);
    const bytes = new Uint8Array(b.exportLog());
    const log = readInputLog(bytes);
    expect(log.header).toMatchObject({
      seed: 11,
      scenario: 'trail-toy',
      capacity: CAP,
      antCount: 150,
      dataHash: dataHashFor('trail-toy'),
    });
    const kinds = log.records.map((r) => r.kind);
    expect(kinds.filter((k) => k === 'speed')).toHaveLength(2); // the rejected one is not logged
    expect(kinds.filter((k) => k === 'brush')).toHaveLength(1);
    const result = replayLog(bytes, (h) => {
      const c: Colony = createScenarioSim({
        seed: h.seed,
        scenario: h.scenario,
        capacity: h.capacity,
        antCount: h.antCount,
      });
      return c.sim;
    });
    expect(result.ok).toBe(true);
    expect(result.endTick).toBe(b.nextTick);
    // exporting does not stop the recording
    run(b, 100);
    expect(readInputLog(new Uint8Array(b.exportLog())).records.length).toBeGreaterThan(
      log.records.length,
    );
  });
});

describe('SimBackendReal export while paused at the last intent', () => {
  it('a brush painted and exported without a further tick replays ok', () => {
    const { b } = make('trail-toy', 150, 11);
    run(b, 40);
    expect(b.applyIntent(brushAt(b, 400, 500, PheromoneType.FoodTrail, 1))).toBe(true);
    const bytes = new Uint8Array(b.exportLog()); // the intent is stamped at nextTick, the end tick
    expect(runReplay(bytes, () => 0)).toMatchObject({ ok: true, endTick: b.nextTick });
  });
});

describe('SimBackendReal with the living scenarios and per-run data hashes', () => {
  it('reports the nest and both nutrient piles of a living scenario in world objects v2', () => {
    const { b } = make('m1-colony', 10);
    const w = b.readWorldObjects();
    expect(w.nests?.length).toBe(1);
    expect(w.nests?.[0]?.layer).toBe(2);
    expect(w.piles.every((p) => (p.capUg ?? 0) >= p.amount)).toBe(true);
    expect(new Set(w.piles.map((p) => p.nutrient)).size).toBeGreaterThan(0);
  });

  it('logs and replays a scenario other than trail-toy with its own data hash', () => {
    const { b } = make('two-sources', 50);
    run(b, 40);
    const bytes = new Uint8Array(b.exportLog());
    expect(readInputLog(bytes).header.dataHash).toBe(dataHashFor('two-sources'));
    expect(runReplay(bytes, () => 0)).toMatchObject({ ok: true, scenario: 'two-sources' });
  });
});

describe('starving flag mapping', () => {
  it('matches the sim constant and reaches the snapshot as EntityFlag.STARVING', () => {
    expect(SIM_STARVING_FLAG).toBe(STARVING_FLAG);
    const { b, slot } = make('trail-toy', 20);
    run(b, 2);
    const flags = (b as unknown as { c: Colony }).c.sim.world.ants.cols.flags;
    flags[3] = (flags[3] as number) | STARVING_FLAG;
    b.writeSnapshot(slot);
    expect((slot.flags[3] as number) & EntityFlag.STARVING).toBe(EntityFlag.STARVING);
    expect((slot.flags[4] as number) & EntityFlag.STARVING).toBe(0);
  });
});

describe('living colony through the backend', () => {
  it('writes the colony panel and answers inspect for a worker, and refuses an unknown id', () => {
    const { b } = make('m1-colony', 0, 3);
    run(b, 30);
    const agg = new Int32Array(217);
    b.writeAggregates(agg);
    const p = readColonyPanel(agg);
    expect(p.workers).toBe(10);
    expect(p.queens).toBe(1);
    expect(agg[Agg.ANTS_ALIVE]).toBe(p.workers + p.queens + p.brood);
    const c = (b as unknown as { c: Colony }).c;
    const ants = c.sim.world.ants;
    let w = 0;
    while (ants.cols.kind[w] !== 1) w++;
    const words = new Int32Array(INSPECT_WORDS);
    expect(b.readInspect?.(ants.idOf(w), words)).toBe(true);
    expect(words[InspectWord.KIND]).toBe(1);
    expect(b.readInspect?.(0, words)).toBe(false);
  });
});

describe('SimBackendReal on a war (ADR-011)', () => {
  const WCAP = 128;
  function duel(): { b: SimBackendReal; slot: SlotViews } {
    const b = new SimBackendReal();
    b.init({ seed: 7, scenario: 'war-duel', data: new ArrayBuffer(0), capacity: WCAP });
    return { b, slot: createSlotViews(new ArrayBuffer(slotByteLength(WCAP)), 0, WCAP) };
  }
  const panelOf = (b: SimBackendReal) => {
    const agg = new Int32Array(768);
    b.writeAggregates(agg);
    return readWarPanel(agg);
  };

  it('writes the war panel and tints entities by colony; ants come to blows', () => {
    const { b, slot } = duel();
    expect(panelOf(b)).toMatchObject({ state: WarState.RUNNING, colonyCount: 2 });
    expect(panelOf(b).playerColony).toBe(WAR_NONE_COLONY);
    let fighting = 0;
    for (let i = 0; i < 1500 && fighting === 0; i++) {
      b.step();
      if (i % 10 !== 0) continue;
      b.writeSnapshot(slot);
      const n = slot.header[Hdr.HWM] as number;
      for (let k = 0; k < n; k++)
        if (((slot.flags[k] as number) & EntityFlag.FIGHTING) !== 0) fighting++;
    }
    expect(fighting).toBeGreaterThan(0);
    const n = slot.header[Hdr.HWM] as number;
    const colonies = new Set(Array.from(slot.colony.subarray(0, n)));
    expect([...colonies].sort()).toEqual([0, 1]);
    const p = panelOf(b);
    expect(p.colonies[0]!.alive + p.colonies[1]!.alive).toBeGreaterThan(0);
  });

  it('refuses every brush in an observer war and logs nothing for it', () => {
    const { b } = duel();
    const stroke = (colony: number): Intent => ({
      kind: 'brush',
      pheromone: PheromoneType.Alarm,
      colony,
      layer: 0,
      strength: 100,
      radiusCells: 2,
      points: Int32Array.of(256 * 100, 256 * 60),
      tick: b.nextTick,
      seq: colony + 1,
    });
    expect(b.applyIntent(stroke(0))).toBe(false);
    expect(b.applyIntent(stroke(1))).toBe(false);
  });

  it('accepts a brush for the player colony of a played war', () => {
    const b = new SimBackendReal();
    b.init({ seed: 7, scenario: 'war-symmetric', data: new ArrayBuffer(0), capacity: 1024 });
    const brush = (colony: number, seq: number): Intent => ({
      kind: 'brush',
      pheromone: PheromoneType.Alarm,
      colony,
      layer: 0,
      strength: 100,
      radiusCells: 2,
      points: Int32Array.of(256 * 100, 256 * 100),
      tick: b.nextTick,
      seq,
    });
    expect(b.applyIntent(brush(0, 1))).toBe(true);
    expect(b.applyIntent(brush(1, 2))).toBe(false);
  });
});
