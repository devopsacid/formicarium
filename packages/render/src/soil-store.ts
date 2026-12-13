/**
 * Client-side soil state of the renderer (ADR-006 section 11.5): one plane mirror per nest layer
 * and one RGBA texture buffer per streamed chunk. A `soil` message is merged into the mirror (the
 * room table is replaced) and only the chunks it carries are rebuilt. No Pixi: `SoilView` owns
 * the textures and uploads the buffers listed in the returned updates.
 */
import {
  MAX_SOIL_CHUNKS,
  SOIL_CHUNK_AREA,
  SOIL_CHUNK_CELLS,
  createSoilMirror,
  type SoilMirror,
  type SoilReader,
  type SoilRoom,
} from '@formicarium/protocol';
import { buildChunkRgba, type SoilTexelOptions } from './soil-colors.ts';

export interface ChunkUpdate {
  layer: number;
  cx: number;
  cy: number;
  /** The texture buffer of the chunk (4096 x 4 bytes), rebuilt in place. */
  rgba: Uint8Array;
}

export class SoilStore {
  private readonly mirrors = new Map<number, SoilMirror>();
  private readonly buffers = new Map<string, Uint8Array>();
  /** Bumped by every applied message: overlays redraw when it changes. */
  revision = 0;
  /** Whether dug air carries the department tint (the `departments` room colour). */
  private tint = true;

  has(layer: number): boolean {
    return this.mirrors.has(layer);
  }

  mirror(layer: number): SoilMirror | undefined {
    return this.mirrors.get(layer);
  }

  rooms(layer: number): readonly SoilRoom[] {
    return this.mirrors.get(layer)?.rooms ?? [];
  }

  /** Merge a message; returns the chunks whose texture buffers changed. */
  apply(reader: SoilReader): ChunkUpdate[] {
    const layer = reader.layer;
    let mirror = this.mirrors.get(layer);
    if (
      mirror === undefined ||
      mirror.sectionW !== reader.sectionW ||
      mirror.sectionD !== reader.sectionD
    ) {
      // a new nest or a resized section: start over, a full message follows
      mirror = createSoilMirror(reader.nest, layer, reader.sectionW, reader.sectionD);
      this.mirrors.set(layer, mirror);
      for (const k of [...this.buffers.keys()])
        if (k.startsWith(`${layer}:`)) this.buffers.delete(k);
    }
    const updates: ChunkUpdate[] = [];
    const chunks = Math.min(reader.chunkCount, MAX_SOIL_CHUNKS);
    for (let i = 0; i < chunks; i++) {
      const c = reader.chunk(i);
      for (let row = 0; row < SOIL_CHUNK_CELLS; row++) {
        const dst = (c.cy * SOIL_CHUNK_CELLS + row) * mirror.wa + c.cx * SOIL_CHUNK_CELLS;
        const src = row * SOIL_CHUNK_CELLS;
        mirror.soil.set(c.soil.subarray(src, src + SOIL_CHUNK_CELLS), dst);
        mirror.mark.set(c.mark.subarray(src, src + SOIL_CHUNK_CELLS), dst);
      }
      const key = `${layer}:${c.cx},${c.cy}`;
      let rgba = this.buffers.get(key);
      if (rgba === undefined) {
        rgba = new Uint8Array(SOIL_CHUNK_AREA * 4);
        this.buffers.set(key, rgba);
      }
      buildChunkRgba(c.soil, c.mark, c.cx, c.cy, rgba, this.texelOptions(mirror));
      updates.push({ layer, cx: c.cx, cy: c.cy, rgba });
    }
    const rooms: SoilRoom[] = [];
    for (let i = 0; i < reader.roomCount; i++) rooms.push(reader.room(i));
    mirror.rooms = rooms;
    this.revision++;
    return updates;
  }

  private texelOptions(mirror: SoilMirror): SoilTexelOptions {
    return this.tint
      ? { sectionW: mirror.sectionW, sectionD: mirror.sectionD }
      : { sectionW: mirror.sectionW, sectionD: mirror.sectionD, tagColor: () => undefined };
  }

  get tinted(): boolean {
    return this.tint;
  }

  /**
   * Switch the department tint of dug air on or off and rebuild every held chunk from the
   * mirror; returns the chunks to upload (none when nothing changed).
   */
  setTint(on: boolean): ChunkUpdate[] {
    if (on === this.tint) return [];
    this.tint = on;
    const out: ChunkUpdate[] = [];
    const soil = new Uint8Array(SOIL_CHUNK_AREA);
    const mark = new Uint8Array(SOIL_CHUNK_AREA);
    for (const [key, rgba] of this.buffers) {
      const [l, rest] = key.split(':') as [string, string];
      const [cxs, cys] = rest.split(',') as [string, string];
      const layer = Number(l);
      const cx = Number(cxs);
      const cy = Number(cys);
      const m = this.mirrors.get(layer);
      if (m === undefined) continue;
      for (let row = 0; row < SOIL_CHUNK_CELLS; row++) {
        const src = (cy * SOIL_CHUNK_CELLS + row) * m.wa + cx * SOIL_CHUNK_CELLS;
        soil.set(m.soil.subarray(src, src + SOIL_CHUNK_CELLS), row * SOIL_CHUNK_CELLS);
        mark.set(m.mark.subarray(src, src + SOIL_CHUNK_CELLS), row * SOIL_CHUNK_CELLS);
      }
      buildChunkRgba(soil, mark, cx, cy, rgba, this.texelOptions(m));
      out.push({ layer, cx, cy, rgba });
    }
    this.revision++;
    return out;
  }

  /** Chunk textures held for a layer (at most 32 per nest). */
  chunkCount(layer: number): number {
    let n = 0;
    for (const k of this.buffers.keys()) if (k.startsWith(`${layer}:`)) n++;
    return n;
  }
}
