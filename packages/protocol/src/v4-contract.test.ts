import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGGREGATE_WORDS_V4,
  Agg,
  BLUEPRINT_PAYLOAD_BYTES,
  BlueprintOp,
  BroodVisual,
  CELL_INFO_WORDS,
  CarriedType,
  CellInfoWord,
  DeathCause,
  ENTITY_BYTES,
  ENTITY_LAYOUT_VERSION,
  EntityFlag,
  EntranceFlag,
  FIXTURE_CAPACITY,
  FIXTURE_CELL_PROBES,
  FIXTURE_TICK_A,
  FIXTURE_TICK_B,
  FoundingState,
  GRAINS_PER_CELL,
  INPUT_LOG_VERSION,
  KindCode,
  LOAD_REFUSALS,
  LogKind,
  LogPayloadBytes,
  MAX_EMBEDDED_LOG_BYTES,
  MAX_SAVE_META_BYTES,
  MAX_SOIL_CHUNKS,
  MarkBit,
  Material,
  NEST_BUILD_WORDS,
  NestWorldFlag,
  PROTOCOL_VERSION,
  QueenVisual,
  RoomFlag,
  SAVE_FORMAT_VERSION,
  SAVE_HEADER_BYTES,
  SAVE_MAGIC,
  SNAPSHOT_LAYOUT_VERSION,
  SOIL_CHUNK_AREA,
  SOIL_CHUNK_BYTES,
  SOIL_HEADER_WORDS,
  SOIL_NO_NEST,
  SaveFlag,
  SaveFormatError,
  SaveTag,
  SetupKind,
  WORLD_OBJECTS_FORMAT,
  WorkerVisual,
  ZoneKind,
  applySoil,
  blueprintBoundsError,
  buildCellInfoFixture,
  buildSnapshotV4Inspect,
  buildSnapshotV4Slot,
  buildSnapshotV4World,
  buildSoilDelta,
  buildSoilFounding,
  buildSoilFull,
  checkSaveBody,
  checkSaveHeader,
  createSlotViewsV4,
  createSoilMirror,
  decodeCellInfo,
  decodeInspectWords,
  decodeLogHeader,
  decodeSaveHeader,
  decodeSoil,
  decodeVisual,
  decodeWorldObjects,
  encodeCellInfo,
  encodeLogHeader,
  encodeSaveBody,
  encodeSaveHeader,
  encodeSoil,
  encodeWorldObjects,
  encodeWorldObjectsV3,
  fixtureCellInfo,
  fixtureNestBuildPanel,
  fixtureNestRowsV4,
  fixtureSoilMessage,
  fixtureWorldV3,
  fixtureWorldV4,
  isBlueprintInBounds,
  isBroodCarriedVisual,
  isLoadRefusal,
  markBits,
  markTag,
  murmur3Bytes,
  packMarkCell,
  packSoilCell,
  packVisual,
  parseSaveBody,
  readBlueprintPayload,
  readColonyPanel,
  readColonyPanelV3,
  readNestBlock,
  readNestBuildPanel,
  readSoil,
  slotByteLengthV4,
  slotColumnOffsetsV4,
  soilCellIndexInChunk,
  soilChunkGrid,
  soilChunkOf,
  soilChunkOriginX,
  soilChunkOriginY,
  soilGrains,
  soilMaterial,
  soilMirrorCell,
  writeBlueprintPayload,
  writeNestBuildPanel,
  type BlueprintIntent,
  type FromWorker,
  type IntentPayload,
  type SaveHeader,
  type ToWorker,
} from './index.ts';

describe('versions (ADR-006 section 11.6)', () => {
  it('are the protocol 9 values', () => {
    expect([
      PROTOCOL_VERSION,
      SNAPSHOT_LAYOUT_VERSION,
      ENTITY_LAYOUT_VERSION,
      INPUT_LOG_VERSION,
    ]).toEqual([9, 6, 3, 6]);
    expect(WORLD_OBJECTS_FORMAT).toBe(4);
    expect(SAVE_FORMAT_VERSION).toBe(1);
  });
  it('has the new enum values', () => {
    expect(DeathCause.BURIED).toBe(13);
    expect(ZoneKind.WINTER).toBe(11);
    expect(LogKind.Blueprint).toBe(7);
    expect(QueenVisual).toEqual({ STILL: 0, WALKING: 1, DIGGING: 2, SEALED_IN: 3 });
    expect(BroodVisual.CARRIED).toBe(8);
    expect(CarriedType.BROOD).toBe(5);
    expect(CarriedType.SOIL).toBe(6);
    expect(NestWorldFlag.FOUNDING).toBe(4);
    expect(NestWorldFlag.SEALED).toBe(8);
  });
});

describe('snapshot layout 4', () => {
  it('has 18 entity bytes with the carried column last', () => {
    expect(ENTITY_BYTES).toBe(18);
    const o = slotColumnOffsetsV4(100);
    expect(o.carried).toBe(o.size + 100);
    expect(slotByteLengthV4(64)).toBe(3264);
  });
  it('carried is a view of its own and the aggregates have room for 448..470', () => {
    const c = 9;
    const buf = new ArrayBuffer(slotByteLengthV4(c));
    const v = createSlotViewsV4(buf, 0, c);
    v.carried[c - 1] = 6;
    v.size[c - 1] = 41;
    expect([v.size[c - 1], v.carried[c - 1]]).toEqual([41, 6]);
    expect(v.carried.byteOffset + v.carried.byteLength).toBeLessThanOrEqual(buf.byteLength);
    expect(AGGREGATE_WORDS_V4).toBeGreaterThan(Agg.INFECTED_COUNT);
  });
  it('names words 448..470 as the ADR table', () => {
    const names = [
      'CELLS_DUG_CUM',
      'GRAINS_DUG_CUM',
      'GRAINS_ON_MOUND',
      'DIG_MARKED_CELLS',
      'AIR_CELLS',
      'ROOM_COUNT',
      'ENTRANCES_OPEN',
      'ENTRANCES_SEALED',
      'DEEPEST_CM',
      'COLLAPSES_CUM',
      'CELLS_COLLAPSED_CUM',
      'BURIED_CUM',
      'FLOODED_CELLS',
      'GROUNDWATER_DEPTH_CM',
      'RAIN_ACTIVE',
      'FOUNDING_STATE',
      'RUN_END_CAUSE',
      'NANITICS_ECLOSED',
      'CO2_MAX_Q8',
      'BROOD_ROOM_TEMPERATURE_CQ8',
      'SOIL_CARRIERS',
      'BROOD_CARRIED',
      'INFECTED_COUNT',
    ] as const;
    names.forEach((n, i) => expect(Agg[n], n).toBe(448 + i));
    expect(NEST_BUILD_WORDS).toBe(names.length);
    expect(Agg.NEST_BLOCK_LAST).toBeLessThan(Agg.CELLS_DUG_CUM);
  });
  it('round-trips the nest-building panel without touching other words', () => {
    const a = new Int32Array(AGGREGATE_WORDS_V4).fill(9);
    const p = fixtureNestBuildPanel(0);
    writeNestBuildPanel(a, p);
    expect(readNestBuildPanel(a)).toEqual(p);
    expect(a[Agg.INFECTED_COUNT + 1]).toBe(9);
    expect(a[Agg.NEST_BLOCK_LAST]).toBe(9);
    writeNestBuildPanel(a, { roomCount: 7 });
    expect(a[Agg.ROOM_COUNT]).toBe(7);
    expect(a[Agg.CELLS_DUG_CUM]).toBe(p.cellsDugCum);
  });
  it('knows founding states and brood carried visuals', () => {
    expect(FoundingState.ENDED).toBe(6);
    const egg = packVisual(KindCode.EGG, BroodVisual.CARRIED);
    expect(isBroodCarriedVisual(egg)).toBe(true);
    expect(isBroodCarriedVisual(packVisual(KindCode.LARVA, 1 | 2 | 8))).toBe(true);
    expect(isBroodCarriedVisual(packVisual(KindCode.PUPA, 0))).toBe(false);
    expect(isBroodCarriedVisual(packVisual(KindCode.WORKER, 8))).toBe(false);
    expect(isBroodCarriedVisual(packVisual(KindCode.CORPSE, 8))).toBe(false);
  });
});

describe('world objects format 4', () => {
  it('round-trips entrances with nest, flags and mound cells', () => {
    const w = fixtureWorldV4();
    const d = decodeWorldObjects(encodeWorldObjects(w));
    expect(d.entrances).toEqual(w.entrances);
    expect(d.entrances.map((e) => e.flags)).toEqual([
      EntranceFlag.OPEN | EntranceFlag.MAIN,
      EntranceFlag.OPEN | EntranceFlag.MAIN,
      EntranceFlag.SEALED,
      EntranceFlag.OPEN,
    ]);
    expect(d.nests[1]?.flags).toBe(NestWorldFlag.ACTIVE | NestWorldFlag.FOUNDING);
    expect(decodeWorldObjects(encodeWorldObjects(d))).toEqual(d);
    const words = new Int32Array(encodeWorldObjects(w));
    expect(words[0]).toBe(4);
    expect(words.length).toBe(8 + 4 * 7 + 3 * 8 + 2 * 51);
  });
  it('holds 64 entrances and rejects 65 and a bad length', () => {
    const w = fixtureWorldV4();
    const e = w.entrances[0] as (typeof w.entrances)[number];
    const many = decodeWorldObjects(
      encodeWorldObjects({ ...w, entrances: Array.from({ length: 70 }, () => e) }),
    );
    expect(many.entrances).toHaveLength(64);
    const good = new Int32Array(encodeWorldObjects(w));
    const bad = good.slice();
    bad[3] = 65;
    expect(() => decodeWorldObjects(bad.buffer)).toThrow();
    expect(() => decodeWorldObjects(good.slice(0, good.length - 1).buffer)).toThrow();
  });
  it('fills entrance defaults from the nest table when given none', () => {
    const w = fixtureWorldV3();
    const d = decodeWorldObjects(encodeWorldObjects(w));
    expect(d.entrances.map((e) => [e.nest, e.flags, e.moundCells])).toEqual([
      [0, 5, 0],
      [1, 5, 0],
    ]);
    const orphan = decodeWorldObjects(
      encodeWorldObjects({ ...w, nests: [], entrances: [{ x: 1, y: 2, layer: 0, colony: 0 }] }),
    );
    expect(orphan.entrances[0]).toMatchObject({ nest: 255, flags: EntranceFlag.OPEN });
  });
  it('still decodes formats 3, 2 and 1 and upgrades their entrances', () => {
    const w = fixtureWorldV3();
    const v3 = decodeWorldObjects(encodeWorldObjectsV3(w));
    expect(new Int32Array(encodeWorldObjectsV3(w))[0]).toBe(3);
    expect(v3.entrances).toHaveLength(2);
    expect(v3.entrances.map((e) => e.nest)).toEqual([0, 1]);
    expect(v3.nests[0]?.zones.length).toBeGreaterThan(0);
    const v1 = new Int32Array([1, 100, 200, 1, 1, 0, 0, 0, 1, 2, 0, 0, 10, 20, 0, 5, 777]);
    const d1 = decodeWorldObjects(v1.buffer);
    expect(d1.entrances[0]).toEqual({
      x: 1,
      y: 2,
      layer: 0,
      colony: 0,
      nest: 255,
      flags: EntranceFlag.OPEN,
      moundCells: 0,
    });
  });
  it('format 3 encoder drops entrances above 16', () => {
    const w = fixtureWorldV3();
    const e = w.entrances[0] as (typeof w.entrances)[number];
    const d = decodeWorldObjects(
      encodeWorldObjectsV3({ ...w, entrances: Array.from({ length: 30 }, () => e) }),
    );
    expect(d.entrances).toHaveLength(16);
  });
});

describe('blueprint intent and log record', () => {
  const ok: BlueprintIntent = {
    kind: 'blueprint',
    nest: 2,
    op: BlueprintOp.MARK_DIG,
    tag: ZoneKind.BROOD,
    x0: 10,
    y0: -5,
    x1: 40,
    y1: 59,
  };
  it('has a 12 byte payload and is an IntentPayload', () => {
    expect(BLUEPRINT_PAYLOAD_BYTES).toBe(12);
    expect(LogPayloadBytes.Blueprint).toBe(12);
    const p: IntentPayload = ok;
    expect(p.kind).toBe('blueprint');
  });
  it('round-trips and lays the bytes out as the ADR says', () => {
    const buf = new ArrayBuffer(16);
    const v = new DataView(buf);
    writeBlueprintPayload(v, 2, ok);
    const b = new Uint8Array(buf);
    expect(Array.from(b.subarray(2, 6))).toEqual([2, 0, ZoneKind.BROOD, 0]);
    expect(v.getInt16(6, true)).toBe(10);
    expect(v.getInt16(8, true)).toBe(-5);
    expect(v.getInt16(10, true)).toBe(40);
    expect(v.getInt16(12, true)).toBe(59);
    expect(readBlueprintPayload(v, 2)).toEqual({
      nest: 2,
      op: BlueprintOp.MARK_DIG,
      tag: ZoneKind.BROOD,
      x0: 10,
      y0: -5,
      x1: 40,
      y1: 59,
    });
  });
  it('checks the generic bounds', () => {
    const base = { nest: 0, op: 0 as const, tag: 0, x0: 0, y0: 0, x1: 1, y1: 1 };
    expect(isBlueprintInBounds(base)).toBe(true);
    expect(isBlueprintInBounds({ ...base, x0: 448, x1: 512 })).toBe(true); // 64 wide at the right edge
    expect(isBlueprintInBounds({ ...base, x0: 500, x1: 512 })).toBe(true);
    expect(isBlueprintInBounds({ ...base, x0: 0, x1: 64, y0: -32, y1: 32 })).toBe(true);
    expect(isBlueprintInBounds({ ...base, y0: 136, y1: 200 })).toBe(true);
    const bad: Partial<typeof base>[] = [
      { nest: 16 },
      { op: 5 as never },
      { tag: 16 },
      { x0: -1 },
      { x1: 0 },
      { x1: 65 },
      { x0: 500, x1: 513 },
      { y0: -33 },
      { y1: 0 },
      { y1: 65 },
      { y0: 150, y1: 201 },
      { x0: 1.5 },
    ];
    for (const patch of bad)
      expect(blueprintBoundsError({ ...base, ...patch }), JSON.stringify(patch)).not.toBeNull();
  });
  it('refuses to write or read a bad payload', () => {
    const v = new DataView(new ArrayBuffer(12));
    expect(() => writeBlueprintPayload(v, 0, { ...ok, tag: 99 })).toThrow();
    writeBlueprintPayload(v, 0, ok);
    v.setUint8(3, 1);
    expect(() => readBlueprintPayload(v, 0)).toThrow(/pad/);
    v.setUint8(3, 0);
    v.setInt16(8, 100, true); // x1 100 > x0 + 64
    expect(() => readBlueprintPayload(v, 0)).toThrow();
  });
  it('the log header carries version 6', () => {
    const bytes = encodeLogHeader({
      protocolVersion: PROTOCOL_VERSION,
      seed: 1,
      dataHash: 2,
      startTick: 0,
      startHashA: 0,
      startHashB: 0,
      entityLayoutVersion: 3,
      snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
      capacity: 64,
      antCount: 3,
      scenario: 'm2-nest',
    });
    expect(decodeLogHeader(bytes).header).toMatchObject({ logVersion: 6, protocolVersion: 9 });
  });
});

describe('soil codec', () => {
  it('packs and unpacks cells', () => {
    const c = packSoilCell(Material.CLAY, 5);
    expect([soilMaterial(c), soilGrains(c)]).toEqual([2, 5]);
    const m = packMarkCell(ZoneKind.PUPA, MarkBit.DIG_MARK | MarkBit.WET);
    expect([markTag(m), markBits(m)]).toEqual([ZoneKind.PUPA, 5]);
    expect(GRAINS_PER_CELL).toBe(8);
  });
  it('maps cells to chunks with the headroom rows', () => {
    expect(soilChunkGrid(128, 96)).toEqual({ chunksX: 2, chunksY: 2 });
    expect(soilChunkGrid(512, 200)).toEqual({ chunksX: 8, chunksY: 4 });
    expect(MAX_SOIL_CHUNKS).toBe(32);
    expect(soilChunkOriginX(3)).toBe(192);
    expect(soilChunkOriginY(0)).toBe(-32);
    expect(soilChunkOriginY(1)).toBe(32);
    expect(soilChunkOf(0, -32)).toEqual({ cx: 0, cy: 0 });
    expect(soilChunkOf(63, 31)).toEqual({ cx: 0, cy: 0 });
    expect(soilChunkOf(64, 32)).toEqual({ cx: 1, cy: 1 });
    expect(soilCellIndexInChunk(0, -32)).toBe(0);
    expect(soilCellIndexInChunk(65, 33)).toBe(64 + 1);
  });
  it('round-trips the full fixture through bytes with exact sizes', () => {
    const m = fixtureSoilMessage('full');
    const buf = encodeSoil(m);
    expect(buf.byteLength).toBe(SOIL_HEADER_WORDS * 4 + 4 * SOIL_CHUNK_BYTES + 3 * 48);
    expect(SOIL_CHUNK_BYTES).toBe(8 + 2 * SOIL_CHUNK_AREA);
    const head = Array.from(new Int32Array(buf, 0, 8));
    expect(head).toEqual([1, 0, 2, 128, 96, 4, 3, 0]);
    const d = decodeSoil(buf);
    expect(d.chunks.map((c) => [c.cx, c.cy])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(d.rooms).toEqual(m.rooms);
    d.chunks.forEach((c, i) => {
      expect(
        Buffer.from(c.soil).equals(Buffer.from((m.chunks[i] as (typeof m.chunks)[number]).soil)),
      ).toBe(true);
      expect(
        Buffer.from(c.mark).equals(Buffer.from((m.chunks[i] as (typeof m.chunks)[number]).mark)),
      ).toBe(true);
    });
    expect(Buffer.from(encodeSoil(d)).equals(Buffer.from(buf))).toBe(true);
  });
  it('reader gives chunk and room access over the buffer without copying', () => {
    const buf = buildSoilFull();
    const r = readSoil(buf);
    expect([r.nest, r.layer, r.sectionW, r.sectionD, r.chunkCount, r.roomCount]).toEqual([
      0, 2, 128, 96, 4, 3,
    ]);
    expect(r.chunk(2).soil.buffer).toBe(buf);
    expect(r.room(1)).toMatchObject({
      id: 2,
      tag: ZoneKind.BROOD,
      flags: RoomFlag.PREFERRED_BROOD,
    });
    expect(() => r.chunk(4)).toThrow();
    expect(() => r.room(-1)).toThrow();
  });
  it('rejects malformed messages', () => {
    const good = new Uint8Array(buildSoilDelta());
    const bad = (mut: (v: Int32Array, b: Uint8Array) => void): ArrayBuffer => {
      const b = good.slice();
      mut(new Int32Array(b.buffer), b);
      return b.buffer;
    };
    expect(() => readSoil(bad((v) => (v[0] = 2)))).toThrow(/format/);
    expect(() => readSoil(bad((v) => (v[7] = 1)))).toThrow(/reserved/);
    expect(() => readSoil(bad((v) => (v[1] = 16)))).toThrow(/nest/);
    expect(() => readSoil(bad((v) => (v[3] = 513)))).toThrow(/width/);
    expect(() => readSoil(bad((v) => (v[4] = 201)))).toThrow(/depth/);
    expect(() => readSoil(bad((v) => (v[5] = 2)))).toThrow(/length/);
    expect(() => readSoil(bad((v) => (v[5] = 33)))).toThrow(/chunk count/);
    expect(() => readSoil(bad((v) => (v[6] = 65)))).toThrow(/room count/);
    expect(() => readSoil(bad((v) => (v[8] = 2)))).toThrow(/outside/); // chunk cx 2 of 2
    expect(() => readSoil(bad((v) => (v[9] = -1)))).toThrow(/outside/);
    expect(() => readSoil(good.slice(0, good.length - 4).buffer)).toThrow(/length/);
    expect(() => readSoil(new ArrayBuffer(8))).toThrow();
    const m = fixtureSoilMessage('delta');
    const c = m.chunks[0] as (typeof m.chunks)[number];
    expect(() => encodeSoil({ ...m, chunks: [c, c] })).toThrow(/duplicate/);
    expect(() => encodeSoil({ ...m, chunks: [{ ...c, soil: new Uint8Array(3) }] })).toThrow();
    expect(() => encodeSoil({ ...m, chunks: [{ ...c, cx: 5 }] })).toThrow(/outside/);
  });
  it('merges a delta into a mirror and replaces the rooms', () => {
    const full = decodeSoil(buildSoilFull());
    const mirror = createSoilMirror(full.nest, full.layer, full.sectionW, full.sectionD);
    applySoil(mirror, full);
    expect([mirror.wa, mirror.ha]).toEqual([128, 128]);
    const before = soilMirrorCell(mirror, 86, 26);
    expect(soilGrains(before.soil)).toBe(8); // solid before the widening
    applySoil(mirror, decodeSoil(buildSoilDelta()));
    const after = soilMirrorCell(mirror, 86, 26);
    expect(soilGrains(after.soil)).toBe(0);
    expect(markTag(after.mark)).toBe(ZoneKind.BROOD);
    expect(mirror.rooms[1]?.cells).toBe(17 * 10);
    expect(soilMirrorCell(mirror, -1, 0).soil >> 4).toBe(Material.BEDROCK);
    expect(() => applySoil(createSoilMirror(1, 3, 64, 32), full)).toThrow();
  });
  it('the founding fixture has one chunk, padded below the section with bedrock', () => {
    const d = decodeSoil(buildSoilFounding());
    expect(d.chunks).toHaveLength(1);
    expect(d.sectionD).toBe(32);
    const c = d.chunks[0] as (typeof d.chunks)[number];
    // rows y 32..31 do not exist: chunk row 0 covers y -32..31, the whole section
    expect(soilMaterial(c.soil[0] as number)).toBe(Material.AIR);
    const mirror = createSoilMirror(d.nest, d.layer, d.sectionW, d.sectionD);
    applySoil(mirror, d);
    expect(soilMirrorCell(mirror, 100, 5).soil >> 4).toBe(Material.BEDROCK);
  });
});

describe('cellInfo', () => {
  it('has 16 words and round-trips', () => {
    expect(CELL_INFO_WORDS).toBe(16);
    expect(CellInfoWord.ROOM_FLAGS).toBe(12);
    const info = fixtureCellInfo(35, 38);
    const w = encodeCellInfo(info);
    expect(w.length).toBe(16);
    expect(decodeCellInfo(w)).toEqual(info);
    expect(() => decodeCellInfo(new Int32Array(4))).toThrow();
  });
  it('describes the probed cells', () => {
    const f = (x: number, y: number) => fixtureCellInfo(x, y);
    expect(f(35, 38)).toMatchObject({ material: Material.AIR, flooded: true, roomId: 3 });
    expect(f(35, 38).roomFlags & RoomFlag.FLOODED).toBe(RoomFlag.FLOODED);
    expect(f(61, 10)).toMatchObject({ roomId: 0, exitDistanceCm: 11, tag: 0 });
    expect(f(10, 20)).toMatchObject({ material: Material.CLAY, grains: 8, exitDistanceCm: -1 });
    expect(f(95, 44)).toMatchObject({ tag: ZoneKind.PUPA, markBits: MarkBit.DIG_MARK });
    expect(f(49, 36)).toMatchObject({ material: Material.CLAY, grains: 3 });
    expect(f(200, 10)).toMatchObject({ material: Material.BEDROCK, roomId: 0 });
    expect(SOIL_NO_NEST).toBe(255);
  });
});

describe('messages', () => {
  it('type-check the protocol 5 additions', () => {
    const to: ToWorker[] = [
      { type: 'soilSubscribe', nest: 0 },
      { type: 'soilSubscribe', nest: SOIL_NO_NEST },
      { type: 'inspectCell', nest: 0, x: 3, y: -2 },
      { type: 'save', requestId: 7 },
      {
        type: 'intent',
        intent: { kind: 'blueprint', nest: 0, op: 4, tag: 0, x0: 5, y0: 0, x1: 6, y1: 1 },
      },
    ];
    const from: FromWorker[] = [
      { type: 'soil', tick: 1, buffer: new ArrayBuffer(0) },
      { type: 'cellInfo', tick: 1, nest: 0, x: 0, y: 0, words: new Int32Array(CELL_INFO_WORDS) },
      { type: 'saved', requestId: 7, tick: 9, file: new ArrayBuffer(0) },
      { type: 'loaded', tick: 9, hashA: 1, hashB: 2, rebased: false },
      { type: 'error', code: 'load_refused', reason: 'checksum', message: 'bad' },
    ];
    expect(to).toHaveLength(5);
    expect(from.map((m) => m.type)).toEqual(['soil', 'cellInfo', 'saved', 'loaded', 'error']);
  });
});

describe('save container', () => {
  const header = (over: Partial<SaveHeader> = {}): Omit<SaveHeader, 'saveFormatVersion'> => ({
    flags: SaveFlag.COMPRESSED,
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: 3,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    dataHash: 0xdeadbeef,
    seed: 42,
    tick: 7200,
    capacity: 65_536,
    antCount: 20_000,
    hashA: 0x11223344,
    hashB: 0x55667788,
    bodyBytes: 1000,
    storedBytes: 400,
    bodyChecksum: 0xcafef00d,
    setupKind: SetupKind.SCENARIO,
    difficulty: 0,
    id: 'm2-nest',
    meta: new TextEncoder().encode('{"slot":"a"}'),
    ...over,
  });
  it('lays the 64-byte header out as ADR-007 section 3.1', () => {
    expect(SAVE_HEADER_BYTES).toBe(64);
    const bytes = encodeSaveHeader(header());
    const v = new DataView(bytes.buffer);
    expect(v.getUint32(0, true)).toBe(SAVE_MAGIC);
    expect(SAVE_MAGIC).toBe(0x31565346);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('FSV1');
    expect(v.getUint16(4, true)).toBe(1);
    expect(v.getUint16(6, true)).toBe(1);
    expect([8, 10, 12, 14].map((o) => v.getUint16(o, true))).toEqual([9, 3, 6, 6]);
    expect(v.getUint32(16, true)).toBe(0xdeadbeef);
    expect(v.getUint32(20, true)).toBe(42);
    expect(v.getUint32(24, true)).toBe(7200);
    expect(v.getUint32(28, true)).toBe(65_536);
    expect(v.getUint32(32, true)).toBe(20_000);
    expect(v.getUint32(36, true)).toBe(0x11223344);
    expect(v.getUint32(40, true)).toBe(0x55667788);
    expect(v.getUint32(44, true)).toBe(1000);
    expect(v.getUint32(48, true)).toBe(400);
    expect(v.getUint32(52, true)).toBe(0xcafef00d);
    expect(v.getUint8(56)).toBe(0);
    expect(v.getUint16(58, true)).toBe(7);
    expect(v.getUint16(60, true)).toBe(12);
    expect(v.getUint16(62, true)).toBe(0);
    expect(bytes.length).toBe(64 + 8 + 12);
    expect(String.fromCharCode(...bytes.subarray(64, 71))).toBe('m2-nest');
  });
  it('round-trips with a setup id and an empty meta', () => {
    const h = header({
      setupKind: SetupKind.SETUP,
      difficulty: 2,
      id: 'garden/lasius_niger.colony10',
      meta: new Uint8Array(0),
    });
    const { header: d, length } = decodeSaveHeader(encodeSaveHeader(h));
    expect(d).toEqual({ ...h, saveFormatVersion: 1, worldFlags: 0 });
    expect(length).toBe(64 + 28 + 0);
    const named = decodeSaveHeader(encodeSaveHeader(header()));
    expect(new TextDecoder().decode(named.header.meta)).toBe('{"slot":"a"}');
    expect(named.length).toBe(84);
  });
  it('refuses a bad magic, version, flags, meta and truncation with a reason', () => {
    const good = encodeSaveHeader(header());
    const reason = (b: Uint8Array): string | null => {
      try {
        decodeSaveHeader(b);
        return null;
      } catch (e) {
        return e instanceof SaveFormatError ? e.reason : 'other';
      }
    };
    const patch = (fn: (v: DataView) => void): Uint8Array => {
      const b = good.slice();
      fn(new DataView(b.buffer));
      return b;
    };
    expect(reason(good)).toBeNull();
    expect(reason(patch((v) => v.setUint32(0, 1, true)))).toBe('magic');
    expect(reason(patch((v) => v.setUint16(4, 2, true)))).toBe('version');
    expect(reason(patch((v) => v.setUint16(6, 4, true)))).toBe('corrupt');
    expect(reason(patch((v) => v.setUint16(62, 1, true)))).toBeNull(); // the predators world flag
    expect(reason(patch((v) => v.setUint16(62, 2, true)))).toBe('version'); // an unknown flag bit
    expect(reason(patch((v) => v.setUint16(60, MAX_SAVE_META_BYTES + 1, true)))).toBe('too_large');
    expect(reason(patch((v) => v.setUint8(56, 1)))).toBe('corrupt'); // setup kind 1 with a scenario id
    expect(reason(patch((v) => v.setUint8(56, 9)))).toBe('corrupt');
    expect(reason(good.subarray(0, 63))).toBe('corrupt');
    expect(reason(good.subarray(0, 70))).toBe('corrupt');
    expect(reason(good.subarray(0, 2))).toBe('corrupt');
    expect(() =>
      encodeSaveHeader(header({ meta: new Uint8Array(MAX_SAVE_META_BYTES + 1) })),
    ).toThrow();
    expect(() => encodeSaveHeader(header({ flags: 8 }))).toThrow();
    expect(() => encodeSaveHeader(header({ id: 'é' }))).toThrow();
  });
  it('checks the header against the build in the ADR order', () => {
    const build = {
      protocolVersion: 8,
      entityLayoutVersion: 3,
      inputLogVersion: 5,
      snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
      dataHash: 0xdeadbeef,
      capacity: 65_536,
    };
    const enc = encodeSaveHeader(header());
    const { header: h, length } = decodeSaveHeader(enc);
    const total = length + h.storedBytes;
    expect(checkSaveHeader(h, length, total, build)).toBeNull();
    expect(checkSaveHeader({ ...h, protocolVersion: 4 }, length, total, build)).toBe('version');
    // a save written by a protocol 5 build is refused (ADR-012 section 5)
    expect(checkSaveHeader({ ...h, protocolVersion: 5 }, length, total, build)).toBe('version');
    // protocol 6 saves stay readable by protocol 7 (ADR-007 addendum 2026-12-13); nothing else does
    expect(checkSaveHeader({ ...h, protocolVersion: 6 }, length, total, build)).toBeNull();
    expect(checkSaveHeader({ ...h, protocolVersion: 7 }, length, total, build)).toBeNull();
    expect(checkSaveHeader({ ...h, protocolVersion: 8 }, length, total, build)).toBeNull();
    expect(checkSaveHeader({ ...h, protocolVersion: 9 }, length, total, build)).toBeNull();
    for (const bad of [0, 10, 255, 65_535])
      expect(checkSaveHeader({ ...h, protocolVersion: bad }, length, total, build)).toBe('version');
    // the compatible set never excuses another version
    expect(
      checkSaveHeader({ ...h, protocolVersion: 6, snapshotLayoutVersion: 4 }, length, total, build),
    ).toBe('version');
    expect(checkSaveHeader({ ...h, snapshotLayoutVersion: 3 }, length, total, build)).toBe(
      'version',
    );
    // a save written under layout 4 is refused by a layout 5 build (ADR-011 section 5.1)
    expect(checkSaveHeader({ ...h, snapshotLayoutVersion: 4 }, length, total, build)).toBe(
      'version',
    );
    expect(checkSaveHeader({ ...h, inputLogVersion: 4 }, length, total, build)).toBe('version');
    expect(checkSaveHeader({ ...h, entityLayoutVersion: 2 }, length, total, build)).toBe('version');
    expect(checkSaveHeader({ ...h, capacity: 65_537 }, length, total, build)).toBe('capacity');
    expect(checkSaveHeader({ ...h, capacity: 1024 }, length, total, build)).toBe('capacity');
    expect(checkSaveHeader({ ...h, bodyBytes: 300 * 1024 * 1024 }, length, total, build)).toBe(
      'too_large',
    );
    expect(checkSaveHeader(h, length, total + 1, build)).toBe('corrupt');
    expect(checkSaveHeader({ ...h, flags: 0 }, length, total, build)).toBe('corrupt'); // uncompressed but stored 400 != body 1000
    expect(checkSaveHeader(h, length, total, { ...build, dataHash: 1 })).toBe('data_hash');
    const noHash = {
      protocolVersion: 8,
      entityLayoutVersion: 3,
      inputLogVersion: 5,
      snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    };
    expect(checkSaveHeader(h, length, total, noHash)).toBeNull();
    expect(MAX_EMBEDDED_LOG_BYTES).toBe(4 * 1024 * 1024);
    expect(LOAD_REFUSALS).toHaveLength(8);
    expect(isLoadRefusal('checksum')).toBe(true);
    expect(isLoadRefusal('nope')).toBe(false);
  });
  it('murmur3_32 matches the reference vectors', () => {
    const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
    expect(murmur3Bytes(new Uint8Array(0), 0)).toBe(0);
    expect(murmur3Bytes(enc('test'), 0)).toBe(0xba6bd213);
    expect(murmur3Bytes(enc('Hello, world!'), 0x9747b28c)).toBe(0x24884cba);
    expect(murmur3Bytes(enc('The quick brown fox jumps over the lazy dog'), 0)).toBe(0x2e4ff723);
    expect(murmur3Bytes(enc('abc'), 0)).toBe(0xb3dd93fa);
    expect(murmur3Bytes(enc('a'), 0)).toBe(0x3c2569b2);
  });
  it('checks the body size and checksum', () => {
    const body = new Uint8Array([1, 2, 3, 4, 5]);
    const h = { ...decodeSaveHeader(encodeSaveHeader(header())).header };
    const ok = { ...h, bodyBytes: 5, bodyChecksum: murmur3Bytes(body, 0) };
    expect(checkSaveBody(ok, body)).toBeNull();
    expect(checkSaveBody({ ...ok, bodyChecksum: ok.bodyChecksum ^ 1 }, body)).toBe('checksum');
    expect(checkSaveBody({ ...ok, bodyBytes: 6 }, body)).toBe('corrupt');
  });
  const rec = (tag: number, n: number, version = 1) => ({
    tag,
    version,
    payload: new Uint8Array(n).map((_, i) => (i + tag) & 255),
  });
  it('frames and parses body records with padding', () => {
    const records = [
      rec(SaveTag.HEADER, 8),
      rec(SaveTag.ENTITIES, 5, 2),
      rec(SaveTag.SOIL, 0),
      rec(SaveTag.PENDING, 12),
      rec(SaveTag.LOG, 3),
    ];
    const body = encodeSaveBody(records);
    expect(body.length % 4).toBe(0);
    expect(body.length).toBe(8 + 8 + (8 + 8) + 8 + (8 + 12) + (8 + 4));
    const parsed = parseSaveBody(body, { sections: [1, 2, 11] });
    expect(parsed.map((r) => [r.tag, r.version, r.payload.length])).toEqual([
      [1, 1, 8],
      [2, 2, 5],
      [11, 1, 0],
      [0x7e, 1, 12],
      [0x7f, 1, 3],
    ]);
    expect(Array.from(parsed[1]?.payload ?? [])).toEqual(Array.from(records[1]?.payload ?? []));
    expect(parsed[1]?.payload.buffer).toBe(body.buffer);
    expect(parsed[0]?.offset).toBe(0);
  });
  it('treats PENDING as optional and LOG as required and last', () => {
    expect(parseSaveBody(encodeSaveBody([rec(1, 4), rec(SaveTag.LOG, 4)]))).toHaveLength(2);
    expect(() => encodeSaveBody([rec(1, 4)])).toThrow(/LOG/);
    expect(() => encodeSaveBody([rec(SaveTag.LOG, 4), rec(1, 4)])).toThrow();
    expect(() => encodeSaveBody([rec(2, 4), rec(1, 4), rec(SaveTag.LOG, 0)])).toThrow();
    expect(() => encodeSaveBody([rec(1, 4), rec(1, 4), rec(SaveTag.LOG, 0)])).toThrow();
    expect(() =>
      encodeSaveBody([rec(SaveTag.PENDING, 4), rec(2, 4), rec(SaveTag.LOG, 0)]),
    ).toThrow();
    expect(() => encodeSaveBody([rec(0x70, 4), rec(SaveTag.LOG, 0)])).toThrow(/unknown/);
    expect(() => encodeSaveBody([rec(0, 4), rec(SaveTag.LOG, 0)])).toThrow();
  });
  it('rejects corrupt bodies with reason corrupt', () => {
    const good = encodeSaveBody([rec(1, 5), rec(2, 4), rec(SaveTag.LOG, 4)]);
    const reason = (b: Uint8Array, opts?: { sections?: number[] }): string | null => {
      try {
        parseSaveBody(b, opts);
        return null;
      } catch (e) {
        return e instanceof SaveFormatError ? e.reason : 'other';
      }
    };
    expect(reason(good)).toBeNull();
    expect(reason(good.subarray(0, good.length - 1))).toBe('corrupt');
    expect(reason(good.subarray(0, 6))).toBe('corrupt');
    expect(reason(new Uint8Array(0))).toBe('corrupt'); // no LOG
    const padded = good.slice();
    padded[8 + 5] = 9; // pad byte of the first record
    expect(reason(padded)).toBe('corrupt');
    const trailing = new Uint8Array(good.length + 8);
    trailing.set(good);
    trailing[good.length] = 1; // another section tag after LOG
    expect(reason(trailing)).toBe('corrupt');
    const huge = good.slice();
    new DataView(huge.buffer).setUint32(4, 0xffffffff, true);
    expect(reason(huge)).toBe('corrupt');
    expect(reason(good, { sections: [1, 2, 3] })).toBe('corrupt'); // missing 3
    expect(reason(good, { sections: [1] })).toBe('corrupt'); // unknown 2
  });
});

describe('snapshot-v4 fixtures', () => {
  const dir = fileURLToPath(new URL('../fixtures/snapshot-v4/', import.meta.url));
  const inspect = buildSnapshotV4Inspect();
  const files: Record<string, Uint8Array | string> = {
    'slot-a.bin': new Uint8Array(buildSnapshotV4Slot(0)),
    'slot-b.bin': new Uint8Array(buildSnapshotV4Slot(1)),
    'world.bin': new Uint8Array(buildSnapshotV4World()),
    'inspect.json':
      JSON.stringify(
        {
          digger: Array.from(inspect[0] as Int32Array),
          nurse: Array.from(inspect[1] as Int32Array),
          larva: Array.from(inspect[2] as Int32Array),
          queen: Array.from(inspect[3] as Int32Array),
        },
        null,
        1,
      ) + '\n',
    'manifest.json':
      JSON.stringify(
        {
          layout: 4, // frozen: the snapshot-v4 slots keep layout 4
          protocol: 8, // frozen: the snapshot-v4 fixtures were written under protocol 8
          worldFormat: WORLD_OBJECTS_FORMAT,
          capacity: FIXTURE_CAPACITY,
          slotBytes: slotByteLengthV4(FIXTURE_CAPACITY),
          tickA: FIXTURE_TICK_A,
          tickB: FIXTURE_TICK_B,
          soil: 'fixtures/soil-v1/ (nest 0: 128 x 96 cm, nest 1: 64 x 32 cm)',
          files: ['slot-a.bin', 'slot-b.bin', 'world.bin', 'inspect.json'],
          note: 'Generated by v4-contract.test.ts (UPDATE_FIXTURES=1). One slot per file: header, 512 aggregate words, entity columns incl. size and carried. Not a simulation.',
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
    expect(Buffer.from(buildSnapshotV4Slot(0)).equals(Buffer.from(buildSnapshotV4Slot(0)))).toBe(
      true,
    );
    expect(Buffer.from(buildSnapshotV4Slot(0)).equals(Buffer.from(buildSnapshotV4Slot(1)))).toBe(
      false,
    );
  });
  const view = (step: 0 | 1 = 0): ReturnType<typeof createSlotViewsV4> =>
    createSlotViewsV4(buildSnapshotV4Slot(step), 0, FIXTURE_CAPACITY);
  it('has consistent counts, carried columns and visual codes', () => {
    const v = view();
    const hwm = v.header[1] as number;
    let workers = 0;
    let queens = 0;
    let brood = 0;
    let soilCarriers = 0;
    let broodCarriers = 0;
    let broodCarried = 0;
    const nestWorkers = new Map<number, number>();
    for (let i = 0; i < hwm; i++) {
      const { kind, detail } = decodeVisual(v.visual[i] as number);
      const layer = v.layer[i] as number;
      if (kind === KindCode.WORKER) {
        workers++;
        if (layer >= 2) nestWorkers.set(layer, (nestWorkers.get(layer) ?? 0) + 1);
        if (v.carried[i] === CarriedType.SOIL) {
          soilCarriers++;
          expect(detail).toBe(WorkerVisual.DIG);
        }
        if (v.carried[i] === CarriedType.BROOD) {
          broodCarriers++;
          expect(detail).toBe(WorkerVisual.NURSE);
        }
      } else if (kind === KindCode.QUEEN) queens++;
      else if (kind === KindCode.EGG || kind === KindCode.LARVA || kind === KindCode.PUPA) {
        brood++;
        if (isBroodCarriedVisual(v.visual[i] as number)) broodCarried++;
      }
      if (kind !== KindCode.WORKER) expect(v.carried[i]).toBe(0);
      expect((v.flags[i] as number) & EntityFlag.ALIVE).toBe(EntityFlag.ALIVE);
    }
    const p = readColonyPanel(v.aggregates);
    // the entity list is a sample of the colony (capacity 64); the aggregates are the totals
    expect(workers).toBeLessThanOrEqual(p.workers);
    expect(queens).toBe(p.queens);
    expect(brood).toBeLessThanOrEqual(p.brood);
    expect(p.workers).toBe(49);
    expect(p.taskCount.reduce((a, b) => a + b, 0)).toBe(p.workers);
    expect(p.ageBands.reduce((a, b) => a + b, 0)).toBe(p.workers);
    expect(p.ageDecile.reduce((a, b) => a + b, 0)).toBe(p.workers);
    expect(readColonyPanelV3(v.aggregates).workersByCaste.reduce((a, b) => a + b, 0)).toBe(
      p.workers,
    );
    const panel = readNestBuildPanel(v.aggregates);
    expect(panel.soilCarriers).toBe(soilCarriers);
    expect(panel.broodCarried).toBe(broodCarried);
    expect(broodCarriers).toBe(1);
    const rows = readNestBlock(v.aggregates);
    expect(rows).toEqual(fixtureNestRowsV4());
    expect(nestWorkers.get(2)).toBeLessThanOrEqual(rows[0]?.workersInside ?? 0);
  });
  it('shows the founding queen digging in slot A and sealed in in slot B', () => {
    const queenDetail = (step: 0 | 1): number[] => {
      const v = view(step);
      const out: number[] = [];
      for (let i = 0; i < (v.header[1] as number); i++) {
        const d = decodeVisual(v.visual[i] as number);
        if (d.kind === KindCode.QUEEN) out.push(d.detail);
      }
      return out;
    };
    expect(queenDetail(0)).toEqual([QueenVisual.STILL, QueenVisual.DIGGING]);
    expect(queenDetail(1)).toEqual([QueenVisual.STILL, QueenVisual.SEALED_IN]);
    expect(readNestBuildPanel(view(0).aggregates).foundingState).toBe(FoundingState.DIGGING);
    expect(readNestBuildPanel(view(1).aggregates).foundingState).toBe(FoundingState.SEALED);
  });
  it('the world is format 4 and its nests match the soil sections', () => {
    const w = decodeWorldObjects(buildSnapshotV4World());
    const s0 = decodeSoil(buildSoilFull());
    const s1 = decodeSoil(buildSoilFounding());
    for (const [nest, s] of [
      [0, s0],
      [1, s1],
    ] as const) {
      const n = w.nests[nest];
      expect(n?.layer).toBe(s.layer);
      expect(n?.widthPu).toBe(s.sectionW * 256);
      expect(n?.heightPu).toBe(s.sectionD * 256);
      expect(n?.zones).toEqual([]);
    }
    expect(w.nests[0]?.portalX).toBe(60 * 256);
    const layers = new Set(readNestBlock(view().aggregates).map((r) => r.layer));
    expect(w.nests.map((n) => n.layer)).toEqual([...layers]);
  });
  it('inspect words carry soil and brood carried types', () => {
    expect(decodeInspectWords(inspect[0] as Int32Array)).toMatchObject({ task: 5, carriedType: 6 });
    expect(decodeInspectWords(inspect[1] as Int32Array)).toMatchObject({ task: 2, carriedType: 5 });
  });
  it('entity bytes are 18 in the committed slot', () => {
    expect(readFileSync(dir + 'slot-a.bin').length).toBe(slotByteLengthV4(FIXTURE_CAPACITY));
    expect(ENTITY_BYTES).toBe(18);
  });
});

describe('soil-v1 fixtures', () => {
  const dir = fileURLToPath(new URL('../fixtures/soil-v1/', import.meta.url));
  const files: Record<string, Uint8Array | string> = {
    'soil-full.bin': new Uint8Array(buildSoilFull()),
    'soil-delta.bin': new Uint8Array(buildSoilDelta()),
    'soil-founding.bin': new Uint8Array(buildSoilFounding()),
    'cell-info.json': JSON.stringify(buildCellInfoFixture(), null, 1) + '\n',
    'manifest.json':
      JSON.stringify(
        {
          soilFormat: 1,
          protocol: 8, // frozen: written under protocol 8
          chunkBytes: SOIL_CHUNK_BYTES,
          nest0: {
            nest: 0,
            layer: 2,
            sectionW: 128,
            sectionD: 96,
            files: ['soil-full.bin', 'soil-delta.bin'],
          },
          nest1: { nest: 1, layer: 3, sectionW: 64, sectionD: 32, files: ['soil-founding.bin'] },
          cellInfoProbes: FIXTURE_CELL_PROBES,
          files: ['soil-full.bin', 'soil-delta.bin', 'soil-founding.bin', 'cell-info.json'],
          note: 'Generated by v4-contract.test.ts (UPDATE_FIXTURES=1). soil messages as sent after world (full) and on a dirty chunk (delta); cell-info.json is cellInfo words (step 0 of nest 0). Not a simulation.',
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
  it('the committed messages decode', () => {
    for (const name of ['soil-full.bin', 'soil-delta.bin', 'soil-founding.bin']) {
      const b = readFileSync(dir + name);
      const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      expect(() => readSoil(buf), name).not.toThrow();
    }
  });
  it('is consistent: rooms match their cells, marks and tags agree', () => {
    const m = decodeSoil(buildSoilFull());
    const mirror = createSoilMirror(m.nest, m.layer, m.sectionW, m.sectionD);
    applySoil(mirror, m);
    for (const r of m.rooms) {
      let n = 0;
      for (let y = r.y0; y < r.y1; y++)
        for (let x = r.x0; x < r.x1; x++) {
          const c = soilMirrorCell(mirror, x, y);
          expect(soilGrains(c.soil)).toBe(0);
          expect(markTag(c.mark)).toBe(r.tag);
          n++;
        }
      expect(n).toBe(r.cells);
    }
    // the mound sits on the ground line and the planned chamber is marked
    expect(soilMaterial(soilMirrorCell(mirror, 60, -1).soil)).toBe(Material.LOOSE);
    expect(markBits(soilMirrorCell(mirror, 95, 44).mark) & MarkBit.DIG_MARK).toBe(MarkBit.DIG_MARK);
    // every material of the profile is present
    const seen = new Set<number>();
    for (const c of mirror.soil) seen.add(c >> 4);
    for (const mat of [
      Material.AIR,
      Material.TOPSOIL,
      Material.CLAY,
      Material.SAND,
      Material.LOOSE,
      Material.ROOT,
      Material.STONE,
    ])
      expect(seen.has(mat), String(mat)).toBe(true);
  });
  it('delta0 is the unchanged chunk of the full message, so a stub can toggle', () => {
    const full = decodeSoil(buildSoilFull());
    const d0 = fixtureSoilMessage('delta0');
    const fc = full.chunks[1] as (typeof full.chunks)[number];
    const dc = d0.chunks[0] as (typeof d0.chunks)[number];
    expect([dc.cx, dc.cy]).toEqual([fc.cx, fc.cy]);
    expect(Buffer.from(dc.soil).equals(Buffer.from(fc.soil))).toBe(true);
    expect(d0.rooms).toEqual(full.rooms);
  });
  it('the delta replaces the brood room and one chunk', () => {
    const d = decodeSoil(buildSoilDelta());
    expect(d.chunks).toHaveLength(1);
    expect([d.chunks[0]?.cx, d.chunks[0]?.cy]).toEqual([1, 0]);
    expect(d.rooms).toHaveLength(3);
    expect(d.rooms[1]?.x1).toBe(87);
  });
});
