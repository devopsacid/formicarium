import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGGREGATE_BYTES,
  AGGREGATE_BYTES_V4,
  AGGREGATE_WORDS,
  AGGREGATE_WORDS_V4,
  Agg,
  ENTITY_BYTES,
  ENTITY_COLUMNS_OFFSET_V5,
  ENTITY_COLUMNS_OFFSET_V4,
  ENTITY_LAYOUT_VERSION,
  EntityFlag,
  FIXTURE_V5_ANTS,
  FIXTURE_V5_CAPACITY,
  FIXTURE_V5_TICK_A,
  FIXTURE_V5_TICK_B,
  INPUT_LOG_VERSION,
  Hdr,
  NestWarState,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  WAR_MAX_COLONIES,
  WAR_NONE_COLONY,
  WAR_WORDS,
  WORLD_OBJECTS_FORMAT,
  WarCol,
  WarControl,
  WarEndReason,
  WarProfileId,
  WarState,
  buildSnapshotV4Slot,
  buildSnapshotV5Slot,
  createSlotViews,
  createSlotViewsV5,
  createSlotViewsV4,
  fixtureWarPanel,
  readNestBuildPanel,
  readWarColonyRow,
  readWarPanel,
  slotByteLength,
  slotByteLengthV4,
  slotByteLengthV5,
  slotColumnOffsetsV5,
  slotColumnOffsetsV4,
  writeWarPanel,
  FIXTURE_CAPACITY,
} from './index.ts';
import {
  CopySnapshotReader,
  SharedSnapshotReader,
  createSharedSnapshotBuffer,
  initSharedControl,
} from './snapshot-bridge.ts';

describe('snapshot layout 5 versions and sizes', () => {
  it('layout 5 words are frozen: the layout 6 build bumps protocol, layout and log', () => {
    expect([
      PROTOCOL_VERSION,
      SNAPSHOT_LAYOUT_VERSION,
      INPUT_LOG_VERSION,
      ENTITY_LAYOUT_VERSION,
      WORLD_OBJECTS_FORMAT,
    ]).toEqual([9, 6, 6, 3, 4]);
  });
  it('has 768 aggregate words and the entity columns at byte 3136', () => {
    expect(AGGREGATE_WORDS).toBe(768);
    expect(AGGREGATE_BYTES).toBe(3072);
    expect(ENTITY_COLUMNS_OFFSET_V5).toBe(64 + 3072);
    expect(ENTITY_COLUMNS_OFFSET_V5).toBe(3136);
    expect(ENTITY_BYTES).toBe(18);
    expect(slotByteLengthV5(64)).toBe(Math.ceil((3136 + 18 * 64) / 64) * 64);
    expect(slotByteLengthV5(64) % 64).toBe(0);
  });
  it('keeps the frozen layout 4 helpers', () => {
    expect(AGGREGATE_WORDS_V4).toBe(512);
    expect(AGGREGATE_BYTES_V4).toBe(2048);
    expect(ENTITY_COLUMNS_OFFSET_V4).toBe(2112);
    expect(slotByteLengthV4(64)).toBe(3264);
    expect(slotByteLengthV4(1000)).toBe(Math.ceil((2112 + 18_000) / 64) * 64);
    expect(slotColumnOffsetsV4(100).posX).toBe(2112);
    expect(slotColumnOffsetsV5(100).posX).toBe(3136);
    expect(slotColumnOffsetsV5(100).carried - slotColumnOffsetsV5(100).posX).toBe(17 * 100);
    const v4 = createSlotViewsV4(new ArrayBuffer(slotByteLengthV4(9)), 0, 9);
    expect(v4.aggregates.length).toBe(512);
    const v5 = createSlotViewsV5(new ArrayBuffer(slotByteLengthV5(9)), 0, 9);
    expect(v5.aggregates.length).toBe(768);
  });
  it('rejects a layout 4 control block at the shared reader', () => {
    const sab = createSharedSnapshotBuffer(16);
    initSharedControl(sab, 16);
    const ctl = new Int32Array(sab, 0, 16);
    ctl[1] = 4; // Ctl.LAYOUT_VERSION of an old writer
    expect(() => new SharedSnapshotReader(sab)).toThrow(/layout version/);
    ctl[1] = SNAPSHOT_LAYOUT_VERSION;
    ctl[3] = slotByteLengthV4(16); // and an old slot size
    expect(() => new SharedSnapshotReader(sab)).toThrow(/slot size/);
    ctl[3] = slotByteLength(16);
    expect(() => new SharedSnapshotReader(sab)).not.toThrow();
  });
  it('rejects a layout 4 sized buffer at the copy reader', () => {
    const r = new CopySnapshotReader(8, () => undefined);
    r.push(new ArrayBuffer(slotByteLengthV4(8)));
    expect(r.acquire()).toBeNull();
    r.push(new ArrayBuffer(slotByteLength(8)));
    expect(r.acquire()?.latest.header[Hdr.TICK]).toBe(0);
  });
});

describe('aggregate word names (layout 5)', () => {
  it('places the colony table and war header as ADR-011 section 5.2', () => {
    expect(Agg.COLONY_TABLE_FIRST).toBe(512);
    expect(Agg.COLONY_ROW_WORDS).toBe(16);
    expect(Agg.COLONY_TABLE_LAST).toBe(639);
    expect(Agg.COLONY_TABLE_FIRST + WAR_MAX_COLONIES * Agg.COLONY_ROW_WORDS - 1).toBe(639);
    expect([
      Agg.WAR_STATE,
      Agg.WAR_COLONY_COUNT,
      Agg.WAR_PLAYER_COLONY,
      Agg.WAR_WINNER,
      Agg.WAR_END_REASON,
      Agg.WAR_END_TICK,
      Agg.WAR_MAX_TICK,
    ]).toEqual([640, 641, 642, 643, 644, 645, 646]);
    expect(WAR_WORDS).toBe(144);
    expect(Agg.INFECTED_COUNT).toBeLessThan(Agg.COLONY_TABLE_FIRST);
  });
  it('names the colony row words', () => {
    expect(Object.values(WarCol)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(WarCol.NEST_STATE).toBe(10);
    expect(WarCol.START_ANTS).toBe(13);
  });
  it('has the enums', () => {
    expect(EntityFlag).toMatchObject({ ALIVE: 1, CARRYING: 2, FAR: 4, STARVING: 8 });
    expect(EntityFlag.FIGHTING).toBe(16);
    expect(EntityFlag.INJURED).toBe(32);
    expect(WarProfileId).toEqual({ GENERIC: 0, LASIUS_NIGER: 1, TETRAMORIUM_CAESPITUM: 2 });
    expect(WarState).toEqual({ NONE: 0, RUNNING: 1, ENDED: 2 });
    expect(WarEndReason).toEqual({ NONE: 0, ELIMINATION: 1, RAIDED_OUT: 2, TIMEOUT: 3 });
    expect(NestWarState).toEqual({ OK: 0, UNDER_ATTACK: 1, BREACHED: 2, RAIDED_OUT: 3 });
    expect(WarControl).toEqual({ NONE: 0, PLAYER: 1, AI: 2 });
    expect(WAR_NONE_COLONY).toBe(255);
  });
});

describe('war panel codec', () => {
  it('round-trips the fixture panels', () => {
    for (const step of [0, 1] as const) {
      const a = new Int32Array(AGGREGATE_WORDS);
      writeWarPanel(a, fixtureWarPanel(step));
      expect(readWarPanel(a)).toEqual(fixtureWarPanel(step));
    }
  });
  it('reads a zero block as no war', () => {
    const p = readWarPanel(new Int32Array(AGGREGATE_WORDS));
    expect(p).toMatchObject({ state: WarState.NONE, colonyCount: 0, colonies: [] });
  });
  it('writes into the words of the table and touches nothing else', () => {
    const a = new Int32Array(AGGREGATE_WORDS).fill(-7);
    writeWarPanel(a, fixtureWarPanel(0));
    for (let i = 0; i < AGGREGATE_WORDS; i++) {
      const inBlock = i >= 512 && i <= 655;
      if (!inBlock) expect(a[i], `word ${i}`).toBe(-7);
    }
    // rows beyond colonyCount and the reserved header words are cleared
    for (let i = 512 + 32; i <= 655; i++) if (i < 640 || i > 646) expect(a[i]).toBe(0);
    expect(a[Agg.WAR_PLAYER_COLONY]).toBe(0);
    expect(a[Agg.WAR_WINNER]).toBe(255);
    const row1 = 512 + 16 + WarCol.NEST_STATE;
    expect(a[row1]).toBe(NestWarState.UNDER_ATTACK);
  });
  it('round-trips a full 8-colony table with distinct words', () => {
    const colonies = Array.from({ length: 8 }, (_, c) => ({
      alive: c + 1,
      inside: c + 2,
      fighting: c + 3,
      injured: c + 4,
      deadCum: c + 5,
      killsCum: c + 6,
      foodStore: 1000 + c,
      foodDeliveredCum: c + 8,
      corpsesRetrievedCum: c + 9,
      raidPressureQ8: 255 - c,
      nestState: c % 4,
      control: c % 3,
      profileId: c % 3,
      startAnts: 5000 + c,
    }));
    const p = {
      state: WarState.ENDED,
      colonyCount: 8,
      playerColony: 3,
      winner: 5,
      endReason: WarEndReason.TIMEOUT,
      endTick: 72_000,
      maxTick: 72_000,
      colonies,
    };
    const a = new Int32Array(AGGREGATE_WORDS);
    writeWarPanel(a, p);
    expect(readWarPanel(a)).toEqual(p);
    expect(readWarColonyRow(a, 7)).toEqual(colonies[7]);
  });
  it('checks bounds', () => {
    const a = new Int32Array(AGGREGATE_WORDS);
    const p = fixtureWarPanel(0);
    const row = p.colonies[0] as (typeof p.colonies)[number];
    expect(() => readWarColonyRow(a, 8)).toThrow(RangeError);
    expect(() => readWarColonyRow(a, -1)).toThrow(RangeError);
    expect(() => readWarColonyRow(a, 1.5)).toThrow(RangeError);
    expect(() =>
      writeWarPanel(a, { ...p, colonyCount: 9, colonies: Array.from({ length: 9 }, () => row) }),
    ).toThrow(RangeError);
    expect(() => writeWarPanel(a, { ...p, colonyCount: 3 })).toThrow(RangeError);
    // a corrupt count word is clamped, not trusted
    a[Agg.WAR_COLONY_COUNT] = 99;
    expect(readWarPanel(a).colonies).toHaveLength(8);
    a[Agg.WAR_COLONY_COUNT] = -4;
    expect(readWarPanel(a).colonies).toHaveLength(0);
  });
  it('a layout 4 aggregate block does not reach the war words', () => {
    const v4 = createSlotViewsV4(buildSnapshotV4Slot(0), 0, FIXTURE_CAPACITY);
    expect(v4.aggregates.length).toBeLessThanOrEqual(Agg.COLONY_TABLE_FIRST);
    // the layout 4 panel still reads through the same word names
    expect(readNestBuildPanel(v4.aggregates).roomCount).toBe(3);
  });
});

describe('snapshot-v5 fixture', () => {
  const dir = fileURLToPath(new URL('../fixtures/snapshot-v5/', import.meta.url));
  const files: Record<string, Uint8Array | string> = {
    'slot-a.bin': new Uint8Array(buildSnapshotV5Slot(0)),
    'slot-b.bin': new Uint8Array(buildSnapshotV5Slot(1)),
    'manifest.json':
      JSON.stringify(
        {
          layout: 5, // frozen: the snapshot-v5 slots keep layout 5
          protocol: 8,
          capacity: FIXTURE_V5_CAPACITY,
          slotBytes: slotByteLengthV5(FIXTURE_V5_CAPACITY),
          tickA: FIXTURE_V5_TICK_A,
          tickB: FIXTURE_V5_TICK_B,
          files: ['slot-a.bin', 'slot-b.bin'],
          note: 'Generated by v5-contract.test.ts (UPDATE_FIXTURES=1). One slot per file: header, 768 aggregate words (war panel at 512..655), entity columns. A two-colony war running (A) and ended by elimination (B). Not a simulation.',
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
      expect(readFileSync(dir + name).equals(Buffer.from(data)), name).toBe(true);
    }
    expect(readFileSync(dir + 'slot-a.bin').length).toBe(slotByteLengthV5(FIXTURE_V5_CAPACITY));
  });
  it('is deterministic', () => {
    expect(Buffer.from(buildSnapshotV5Slot(0)).equals(Buffer.from(buildSnapshotV5Slot(0)))).toBe(
      true,
    );
    expect(Buffer.from(buildSnapshotV5Slot(0)).equals(Buffer.from(buildSnapshotV5Slot(1)))).toBe(
      false,
    );
  });
  it('reads back through the views, and the counts add up', () => {
    for (const step of [0, 1] as const) {
      const v = createSlotViewsV5(buildSnapshotV5Slot(step), 0, FIXTURE_V5_CAPACITY);
      const panel = readWarPanel(v.aggregates);
      expect(panel).toEqual(fixtureWarPanel(step));
      expect(v.header[Hdr.TICK]).toBe(step === 0 ? FIXTURE_V5_TICK_A : FIXTURE_V5_TICK_B);
      const fighting = [0, 0];
      const injured = [0, 0];
      let corpses = 0;
      for (let i = 0; i < FIXTURE_V5_ANTS; i++) {
        const f = v.flags[i] as number;
        const c = v.colony[i] as number;
        expect(c).toBeLessThan(2);
        if ((f & EntityFlag.ALIVE) === 0) corpses++;
        if (f & EntityFlag.FIGHTING) fighting[c]!++;
        if (f & EntityFlag.INJURED) injured[c]!++;
      }
      expect(corpses).toBe(1);
      expect(fighting).toEqual([3, 3]);
      expect(injured).toEqual([2, 1]);
      if (step === 0) {
        expect(panel.colonies[0]?.fighting).toBe(3);
        expect(panel.colonies[0]?.injured).toBe(2);
        expect(panel.colonies[1]?.injured).toBe(1);
      }
    }
  });
  it('a non-war v5 slot has WAR_STATE 0', () => {
    const v = createSlotViews(new ArrayBuffer(slotByteLength(4)), 0, 4);
    expect(readWarPanel(v.aggregates).state).toBe(WarState.NONE);
  });
});
