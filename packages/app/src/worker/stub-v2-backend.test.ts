import {
  Agg,
  CELL_INFO_WORDS,
  CarriedType,
  DeathCause,
  FoundingState,
  readNestBuildPanel,
  EntityFlag,
  EntranceFlag,
  QueenVisual,
  decodeCellInfo,
  decodeWorldObjects,
  encodeWorldObjects,
  isBroodCarriedVisual,
  readSoil,
  OccWord,
  readOccupancy,
  FIXTURE_TICK_A,
  Hdr,
  INSPECT_WORDS,
  KindCode,
  LarvaVisual,
  Nutrient,
  createSlotViews,
  NEST_ROW_WORDS,
  WorkerVisual,
  fixtureColonyPanelV3,
  fixtureWorldV3,
  readColonyPanelV3,
  readNestBlock,
  decodeInspectWords,
  decodeVisual,
  fixtureColonyPanel,
  fixtureWorld,
  readColonyPanel,
  slotByteLength,
  type InspectInfo,
  type SlotViews,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createStubBackend } from './stub-factory.ts';
import {
  STUB_V2_SCENARIO,
  STUB_V3_SCENARIO,
  STUB_V4_SCENARIO,
  StubV2Backend,
} from './stub-v2-backend.ts';
import { parseWorldParams } from '../client/world-params.ts';

const CAP = 256;
function make(): { b: StubV2Backend; slot: SlotViews } {
  const b = new StubV2Backend();
  b.init({ seed: 1, scenario: STUB_V2_SCENARIO, data: new ArrayBuffer(0), capacity: CAP });
  return { b, slot: createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP) };
}

describe('StubV2Backend inspect', () => {
  it('answers each fixture entity with the kind, place and state of that entity', () => {
    const { b, slot } = make();
    b.writeSnapshot(slot);
    const n = slot.header[Hdr.HWM] as number;
    const out = new Int32Array(INSPECT_WORDS);
    const seen = new Map<number, InspectInfo>(); // visual kind -> answer
    for (let i = 0; i < n; i++) {
      expect(b.readInspect(2 ** 18 + i, out)).toBe(true);
      const info = decodeInspectWords(out);
      const kind = decodeVisual(slot.visual[i] as number).kind;
      expect(info.layer).toBe(slot.layer[i]);
      if (!seen.has(kind)) seen.set(kind, info);
    }
    expect(seen.get(KindCode.WORKER)?.kind).toBe(1);
    expect(seen.get(KindCode.QUEEN)?.kind).toBe(2);
    expect(seen.get(KindCode.QUEEN)?.reserveCap).toBeGreaterThan(0);
    expect(seen.get(KindCode.LARVA)).toMatchObject({ kind: 5, broodStage: 1, broodNeed: 50_000 });
    expect(seen.get(KindCode.EGG)).toMatchObject({ kind: 5, broodStage: 0 });
    expect(seen.get(KindCode.PUPA)).toMatchObject({ kind: 5, broodStage: 2 });
    expect(seen.get(KindCode.CORPSE)).toMatchObject({ kind: 6 });
    expect(seen.get(KindCode.CORPSE)?.deathCause).toBeGreaterThan(0);
  });
  it('says not alive for another generation or an index past the entities', () => {
    const { b } = make();
    const out = new Int32Array(INSPECT_WORDS);
    expect(b.readInspect(2 * 2 ** 18, out)).toBe(false);
    expect(b.readInspect(2 ** 18 + 200, out)).toBe(false);
  });
});

describe('StubV2Backend', () => {
  it('is chosen by the factory for stub:v2 only', () => {
    expect(createStubBackend('stub:v2')).toBeInstanceOf(StubV2Backend);
    expect(createStubBackend('stub:100')).not.toBeInstanceOf(StubV2Backend);
  });

  it('starts on the fixture day and writes every visual kind, on both layers', () => {
    const { b, slot } = make();
    expect(b.nextTick).toBe(FIXTURE_TICK_A);
    b.writeSnapshot(slot);
    const n = slot.header[Hdr.HWM] as number;
    const kinds = new Map<number, Set<number>>(); // kind -> layers
    for (let i = 0; i < n; i++) {
      const k = decodeVisual(slot.visual[i] as number).kind;
      if (!kinds.has(k)) kinds.set(k, new Set());
      kinds.get(k)?.add(slot.layer[i] as number);
    }
    for (const k of [
      KindCode.WORKER,
      KindCode.QUEEN,
      KindCode.EGG,
      KindCode.LARVA,
      KindCode.PUPA,
      KindCode.CORPSE,
    ])
      expect(kinds.has(k), `kind ${k}`).toBe(true);
    expect(kinds.get(KindCode.WORKER)).toEqual(new Set([0, 2]));
    expect(kinds.get(KindCode.LARVA)).toEqual(new Set([2]));
    let hungry = 0;
    let starving = 0;
    for (let i = 0; i < n; i++) {
      const v = decodeVisual(slot.visual[i] as number);
      if (v.kind === KindCode.LARVA && (v.detail & LarvaVisual.HUNGRY) !== 0) hungry++;
      if (((slot.flags[i] as number) & EntityFlag.STARVING) !== 0) starving++;
    }
    expect(hungry).toBe(2);
    expect(starving).toBe(1);
  });

  it('keeps surface ants inside the fixture world', () => {
    const { b, slot } = make();
    const w = fixtureWorld();
    for (let t = 0; t < 400; t += 37) {
      b.nextTick = FIXTURE_TICK_A + t;
      b.writeSnapshot(slot);
      for (let i = 0; i < (slot.header[Hdr.HWM] as number); i++) {
        if (slot.layer[i] !== 0) continue;
        expect(slot.posX[i]).toBeGreaterThanOrEqual(0);
        expect(slot.posX[i]).toBeLessThan(w.widthPu);
        expect(slot.posY[i]).toBeGreaterThanOrEqual(0);
        expect(slot.posY[i]).toBeLessThan(w.heightPu);
      }
    }
  });

  it('writes aggregates layout 2 with the fixture colony and both pile stocks', () => {
    const { b } = make();
    const agg = new Int32Array(256);
    b.writeAggregates(agg);
    const p = readColonyPanel(agg);
    const f = fixtureColonyPanel();
    expect(p.workers).toBe(f.workers);
    expect(p.targetSugarUg).toBe(f.targetSugarUg);
    expect(agg[Agg.PILE_COUNT]).toBe(2);
    expect(agg[Agg.PILE_STOCK_UG_FIRST]).toBe(5200);
    expect(agg[Agg.PILE_STOCK_UG_FIRST + 1]).toBe(3000);
  });

  it('has a nest and one pile of each nutrient in the world objects', () => {
    const { b } = make();
    const w = b.readWorldObjects();
    expect(w.nests).toHaveLength(1);
    expect(w.piles.map((p) => p.nutrient)).toEqual([Nutrient.SUGAR, Nutrient.PREY]);
  });
});

describe('StubV2Backend, v3 variant (snapshot-v3 fixture)', () => {
  const make3 = (): { b: StubV2Backend; slot: SlotViews } => {
    const b = new StubV2Backend(3);
    b.init({ seed: 1, scenario: STUB_V3_SCENARIO, data: new ArrayBuffer(0), capacity: CAP });
    return { b, slot: createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP) };
  };
  it('is chosen by the factory for stub:v3', () => {
    expect(createStubBackend('stub:v3')).toBeInstanceOf(StubV2Backend);
  });
  it('writes sizes and the new visual details', () => {
    const { b, slot } = make3();
    b.writeSnapshot(slot);
    const n = slot.header[Hdr.HWM] as number;
    const details = new Set<number>();
    let sized = 0;
    for (let i = 0; i < n; i++) {
      const v = decodeVisual(slot.visual[i] as number);
      if (v.kind === KindCode.WORKER) details.add(v.detail);
      if ((slot.size[i] as number) > 0) sized++;
    }
    for (const d of [WorkerVisual.CARRYING_SEED, WorkerVisual.PROCESSING, WorkerVisual.RELOCATING])
      expect(details.has(d), `detail ${d}`).toBe(true);
    expect(sized).toBeGreaterThan(20);
  });
  it('writes the colony words, caste words and per-nest rows', () => {
    const { b } = make3();
    const agg = new Int32Array(512);
    b.writeAggregates(agg);
    expect(readColonyPanelV3(agg)).toEqual(fixtureColonyPanelV3());
    expect(readNestBlock(agg)).toHaveLength(2);
    expect(agg[Agg.NEST_BLOCK_FIRST + NEST_ROW_WORDS]).toBe(3); // row 1 layer
    expect(agg[Agg.PILE_COUNT]).toBe(3);
  });
  it('serves world objects format 3 content and inspects with nest and size', () => {
    const { b, slot } = make3();
    expect(b.readWorldObjects().nests).toHaveLength(2);
    expect(b.readWorldObjects()).toEqual(fixtureWorldV3());
    b.writeSnapshot(slot);
    const out = new Int32Array(INSPECT_WORDS);
    let found = false;
    for (let i = 0; i < (slot.header[Hdr.HWM] as number) && !found; i++) {
      if (slot.layer[i] !== 3 || decodeVisual(slot.visual[i] as number).kind !== KindCode.QUEEN)
        continue;
      expect(b.readInspect(2 ** 18 + i, out)).toBe(true);
      expect(decodeInspectWords(out)).toMatchObject({ kind: 2, nest: 1, sizeTenthMm: 90 });
      found = true;
    }
    expect(found).toBe(true);
  });
  it('the v2 variant writes size 0 and no nest block', () => {
    const { b, slot } = make();
    b.writeSnapshot(slot);
    expect(slot.size.every((x) => x === 0)).toBe(true);
    const agg = new Int32Array(512);
    b.writeAggregates(agg);
    expect(readNestBlock(agg)).toHaveLength(0);
  });
});

describe('StubV2Backend, v4 variant (snapshot-v4 and soil-v1 fixtures)', () => {
  const make4 = (): { b: StubV2Backend; slot: SlotViews } => {
    const b = new StubV2Backend(4);
    b.init({ seed: 1, scenario: STUB_V4_SCENARIO, data: new ArrayBuffer(0), capacity: CAP });
    return { b, slot: createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP) };
  };
  it('is chosen by the factory for stub:v4 and accepted as a scenario id', () => {
    expect(createStubBackend('stub:v4')).toBeInstanceOf(StubV2Backend);
    expect(parseWorldParams('?scenario=stub:v4', true).scenario).toBe('stub:v4');
    expect(parseWorldParams('?scenario=stub:v4', false).unknownScenario).toBe('stub:v4');
  });
  it('writes the carried column, carried brood and the queen states', () => {
    const { b, slot } = make4();
    b.writeSnapshot(slot);
    const n = slot.header[Hdr.HWM] as number;
    const carried = new Set<number>();
    let broodCarried = 0;
    const queens: number[] = [];
    for (let i = 0; i < n; i++) {
      carried.add(slot.carried[i] as number);
      const v = decodeVisual(slot.visual[i] as number);
      if (isBroodCarriedVisual(slot.visual[i] as number)) broodCarried++;
      if (v.kind === KindCode.QUEEN) queens.push(v.detail);
    }
    expect(carried.has(CarriedType.SOIL) && carried.has(CarriedType.BROOD)).toBe(true);
    expect(broodCarried).toBe(1);
    expect(queens).toEqual([QueenVisual.STILL, QueenVisual.DIGGING]);
  });
  it('v2 and v3 stubs write carried 0', () => {
    const slot = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
    slot.carried.fill(9);
    for (const variant of [2, 3] as const) {
      const b = new StubV2Backend(variant);
      b.init({ seed: 1, scenario: 'stub:v2', data: new ArrayBuffer(0), capacity: CAP });
      b.writeSnapshot(slot);
      expect(slot.carried.subarray(0, slot.header[Hdr.HWM] as number).every((c) => c === 0)).toBe(
        true,
      );
      slot.carried.fill(9);
    }
  });
  it('writes the nest-building words, nest rows and a format 4 world', () => {
    const { b } = make4();
    const agg = new Int32Array(512);
    b.writeAggregates(agg);
    expect(agg[Agg.ROOM_COUNT]).toBe(3);
    expect(agg[Agg.ENTRANCES_SEALED]).toBe(1);
    expect(readNestBlock(agg)).toHaveLength(2);
    const w = decodeWorldObjects(encodeWorldObjects(b.readWorldObjects()));
    expect(w.entrances.map((e) => e.flags)).toContain(EntranceFlag.SEALED);
    expect(w.nests[0]?.heightPu).toBe(96 * 256);
  });
  it('keeps the occupancy rows in step with the room table of the soil message (room-card race)', () => {
    // The brood chamber is wider in every second 10 s of sim time (the soil toggles). A row only
    // counts while its CELLS word equals the room table of the last soil message, so occupancy
    // built for the first state left every room without a row once the soil had toggled: a host
    // that ran the sim for more than 10 s before the nest view opened lost the brood section.
    const agree = (b: StubV2Backend): void => {
      const soil = readSoil(b.readSoil(0, true) as ArrayBuffer);
      const occ = readOccupancy(b.readOccupancy(0, true) as ArrayBuffer);
      const cells = new Map<number, number>();
      for (let i = 1; i < occ.rowCount; i++)
        cells.set(occ.row(i)[OccWord.ROOM_ID] as number, occ.row(i)[OccWord.CELLS] as number);
      expect(cells.size).toBe(soil.roomCount);
      for (let i = 0; i < soil.roomCount; i++)
        expect(cells.get(soil.room(i).id), `room ${soil.room(i).id}`).toBe(soil.room(i).cells);
    };
    const { b } = make4();
    agree(b); // the first state
    const before = readSoil(b.readSoil(0, true) as ArrayBuffer).room(1).cells;
    for (let i = 0; i < 100; i++) b.step();
    expect(readSoil(b.readSoil(0, true) as ArrayBuffer).room(1).cells).not.toBe(before);
    agree(b); // the toggled state
    // after a toggle the next status round sends the rows of the new state, once
    const { b: c } = make4();
    expect(c.readOccupancy(0, true)).not.toBeNull();
    expect(c.readOccupancy(0, false)).toBeNull();
    for (let i = 0; i < 100; i++) c.step();
    expect(c.readOccupancy(0, false)).not.toBeNull();
    expect(c.readOccupancy(0, false)).toBeNull();
  });
  it('serves soil in full and as a toggling delta, and cell words', () => {
    const { b } = make4();
    const full = readSoil(b.readSoil(0, true) as ArrayBuffer);
    expect([full.chunkCount, full.roomCount]).toEqual([4, 3]);
    expect(b.readSoil(0, false)).toBeNull(); // nothing changed since the full message
    const founding = readSoil(b.readSoil(1, true) as ArrayBuffer);
    expect([founding.nest, founding.chunkCount]).toEqual([1, 1]);
    expect(b.readSoil(1, false)).toBeNull();
    expect(b.readSoil(2, true)).toBeNull();
    for (let i = 0; i < 100; i++) b.step();
    const delta = readSoil(b.readSoil(0, false) as ArrayBuffer);
    expect(delta.chunkCount).toBe(1);
    expect(delta.room(1).x1).toBe(87);
    expect(b.readSoil(0, false)).toBeNull();
    const out = new Int32Array(16);
    expect(b.readCellInfo(0, 35, 38, out)).toBe(true);
    expect(decodeCellInfo(out).roomId).toBe(3);
    expect(b.readCellInfo(1, 0, 0, out)).toBe(false);
    expect(new StubV2Backend(3).readSoil(0, true)).toBeNull();
  });
});

describe('scripted founding stubs (M2-F-N)', () => {
  const run = (id: string): StubV2Backend => {
    const b = createStubBackend(id) as StubV2Backend;
    b.init({ seed: 1, scenario: id, data: new ArrayBuffer(0), capacity: CAP });
    return b;
  };
  const state = (
    b: StubV2Backend,
  ): { f: number; nests: number; cause: number; nanitics: number } => {
    const agg = new Int32Array(512);
    b.writeAggregates(agg);
    const p = readNestBuildPanel(agg);
    return {
      f: p.foundingState,
      nests: b.readWorldObjects().nests?.length ?? 0,
      cause: p.runEndCause,
      nanitics: p.naniticsEclosed,
    };
  };
  const stepTo = (b: StubV2Backend, n: number): void => {
    while (b.nextTick < n) b.step();
  };
  const site = (b: StubV2Backend): void => {
    b.applyIntent({
      kind: 'nestSite',
      colony: 0,
      x: 100 * 256,
      y: 100 * 256,
      tick: b.nextTick,
      seq: 1,
    });
  };

  it('is chosen by the factory and accepted as a scenario id', () => {
    expect(createStubBackend('stub:v4-founding')).toBeInstanceOf(StubV2Backend);
    expect(parseWorldParams('?scenario=stub:v4-founding', true).scenario).toBe('stub:v4-founding');
    expect(parseWorldParams('?scenario=stub:v4-ended', true).scenario).toBe('stub:v4-ended');
  });

  it('keeps the queen LANDED with no nest until a nestSite intent arrives', () => {
    const b = run('stub:v4-founding');
    stepTo(b, b.nextTick + 500);
    expect(state(b)).toMatchObject({ f: FoundingState.LANDED, nests: 0 });
  });

  it('walks, digs, seals, hatches nanitics and opens after the site was chosen', () => {
    const b = run('stub:v4-founding');
    site(b);
    const start = b.nextTick;
    const seen: number[] = [];
    for (let i = 0; i < 200; i++) {
      b.step();
      const f = state(b).f;
      if (seen[seen.length - 1] !== f) seen.push(f);
    }
    expect(seen).toEqual([
      FoundingState.WALKING,
      FoundingState.DIGGING,
      FoundingState.SEALED,
      FoundingState.NANITICS,
      FoundingState.OPEN,
    ]);
    expect(state(b)).toMatchObject({ f: FoundingState.OPEN, nests: 1, nanitics: 3 });
    expect(start).toBeGreaterThan(0);
    // the founding nest is row 1 on layer 3 and has soil
    expect(b.readWorldObjects().nests?.[0]?.layer).toBe(3);
    expect(readSoil(b.readSoil(1, true) as ArrayBuffer).layer).toBe(3);
  });

  it('ends the run with the predation cause in the ended script', () => {
    const b = run('stub:v4-ended');
    site(b);
    stepTo(b, b.nextTick + 60);
    expect(state(b)).toMatchObject({
      f: FoundingState.ENDED,
      cause: DeathCause.PREDATION,
      nests: 0,
    });
  });

  it('answers inspectCell for the founding section', () => {
    const b = run('stub:v4-founding');
    const out = new Int32Array(CELL_INFO_WORDS);
    expect(b.readCellInfo(1, 30, 5, out)).toBe(true);
    expect(decodeCellInfo(out)).toMatchObject({ material: 0, grains: 0, exitDistanceCm: 5 });
    expect(b.readCellInfo(1, 5, 5, out)).toBe(true);
    expect(decodeCellInfo(out).grains).toBe(8);
  });
});
