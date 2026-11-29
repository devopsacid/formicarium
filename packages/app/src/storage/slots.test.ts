import { describe, expect, it } from 'vitest';
import {
  ALL_SLOT_IDS,
  AUTO_IDS,
  MANUAL_IDS,
  lastAutosaveMs,
  pickAutosaveSlot,
  slotKind,
  sortSlots,
} from './slots.ts';
import type { SlotMeta } from './types.ts';

function meta(id: string, savedAtMs: number): SlotMeta {
  return {
    id,
    kind: slotKind(id) ?? 'manual',
    name: '',
    savedAtMs,
    tick: 1,
    gameDay: 1,
    season: 0,
    scenarioOrSetup: 'x',
    seed: 1,
    workers: 0,
    queenAlive: true,
    nests: 1,
    playTimeMs: 0,
    buildId: 'b',
    saveFormatVersion: 1,
    dataHash: 0,
    storedBytes: 10,
  };
}

describe('slot ids', () => {
  it('are 3 autosaves, 1 quicksave and 8 manual slots in display order', () => {
    expect(AUTO_IDS).toEqual(['auto-1', 'auto-2', 'auto-3']);
    expect(MANUAL_IDS).toHaveLength(8);
    expect(ALL_SLOT_IDS).toHaveLength(12);
    expect(ALL_SLOT_IDS.map(slotKind)).toEqual([
      ...Array(3).fill('auto'),
      'quick',
      ...Array(8).fill('manual'),
    ]);
    expect(slotKind('slot-9')).toBeNull();
    expect(slotKind('pending-load')).toBeNull();
  });
});

describe('autosave rotation', () => {
  it('fills empty slots first, then overwrites the oldest', () => {
    const have: SlotMeta[] = [];
    const order: string[] = [];
    for (let i = 0; i < 7; i++) {
      const id = pickAutosaveSlot(have);
      order.push(id);
      const at = have.findIndex((m) => m.id === id);
      const m = meta(id, 1000 + i);
      if (at >= 0) have[at] = m;
      else have.push(m);
    }
    expect(order).toEqual(['auto-1', 'auto-2', 'auto-3', 'auto-1', 'auto-2', 'auto-3', 'auto-1']);
  });

  it('picks the oldest by time, not by number, and fills a gap', () => {
    expect(pickAutosaveSlot([meta('auto-1', 50), meta('auto-2', 10), meta('auto-3', 30)])).toBe(
      'auto-2',
    );
    expect(pickAutosaveSlot([meta('auto-1', 50), meta('auto-3', 30)])).toBe('auto-2');
  });

  it('ignores manual slots and reports the newest autosave', () => {
    expect(pickAutosaveSlot([meta('slot-1', 1), meta('quick', 2)])).toBe('auto-1');
    expect(lastAutosaveMs([meta('auto-1', 5), meta('auto-2', 9), meta('quick', 99)])).toBe(9);
    expect(lastAutosaveMs([meta('quick', 99)])).toBeNull();
  });

  it('sorts the list for display and drops ids a future build wrote', () => {
    const sorted = sortSlots([
      meta('slot-2', 1),
      meta('zzz', 1),
      meta('auto-3', 1),
      meta('quick', 1),
    ]);
    expect(sorted.map((m) => m.id)).toEqual(['auto-3', 'quick', 'slot-2']);
  });
});
