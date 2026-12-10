/** The real backend honours the `nestSite` intent of a founding scenario (ADR-006 section 8, ADR-009 6.3). */
import { Agg, FoundingState, createSlotViews, slotByteLength } from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import { SimBackendReal } from './real-backend.ts';

vi.setConfig({ testTimeout: 60_000 });

const CAP = 8192;

describe('SimBackendReal: founding', () => {
  it('a nestSite intent sends the queen walking, and the aggregates follow her states', () => {
    const b = new SimBackendReal();
    b.init({
      seed: 1,
      scenario: 'm2-founding',
      antCount: 0,
      data: new ArrayBuffer(0),
      capacity: CAP,
    });
    const slot = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
    const state = (): number => {
      b.writeAggregates(slot.aggregates);
      return slot.aggregates[Agg.FOUNDING_STATE] as number;
    };
    for (let i = 0; i < 20; i++) b.step();
    expect(state()).toBe(FoundingState.LANDED);
    expect(
      b.applyIntent({
        kind: 'nestSite',
        colony: 0,
        x: 140 * 256,
        y: 300 * 256,
        tick: b.nextTick,
        seq: 1,
      }),
    ).toBe(true);
    b.step();
    expect(state()).toBe(FoundingState.WALKING);
    // an intent outside the world is refused before it reaches the sim
    expect(
      b.applyIntent({ kind: 'nestSite', colony: 0, x: -5, y: 300 * 256, tick: b.nextTick, seq: 2 }),
    ).toBe(false);
    for (let i = 0; i < 200; i++) b.step();
    expect(state()).toBe(FoundingState.DIGGING);
  });
});
