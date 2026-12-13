/**
 * Pixi side of the soil nest view (ADR-006 section 11.5): one sprite per streamed chunk (64 x 64
 * texels, 1 texel = 1 cm, nearest filtering) and the room outlines and climate fill on top.
 * The state lives in `SoilStore`; this class only owns textures and Graphics.
 */
import { BufferImageSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { SOIL_CHUNK_CELLS, SOIL_HEADROOM_CELLS, type SoilReader } from '@formicarium/protocol';
import { ZONE_COLORS } from './nest-geometry.ts';
import type { ChunkUpdate, SoilStore } from './soil-store.ts';
import {
  climateColor,
  climateWord,
  roomAirRuns,
  type CellRect,
  type RoomColourMode,
  climateOf,
} from './soil-geometry.ts';

/** A blueprint rectangle shown on the soil: a drag in progress, or a draft waiting for its commit. */
export interface BlueprintPreview {
  kind: 'dig' | 'unmark' | 'tag' | 'room' | 'seal';
  /** Half-open cell rectangle, section frame. */
  rect: CellRect;
  tag: number;
}

export interface SoilInfo {
  layer: number;
  sectionW: number;
  sectionD: number;
  chunks: number;
  rooms: number;
  revision: number;
}

/** Outline of a room without a department: the dug-air light of the nest. */
const GENERAL_OUTLINE = 0xe8d9b5;
const CLIMATE_ALPHA = 0.6;

export class SoilView {
  readonly container = new Container();
  private readonly roomGfx = new Graphics();
  private readonly sprites = new Map<
    string,
    { sprite: Sprite; source: BufferImageSource; layer: number }
  >();

  constructor(private readonly store: SoilStore) {
    this.container.visible = false;
    this.container.addChild(this.roomGfx);
  }

  apply(reader: SoilReader): void {
    this.upload(this.store.apply(reader));
  }

  /** Upload chunk buffers that changed (a message, or the department tint switching). */
  upload(updates: readonly ChunkUpdate[]): void {
    for (const u of updates) {
      const key = `${u.layer}:${u.cx},${u.cy}`;
      let e = this.sprites.get(key);
      if (e === undefined) {
        const source = new BufferImageSource({
          resource: u.rgba,
          width: SOIL_CHUNK_CELLS,
          height: SOIL_CHUNK_CELLS,
          format: 'rgba8unorm',
          alphaMode: 'premultiplied-alpha',
          scaleMode: 'nearest',
        });
        const sprite = new Sprite(new Texture({ source }));
        sprite.position.set(u.cx * SOIL_CHUNK_CELLS, u.cy * SOIL_CHUNK_CELLS - SOIL_HEADROOM_CELLS);
        sprite.width = SOIL_CHUNK_CELLS;
        sprite.height = SOIL_CHUNK_CELLS;
        this.container.addChildAt(sprite, 0);
        e = { sprite, source, layer: u.layer };
        this.sprites.set(key, e);
      } else if (e.source.resource !== u.rgba) {
        e.source.resource = u.rgba;
      }
      e.source.update();
    }
  }

  /** Show the chunks of one layer (null: hide the soil). */
  setLayer(layer: number | null): void {
    this.container.visible = layer !== null;
    for (const e of this.sprites.values()) e.sprite.visible = e.layer === layer;
    this.roomGfx.visible = layer !== null;
  }

  info(layer: number): SoilInfo | null {
    const m = this.store.mirror(layer);
    if (m === undefined) return null;
    return {
      layer,
      sectionW: m.sectionW,
      sectionD: m.sectionD,
      chunks: this.store.chunkCount(layer),
      rooms: m.rooms.length,
      revision: this.store.revision,
    };
  }

  /**
   * Room outlines and the climate fill, redrawn when the soil, the mode or the zoom changes. The
   * department tint is part of the soil texture; `departments` and `none` add only the outlines. A
   * room without a department gets a dashed light outline (nest-detail-view 3.1).
   */
  drawRooms(layer: number, mode: RoomColourMode, zoom: number): void {
    const g = this.roomGfx;
    g.clear();
    const m = this.store.mirror(layer);
    if (m === undefined) return;
    const px = 1 / zoom;
    const scale = climateOf(mode);
    for (const room of m.rooms) {
      if (scale !== null) {
        const color = climateColor(scale, climateWord(scale, room));
        for (const run of roomAirRuns(m, room)) g.rect(run.x, run.y, run.w, 1);
        g.fill({ color, alpha: CLIMATE_ALPHA });
      }
      const w = room.x1 - room.x0;
      const h = room.y1 - room.y0;
      const tint = ZONE_COLORS[room.tag];
      g.rect(room.x0, room.y0, w, h).stroke({ width: 2.5 * px, color: 0x000000, alpha: 0.5 });
      if (tint === undefined) {
        dashedRect(g, room.x0, room.y0, w, h, 6 * px, 4 * px);
        g.stroke({ width: 1.2 * px, color: GENERAL_OUTLINE, alpha: 0.7 });
      } else {
        g.rect(room.x0, room.y0, w, h).stroke({ width: 1.2 * px, color: tint, alpha: 0.95 });
      }
    }
  }

  destroy(): void {
    for (const e of this.sprites.values()) e.sprite.destroy({ texture: true, textureSource: true });
    this.sprites.clear();
  }
}

/** Add the four sides of a rectangle to `g` as dashes of `dash` and gaps of `gap` (world units). */
function dashedRect(
  g: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  dash: number,
  gap: number,
): void {
  const side = (x0: number, y0: number, dx: number, dy: number, len: number): void => {
    for (let t = 0; t < len; t += dash + gap) {
      const e = Math.min(len, t + dash);
      g.moveTo(x0 + dx * t, y0 + dy * t).lineTo(x0 + dx * e, y0 + dy * e);
    }
  };
  side(x, y, 1, 0, w);
  side(x + w, y, 0, 1, h);
  side(x + w, y + h, -1, 0, w);
  side(x, y + h, 0, -1, h);
}
