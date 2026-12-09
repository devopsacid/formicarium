/**
 * Entity layouts 2 and 3 (ADR-008 section i.4, ADR-006 section 11.1) change the golden hash only
 * through the layout word in the header and the new columns (`nest` is 255 in a toy run, the
 * others zero). This test recomputes the layout-1 hash of the final
 * state of the committed golden run, section by section, and compares it with the hash that
 * `golden:update` pinned before the bump. If it holds, nothing else in the toy simulation moved.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  StateHasher,
  colonySection,
  hex16,
  replayLog,
  worldSection,
  type Colony,
  type HashSection,
  type Sim,
} from '@formicarium/sim';
import { buildColony } from './run.ts';

vi.setConfig({ testTimeout: 120_000 });

/**
 * Final hash of the golden run under entity layout 1: `d2142ce7e94c2c4d` before the bump. It is
 * recomputed whenever the golden run moves for an intended sim or data change; the test proves
 * only that layout 2 adds nothing but the layout word and the two zero columns. Re-pinned
 * 2026-12-09 with the walker steer cadence (golden 83a14c0e207e2761); unchanged by layout 3
 * (golden cfcf824cd9eee1f0), which is what this test proves.
 */
const LAYOUT_1_FINAL_HASH = '18cf6edf3f9d4ff2';
// layout 2 added the death columns, layout 3 (ADR-006 section 11.1) the `nest` column and the hashed `contactTick`
const LAYOUT_2_ONLY_COLUMNS = new Set(['deathCause', 'deathTick', 'nest', 'contactTick']);

function legacyLayout1Hash(c: Colony): string {
  const sim: Sim = c.sim;
  const w = sim.world;
  const h = new StateHasher();
  const put = (tag: number, count: number, write: () => void): void => {
    h.word(tag);
    h.word(count);
    write();
  };
  put(1, 10, () => {
    h.word(sim.nextTick);
    h.word(w.seed);
    h.word(1); // ENTITY_LAYOUT_VERSION under layout 1
    h.word(w.dataHash);
    h.word(w.reducedDetail ? 1 : 0);
    h.word(w.focus.layer);
    h.word(w.focus.cx0);
    h.word(w.focus.cy0);
    h.word(w.focus.cx1);
    h.word(w.focus.cy1);
  });
  const store = w.ants;
  const cols = store.columns.filter((col) => col.hashed && !LAYOUT_2_ONLY_COLUMNS.has(col.name));
  let words = 1;
  for (const col of cols) words += (store.hwm * col.slotBytes + 3) >> 2;
  put(2, words, () => {
    h.word(store.hwm);
    for (const col of cols) h.bytes(store.u32, store.u8, col.offset, store.hwm * col.slotBytes);
  });
  const rest: HashSection[] = [
    worldSection(c.tables),
    c.fields.hashSection(),
    colonySection(c.stats),
  ];
  for (const s of rest) put(s.tag, s.wordCount(w), () => s.write(h, w));
  const lanes = h.lanes();
  return hex16(lanes[0] as number, lanes[1] as number);
}

describe('entity layout 3 versus the layout-1 golden', () => {
  it('the final state of the golden run hashes to the layout-1 value without the new columns', () => {
    const dir = new URL('../fixtures/golden/', import.meta.url);
    const log = new Uint8Array(readFileSync(new URL('trail-toy.flg', dir)));
    let colony: Colony | undefined;
    const r = replayLog(log, (header) => {
      colony = buildColony({
        seed: header.seed,
        scenario: 'trail-toy',
        capacity: header.capacity,
        antCount: header.antCount,
      });
      return colony.sim;
    });
    expect(r.ok).toBe(true);
    expect(colony).toBeDefined();
    expect(legacyLayout1Hash(colony as Colony)).toBe(LAYOUT_1_FINAL_HASH);
    expect(r.finalHash).not.toBe(LAYOUT_1_FINAL_HASH); // the layout word and the new columns do count
  });
});
