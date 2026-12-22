import { spriteClassOf } from '@formicarium/render/visual-style';
import type { SliceFrame } from './picking.ts';
import { antTask } from './ant-task.ts';
import {
  EntityFlag,
  Hdr,
  createSlotViews,
  slotByteLength,
  type SlotViews,
} from '@formicarium/protocol';

/**
 * Floats per packed surface instance (16 bytes): x, y (cm), heading (rad) and the style word
 * `colony + 16 * carrying + 32 * spriteClass` (colony 0..15, `spriteClass` as `SpriteClass`).
 */
export const ANT_STRIDE = 4;
/** Floats per packed nest-slice instance: world x, y, z (cm), heading in the section plane (rad), style, work task (-1: none), 2 spare. */
export const SLICE_ANT_STRIDE = 8;

/** The style word of one ant. */
export function antStyle(colony: number, carrying: number, visual: number): number {
  return (colony & 15) + carrying * 16 + spriteClassOf(visual) * 32;
}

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

/** Output columns of `interpolateAnts` that packing reads. */
export interface PackColumns {
  flags: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  rot: Float32Array;
  carrying: Uint8Array;
  colony: Uint8Array;
  visual: Uint8Array;
}

/** The ground shade of the terrain (art/shade-map.ts): one byte per `cellCm` cell, `tw` x `th`. */
export interface ShadeLookup {
  data: Uint8Array;
  tw: number;
  th: number;
  cellCm: number;
}

/**
 * Pack interpolated columns into the surface instance buffer; returns the count. Allocates
 * nothing. With `shade`, the shade byte of the cell under each ant rides in the fraction of the
 * style word (`byte / 256`), so the ant shader tints an ant in a shadow without a texture fetch
 * per vertex (which the software rasteriser paid for: about a sixth of the frame with 5,000 ants).
 */
export function packAnts(
  n: number,
  cols: PackColumns,
  out: Float32Array,
  shade: ShadeLookup | null = null,
): number {
  const cap = Math.min(n, Math.floor(out.length / ANT_STRIDE));
  const tw = shade === null ? 0 : shade.tw;
  const th = shade === null ? 0 : shade.th;
  const data = shade === null ? null : shade.data;
  const perCm = shade === null ? 0 : 1 / shade.cellCm;
  for (let i = 0; i < cap; i++) {
    const o = i * ANT_STRIDE;
    const x = cols.x[i] as number;
    const y = cols.y[i] as number;
    out[o] = x;
    out[o + 1] = y;
    out[o + 2] = cols.rot[i] as number;
    let s = 0;
    if (data !== null && x >= 0 && y >= 0) {
      const tx = (x * perCm) | 0;
      const ty = (y * perCm) | 0;
      if (tx < tw && ty < th) s = (data[ty * tw + tx] as number) / 256;
    }
    out[o + 3] =
      antStyle(cols.colony[i] as number, cols.carrying[i] as number, cols.visual[i] as number) + s;
  }
  return cap;
}

/**
 * Pack the ants of a nest layer onto their slice (ADR-012 section 4.6): section point `(x, y)`
 * maps to the world point of `slicePoint`. Returns the count. Allocates nothing.
 */
export function packSliceAnts(
  n: number,
  cols: PackColumns,
  frame: SliceFrame,
  out: Float32Array,
): number {
  const cap = Math.min(n, Math.floor(out.length / SLICE_ANT_STRIDE));
  const p = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < cap; i++) {
    const o = i * SLICE_ANT_STRIDE;
    slicePointInto(frame, cols.x[i] as number, cols.y[i] as number, p);
    out[o] = p.x;
    out[o + 1] = p.y;
    out[o + 2] = p.z;
    out[o + 3] = cols.rot[i] as number;
    out[o + 4] = antStyle(
      cols.colony[i] as number,
      cols.carrying[i] as number,
      cols.visual[i] as number,
    );
    out[o + 5] = antTask(cols.visual[i] as number, cols.flags[i] as number);
  }
  return cap;
}

export function slicePointInto(
  f: SliceFrame,
  sx: number,
  sy: number,
  out: { x: number; y: number; z: number },
): void {
  out.x = f.ax + sx * f.dirX;
  out.y = f.ay + sx * f.dirY;
  out.z = f.groundZ - sy;
}
