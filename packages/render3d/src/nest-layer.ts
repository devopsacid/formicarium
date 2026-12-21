/**
 * The nest slices of the 3D view (ADR-012 section 4.6): the selected nest's section as a textured
 * vertical quad under its anchor, textured from the `SoilStore` chunks (`soil-colors.ts` mapping),
 * and faint outlines for the other nests.
 */
import {
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  NearestFilter,
  RGBAFormat,
  ShaderMaterial,
  Uint16BufferAttribute,
  UnsignedByteType,
} from 'three';
import { SOIL_CHUNK_CELLS, SOIL_HEADROOM_CELLS, type SoilMirror } from '@formicarium/protocol';
import type { RoomColourMode } from '@formicarium/render/soil-geometry';
import { COLORS, type CanvasTheme } from '@formicarium/render/tokens';
import { SLICE_SOIL_GAIN } from './art/block-colors.ts';
import type { ChunkUpdate } from '@formicarium/render/soil-store';
import { slicePoint, type SliceFrame } from './picking.ts';
import { paintRoomOverlay } from './room-overlay.ts';
import { SLICE_FS, SLICE_VS } from './shaders.ts';

interface SoilRes {
  tex: DataTexture;
  /** Room layer (climate fill and outlines), same size as `tex`. */
  rooms: DataTexture;
  wa: number;
  ha: number;
}

export class NestLayer {
  readonly group = new Group();
  private readonly res = new Map<number, SoilRes>();
  private slice: Mesh | null = null;
  private outlines: LineSegments | null = null;
  private readonly lineMat = new LineBasicMaterial({
    color: COLORS.entranceRing,
    transparent: true,
    opacity: 0.5,
  });
  /** Shared by every slice material: the theme's soil gain (art/block-colors.ts). */
  private readonly soilGain = { value: SLICE_SOIL_GAIN.dark };
  /** Layer of the visible slice. */
  shown: number | null = null;

  /** Make sure layer `layer` has a texture of `wa` x `ha` cells (a resized section starts over). */
  ensure(layer: number, wa: number, ha: number): void {
    const r = this.res.get(layer);
    if (r !== undefined && r.wa === wa && r.ha === ha) return;
    r?.tex.dispose();
    r?.rooms.dispose();
    const make = (): DataTexture => {
      const tex = new DataTexture(
        new Uint8Array(wa * ha * 4),
        wa,
        ha,
        RGBAFormat,
        UnsignedByteType,
      );
      tex.minFilter = tex.magFilter = NearestFilter;
      tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    };
    this.res.set(layer, { tex: make(), rooms: make(), wa, ha });
  }

  /** Repaint the room layer of `layer` (climate fill and outlines) for a room colour mode. */
  paintRooms(layer: number, m: SoilMirror, mode: RoomColourMode): void {
    const r = this.res.get(layer);
    if (r === undefined || r.wa !== m.wa || r.ha !== m.ha) return;
    paintRoomOverlay(m, mode, r.rooms.image.data as Uint8Array);
    r.rooms.needsUpdate = true;
  }

  has(layer: number): boolean {
    return this.res.has(layer);
  }

  write(u: ChunkUpdate): void {
    const r = this.res.get(u.layer);
    if (r === undefined) return;
    const data = r.tex.image.data as Uint8Array;
    for (let y = 0; y < SOIL_CHUNK_CELLS; y++) {
      const row = u.cy * SOIL_CHUNK_CELLS + y;
      if (row >= r.ha) break;
      const dst = (row * r.wa + u.cx * SOIL_CHUNK_CELLS) * 4;
      data.set(u.rgba.subarray(y * SOIL_CHUNK_CELLS * 4, (y + 1) * SOIL_CHUNK_CELLS * 4), dst);
      r.tex.addUpdateRange(dst, SOIL_CHUNK_CELLS * 4);
    }
    r.tex.needsUpdate = true;
  }

  /** Show the section of `layer` on `frame`, or nothing when `frame` is null. */
  show(layer: number | null, frame: SliceFrame | null): void {
    if (this.slice !== null) {
      this.group.remove(this.slice);
      this.slice.geometry.dispose();
      (this.slice.material as ShaderMaterial).dispose();
      this.slice = null;
    }
    this.shown = null;
    if (layer === null || frame === null) return;
    const r = this.res.get(layer);
    if (r === undefined) return;
    const a = slicePoint(frame, 0, 0);
    const b = slicePoint(frame, frame.sectionW, 0);
    const c = slicePoint(frame, frame.sectionW, frame.sectionD);
    const d = slicePoint(frame, 0, frame.sectionD);
    const g = new BufferGeometry();
    g.setAttribute(
      'position',
      new Float32BufferAttribute(
        [a.x, -a.y, a.z, b.x, -b.y, b.z, c.x, -c.y, c.z, d.x, -d.y, d.z],
        3,
      ),
    );
    const u1 = frame.sectionW / r.wa;
    const v0 = SOIL_HEADROOM_CELLS / r.ha;
    const v1 = (frame.sectionD + SOIL_HEADROOM_CELLS) / r.ha;
    g.setAttribute('uv', new Float32BufferAttribute([0, v0, u1, v0, u1, v1, 0, v1], 2));
    g.setIndex(new Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1));
    const m = new ShaderMaterial({
      vertexShader: SLICE_VS,
      fragmentShader: SLICE_FS,
      side: DoubleSide,
      uniforms: { uSoil: { value: r.tex }, uRooms: { value: r.rooms }, uSoilGain: this.soilGain },
    });
    this.slice = new Mesh(g, m);
    this.slice.frustumCulled = false;
    this.group.add(this.slice);
    this.shown = layer;
  }

  /** Faint outlines of the other nests' slices (top edge, sides and bottom). */
  setOutlines(frames: readonly SliceFrame[]): void {
    if (this.outlines !== null) {
      this.group.remove(this.outlines);
      this.outlines.geometry.dispose();
      this.outlines = null;
    }
    if (frames.length === 0) return;
    const v: number[] = [];
    for (const f of frames) {
      const p = [
        slicePoint(f, 0, 0),
        slicePoint(f, f.sectionW, 0),
        slicePoint(f, f.sectionW, f.sectionD),
        slicePoint(f, 0, f.sectionD),
      ];
      for (let i = 0; i < 4; i++) {
        const s = p[i]!;
        const e = p[(i + 1) % 4]!;
        v.push(s.x, -s.y, s.z, e.x, -e.y, e.z);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(v, 3));
    this.outlines = new LineSegments(g, this.lineMat);
    this.outlines.frustumCulled = false;
    this.group.add(this.outlines);
  }

  applyTheme(theme: CanvasTheme): void {
    this.soilGain.value = SLICE_SOIL_GAIN[theme] ?? 1;
    this.lineMat.color.setHex(COLORS.entranceRing);
  }

  dispose(): void {
    this.show(null, null);
    this.setOutlines([]);
    for (const r of this.res.values()) {
      r.tex.dispose();
      r.rooms.dispose();
    }
    this.res.clear();
    this.lineMat.dispose();
  }
}
