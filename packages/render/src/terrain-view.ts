/**
 * Pixi side of the 2D terrain layer (ADR-012 section 4.2): one sprite per 64 x 64 cell chunk
 * (1 texel = 1 terrain cell = 2 cm, so a chunk is 128 cm square like a field chunk), drawn under
 * the pheromone overlay. The state and the colours live in `TerrainStore`; this class owns the
 * textures and uploads the chunks the store rebuilt. Nothing is allocated per frame.
 */
import { BufferImageSource, Container, Sprite, Texture } from 'pixi.js';
import { TERRAIN_CHUNK_CELLS, type TerrainReader, type WaterMessage } from '@formicarium/protocol';
import type { TerrainStore } from './terrain-store.ts';
import type { CanvasTheme } from './tokens.ts';

/** Chunks rebuilt and uploaded per frame at most (a 4,096 cm world has 1,024). */
export const TERRAIN_CHUNKS_PER_FRAME = 24;
/** One chunk in cm. */
export const TERRAIN_CHUNK_CM = TERRAIN_CHUNK_CELLS * 2;

interface Entry {
  sprite: Sprite;
  source: BufferImageSource;
}

export class TerrainView {
  readonly container = new Container();
  private readonly sprites = new Map<number, Entry>();
  private readonly sink = (cx: number, cy: number, rgba: Uint8Array): void => {
    this.upload(cx, cy, rgba);
  };

  constructor(private readonly store: TerrainStore) {
    this.container.visible = false;
  }

  apply(reader: TerrainReader): void {
    this.store.apply(reader);
  }

  applyWater(msg: WaterMessage): void {
    this.store.applyWater(msg);
  }

  setTheme(theme: CanvasTheme): void {
    this.store.setTheme(theme);
  }

  /** Only the surface layer shows terrain, and only once a whole send has arrived. */
  setVisible(on: boolean): void {
    this.container.visible = on && this.store.ready;
  }

  /** Rebuild and upload the dirty chunks; call once per frame while the surface is shown. */
  update(visible: boolean): void {
    this.container.visible = visible && this.store.ready;
    if (this.store.dirtyChunks > 0) this.store.flush(TERRAIN_CHUNKS_PER_FRAME, this.sink);
  }

  get spriteCount(): number {
    return this.sprites.size;
  }

  private upload(cx: number, cy: number, rgba: Uint8Array): void {
    const key = cy * 65536 + cx;
    let e = this.sprites.get(key);
    if (e === undefined) {
      const source = new BufferImageSource({
        resource: rgba,
        width: TERRAIN_CHUNK_CELLS,
        height: TERRAIN_CHUNK_CELLS,
        format: 'rgba8unorm',
        alphaMode: 'premultiplied-alpha',
        scaleMode: 'nearest',
      });
      const sprite = new Sprite(new Texture({ source }));
      sprite.position.set(cx * TERRAIN_CHUNK_CM, cy * TERRAIN_CHUNK_CM);
      sprite.width = TERRAIN_CHUNK_CM;
      sprite.height = TERRAIN_CHUNK_CM;
      this.container.addChild(sprite);
      e = { sprite, source };
      this.sprites.set(key, e);
    } else if (e.source.resource !== rgba) {
      e.source.resource = rgba;
    }
    e.source.update();
  }

  destroy(): void {
    for (const e of this.sprites.values()) e.sprite.destroy({ texture: true, textureSource: true });
    this.sprites.clear();
  }
}
