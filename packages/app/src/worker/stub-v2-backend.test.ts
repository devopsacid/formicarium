import {
  Agg,
  EntityFlag,
  FIXTURE_TICK_A,
  Hdr,
  KindCode,
  LarvaVisual,
  Nutrient,
  createSlotViews,
  decodeVisual,
  fixtureColonyPanel,
  fixtureWorld,
  readColonyPanel,
  slotByteLength,
  type SlotViews,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createStubBackend } from './stub-factory.ts';
import { STUB_V2_SCENARIO, StubV2Backend } from './stub-v2-backend.ts';

const CAP = 256;
function make(): { b: StubV2Backend; slot: SlotViews } {
  const b = new StubV2Backend();
  b.init({ seed: 1, scenario: STUB_V2_SCENARIO, data: new ArrayBuffer(0), capacity: CAP });
  return { b, slot: createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP) };
}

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
