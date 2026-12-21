import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGGREGATE_WORDS,
  Agg,
  ColonyFlag,
  DEATH_CAUSE_COUNT,
  DeathCause,
  EntityFlag,
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
  FIXTURE_TICK_B,
  INPUT_LOG_VERSION,
  INSPECT_WORDS,
  InspectWord,
  KindCode,
  LogKind,
  LogPayloadBytes,
  PROTOCOL_VERSION,
  POLICY_PAYLOAD_BYTES,
  PolicyKey,
  QueenState,
  SIM_AGGREGATE_WORDS,
  SNAPSHOT_LAYOUT_VERSION,
  TASK_COUNT_WORDS,
  WorkerVisual,
  buildSnapshotV2Inspect,
  buildSnapshotV2Slot,
  buildSnapshotV2World,
  decodeInspectWords,
  decodeVisual,
  decodeWorldObjects,
  encodeInspectWords,
  encodeWorldObjects,
  encodeWorldObjectsV3,
  fixtureColonyPanel,
  fixtureInspectWorker,
  fixtureWorld,
  isCarryingVisual,
  isPolicyKey,
  isPolicyValue,
  packVisual,
  readColonyPanel,
  readPolicyPayload,
  slotByteLength,
  slotByteLengthV5,
  slotByteLengthV2,
  slotByteLengthV3,
  createSlotViewsV2,
  writeColonyPanel,
  writePolicyPayload,
  NEST_WORDS,
  type PolicyIntent,
} from './index.ts';

describe('versions', () => {
  it('are the ADR-009 section 8.1 values (protocol 4, layout 3, log 4)', () => {
    expect([PROTOCOL_VERSION, SNAPSHOT_LAYOUT_VERSION, INPUT_LOG_VERSION]).toEqual([9, 6, 6]);
  });
});

describe('policy', () => {
  it('fixes key ids', () => {
    expect(Object.values(PolicyKey)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(PolicyKey.RISK).toBe(6);
  });
  it('validates keys and ranges', () => {
    expect(isPolicyKey(6)).toBe(true);
    expect(isPolicyKey(7)).toBe(true);
    expect(isPolicyKey(8)).toBe(false);
    expect(isPolicyKey(-1)).toBe(false);
    expect(isPolicyKey(1.5)).toBe(false);
    expect(isPolicyValue(PolicyKey.FORAGE_BIAS, -100)).toBe(true);
    expect(isPolicyValue(PolicyKey.FORAGE_BIAS, 101)).toBe(false);
    expect(isPolicyValue(PolicyKey.CASTE_MAJOR_PCT, -1)).toBe(false);
    expect(isPolicyValue(PolicyKey.CASTE_REPRO_PCT, 100)).toBe(true);
    expect(isPolicyValue(PolicyKey.RISK, -100)).toBe(true);
    expect(isPolicyValue(PolicyKey.RISK, 0.5)).toBe(false);
    expect(isPolicyValue(99, 0)).toBe(false);
  });
  it('round-trips the 4-byte log payload for every key at both extremes', () => {
    expect(LogKind.Policy).toBe(5);
    expect(LogPayloadBytes.Policy).toBe(POLICY_PAYLOAD_BYTES);
    for (const key of Object.values(PolicyKey)) {
      for (const value of [-100, -1, 0, 1, 100]) {
        if (!isPolicyValue(key, value)) continue;
        const buf = new ArrayBuffer(8);
        const view = new DataView(buf);
        const intent: PolicyIntent = { kind: 'policy', colony: 3, key, value };
        writePolicyPayload(view, 2, intent);
        expect(readPolicyPayload(view, 2)).toEqual({ colony: 3, key, value });
      }
    }
  });
  it('encodes as u8 colony, u8 key, i8 value, u8 0', () => {
    const b = new Uint8Array(4);
    writePolicyPayload(new DataView(b.buffer), 0, { kind: 'policy', colony: 1, key: 2, value: -5 });
    expect(Array.from(b)).toEqual([1, 2, 251, 0]);
  });
  it('rejects bad payloads', () => {
    const bad = (bytes: number[]): (() => unknown) => {
      const b = new Uint8Array(bytes);
      return () => readPolicyPayload(new DataView(b.buffer), 0);
    };
    expect(bad([0, 9, 0, 0])).toThrow(/unknown policy key/);
    expect(bad([0, 4, 0xff, 0])).toThrow(/out of range/); // -1 for a 0..100 key
    expect(bad([0, 0, 0, 1])).toThrow(/pad/);
  });
});

describe('aggregates layout 2', () => {
  it('keeps every sim word inside 0..199 and below the bridge words', () => {
    const simWords = Object.entries(Agg).filter(([, v]) => v < 200);
    for (const [, v] of simWords) expect(v).toBeLessThan(SIM_AGGREGATE_WORDS);
    expect(Agg.LAST_TICK_US).toBe(200);
    expect(AGGREGATE_WORDS).toBe(768);
  });
  it('has the ADR word indices', () => {
    expect(Agg.PANEL_COLONY).toBe(27);
    expect(Agg.COLONY_FLAGS).toBe(28);
    expect(Agg.GAME_DAY).toBe(29);
    expect(Agg.WORKERS).toBe(32);
    expect(Agg.AGE_CALLOW).toBe(36);
    expect(Agg.TASK_COUNT_FIRST).toBe(40);
    expect(Agg.AGE_DECILE_FIRST).toBe(48);
    expect(Agg.EGGS).toBe(60);
    expect(Agg.LARVAE_STALLED).toBe(64);
    expect(Agg.STORE_SUGAR_UG).toBe(70);
    expect(Agg.TARGET_PREY_UG).toBe(79);
    expect(Agg.EGGS_LAID_CUM).toBe(80);
    expect(Agg.DEATHS_CUM_FIRST).toBe(84);
    expect(Agg.PREV_DAY_EGGS_LAID).toBe(100);
    expect(Agg.PREV_DAY_DEATHS_FIRST).toBe(104);
    expect(Agg.QUEEN_STATE).toBe(120);
    expect(Agg.QUEEN_AGE_GAME_DAYS).toBe(124);
    expect(Agg.STIMULUS_Q8_FIRST).toBe(128);
    expect(Agg.POLICY_TARGET_FIRST).toBe(136);
    expect(Agg.POLICY_BIAS_EFF_Q8_FIRST).toBe(144);
    expect(Agg.CORPSES_CUE).toBe(152);
    expect(Agg.LOAD_MULTIPLIER_PREY).toBe(159);
  });
  it('range sizes match the enum sizes', () => {
    expect(Agg.TASK_COUNT_LAST - Agg.TASK_COUNT_FIRST + 1).toBe(TASK_COUNT_WORDS);
    expect(Agg.DEATHS_CUM_LAST - Agg.DEATHS_CUM_FIRST + 1).toBe(DEATH_CAUSE_COUNT);
    expect(Agg.PREV_DAY_DEATHS_LAST - Agg.PREV_DAY_DEATHS_FIRST + 1).toBe(DEATH_CAUSE_COUNT);
    expect(Agg.POLICY_TARGET_LAST - Agg.POLICY_TARGET_FIRST + 1).toBe(7);
    expect(Agg.AGE_DECILE_LAST - Agg.AGE_DECILE_FIRST + 1).toBe(10);
    expect(DeathCause.OUTSIDE).toBe(12);
  });
  it('writes and reads the panel, leaving reserved words zero', () => {
    const a = new Int32Array(AGGREGATE_WORDS);
    writeColonyPanel(a, fixtureColonyPanel());
    const p = readColonyPanel(a);
    expect(p).toEqual({ ...fixtureColonyPanel() });
    for (const i of [31, 65, 69, 125, 127, 143, 160, 199]) expect(a[i]).toBe(0);
    expect(p.flags & ColonyFlag.QUEEN_ALIVE).toBeTruthy();
    expect(p.queen.state).toBe(QueenState.ALIVE);
  });
  it('a partial write touches only the named words', () => {
    const a = new Int32Array(AGGREGATE_WORDS).fill(7);
    writeColonyPanel(a, {
      workers: 3,
      queen: { state: 2, reserveQ8: 1, satietyQ8: 2, layRatePerGameDay: 3, ageGameDays: 4 },
    });
    expect(a[Agg.WORKERS]).toBe(3);
    expect(a[Agg.QUEEN_STATE]).toBe(2);
    expect(a[Agg.QUEENS]).toBe(7);
  });
});

describe('entity flags and visual codes', () => {
  it('adds starving as bit 3', () => {
    expect(EntityFlag).toEqual({
      ALIVE: 1,
      CARRYING: 2,
      FAR: 4,
      STARVING: 8,
      FIGHTING: 16,
      INJURED: 32,
    });
  });
  it('packs and decodes kind << 4 | detail', () => {
    expect(packVisual(KindCode.LARVA, 3)).toBe(0x33);
    expect(decodeVisual(0x5b)).toEqual({ kind: 5, detail: 11 });
    expect(packVisual(KindCode.WORKER, WorkerVisual.CALLOW)).toBe(12);
    for (let v = 0; v < 256; v++) {
      const d = decodeVisual(v);
      expect(packVisual(d.kind, d.detail)).toBe(v);
    }
  });
  it('knows carrying workers', () => {
    expect(isCarryingVisual(packVisual(KindCode.WORKER, WorkerVisual.CARRYING_PREY))).toBe(true);
    expect(isCarryingVisual(packVisual(KindCode.WORKER, WorkerVisual.NURSE))).toBe(false);
    expect(isCarryingVisual(packVisual(KindCode.LARVA, 2))).toBe(false);
  });
  it('slot size is 64 + 3072 + 1536 + 18 per entity, rounded to 64 (layout 6; 4288 in layout 5; 2048 words in layout 4; 17 per entity in layout 3)', () => {
    expect(slotByteLength(64)).toBe(5824);
    expect(slotByteLengthV5(64)).toBe(4288);
    expect(slotByteLengthV3(64)).toBe(3200);
    expect(slotByteLengthV2(64)).toBe(2112);
  });
});

describe('inspect words', () => {
  it('has the ADR word order and size', () => {
    expect(INSPECT_WORDS).toBe(40);
    expect(InspectWord.POS_Y).toBe(5);
    expect(InspectWord.LIFESPAN_TICKS).toBe(9);
    expect(InspectWord.CARRIED_AMOUNT).toBe(15);
    expect(InspectWord.DEATH_CAUSE).toBe(21);
    expect(InspectWord.THETA_EFF_FIRST + 7).toBe(INSPECT_WORDS - 3);
    expect(InspectWord.SIZE_TENTH_MM).toBe(INSPECT_WORDS - 1);
  });
  it('round-trips', () => {
    const info = fixtureInspectWorker();
    expect(decodeInspectWords(encodeInspectWords(info))).toEqual(info);
    const v3Words = encodeInspectWords({ ...info, nest: 5, sizeTenthMm: 9 }, new Int32Array(38));
    expect(decodeInspectWords(v3Words)).toEqual(info); // 38 words decode with nest and size 0
    expect(() => decodeInspectWords(new Int32Array(5))).toThrow();
  });
});

describe('world objects (fixture world through format 3 and 4)', () => {
  it('round-trips piles with nutrient and cap, and nests', () => {
    const w = fixtureWorld();
    const d = decodeWorldObjects(encodeWorldObjectsV3(w));
    expect(d.piles).toEqual(w.piles.map((p) => ({ ...p, storeKind: p.nutrient, food: 0 })));
    expect(d.nests).toEqual((w.nests ?? []).map((n) => ({ ...n, flags: 1 })));
    expect(d.entrances).toEqual(
      w.entrances.map((e, i) => ({ ...e, nest: i, flags: 5, moundCells: 0 })),
    );
    expect(decodeWorldObjects(encodeWorldObjects(w))).toEqual(d);
  });
  it('has the ADR sizes', () => {
    expect(NEST_WORDS).toBe(51);
    const buf = encodeWorldObjectsV3(fixtureWorld());
    const i = new Int32Array(buf);
    expect(i[0]).toBe(3);
    expect(i[5]).toBe(1);
    expect(i.length).toBe(8 + 4 + 2 * 8 + 51);
  });
  it('upgrades a format 1 message', () => {
    const v1 = new Int32Array([1, 100, 200, 1, 1, 0, 0, 0, 1, 2, 0, 0, 10, 20, 0, 5, 777]);
    const w = decodeWorldObjects(v1.buffer);
    expect(w.nests).toEqual([]);
    expect(w.piles).toEqual([
      {
        x: 10,
        y: 20,
        layer: 0,
        radiusPu: 5,
        amount: 777,
        nutrient: 0,
        storeKind: 0,
        food: 0,
        capUg: 777,
      },
    ]);
  });
  it('rejects bad zone counts, sizes and formats', () => {
    const good = new Int32Array(encodeWorldObjectsV3(fixtureWorld()));
    const badZones = good.slice();
    badZones[8 + 4 + 16 + 9] = 9;
    expect(() => decodeWorldObjects(badZones.buffer)).toThrow();
    expect(() => decodeWorldObjects(good.slice(0, good.length - 1).buffer)).toThrow();
    const badFormat = good.slice();
    badFormat[0] = 5;
    expect(() => decodeWorldObjects(badFormat.buffer)).toThrow();
  });
});

describe('snapshot-v2 fixtures', () => {
  const dir = fileURLToPath(new URL('../fixtures/snapshot-v2/', import.meta.url));
  const files: Record<string, Uint8Array | string> = {
    'slot-a.bin': new Uint8Array(buildSnapshotV2Slot(0)),
    'slot-b.bin': new Uint8Array(buildSnapshotV2Slot(1)),
    'world.bin': new Uint8Array(buildSnapshotV2World()),
    'inspect.json':
      JSON.stringify(
        {
          worker: Array.from(buildSnapshotV2Inspect()[0] as Int32Array),
          larva: Array.from(buildSnapshotV2Inspect()[1] as Int32Array),
        },
        null,
        1,
      ) + '\n',
    'manifest.json':
      JSON.stringify(
        {
          layout: 2, // frozen: the snapshot-v2 slots keep layout 2; world.bin is format 3
          protocol: 3,
          capacity: FIXTURE_CAPACITY,
          slotBytes: slotByteLengthV2(FIXTURE_CAPACITY),
          tickA: FIXTURE_TICK_A,
          tickB: FIXTURE_TICK_B,
          files: ['slot-a.bin', 'slot-b.bin', 'world.bin', 'inspect.json'],
          note: 'Generated by v2-contract.test.ts (UPDATE_FIXTURES=1). One slot per file: header, aggregates, entity columns. Not a simulation.',
        },
        null,
        1,
      ) + '\n',
  };
  it('are up to date (UPDATE_FIXTURES=1 regenerates them)', () => {
    if (process.env.UPDATE_FIXTURES === '1') {
      mkdirSync(dir, { recursive: true });
      for (const [name, data] of Object.entries(files)) writeFileSync(dir + name, data);
    }
    expect(existsSync(dir)).toBe(true);
    for (const [name, data] of Object.entries(files)) {
      const disk = readFileSync(dir + name);
      const want = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data);
      expect(disk.equals(want), name).toBe(true);
    }
  });
  it('decode as a consistent layout 2 slot', () => {
    const bytes = readFileSync(dir + 'slot-a.bin');
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const v = createSlotViewsV2(buf, 0, FIXTURE_CAPACITY);
    expect(v.header[0]).toBe(FIXTURE_TICK_A);
    const p = readColonyPanel(v.aggregates);
    expect(p.workers).toBe(p.ageBands.reduce((s, x) => s + x, 0));
    expect(p.workers).toBe(p.taskCount.reduce((s, x) => s + x, 0));
    expect(p.workers).toBe(p.ageDecile.reduce((s, x) => s + x, 0));
    expect(p.brood).toBe(p.eggs + p.larvae + p.pupae);
    expect(p.adultDeathsCum + p.broodDeathsCum).toBe(p.deathsCum.reduce((a, x) => a + x, 0));
    let starving = 0;
    for (let i = 0; i < v.header[1]!; i++)
      if (((v.flags[i] as number) & EntityFlag.STARVING) !== 0) starving++;
    expect(starving).toBe(1);
  });
});
