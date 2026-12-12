/**
 * Pheromone overlay for the 3D terrain (ADR-012 section 4.2): field chunks (64 x 64 cells of
 * 2 cm, the same grid as the terrain) are tinted with `fieldBytesToRgba` (the 2D mapping and
 * alpha) per type and composited per chunk over each other, premultiplied. `flush` hands the
 * dirty chunks to the sink, which uploads each as a sub-rectangle of the world overlay texture.
 * No three.js here, and nothing is allocated once a chunk's buffers exist.
 */
import {
  FIELD_CHUNK_BYTES,
  FIELD_OP_DATA,
  decodeFieldKey,
  type FieldChunkEntry,
} from '@formicarium/protocol';
import { OVERLAY_MAX_ALPHA, fieldBytesToRgba } from '@formicarium/render/field-colors';

export type OverlaySink = (cx: number, cy: number, rgba: Uint8Array) => void;

interface Slot {
  /** Per type tinted RGBA of this chunk. */
  byType: Map<number, Uint8Array>;
  composite: Uint8Array;
  dirty: boolean;
}

export class OverlayStore {
  private readonly slots = new Map<number, Slot>();
  private dirtyKeys: number[] = [];
  private visible: ReadonlySet<number> | null = null;
  private colony = 0;

  constructor(private readonly colorOf: (type: number) => number) {}

  get chunkCount(): number {
    return this.slots.size;
  }

  get dirtyCount(): number {
    return this.dirtyKeys.length;
  }

  /** Types whose chunks are shown (null: all). Chunks of other types are dropped. */
  setVisibleTypes(types: readonly number[] | null): void {
    this.visible = types === null ? null : new Set(types);
    for (const [k, s] of this.slots) {
      for (const t of [...s.byType.keys()]) if (!this.isVisible(t)) s.byType.delete(t);
      this.touch(k, s);
    }
  }

  /** In a war the viewed colony's Home field is the territory. */
  setColony(colony: number): void {
    this.colony = colony;
    for (const [k, s] of this.slots) {
      s.byType.clear();
      this.touch(k, s);
    }
  }

  get overlayColony(): number {
    return this.colony;
  }

  /** Re-tint every held chunk (a theme switch): the stored tinted bytes are rebuilt from alpha. */
  retint(colorOf: (type: number) => number): void {
    for (const [k, s] of this.slots) {
      for (const [type, rgba] of s.byType) {
        const rgb = colorOf(type);
        const r = (rgb >> 16) & 255;
        const g = (rgb >> 8) & 255;
        const b = rgb & 255;
        for (let i = 0; i < rgba.length; i += 4) {
          const a = (rgba[i + 3] as number) / 255;
          rgba[i] = Math.round(r * a);
          rgba[i + 1] = Math.round(g * a);
          rgba[i + 2] = Math.round(b * a);
        }
      }
      this.touch(k, s);
    }
  }

  private isVisible(type: number): boolean {
    return this.visible === null || this.visible.has(type);
  }

  private touch(key: number, s: Slot): void {
    if (!s.dirty) {
      s.dirty = true;
      this.dirtyKeys.push(key);
    }
  }

  /** Apply decoded field entries (layer 0 only; the other layers are not drawn). */
  apply(entries: readonly FieldChunkEntry[]): void {
    for (const e of entries) {
      const k = decodeFieldKey(e.key);
      if (k.layer !== 0) continue;
      const pos = k.cy * 4096 + k.cx;
      let s = this.slots.get(pos);
      if (e.op === FIELD_OP_DATA && e.data) {
        if (!this.isVisible(k.type)) continue;
        if (s === undefined) {
          s = { byType: new Map(), composite: new Uint8Array(FIELD_CHUNK_BYTES * 4), dirty: false };
          this.slots.set(pos, s);
        }
        let tinted = s.byType.get(k.type);
        if (tinted === undefined) {
          tinted = new Uint8Array(FIELD_CHUNK_BYTES * 4);
          s.byType.set(k.type, tinted);
        }
        fieldBytesToRgba(e.data, this.colorOf(k.type), OVERLAY_MAX_ALPHA, tinted);
        this.touch(pos, s);
      } else if (s !== undefined) {
        s.byType.delete(k.type);
        this.touch(pos, s);
      }
    }
  }

  /** Composite and hand out up to `limit` dirty chunks; returns how many. */
  flush(limit: number, sink: OverlaySink): number {
    let n = 0;
    while (this.dirtyKeys.length > 0 && n < limit) {
      const key = this.dirtyKeys.pop() as number;
      const s = this.slots.get(key);
      if (s === undefined) continue;
      s.dirty = false;
      const out = s.composite;
      out.fill(0);
      for (const rgba of s.byType.values()) {
        for (let i = 0; i < out.length; i += 4) {
          const sa = rgba[i + 3] as number;
          if (sa === 0) continue;
          const k = 255 - sa;
          out[i] = (rgba[i] as number) + Math.round(((out[i] as number) * k) / 255);
          out[i + 1] = (rgba[i + 1] as number) + Math.round(((out[i + 1] as number) * k) / 255);
          out[i + 2] = (rgba[i + 2] as number) + Math.round(((out[i + 2] as number) * k) / 255);
          out[i + 3] = sa + Math.round(((out[i + 3] as number) * k) / 255);
        }
      }
      sink(key % 4096, (key / 4096) | 0, out);
      n++;
    }
    return n;
  }
}
