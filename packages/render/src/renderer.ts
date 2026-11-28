import 'pixi.js/unsafe-eval'; // no eval or new Function: keeps the renderer CSP-safe
import { Application, Graphics, Particle, ParticleContainer, type Texture } from 'pixi.js';
import { Hdr, HDR_FLAG_PAUSED, type SnapshotFrame } from '@formicarium/protocol';
import { computeAlpha, interpolatePositions } from './interpolate.ts';

export interface RendererOptions {
  /** Side of the square world shown, in pu. Camera and zoom are a later lane. */
  worldPu: number;
  background?: number;
  dotColor?: number;
  dotRadiusPx?: number;
}

/** Draws dots from snapshot frames, interpolating between the held ticks at display rate. */
export class Renderer {
  /** Dots drawn by the last `render`. */
  drawn = 0;
  /** CPU ms spent in the last `render` call (submission, not GPU time). */
  lastRenderMs = 0;
  readonly canvas: HTMLCanvasElement;

  private readonly app: Application;
  private readonly container: ParticleContainer;
  private readonly texture: Texture;
  private readonly particles: Particle[] = [];
  private scratch = new Float32Array(0);
  private lastSeq = -1;
  private arrivalMs = 0;

  private constructor(
    app: Application,
    container: ParticleContainer,
    texture: Texture,
    private readonly options: Required<RendererOptions>,
  ) {
    this.app = app;
    this.container = container;
    this.texture = texture;
    this.canvas = app.canvas;
  }

  static async create(parent: HTMLElement, options: RendererOptions): Promise<Renderer> {
    const full: Required<RendererOptions> = {
      background: 0x16120d,
      dotColor: 0xe8d9b5,
      dotRadiusPx: 2,
      ...options,
    };
    const app = new Application();
    await app.init({
      preference: 'webgl',
      background: full.background,
      resizeTo: parent,
      antialias: false,
      autoDensity: true,
      resolution: Math.min(globalThis.devicePixelRatio || 1, 2),
      autoStart: false,
    });
    app.ticker.stop();
    parent.appendChild(app.canvas);
    const g = new Graphics().circle(0, 0, full.dotRadiusPx).fill(full.dotColor);
    const texture = app.renderer.generateTexture(g);
    g.destroy();
    const container = new ParticleContainer({
      dynamicProperties: {
        position: true,
        vertex: false,
        rotation: false,
        uvs: false,
        color: false,
      },
      texture,
    });
    app.stage.addChild(container);
    return new Renderer(app, container, texture, full);
  }

  /** Draw one display frame. Call once per animation frame with `performance.now()`. */
  render(frame: SnapshotFrame | null, nowMs: number): void {
    const t0 = performance.now();
    if (frame !== null) {
      if (frame.seq !== this.lastSeq) {
        this.lastSeq = frame.seq;
        this.arrivalMs = nowMs;
      }
      const h = frame.latest.header;
      const alpha = computeAlpha(
        nowMs,
        this.arrivalMs,
        h[Hdr.SPEED] as number,
        ((h[Hdr.FLAGS] as number) & HDR_FLAG_PAUSED) !== 0,
      );
      const need = 2 * frame.latest.capacity;
      if (this.scratch.length < need) this.scratch = new Float32Array(need);
      const n = interpolatePositions(frame.latest, frame.prev, alpha, this.scratch);
      this.place(n);
    }
    this.app.renderer.render(this.app.stage);
    this.lastRenderMs = performance.now() - t0;
  }

  private place(n: number): void {
    const { particles, container } = this;
    const view = this.app.screen;
    const scale = Math.min(view.width, view.height) / this.options.worldPu;
    const offX = (view.width - this.options.worldPu * scale) / 2;
    const offY = (view.height - this.options.worldPu * scale) / 2;
    while (particles.length < n) {
      particles.push(new Particle({ texture: this.texture, anchorX: 0.5, anchorY: 0.5 }));
    }
    const children = container.particleChildren;
    if (children.length !== n) {
      children.length = 0;
      for (let i = 0; i < n; i++) children.push(particles[i] as Particle);
      container.update();
    }
    const s = this.scratch;
    for (let i = 0; i < n; i++) {
      const p = particles[i] as Particle;
      p.x = offX + (s[2 * i] as number) * scale;
      p.y = offY + (s[2 * i + 1] as number) * scale;
    }
    this.drawn = n;
  }

  destroy(): void {
    this.app.destroy(true, { children: true, texture: true });
  }
}
