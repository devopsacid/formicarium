/**
 * The TERRAIN hash and save section, tag 13 (ADR-012 2.7). Registered only for scenarios with a
 * biome. Section version 1. Words:
 * format 1, Tw, Th, Ew, Eh, static digest A and B, `wetCellCount`, the ledger (4 x Amount64 = 8
 * words), the dropped-deposit count, the puddle start and end ticks (2 x 64 words), then
 * `waterHq` packed two per word, row-major.
 *
 * `read` restores the water plane, ledger and counters and checks that the digest equals the
 * digest of the planes regenerated at construction; a mismatch throws, which the save reader
 * reports as `corrupt` with this tag.
 */
import { amountHi, amountLo } from '../runtime/amount64.ts';
import { HashTag, type StateSection } from '../sim.ts';
import type { TerrainSim } from './sim.ts';

export const TERRAIN_SECTION_VERSION = 1;
export const TERRAIN_FORMAT = 1;
const PUDDLE_ROWS = 64;
const HEADER_WORDS = 5 + 2 + 1 + 8 + 1 + 2 * PUDDLE_ROWS;
const TWO32 = 4_294_967_296;

export function terrainSection(t: TerrainSim): StateSection {
  const planes = t.planes;
  const e = planes.ew * planes.eh;
  const packed = (e + 1) >> 1;
  return {
    tag: HashTag.TERRAIN,
    version: TERRAIN_SECTION_VERSION,
    wordCount: () => HEADER_WORDS + packed,
    write(sink) {
      sink.word(TERRAIN_FORMAT);
      sink.word(planes.tw);
      sink.word(planes.th);
      sink.word(planes.ew);
      sink.word(planes.eh);
      sink.word(planes.digestA);
      sink.word(planes.digestB);
      sink.word(t.wetCellCount);
      for (let k = 0; k < 4; k++) {
        const v = t.ledger[k] as number;
        sink.word(amountLo(v));
        sink.word(amountHi(v));
      }
      sink.word(t.droppedDeposits);
      for (let r = 0; r < PUDDLE_ROWS; r++) {
        sink.word(t.puddleStart[r] as number);
        sink.word(t.puddleEnd[r] as number);
      }
      const w = planes.waterHq;
      for (let i = 0; i < e; i += 2)
        sink.word((w[i] as number) | (i + 1 < e ? (w[i + 1] as number) << 16 : 0));
    },
    read(src) {
      if (src.word() !== TERRAIN_FORMAT) throw new Error('unknown terrain section format');
      if (src.word() !== planes.tw || src.word() !== planes.th)
        throw new Error('terrain size differs from the regenerated terrain');
      if (src.word() !== planes.ew || src.word() !== planes.eh)
        throw new Error('environment grid differs from the regenerated terrain');
      const a = src.word() | 0;
      const b = src.word() | 0;
      if (a !== (planes.digestA | 0) || b !== (planes.digestB | 0))
        throw new Error('terrain digest differs from the regenerated terrain');
      t.wetCellCount = src.word();
      for (let k = 0; k < 4; k++) {
        const lo = src.word();
        const hi = src.word();
        t.ledger[k] = hi * TWO32 + lo;
      }
      t.droppedDeposits = src.word();
      for (let r = 0; r < PUDDLE_ROWS; r++) {
        t.puddleStart[r] = src.word() | 0;
        t.puddleEnd[r] = src.word() | 0;
      }
      const w = planes.waterHq;
      for (let i = 0; i < e; i += 2) {
        const v = src.word();
        w[i] = v & 0xffff;
        if (i + 1 < e) w[i + 1] = v >>> 16;
      }
      t.generation = (t.generation + 1) >>> 0;
      t.refreshWater();
    },
  };
}
