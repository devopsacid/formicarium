import {
  Agg,
  AGGREGATE_WORDS,
  EntityFlag,
  FIELD_CHUNK_BYTES,
  Hdr,
  KindCode,
  NestWarState,
  PheromoneType,
  WAR_NONE_COLONY,
  WarEndReason,
  WarState,
  createSlotViews,
  decodeVisual,
  readWarPanel,
  slotByteLength,
  type Intent,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createStubBackend } from './stub-factory.ts';
import {
  STUB_WAR_ANTS,
  STUB_WAR_DRAW_SCENARIO,
  STUB_WAR_END_TICK,
  STUB_WAR_SCENARIO,
  STUB_WAR_WATCH_SCENARIO,
  StubWarBackend,
  stubWarDeathTick,
} from './stub-war-backend.ts';

const CAP = 256;

function make(scenario: string): StubWarBackend {
  const b = createStubBackend(scenario) as StubWarBackend;
  b.init({ seed: 1, scenario, data: new ArrayBuffer(0), capacity: CAP });
  return b;
}
function run(b: StubWarBackend, ticks: number): void {
  for (let i = 0; i < ticks; i++) b.step();
}
function panel(b: StubWarBackend) {
  const agg = new Int32Array(AGGREGATE_WORDS);
  b.writeAggregates(agg);
  return readWarPanel(agg);
}
function snapshot(b: StubWarBackend) {
  const v = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
  b.writeSnapshot(v);
  return v;
}
const brush = (colony: number, tick: number, seq = 1): Intent => ({
  kind: 'brush',
  pheromone: PheromoneType.Alarm,
  colony,
  layer: 0,
  strength: 100,
  radiusCells: 3,
  points: Int32Array.of(256 * 100, 256 * 100),
  tick,
  seq,
});

describe('StubWarBackend', () => {
  it('is chosen by the stub factory for the three war scenarios', () => {
    for (const s of [STUB_WAR_SCENARIO, STUB_WAR_WATCH_SCENARIO, STUB_WAR_DRAW_SCENARIO])
      expect(createStubBackend(s)).toBeInstanceOf(StubWarBackend);
  });

  it('starts a running war with two full, tinted colonies', () => {
    const b = make(STUB_WAR_SCENARIO);
    const p = panel(b);
    expect(p.state).toBe(WarState.RUNNING);
    expect(p.colonyCount).toBe(2);
    expect(p.playerColony).toBe(0);
    expect(p.colonies.map((c) => c.alive)).toEqual([STUB_WAR_ANTS, STUB_WAR_ANTS]);
    const s = snapshot(b);
    expect(s.header[Hdr.HWM]).toBe(2 * STUB_WAR_ANTS);
    expect(Array.from(s.colony.subarray(0, 4))).toEqual([0, 1, 0, 1]);
  });

  it('counts fighting and injured ants from the same rules as the snapshot', () => {
    const b = make(STUB_WAR_SCENARIO);
    run(b, 300);
    const p = panel(b);
    const s = snapshot(b);
    for (const c of [0, 1]) {
      let fighting = 0;
      let injured = 0;
      for (let i = 0; i < 2 * STUB_WAR_ANTS; i++) {
        if (s.colony[i] !== c) continue;
        const f = s.flags[i] as number;
        if (decodeVisual(s.visual[i] as number).kind === KindCode.CORPSE) continue;
        if (f & EntityFlag.FIGHTING) fighting++;
        if (f & EntityFlag.INJURED) injured++;
      }
      expect(p.colonies[c]?.fighting).toBe(fighting);
      expect(p.colonies[c]?.injured).toBe(injured);
      expect(fighting).toBeGreaterThan(0);
    }
  });

  it('lets the dead lie as corpses and keeps kills equal to the other colony deaths', () => {
    const b = make(STUB_WAR_SCENARIO);
    run(b, 400);
    const p = panel(b);
    const s = snapshot(b);
    let corpses = 0;
    for (let i = 0; i < 2 * STUB_WAR_ANTS; i++)
      if (decodeVisual(s.visual[i] as number).kind === KindCode.CORPSE) corpses++;
    expect(corpses).toBe(p.colonies[0]!.deadCum + p.colonies[1]!.deadCum);
    expect(p.colonies[0]!.killsCum).toBe(p.colonies[1]!.deadCum);
    expect(p.colonies[1]!.killsCum).toBe(p.colonies[0]!.deadCum);
    expect(p.colonies[0]!.alive + p.colonies[0]!.deadCum).toBe(STUB_WAR_ANTS);
  });

  it('ends stub:war with A winning by elimination, outcome words frozen afterwards', () => {
    const b = make(STUB_WAR_SCENARIO);
    run(b, STUB_WAR_END_TICK - 1);
    expect(panel(b).state).toBe(WarState.RUNNING);
    run(b, 1);
    const p = panel(b);
    expect(p).toMatchObject({
      state: WarState.ENDED,
      winner: 0,
      endReason: WarEndReason.ELIMINATION,
      endTick: STUB_WAR_END_TICK,
    });
    expect(p.colonies[1]?.alive).toBe(0);
    expect(p.colonies[0]?.alive).toBeGreaterThan(0);
    run(b, 50);
    expect(panel(b)).toEqual(p);
  });

  it('ends stub:war-watch as an observer game won by B because A was raided out', () => {
    const b = make(STUB_WAR_WATCH_SCENARIO);
    expect(panel(b).playerColony).toBe(WAR_NONE_COLONY);
    run(b, STUB_WAR_END_TICK);
    const p = panel(b);
    expect(p).toMatchObject({ winner: 1, endReason: WarEndReason.RAIDED_OUT });
    expect(p.colonies[0]?.nestState).toBe(NestWarState.RAIDED_OUT);
    expect(p.colonies[0]?.alive).toBeGreaterThan(0);
  });

  it('ends stub:war-draw as a timeout draw with ants alive on both sides', () => {
    const b = make(STUB_WAR_DRAW_SCENARIO);
    run(b, STUB_WAR_END_TICK);
    const p = panel(b);
    expect(p).toMatchObject({ winner: WAR_NONE_COLONY, endReason: WarEndReason.TIMEOUT });
    expect(p.colonies[0]?.alive).toBe(p.colonies[1]?.alive);
    expect(p.colonies[0]?.alive).toBeGreaterThan(0);
  });

  it('builds raid pressure on the losing nest before the end', () => {
    const b = make(STUB_WAR_SCENARIO);
    run(b, 500);
    const p = panel(b);
    expect(p.colonies[1]?.raidPressureQ8).toBeGreaterThan(p.colonies[0]?.raidPressureQ8 ?? 0);
    expect(p.colonies[1]?.nestState).not.toBe(NestWarState.OK);
  });

  it('refuses a brush for a colony the player does not lead; observers can paint nothing', () => {
    const play = make(STUB_WAR_SCENARIO);
    expect(play.applyIntent(brush(0, 0))).toBe(true);
    expect(play.applyIntent(brush(1, 0, 2))).toBe(false);
    const watch = make(STUB_WAR_WATCH_SCENARIO);
    expect(watch.applyIntent(brush(0, 0))).toBe(false);
    expect(watch.applyIntent(brush(1, 0, 2))).toBe(false);
  });

  it('keeps separate alarm and home fields per colony for the overlay switch', () => {
    const b = make(STUB_WAR_SCENARIO);
    run(b, 200);
    const keys = (colony: number, type: number): number => {
      let n = 0;
      b.forEachFieldChunk(colony, [type as PheromoneType], () => n++);
      return n;
    };
    expect(keys(0, PheromoneType.Alarm)).toBeGreaterThan(0);
    expect(keys(1, PheromoneType.Alarm)).toBeGreaterThan(0);
    expect(keys(0, PheromoneType.Home)).toBeGreaterThan(0);
    expect(keys(1, PheromoneType.Home)).toBeGreaterThan(0);
    const out = new Uint8Array(FIELD_CHUNK_BYTES);
    let any = false;
    b.forEachFieldChunk(0, [PheromoneType.Alarm], (key) => {
      b.encodeFieldChunk(key, out);
      if (out.some((v) => v > 0)) any = true;
    });
    expect(any).toBe(true);
  });

  it('serves world objects with one entrance per colony and writes plain aggregates too', () => {
    const b = make(STUB_WAR_SCENARIO);
    const w = b.readWorldObjects();
    expect(w.entrances.map((e) => e.colony)).toEqual([0, 1]);
    const agg = new Int32Array(AGGREGATE_WORDS);
    b.writeAggregates(agg);
    expect(agg[Agg.ANTS_ALIVE]).toBe(2 * STUB_WAR_ANTS);
  });

  it('is deterministic: death ticks depend on kind, colony and ant only', () => {
    expect(stubWarDeathTick('win', 1, 29)).toBeLessThan(STUB_WAR_END_TICK);
    expect(stubWarDeathTick('win', 0, 12)).toBe(Infinity);
    expect(stubWarDeathTick('draw', 0, 3)).toBe(stubWarDeathTick('draw', 0, 3));
    const a = make(STUB_WAR_SCENARIO);
    const c = make(STUB_WAR_SCENARIO);
    run(a, 321);
    run(c, 321);
    expect(Array.from(new Uint8Array(snapshot(a).flags))).toEqual(
      Array.from(new Uint8Array(snapshot(c).flags)),
    );
  });
});
