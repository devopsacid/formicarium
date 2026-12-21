import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGGREGATE_BYTES,
  AGGREGATE_WORDS,
  Agg,
  ENTITY_BYTES,
  ENTITY_COLUMNS_OFFSET,
  ENTITY_LAYOUT_VERSION,
  EntityFlag,
  FIXTURE_CAPACITY,
  FIXTURE_TICK_A,
  FIXTURE_TICK_B,
  INPUT_LOG_VERSION,
  INSPECT_WORDS,
  InspectKindId,
  KindCode,
  LOG_HEADER_FIXED_BYTES,
  LogKind,
  LogPayloadBytes,
  MAX_NESTS,
  NEST_BLOCK_ROWS,
  NEST_ROW_WORDS,
  NEST_SITE_PAYLOAD_BYTES,
  NestRowFlag,
  NestRowWord,
  NestWorldFlag,
  PROTOCOL_VERSION,
  PolicyKey,
  QueenVisual,
  SNAPSHOT_LAYOUT_VERSION,
  WORLD_OBJECTS_FORMAT,
  WorkerVisual,
  ZoneKind,
  buildSnapshotV3Inspect,
  buildSnapshotV3Slot,
  buildSnapshotV3World,
  clearNestRow,
  createSlotViewsV3,
  slotByteLengthV3,
  ENTITY_BYTES_V3,
  decodeInspectWords,
  decodeLogHeader,
  decodeVisual,
  decodeWorldObjects,
  encodeLogHeader,
  encodeWorldObjectsV3,
  fixtureColonyPanelV3,
  fixtureNestRows,
  fixtureWorldV3,
  isCarryingVisual,
  isGameSetup,
  isNestSiteInside,
  isPolicyValue,
  nestRowOffset,
  packVisual,
  parseSetupId,
  readColonyPanel,
  readColonyPanelV3,
  readNestBlock,
  readNestRow,
  readNestSitePayload,
  setupId,
  slotByteLength,
  slotColumnOffsets,
  snapshotByteLength,
  writeColonyPanelV3,
  writeNestRow,
  writeNestSitePayload,
  type InputLogHeader,
  type NestRow,
} from './index.ts';

describe('versions and sizes (ADR-009 section 8.1)', () => {
  it('are the new values', () => {
    expect([
      PROTOCOL_VERSION,
      SNAPSHOT_LAYOUT_VERSION,
      ENTITY_LAYOUT_VERSION,
      INPUT_LOG_VERSION,
    ]).toEqual([9, 6, 3, 6]);
    expect(WORLD_OBJECTS_FORMAT).toBe(4);
    expect(MAX_NESTS).toBe(16);
  });
  it('has 768 aggregate words (512 in layout 3 and 4) and 18 entity bytes (17 in layout 3)', () => {
    expect(AGGREGATE_WORDS).toBe(768);
    expect(AGGREGATE_BYTES).toBe(3072);
    expect(ENTITY_BYTES).toBe(18);
    expect(ENTITY_BYTES_V3).toBe(17);
    expect(ENTITY_COLUMNS_OFFSET).toBe(64 + 3072 + 1536);
    expect(slotByteLength(1000)).toBe(Math.ceil((4672 + 18_000) / 64) * 64);
    expect(slotByteLengthV3(1000)).toBe(Math.ceil((2112 + 17_000) / 64) * 64);
    expect(snapshotByteLength(64)).toBe(64 + 5 * slotByteLength(64));
  });
  it('puts the size column after visual and the carried column last', () => {
    const o = slotColumnOffsets(100);
    expect(o.size).toBe(o.visual + 100);
    expect(o.carried).toBe(o.size + 100);
    expect(o.carried + 100).toBe(ENTITY_COLUMNS_OFFSET + ENTITY_BYTES * 100);
  });
});

describe('aggregates layout 3 indices', () => {
  it('has the ADR word numbers', () => {
    expect(Agg.STORE_SEED_UG).toBe(160);
    expect(Agg.PROCESS_YIELD_PREY_UG_CUM).toBe(167);
    expect(Agg.NEST_COUNT).toBe(168);
    expect(Agg.NESTS_FOUNDED_CUM).toBe(169);
    expect(Agg.NESTS_ABANDONED_CUM).toBe(170);
    expect(Agg.WORKERS_RELOCATING).toBe(171);
    expect(Agg.QUEENS_REARED_CUM).toBe(172);
    expect(Agg.TEMPERATURE_CQ8).toBe(173);
    expect(Agg.WORKERS_BY_CASTE_FIRST).toBe(174);
    expect(Agg.WORKERS_BY_CASTE_LAST).toBe(181);
    expect(Agg.BROOD_DESTINED_BY_CASTE_FIRST).toBe(182);
    expect(Agg.BROOD_DESTINED_BY_CASTE_LAST).toBe(189);
    expect(Agg.NEST_BLOCK_FIRST).toBe(256);
    expect(Agg.NEST_BLOCK_LAST).toBe(447);
    expect(Agg.NEST_BLOCK_FIRST + NEST_BLOCK_ROWS * NEST_ROW_WORDS - 1).toBe(Agg.NEST_BLOCK_LAST);
  });
  it('has no two named words on the same index except the declared v2 aliases', () => {
    const seen = new Map<number, string>();
    const aliases = new Set(['FOOD_REMAINING_UG', 'PILE_STOCK_UG_FIRST', 'PILE_STOCK_UG_LAST']);
    for (const [name, i] of Object.entries(Agg)) {
      if (aliases.has(name)) continue;
      expect(seen.get(i), `${name} vs ${seen.get(i)}`).toBeUndefined();
      seen.set(i, name);
    }
  });
  it('keeps the bridge words outside the sim blocks', () => {
    expect(Agg.LAST_TICK_US).toBe(200);
    expect(Agg.PHASE_US_LAST).toBe(216);
    expect(Agg.PHASE_US_LAST).toBeLessThan(Agg.NEST_BLOCK_FIRST);
    expect(Agg.POLICY_TARGET_EXPANSION).toBeGreaterThan(Agg.POLICY_TARGET_LAST);
    expect(Agg.POLICY_TARGET_EXPANSION).toBeLessThan(Agg.POLICY_BIAS_EFF_Q8_FIRST);
  });
  it('round-trips the colony block additions without touching other words', () => {
    const a = new Int32Array(AGGREGATE_WORDS).fill(7);
    const p = fixtureColonyPanelV3();
    writeColonyPanelV3(a, p);
    expect(readColonyPanelV3(a)).toEqual(p);
    expect(a[Agg.WORKERS]).toBe(7);
    expect(a[190]).toBe(7);
    expect(a[Agg.NEST_BLOCK_FIRST]).toBe(7);
  });
  it('a partial write leaves the rest alone and missing arrays entries write 0', () => {
    const a = new Int32Array(AGGREGATE_WORDS).fill(3);
    writeColonyPanelV3(a, { nestCount: 4, workersByCaste: [1, 2] });
    expect(a[Agg.NEST_COUNT]).toBe(4);
    expect(Array.from(a.subarray(174, 182))).toEqual([1, 2, 0, 0, 0, 0, 0, 0]);
    expect(a[Agg.STORE_SEED_UG]).toBe(3);
  });
});

describe('per-nest block', () => {
  const row = (index: number, extra: Partial<NestRow> = {}): NestRow => ({
    index,
    layer: 2 + index,
    flags: NestRowFlag.ACTIVE,
    workersInside: 100 + index,
    queens: 1,
    brood: 50,
    storeSugarUg: 1,
    storePreyUg: 2,
    storeSeedUg: 3,
    targetSugarUg: 4,
    targetPreyUg: 5,
    targetSeedUg: 6,
    corpsesCue: 7,
    ...extra,
  });
  it('has 12 words per row in the ADR order', () => {
    expect(NEST_ROW_WORDS).toBe(12);
    expect(Object.values(NestRowWord)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(nestRowOffset(0)).toBe(256);
    expect(nestRowOffset(15)).toBe(256 + 15 * 12);
    expect(() => nestRowOffset(16)).toThrow();
    expect(() => nestRowOffset(-1)).toThrow();
  });
  it('writes and reads every row, and places words at the documented offsets', () => {
    const a = new Int32Array(AGGREGATE_WORDS);
    for (let i = 0; i < 16; i++) writeNestRow(a, row(i));
    for (let i = 0; i < 16; i++) expect(readNestRow(a, i)).toEqual(row(i));
    const at = 256 + 5 * 12;
    expect(a[at + 0]).toBe(7);
    expect(a[at + 2]).toBe(105);
    expect(a[at + 7]).toBe(3);
    expect(a[at + 10]).toBe(6);
    expect(a[at + 11]).toBe(7);
    expect(a[448]).toBe(0);
  });
  it('reads only used rows (LAYER 0 is unused) and clears a row', () => {
    const a = new Int32Array(AGGREGATE_WORDS);
    writeNestRow(a, row(0));
    writeNestRow(a, row(3));
    expect(readNestBlock(a).map((r) => r.index)).toEqual([0, 3]);
    clearNestRow(a, 0);
    expect(readNestBlock(a).map((r) => r.index)).toEqual([3]);
    expect(Array.from(a.subarray(256, 268)).every((x) => x === 0)).toBe(true);
  });
  it('has the flag bits of the ADR', () => {
    expect(NestRowFlag).toEqual({ ACTIVE: 1, QUEEN_PRESENT: 2, FOUNDING: 4, ORPHAN: 8 });
  });
});

describe('policy EXPANSION and nestSite', () => {
  it('EXPANSION is key 7 in -100..100', () => {
    expect(PolicyKey.EXPANSION).toBe(7);
    expect(isPolicyValue(PolicyKey.EXPANSION, -100)).toBe(true);
    expect(isPolicyValue(PolicyKey.EXPANSION, 100)).toBe(true);
    expect(isPolicyValue(PolicyKey.EXPANSION, 101)).toBe(false);
    expect(isPolicyValue(8, 0)).toBe(false);
  });
  it('nestSite payload is 12 bytes and round-trips, including negative pu', () => {
    expect(NEST_SITE_PAYLOAD_BYTES).toBe(12);
    expect(LogPayloadBytes.NestSite).toBe(12);
    expect(LogKind.NestSite).toBe(6);
    const b = new Uint8Array(12).fill(0xaa);
    const v = new DataView(b.buffer);
    writeNestSitePayload(v, 0, { kind: 'nestSite', colony: 3, x: 123_456, y: -9 });
    expect(Array.from(b.subarray(0, 4))).toEqual([3, 0, 0, 0]);
    expect(readNestSitePayload(v, 0)).toEqual({ colony: 3, x: 123_456, y: -9 });
  });
  it('rejects non-zero pad bytes', () => {
    const b = new Uint8Array(12);
    b[1] = 1;
    expect(() => readNestSitePayload(new DataView(b.buffer), 0)).toThrow(/pad/);
    b[1] = 0;
    b[3] = 1;
    expect(() => readNestSitePayload(new DataView(b.buffer), 0)).toThrow(/pad/);
  });
  it('is inside only within the world', () => {
    expect(isNestSiteInside(0, 0, 100, 50)).toBe(true);
    expect(isNestSiteInside(99, 49, 100, 50)).toBe(true);
    expect(isNestSiteInside(100, 0, 100, 50)).toBe(false);
    expect(isNestSiteInside(-1, 0, 100, 50)).toBe(false);
    expect(isNestSiteInside(1.5, 0, 100, 50)).toBe(false);
  });
});

describe('visual codes', () => {
  it('has details 13..15 and queen walking', () => {
    expect([WorkerVisual.CARRYING_SEED, WorkerVisual.PROCESSING, WorkerVisual.RELOCATING]).toEqual([
      13, 14, 15,
    ]);
    expect(QueenVisual.WALKING).toBe(1);
    expect(decodeVisual(packVisual(KindCode.QUEEN, QueenVisual.WALKING))).toEqual({
      kind: 1,
      detail: 1,
    });
  });
  it('counts a seed carrier as carrying', () => {
    expect(isCarryingVisual(packVisual(KindCode.WORKER, WorkerVisual.CARRYING_SEED))).toBe(true);
    expect(isCarryingVisual(packVisual(KindCode.WORKER, WorkerVisual.PROCESSING))).toBe(false);
    expect(isCarryingVisual(packVisual(KindCode.QUEEN, 13))).toBe(false);
  });
});

describe('GameSetup', () => {
  it('validates ids and difficulty', () => {
    expect(isGameSetup({ biome: 'garden', start: 'lasius_niger.colony10', difficulty: 1 })).toBe(
      true,
    );
    expect(isGameSetup({ biome: 'Garden', start: 'x', difficulty: 1 })).toBe(false);
    expect(isGameSetup({ biome: 'garden', start: 'a/b', difficulty: 1 })).toBe(false);
    expect(isGameSetup({ biome: 'garden', start: 'x', difficulty: 3 })).toBe(false);
    expect(isGameSetup({ biome: '', start: 'x', difficulty: 0 })).toBe(false);
    expect(isGameSetup(null)).toBe(false);
  });
  it('composes and parses the header id', () => {
    expect(setupId({ biome: 'garden', start: 'lasius_niger.colony10' })).toBe(
      'garden/lasius_niger.colony10',
    );
    expect(parseSetupId('garden/lasius_niger.colony10')).toEqual({
      biome: 'garden',
      start: 'lasius_niger.colony10',
    });
    expect(parseSetupId('garden')).toBeNull();
    expect(parseSetupId('a/b/c')).toBeNull();
    expect(parseSetupId('/b')).toBeNull();
  });
});

describe('FLG1 v4 header', () => {
  const base: Omit<InputLogHeader, 'logVersion'> = {
    protocolVersion: PROTOCOL_VERSION,
    seed: 7,
    dataHash: 0xdeadbeef,
    startTick: 0,
    startHashA: 1,
    startHashB: 2,
    entityLayoutVersion: ENTITY_LAYOUT_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    capacity: 1024,
    antCount: 300,
    scenario: 'trail-toy',
  };
  it('writes a named scenario with setupKind 0 and difficulty 0', () => {
    const bytes = encodeLogHeader(base);
    expect(bytes[42]).toBe(0);
    expect(bytes[43]).toBe(0);
    const { header, length } = decodeLogHeader(bytes);
    expect(length).toBe(bytes.length);
    expect(header.scenario).toBe('trail-toy');
    expect(header.setup).toBeNull();
    expect(header.logVersion).toBe(6);
  });
  it('writes a composed setup with setupKind 1, the difficulty byte and biome/start', () => {
    const setup = {
      biome: 'garden_warm',
      start: 'linepithema_humile.network',
      difficulty: 2,
    } as const;
    const bytes = encodeLogHeader({ ...base, scenario: '', setup });
    expect(bytes[42]).toBe(1);
    expect(bytes[43]).toBe(2);
    const n = new DataView(bytes.buffer).getUint16(40, true);
    expect(n).toBe('garden_warm/linepithema_humile.network'.length);
    expect(String.fromCharCode(...bytes.subarray(44, 44 + n))).toBe(
      'garden_warm/linepithema_humile.network',
    );
    expect(bytes.length).toBe(LOG_HEADER_FIXED_BYTES + ((n + 3) & ~3));
    const { header } = decodeLogHeader(bytes);
    expect(header.setup).toEqual(setup);
    expect(header.scenario).toBe('');
    expect(header.seed).toBe(7);
  });
  it('ignores `scenario` when a setup is given', () => {
    const setup = { biome: 'garden', start: 'a', difficulty: 0 } as const;
    const { header } = decodeLogHeader(encodeLogHeader({ ...base, setup }));
    expect(header.setup).toEqual(setup);
    expect(header.scenario).toBe('');
  });
  it('refuses a bad setup on write and bad kind, difficulty or id on read', () => {
    expect(() =>
      encodeLogHeader({ ...base, setup: { biome: 'Bad', start: 'a', difficulty: 0 } }),
    ).toThrow();
    const good = encodeLogHeader({
      ...base,
      scenario: '',
      setup: { biome: 'garden', start: 'a', difficulty: 1 },
    });
    const badKind = good.slice();
    badKind[42] = 2;
    expect(() => decodeLogHeader(badKind)).toThrow(/setup kind/);
    const badDiff = good.slice();
    badDiff[43] = 3;
    expect(() => decodeLogHeader(badDiff)).toThrow(/difficulty/);
    const noSlash = good.slice();
    noSlash[44 + 6] = 'x'.charCodeAt(0); // "garden/a" -> "gardenxa"
    expect(() => decodeLogHeader(noSlash)).toThrow(/setup id/);
    const scenarioWithDiff = encodeLogHeader(base);
    scenarioWithDiff[43] = 1;
    expect(() => decodeLogHeader(scenarioWithDiff)).toThrow(/setup kind/);
  });
  it('refuses version 3 logs', () => {
    const b = encodeLogHeader(base);
    new DataView(b.buffer).setUint16(4, 3, true);
    expect(() => decodeLogHeader(b)).toThrow(/unsupported log version 3/);
  });
});

describe('world objects format 3', () => {
  it('round-trips piles with storeKind and food, and nests with flags and the new zones', () => {
    const w = fixtureWorldV3();
    const d = decodeWorldObjects(encodeWorldObjectsV3(w));
    expect(d.piles.map((p) => [p.storeKind, p.food, p.nutrient])).toEqual([
      [0, 0, 0],
      [1, 1, 1],
      [2, 2, 2],
    ]);
    expect(d.piles[2]).toMatchObject({ amount: 4000, capUg: 4000, radiusPu: 6 * 256 });
    expect(d.nests).toHaveLength(2);
    expect(d.nests[0]?.zones.some((z) => z.kind === ZoneKind.GRANARY)).toBe(true);
    expect(d.nests[1]?.flags).toBe(NestWorldFlag.ACTIVE);
    expect(d.entrances).toHaveLength(2);
    expect(decodeWorldObjects(encodeWorldObjectsV3(d))).toEqual(d);
  });
  it('has the new zone kinds and the 8 word pile', () => {
    expect([ZoneKind.GRANARY, ZoneKind.GARDEN, ZoneKind.WASTE]).toEqual([8, 9, 10]);
    const one = new Int32Array(
      encodeWorldObjectsV3({
        widthPu: 10,
        heightPu: 10,
        entrances: [],
        piles: [{ x: 1, y: 2, layer: 0, radiusPu: 3, amount: 4, storeKind: 5, capUg: 6, food: 7 }],
      }),
    );
    expect(Array.from(one)).toEqual([3, 10, 10, 0, 1, 0, 0, 0, 1, 2, 0, 3, 4, 5, 6, 7]);
  });
  it('flags default to ACTIVE and can mark a mobile nest', () => {
    const w = fixtureWorldV3();
    const nest = { ...(w.nests?.[0] as NonNullable<typeof w.nests>[number]) };
    delete nest.flags;
    const d = decodeWorldObjects(
      encodeWorldObjectsV3({ ...w, nests: [nest, { ...nest, flags: 3 }] }),
    );
    expect(d.nests.map((n) => n.flags)).toEqual([1, 3]);
  });
  it('encodes up to 16 nests and drops the rest', () => {
    const w = fixtureWorldV3();
    const n = (w.nests as NonNullable<typeof w.nests>)[0] as NonNullable<typeof w.nests>[number];
    const many = decodeWorldObjects(
      encodeWorldObjectsV3({ ...w, nests: Array.from({ length: 20 }, () => n) }),
    );
    expect(many.nests).toHaveLength(16);
  });
  it('still decodes format 2 (7 word piles, nest word 10 zero): food 0, flags ACTIVE', () => {
    const w = new Int32Array(8 + 4 + 7 + 51);
    w.set([2, 1000, 2000, 1, 1, 1], 0);
    w.set([5, 6, 0, 0], 8); // entrance
    w.set([10, 20, 0, 30, 400, 1, 500], 12); // pile: nutrient 1
    const at = 19;
    w.set([2, 0, 0, 100, 80, 7, 8, 9, 10, 1, 0], at); // nest, zoneCount 1, word 10 = 0
    w.set([ZoneKind.QUEEN, 1, 2, 3, 4], at + 11);
    const d = decodeWorldObjects(w.buffer);
    expect(d.piles).toEqual([
      {
        x: 10,
        y: 20,
        layer: 0,
        radiusPu: 30,
        amount: 400,
        nutrient: 1,
        storeKind: 1,
        capUg: 500,
        food: 0,
      },
    ]);
    expect(d.nests[0]?.flags).toBe(1);
    expect(d.nests[0]?.zones).toEqual([{ kind: 1, x0: 1, y0: 2, x1: 3, y1: 4 }]);
  });
  it('rejects 17 nests and bad lengths', () => {
    const w = new Int32Array(8 + 17 * 51);
    w.set([3, 1, 1, 0, 0, 17], 0);
    expect(() => decodeWorldObjects(w.buffer)).toThrow();
    const good = new Int32Array(encodeWorldObjectsV3(fixtureWorldV3()));
    expect(() => decodeWorldObjects(good.slice(0, good.length - 1).buffer)).toThrow();
  });
});

describe('inspect words (protocol 4)', () => {
  it('uses the sim store kind numbering', () => {
    expect(InspectKindId).toEqual({ WORKER: 1, QUEEN: 2, MALE: 3, GYNE: 4, BROOD: 5, CORPSE: 6 });
    const [worker, larva, queen] = buildSnapshotV3Inspect() as [Int32Array, Int32Array, Int32Array];
    expect(worker.length).toBe(INSPECT_WORDS);
    expect(decodeInspectWords(worker)).toMatchObject({ kind: 1, nest: 0, sizeTenthMm: 38 });
    expect(decodeInspectWords(larva)).toMatchObject({ kind: 5, broodStage: 1 });
    expect(decodeInspectWords(queen)).toMatchObject({
      kind: 2,
      nest: 1,
      sizeTenthMm: 90,
      layer: 3,
    });
  });
});

describe('snapshot-v3 fixtures', () => {
  const dir = fileURLToPath(new URL('../fixtures/snapshot-v3/', import.meta.url));
  const inspect = buildSnapshotV3Inspect();
  const files: Record<string, Uint8Array | string> = {
    'slot-a.bin': new Uint8Array(buildSnapshotV3Slot(0)),
    'slot-b.bin': new Uint8Array(buildSnapshotV3Slot(1)),
    'world.bin': new Uint8Array(buildSnapshotV3World()),
    'inspect.json':
      JSON.stringify(
        {
          worker: Array.from(inspect[0] as Int32Array),
          larva: Array.from(inspect[1] as Int32Array),
          queen: Array.from(inspect[2] as Int32Array),
        },
        null,
        1,
      ) + '\n',
    'manifest.json':
      JSON.stringify(
        {
          layout: 3, // frozen: the snapshot-v3 slots keep layout 3; world.bin is format 3
          protocol: 4,
          worldFormat: 3,
          capacity: FIXTURE_CAPACITY,
          slotBytes: slotByteLengthV3(FIXTURE_CAPACITY),
          tickA: FIXTURE_TICK_A,
          tickB: FIXTURE_TICK_B,
          files: ['slot-a.bin', 'slot-b.bin', 'world.bin', 'inspect.json'],
          note: 'Generated by v3-contract.test.ts (UPDATE_FIXTURES=1). One slot per file: header, 512 aggregate words, entity columns incl. size. Not a simulation.',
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
  });
  it('builders are deterministic', () => {
    expect(Buffer.from(buildSnapshotV3Slot(0)).equals(Buffer.from(buildSnapshotV3Slot(0)))).toBe(
      true,
    );
    expect(Buffer.from(buildSnapshotV3Slot(0)).equals(Buffer.from(buildSnapshotV3Slot(1)))).toBe(
      false,
    );
  });
  const view = (): ReturnType<typeof createSlotViewsV3> => {
    const bytes = readFileSync(dir + 'slot-a.bin');
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return createSlotViewsV3(buf, 0, FIXTURE_CAPACITY);
  };
  it('decode as a consistent layout 3 slot', () => {
    const v = view();
    const hwm = v.header[1] as number;
    const p = readColonyPanel(v.aggregates);
    const x = readColonyPanelV3(v.aggregates);
    expect(p.workers).toBe(p.ageBands.reduce((s, n) => s + n, 0));
    expect(p.workers).toBe(p.taskCount.reduce((s, n) => s + n, 0));
    expect(p.workers).toBe(p.ageDecile.reduce((s, n) => s + n, 0));
    expect(p.workers).toBe(x.workersByCaste.reduce((s, n) => s + n, 0));
    expect(p.larvae + p.pupae).toBe(x.broodDestinedByCaste.reduce((s, n) => s + n, 0));
    expect(p.brood).toBe(p.eggs + p.larvae + p.pupae);
    let queens = 0;
    let carrying = 0;
    for (let i = 0; i < hwm; i++) {
      const kind = decodeVisual(v.visual[i] as number).kind;
      if (kind === KindCode.QUEEN) queens++;
      if (((v.flags[i] as number) & EntityFlag.CARRYING) !== 0) carrying++;
    }
    expect(queens).toBe(p.queens);
    expect(carrying).toBe(v.aggregates[Agg.ANTS_CARRYING]);
    expect(x.nestCount).toBe(readNestBlock(v.aggregates).length);
  });
  it('per-nest rows add up to the colony sums', () => {
    const v = view();
    const rows = readNestBlock(v.aggregates);
    const p = readColonyPanel(v.aggregates);
    const x = readColonyPanelV3(v.aggregates);
    const sum = (f: (r: NestRow) => number): number => rows.reduce((s, r) => s + f(r), 0);
    expect(sum((r) => r.queens)).toBe(p.queens);
    expect(sum((r) => r.brood)).toBe(p.brood);
    expect(sum((r) => r.storeSugarUg)).toBe(p.storeSugarUg);
    expect(sum((r) => r.storePreyUg)).toBe(p.storePreyUg);
    expect(sum((r) => r.storeSeedUg)).toBe(x.storeSeedUg);
    expect(sum((r) => r.targetSeedUg)).toBeGreaterThan(0);
    expect(rows).toEqual(fixtureNestRows());
  });
  it('fills sizes for workers and queens, none for brood, and every layer has a nest', () => {
    const v = view();
    const hwm = v.header[1] as number;
    const layers = new Set(readNestBlock(v.aggregates).map((r) => r.layer));
    for (let i = 0; i < hwm; i++) {
      const kind = decodeVisual(v.visual[i] as number).kind;
      const size = v.size[i] as number;
      if (kind === KindCode.WORKER) expect(size).toBeGreaterThanOrEqual(30);
      if (kind === KindCode.QUEEN) expect(size).toBe(90);
      if (kind === KindCode.EGG || kind === KindCode.LARVA || kind === KindCode.PUPA)
        expect(size).toBe(0);
      const layer = v.layer[i] as number;
      if (layer !== 0) expect(layers.has(layer), `entity ${i} layer ${layer}`).toBe(true);
    }
    const details = new Set<number>();
    for (let i = 0; i < hwm; i++) details.add(v.visual[i] as number);
    for (const d of [13, 14, 15]) expect(details.has(packVisual(KindCode.WORKER, d))).toBe(true);
    expect(details.has(packVisual(KindCode.QUEEN, QueenVisual.WALKING))).toBe(true);
  });
  it('the fixture world has a nest on every nest layer used by the entities', () => {
    const w = fixtureWorldV3();
    expect((w.nests ?? []).map((n) => n.layer)).toEqual(
      readNestBlock(view().aggregates).map((r) => r.layer),
    );
  });
});
