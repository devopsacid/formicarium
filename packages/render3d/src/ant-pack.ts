import {
  EntityFlag,
  Hdr,
  createSlotViews,
  slotByteLength,
  type SlotViews,
} from '@formicarium/protocol';

/** Floats per packed instance: x, y (cm), heading (rad), style (colony | carrying << 4). 16 bytes. */
export const ANT_STRIDE = 4;

/** Two real-layout snapshot slots filled with `count` ants (synthetic stand-in for the worker). */
export interface SyntheticSnapshot {
  latest: SlotViews;
  prev: SlotViews;
  /** Advance one 100 ms tick: prev <- latest, then random-walk latest. */
  step(): void;
}

export function makeSyntheticSnapshot(
  count: number,
  worldCm: number,
  seed: number,
): SyntheticSnapshot {
  const cap = count;
  const mk = (): SlotViews => createSlotViews(new ArrayBuffer(slotByteLength(cap)), 0, cap);
  let latest = mk();
  let prev = mk();
  let s = seed >>> 0 || 1;
  const rnd = (): number => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  const pu = worldCm * 256;
  latest.header[Hdr.HWM] = count;
  for (let i = 0; i < count; i++) {
    latest.posX[i] = Math.floor(rnd() * pu);
    latest.posY[i] = Math.floor(rnd() * pu);
    latest.heading[i] = Math.floor(rnd() * 65536);
    latest.gen[i] = 1;
    latest.layer[i] = 0;
    latest.flags[i] = EntityFlag.ALIVE | (rnd() < 0.2 ? EntityFlag.CARRYING : 0);
    latest.colony[i] = i % 4 === 0 ? 1 : 0;
    latest.visual[i] = 0;
  }
  prev.header[Hdr.HWM] = count;
  return {
    get latest() {
      return latest;
    },
    get prev() {
      return prev;
    },
    step() {
      const t = prev;
      prev = latest;
      latest = t;
      latest.header[Hdr.HWM] = count;
      const step = 3 * 256; // about 3 cm per tick
      for (let i = 0; i < count; i++) {
        const h = (((prev.heading[i] as number) + Math.floor((rnd() - 0.5) * 6000)) & 0xffff) >>> 0;
        const a = (h / 65536) * Math.PI * 2;
        let x = (prev.posX[i] as number) + Math.round(Math.cos(a) * step);
        let y = (prev.posY[i] as number) + Math.round(Math.sin(a) * step);
        x = x < 0 ? -x : x > pu ? 2 * pu - x : x;
        y = y < 0 ? -y : y > pu ? 2 * pu - y : y;
        latest.posX[i] = x;
        latest.posY[i] = y;
        latest.heading[i] = h;
        latest.gen[i] = 1;
        latest.layer[i] = 0;
        latest.flags[i] = prev.flags[i] as number;
        latest.colony[i] = prev.colony[i] as number;
      }
    },
  };
}

/** Pack interpolated columns into the interleaved instance buffer; returns the count. */
export function packAnts(
  n: number,
  cols: {
    x: Float32Array;
    y: Float32Array;
    rot: Float32Array;
    carrying: Uint8Array;
    colony: Uint8Array;
  },
  out: Float32Array,
): number {
  for (let i = 0; i < n; i++) {
    const o = i * ANT_STRIDE;
    out[o] = cols.x[i] as number;
    out[o + 1] = cols.y[i] as number;
    out[o + 2] = cols.rot[i] as number;
    out[o + 3] = (cols.colony[i] as number) + (cols.carrying[i] as number) * 16;
  }
  return n;
}
