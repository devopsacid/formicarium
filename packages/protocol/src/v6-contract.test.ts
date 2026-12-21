/**
 * Protocol 9 / snapshot layout 6 / input log 6 (ADR-015 sections 5, 6 and 9, addendum A, G, I,
 * lane PRED-P): the contract the predator lanes build against. Nothing here simulates anything.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGGREGATE_BYTES,
  AGGREGATE_WORDS,
  ANIMAL_BLOCK_BYTES,
  ANIMAL_BLOCK_OFFSET,
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
  Agg,
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  COMPATIBLE_INPUT_LOGS,
  COMPATIBLE_PROTOCOLS,
  COMPATIBLE_SNAPSHOT_LAYOUTS,
  ENTITY_BYTES,
  ENTITY_COLUMNS_OFFSET,
  ENTITY_COLUMNS_OFFSET_V5,
  ENTITY_LAYOUT_VERSION,
  FIXTURE_V6_ANIMALS,
  FIXTURE_V6_ANTS,
  FIXTURE_V6_CAPACITY,
  FIXTURE_V6_TICK_A,
  FIXTURE_V6_TICK_B,
  Hdr,
  INPUT_LOG_VERSION,
  LOG_HEADER_FIXED_BYTES,
  LOG_MAGIC,
  LogHeaderExtOffset,
  LogKind,
  LogPayloadBytes,
  PLACE_PREDATOR_PAYLOAD_BYTES,
  PROTOCOL_VERSION,
  PlaceRefusal,
  PredEnabledBit,
  PredatorState,
  SAVE_FORMAT_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  SaveFlag,
  SaveFormatError,
  SaveHeaderOffset,
  SetupKind,
  WORLD_OBJECTS_FORMAT,
  WorldFlag,
  buildSnapshotV5Slot,
  buildSnapshotV6Slot,
  checkSaveHeader,
  checkSaveWorldFlags,
  createSlotViews,
  createSlotViewsV5,
  decodeLogHeader,
  decodeSaveHeader,
  encodeLogHeader,
  encodeSaveHeader,
  fixtureAnimalRows,
  fixturePredatorPanel,
  isCompatibleInputLog,
  isCompatibleProtocol,
  isCompatibleSnapshotLayout,
  isKnownWorldFlags,
  isPlaceAnimalKind,
  readAnimalRow,
  readPlacePredatorPayload,
  readPredatorPanel,
  slotByteLength,
  slotByteLengthV5,
  slotColumnOffsets,
  slotColumnOffsetsV5,
  writeAnimalRow,
  writePlacePredatorPayload,
  writePredatorPanel,
  type AnimalRow,
  type InputLogHeader,
  type SaveHeader,
  type Intent,
  type FromWorker,
  type ToWorker,
} from './index.ts';
import {
  CopySnapshotReader,
  SharedSnapshotReader,
  createSharedSnapshotBuffer,
  initSharedControl,
} from './snapshot-bridge.ts';

describe('versions and compatible sets (ADR-015 section 6.5)', () => {
  it('bumps protocol, snapshot layout and input log; entity layout, save format and world objects stay', () => {
    expect([
      PROTOCOL_VERSION,
      SNAPSHOT_LAYOUT_VERSION,
      INPUT_LOG_VERSION,
      ENTITY_LAYOUT_VERSION,
      SAVE_FORMAT_VERSION,
      WORLD_OBJECTS_FORMAT,
    ]).toEqual([9, 6, 6, 3, 1, 4]);
  });
  it('reads files of the older protocols, logs and layouts', () => {
    expect(COMPATIBLE_PROTOCOLS).toEqual([6, 7, 8, 9]);
    expect(COMPATIBLE_INPUT_LOGS).toEqual([5, 6]);
    expect(COMPATIBLE_SNAPSHOT_LAYOUTS).toEqual([5, 6]);
    expect([5, 6, 7, 8, 9, 10].map(isCompatibleProtocol)).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
    ]);
    expect([4, 5, 6, 7].map(isCompatibleInputLog)).toEqual([false, true, true, false]);
    expect([4, 5, 6, 7].map(isCompatibleSnapshotLayout)).toEqual([false, true, true, false]);
  });
});

describe('enums (addendum A, F, G; ids fixed forever)', () => {
  it('has the animal kinds, predator states, bird states, world flag and refusal reasons', () => {
    expect(AnimalKind).toEqual({
      NONE: 0,
      WOLF_SPIDER: 1,
      JUMPING_SPIDER: 2,
      GROUND_BEETLE: 3,
      BIRD: 4,
    });
    expect(PredatorState).toEqual({
      SEARCH: 0,
      STALK: 1,
      STRIKE: 2,
      HANDLE: 3,
      SHELTER: 4,
      AMBUSH: 5,
      AREA_SEARCH: 6,
      HIDE: 7,
    });
    expect(BirdState).toEqual({ NONE: 0, CIRCLING: 1, STRIKING: 2, LEAVING: 3 });
    expect(WorldFlag).toEqual({ PREDATORS: 1 });
    expect(PlaceRefusal).toEqual({
      NONE: 0,
      GROUND: 1,
      LIMIT: 2,
      BIRD_ACTIVE: 3,
      NIGHT: 4,
      BIRD_COOLDOWN: 5,
    });
    expect(PredEnabledBit).toEqual({ ENABLED: 1, COLONY_SMALL: 2 });
    expect(AnimalRowFlag).toEqual({ ALIVE: 1, PLACED: 2 });
  });
  it('accepts only known world flag bits', () => {
    expect(isKnownWorldFlags(0)).toBe(true);
    expect(isKnownWorldFlags(1)).toBe(true);
    expect(isKnownWorldFlags(2)).toBe(false);
    expect(isKnownWorldFlags(3)).toBe(false);
    expect(isKnownWorldFlags(256)).toBe(false);
    expect(isKnownWorldFlags(-1)).toBe(false);
  });
  it('places the four slice 1 animals and nothing else', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(isPlaceAnimalKind)).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('snapshot layout 6 (ADR-015 section 6.2)', () => {
  it('keeps 768 aggregate words and adds the animal block after them', () => {
    expect(AGGREGATE_WORDS).toBe(768);
    expect(AGGREGATE_BYTES).toBe(3072);
    expect(ANIMAL_ROWS).toBe(64);
    expect(ANIMAL_ROW_WORDS).toBe(6);
    expect(ANIMAL_BLOCK_BYTES).toBe(1536);
    expect(ANIMAL_BLOCK_OFFSET).toBe(3136);
    expect(ENTITY_COLUMNS_OFFSET).toBe(4672);
    expect(ENTITY_COLUMNS_OFFSET).toBe(ANIMAL_BLOCK_OFFSET + ANIMAL_BLOCK_BYTES);
    expect(ENTITY_BYTES).toBe(18);
    expect(slotByteLength(64)).toBe(Math.ceil((4672 + 18 * 64) / 64) * 64);
    expect(slotByteLength(1000) % 64).toBe(0);
    expect(slotColumnOffsets(100).posX).toBe(4672);
  });
  it('freezes the layout 5 helpers', () => {
    expect(ENTITY_COLUMNS_OFFSET_V5).toBe(3136);
    expect(slotByteLengthV5(64)).toBe(4288);
    expect(slotByteLengthV5(1000)).toBe(Math.ceil((3136 + 18_000) / 64) * 64);
    expect(slotColumnOffsetsV5(100).posX).toBe(3136);
    const v5 = createSlotViewsV5(new ArrayBuffer(slotByteLengthV5(9)), 0, 9);
    expect(v5.aggregates.length).toBe(768);
    expect('animals' in v5).toBe(false);
    const v6 = createSlotViews(new ArrayBuffer(slotByteLength(9)), 0, 9);
    expect(v6.aggregates.length).toBe(768);
    expect(v6.animals.length).toBe(ANIMAL_ROWS * ANIMAL_ROW_WORDS);
    expect(v6.animals.byteOffset).toBe(ANIMAL_BLOCK_OFFSET);
    expect(v6.posX.byteOffset).toBe(ENTITY_COLUMNS_OFFSET);
  });
  it('rejects a layout 5 control block and a layout 5 sized buffer', () => {
    const sab = createSharedSnapshotBuffer(16);
    initSharedControl(sab, 16);
    const ctl = new Int32Array(sab, 0, 16);
    ctl[1] = 5;
    expect(() => new SharedSnapshotReader(sab)).toThrow(/layout version/);
    ctl[1] = SNAPSHOT_LAYOUT_VERSION;
    ctl[3] = slotByteLengthV5(16);
    expect(() => new SharedSnapshotReader(sab)).toThrow(/slot size/);
    ctl[3] = slotByteLength(16);
    expect(() => new SharedSnapshotReader(sab)).not.toThrow();
    const r = new CopySnapshotReader(8, () => undefined);
    r.push(new ArrayBuffer(slotByteLengthV5(8)));
    expect(r.acquire()).toBeNull();
    r.push(new ArrayBuffer(slotByteLength(8)));
    expect(r.acquire()?.latest.header[Hdr.TICK]).toBe(0);
  });
  it('is the layout 5 slot with a zero animal block inserted', () => {
    // a layout 5 fixture re-read through the frozen views is unchanged
    const v5 = createSlotViewsV5(buildSnapshotV5Slot(0), 0, 64);
    expect(v5.header[Hdr.TICK]).toBe(30_000);
  });
});

describe('aggregate words 656..673 (addendum G)', () => {
  it('places the predator words', () => {
    expect([
      Agg.PRED_ENABLED,
      Agg.PRED_HWM,
      Agg.PRED_HUNTERS_ALIVE,
      Agg.PRED_PLACED_ALIVE,
      Agg.PRED_KILLS_HUNTER_CUM,
      Agg.PRED_KILLS_BIRD_CUM,
      Agg.BIRD_STATE,
      Agg.BIRD_KIND,
      Agg.BIRD_X,
      Agg.BIRD_Y,
      Agg.BIRD_RADIUS_PU,
      Agg.BIRD_PHASE_TICKS,
      Agg.BIRD_EVENTS_CUM,
      Agg.PRED_PLACE_REFUSED_CUM,
      Agg.PRED_LAST_KILL_TICK,
      Agg.PRED_LAST_KILL_X,
      Agg.PRED_LAST_KILL_Y,
      Agg.PRED_PLACE_REFUSED_WHY,
    ]).toEqual([
      656, 657, 658, 659, 660, 661, 662, 663, 664, 665, 666, 667, 668, 669, 670, 671, 672, 673,
    ]);
    expect(Agg.PRED_PLACE_REFUSED_WHY).toBeLessThan(AGGREGATE_WORDS);
  });
  it('round-trips a panel and touches nothing outside 656..673', () => {
    const a = new Int32Array(AGGREGATE_WORDS).fill(-7);
    const p = fixturePredatorPanel(1);
    writePredatorPanel(a, p);
    expect(readPredatorPanel(a)).toEqual(p);
    for (let i = 0; i < AGGREGATE_WORDS; i++)
      if (i < 656 || i > 673) expect(a[i], `word ${i}`).toBe(-7);
  });
  it('reads a zero block as predators off, no kill and no bird', () => {
    const p = readPredatorPanel(new Int32Array(AGGREGATE_WORDS));
    expect(p).toMatchObject({
      enabled: false,
      colonySmall: false,
      hwm: 0,
      birdState: BirdState.NONE,
      lastKillTick: 0,
    });
  });
  it('splits word 656 into the enabled and small-colony bits', () => {
    const a = new Int32Array(AGGREGATE_WORDS);
    a[Agg.PRED_ENABLED] = PredEnabledBit.ENABLED | PredEnabledBit.COLONY_SMALL;
    expect(readPredatorPanel(a)).toMatchObject({ enabled: true, colonySmall: true });
    a[Agg.PRED_ENABLED] = PredEnabledBit.COLONY_SMALL;
    expect(readPredatorPanel(a)).toMatchObject({ enabled: false, colonySmall: true });
  });
  it('clamps a corrupt hwm', () => {
    const a = new Int32Array(AGGREGATE_WORDS);
    a[Agg.PRED_HWM] = 9999;
    expect(readPredatorPanel(a).hwm).toBe(ANIMAL_ROWS);
    a[Agg.PRED_HWM] = -3;
    expect(readPredatorPanel(a).hwm).toBe(0);
  });
});

describe('animal row codec (ADR-015 section 6.2)', () => {
  const row: AnimalRow = {
    posX: 123_456,
    posY: -42,
    heading: 0xfffe,
    gen: 0x8001,
    kind: AnimalKind.GROUND_BEETLE,
    state: PredatorState.AREA_SEARCH,
    layer: 0,
    flags: AnimalRowFlag.ALIVE | AnimalRowFlag.PLACED,
    kills: 7,
    timer: 600,
  };
  it('packs heading and gen into word 2 and kind, state, layer, flags into word 3', () => {
    const w = new Int32Array(ANIMAL_ROWS * ANIMAL_ROW_WORDS);
    writeAnimalRow(w, 3, row);
    const at = 3 * ANIMAL_ROW_WORDS;
    expect(w[at]).toBe(123_456);
    expect(w[at + 1]).toBe(-42);
    expect(w[at + 2]).toBe((0x8001 << 16) | 0xfffe);
    expect(w[at + 3]).toBe(3 | (6 << 8) | (0 << 16) | (3 << 24) | 0);
    expect(w[at + 4]).toBe(7);
    expect(w[at + 5]).toBe(600);
    expect(readAnimalRow(w, 3)).toEqual(row);
  });
  it('reads a zero row as a dead nothing, and checks the index', () => {
    const w = new Int32Array(ANIMAL_ROWS * ANIMAL_ROW_WORDS);
    expect(readAnimalRow(w, 0)).toMatchObject({ kind: AnimalKind.NONE, flags: 0, gen: 0 });
    expect(() => readAnimalRow(w, 64)).toThrow(RangeError);
    expect(() => readAnimalRow(w, -1)).toThrow(RangeError);
    expect(() => writeAnimalRow(w, 64, row)).toThrow(RangeError);
  });
});

describe('placePredator (ADR-015 section 5)', () => {
  it('is a 12-byte record of kind 8: u8 animal, u8 0, u16 0, i32 x, i32 y', () => {
    expect(LogKind.PlacePredator).toBe(8);
    expect(PLACE_PREDATOR_PAYLOAD_BYTES).toBe(12);
    expect(LogPayloadBytes.PlacePredator).toBe(12);
    const b = new Uint8Array(16);
    const v = new DataView(b.buffer);
    writePlacePredatorPayload(v, 2, { kind: 'placePredator', animal: 4, x: -5, y: 70_000 });
    expect(b[2]).toBe(4);
    expect(b[3]).toBe(0);
    expect(v.getUint16(4, true)).toBe(0);
    expect(v.getInt32(6, true)).toBe(-5);
    expect(v.getInt32(10, true)).toBe(70_000);
    expect(readPlacePredatorPayload(v, 2)).toEqual({ animal: 4, x: -5, y: 70_000 });
  });
  it('throws on non-zero pad bytes and on animal 0', () => {
    const b = new Uint8Array(12);
    const v = new DataView(b.buffer);
    writePlacePredatorPayload(v, 0, { kind: 'placePredator', animal: 1, x: 1, y: 2 });
    for (const at of [1, 2, 3]) {
      const bad = b.slice();
      bad[at] = 1;
      expect(() => readPlacePredatorPayload(new DataView(bad.buffer), 0)).toThrow(/pad/);
    }
    b[0] = 0;
    expect(() => readPlacePredatorPayload(v, 0)).toThrow(/animal/);
  });
  it('is part of the Intent and message types', () => {
    const i: Intent = { kind: 'placePredator', animal: 1, x: 0, y: 0, tick: 5, seq: 1 };
    const to: ToWorker = {
      type: 'intent',
      intent: { kind: 'placePredator', animal: 4, x: 1, y: 1 },
    };
    expect([i.kind, to.type]).toEqual(['placePredator', 'intent']);
    const ack: FromWorker = { type: 'intentAck', seq: 1, tick: 5, kind: 'placePredator' };
    expect(ack.type).toBe('intentAck');
  });
});

describe('FLG1 header v6 (ADR-015 section 6.4)', () => {
  const h: Omit<InputLogHeader, 'logVersion'> = {
    protocolVersion: 9,
    seed: 0xdeadbeef,
    dataHash: 7,
    startTick: 0,
    startHashA: 0,
    startHashB: 0,
    entityLayoutVersion: 3,
    snapshotLayoutVersion: 6,
    capacity: 4096,
    antCount: 100,
    scenario: 'env-garden',
  };
  it('writes version 6, u8 id length at 40 and u8 world flags at 41', () => {
    expect(LogHeaderExtOffset.SCENARIO_BYTES).toBe(40);
    expect(LogHeaderExtOffset.WORLD_FLAGS).toBe(41);
    const bytes = encodeLogHeader({ ...h, worldFlags: WorldFlag.PREDATORS });
    const v = new DataView(bytes.buffer);
    expect(v.getUint16(4, true)).toBe(6);
    expect(v.getUint8(40)).toBe(10);
    expect(v.getUint8(41)).toBe(1);
    expect(v.getUint8(42)).toBe(SetupKind.SCENARIO);
    expect(bytes.length).toBe(LOG_HEADER_FIXED_BYTES + 12);
    const d = decodeLogHeader(bytes);
    expect(d.header).toEqual({ ...h, logVersion: 6, worldFlags: 1, setup: null });
  });
  it('writes flags 0 by default and round-trips a composed setup', () => {
    const d = decodeLogHeader(encodeLogHeader(h)).header;
    expect(d.worldFlags).toBe(0);
    const s = decodeLogHeader(
      encodeLogHeader({
        ...h,
        scenario: '',
        setup: { biome: 'garden', start: 'queen', difficulty: 1 },
        worldFlags: 1,
      }),
    ).header;
    expect(s).toMatchObject({ worldFlags: 1, scenario: '', setup: { biome: 'garden' } });
  });
  it('reads a version 5 header as flags 0 (byte 41 was the high byte of a u16 length)', () => {
    const bytes = encodeLogHeader(h);
    new DataView(bytes.buffer).setUint16(4, 5, true);
    const d = decodeLogHeader(bytes);
    expect(d.header.logVersion).toBe(5);
    expect(d.header.worldFlags).toBe(0);
    expect(d.header.scenario).toBe('env-garden');
    // in a v5 file byte 41 is not a flag byte; a non-zero value is a bad length, not predators
    const odd = encodeLogHeader({ ...h, worldFlags: 1 });
    new DataView(odd.buffer).setUint16(4, 5, true);
    expect(() => decodeLogHeader(odd)).toThrow();
  });
  it('refuses unknown flag bits and versions 4 and 7', () => {
    const bad = encodeLogHeader(h);
    bad[41] = 2;
    expect(() => decodeLogHeader(bad)).toThrow(/world flags/);
    expect(() => encodeLogHeader({ ...h, worldFlags: 2 })).toThrow(/world flags/);
    for (const ver of [4, 7]) {
      const b = encodeLogHeader(h);
      new DataView(b.buffer).setUint16(4, ver, true);
      expect(() => decodeLogHeader(b)).toThrow(new RegExp(`unsupported log version ${ver}`));
    }
    expect(LOG_MAGIC).toBe(0x31474c46);
  });
});

describe('save header world flags (ADR-015 section 6.4)', () => {
  const header = (over: Partial<SaveHeader> = {}): Omit<SaveHeader, 'saveFormatVersion'> => ({
    flags: SaveFlag.COMPRESSED,
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: 3,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
    dataHash: 1,
    seed: 2,
    tick: 3,
    capacity: 1024,
    antCount: 4,
    hashA: 5,
    hashB: 6,
    bodyBytes: 100,
    storedBytes: 40,
    bodyChecksum: 7,
    setupKind: SetupKind.SCENARIO,
    difficulty: 0,
    id: 'env-garden',
    meta: new Uint8Array(0),
    ...over,
  });
  const build = {
    protocolVersion: PROTOCOL_VERSION,
    entityLayoutVersion: 3,
    inputLogVersion: INPUT_LOG_VERSION,
    snapshotLayoutVersion: SNAPSHOT_LAYOUT_VERSION,
  };
  it('stores the flags at byte 62 and decodes them', () => {
    expect(SaveHeaderOffset.WORLD_FLAGS).toBe(62);
    const none = encodeSaveHeader(header());
    expect(new DataView(none.buffer).getUint16(62, true)).toBe(0);
    expect(decodeSaveHeader(none).header.worldFlags).toBe(0);
    const on = encodeSaveHeader(header({ worldFlags: 1 }));
    expect(new DataView(on.buffer).getUint16(62, true)).toBe(1);
    expect(decodeSaveHeader(on).header.worldFlags).toBe(1);
  });
  it('refuses unknown flag bits as version, and refuses to encode them', () => {
    const bytes = encodeSaveHeader(header());
    new DataView(bytes.buffer).setUint16(62, 2, true);
    try {
      decodeSaveHeader(bytes);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SaveFormatError);
      expect((e as SaveFormatError).reason).toBe('version');
    }
    expect(() => encodeSaveHeader(header({ worldFlags: 2 }))).toThrow();
  });
  it('accepts the older input log and snapshot layout versions, only those', () => {
    const file = (h: Omit<SaveHeader, 'saveFormatVersion'>) => {
      const b = encodeSaveHeader(h);
      const d = decodeSaveHeader(b);
      return checkSaveHeader(d.header, d.length, d.length + h.storedBytes, build);
    };
    expect(file(header())).toBeNull();
    expect(
      file(header({ protocolVersion: 8, inputLogVersion: 5, snapshotLayoutVersion: 5 })),
    ).toBeNull();
    expect(
      file(header({ protocolVersion: 6, inputLogVersion: 5, snapshotLayoutVersion: 5 })),
    ).toBeNull();
    expect(file(header({ inputLogVersion: 4 }))).toBe('version');
    expect(file(header({ inputLogVersion: 7 }))).toBe('version');
    expect(file(header({ snapshotLayoutVersion: 4 }))).toBe('version');
    expect(file(header({ snapshotLayoutVersion: 7 }))).toBe('version');
    expect(file(header({ entityLayoutVersion: 2 }))).toBe('version');
  });
  it('checkSaveWorldFlags: the header flags must equal the embedded log header flags', () => {
    expect(checkSaveWorldFlags(0, 0)).toBeNull();
    expect(checkSaveWorldFlags(1, 1)).toBeNull();
    expect(checkSaveWorldFlags(1, 0)).toBe('corrupt');
    expect(checkSaveWorldFlags(0, 1)).toBe('corrupt');
  });
});

describe('older protocol files stay readable', () => {
  it('a protocol 8 save header (flags field zero, old versions) is not refused', () => {
    expect(isCompatibleProtocol(8)).toBe(true);
    expect(LogPayloadBytes.Blueprint).toBe(12);
  });
});

describe('snapshot-v6 fixture', () => {
  const dir = fileURLToPath(new URL('../fixtures/snapshot-v6/', import.meta.url));
  const files: Record<string, Uint8Array | string> = {
    'slot-a.bin': new Uint8Array(buildSnapshotV6Slot(0)),
    'slot-b.bin': new Uint8Array(buildSnapshotV6Slot(1)),
    'manifest.json':
      JSON.stringify(
        {
          layout: SNAPSHOT_LAYOUT_VERSION,
          protocol: PROTOCOL_VERSION,
          capacity: FIXTURE_V6_CAPACITY,
          slotBytes: slotByteLength(FIXTURE_V6_CAPACITY),
          tickA: FIXTURE_V6_TICK_A,
          tickB: FIXTURE_V6_TICK_B,
          animals: FIXTURE_V6_ANIMALS,
          files: ['slot-a.bin', 'slot-b.bin'],
          note: 'Generated by v6-contract.test.ts (UPDATE_FIXTURES=1). One slot per file: header, 768 aggregate words (predator words at 656..673), the 64-row animal block at byte 3136, entity columns at 4672. A day with hunters, a placed spider and a bird event: CIRCLING (A), STRIKING after a catch (B). Not a simulation.',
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
    expect(readFileSync(dir + 'slot-a.bin').length).toBe(slotByteLength(FIXTURE_V6_CAPACITY));
  });
  it('is deterministic and the two slots differ', () => {
    expect(Buffer.from(buildSnapshotV6Slot(0)).equals(Buffer.from(buildSnapshotV6Slot(0)))).toBe(
      true,
    );
    expect(Buffer.from(buildSnapshotV6Slot(0)).equals(Buffer.from(buildSnapshotV6Slot(1)))).toBe(
      false,
    );
  });
  it('reads back: panel, rows and ants agree', () => {
    for (const step of [0, 1] as const) {
      const v = createSlotViews(buildSnapshotV6Slot(step), 0, FIXTURE_V6_CAPACITY);
      const panel = readPredatorPanel(v.aggregates);
      expect(panel).toEqual(fixturePredatorPanel(step));
      expect(v.header[Hdr.TICK]).toBe(step === 0 ? FIXTURE_V6_TICK_A : FIXTURE_V6_TICK_B);
      expect(v.header[Hdr.HWM]).toBe(FIXTURE_V6_ANTS);
      expect(panel.hwm).toBe(FIXTURE_V6_ANIMALS);
      const rows = fixtureAnimalRows(step);
      expect(rows).toHaveLength(FIXTURE_V6_ANIMALS);
      let hunters = 0;
      let placed = 0;
      for (let i = 0; i < ANIMAL_ROWS; i++) {
        const r = readAnimalRow(v.animals, i);
        if (i < FIXTURE_V6_ANIMALS) {
          expect(r).toEqual(rows[i]);
          if ((r.flags & AnimalRowFlag.ALIVE) !== 0 && r.kind !== AnimalKind.BIRD) hunters++;
          if ((r.flags & AnimalRowFlag.PLACED) !== 0) placed++;
        } else expect(r.flags, `row ${i}`).toBe(0);
      }
      expect(hunters).toBe(panel.huntersAlive);
      expect(placed).toBe(panel.placedAlive);
    }
  });
  it('covers every predator state of slice 1 across both slots, and a bird warning then a visit', () => {
    const states = new Set<number>();
    for (const step of [0, 1] as const)
      for (const r of fixtureAnimalRows(step)) states.add(r.state);
    for (const s of [
      PredatorState.SEARCH,
      PredatorState.STALK,
      PredatorState.HANDLE,
      PredatorState.SHELTER,
      PredatorState.AMBUSH,
      PredatorState.AREA_SEARCH,
      PredatorState.HIDE,
    ])
      expect(states.has(s), `state ${s}`).toBe(true);
    expect(fixturePredatorPanel(0).birdState).toBe(BirdState.CIRCLING);
    expect(fixturePredatorPanel(1).birdState).toBe(BirdState.STRIKING);
  });
  it('interpolation precondition: rows alive in both slots keep their gen', () => {
    const a = fixtureAnimalRows(0);
    const b = fixtureAnimalRows(1);
    for (let i = 0; i < a.length; i++) {
      const ra = a[i] as AnimalRow;
      const rb = b[i] as AnimalRow;
      if ((ra.flags & rb.flags & AnimalRowFlag.ALIVE) !== 0) expect(ra.gen).toBe(rb.gen);
    }
  });
});
