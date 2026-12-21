/**
 * Predators in the Pixi view (ADR-015 section 9, lane PRED-R). Created by the renderer on the first
 * frame whose snapshot says predators are on (`predatorsOn`), from a lazy chunk; with the flag off
 * nothing here exists. 64 body sprites and 64 cue sprites are preallocated (one animal slot each),
 * and the textures are drawn once per theme.
 *
 * - A hunter is a crimson body in a halo, a spider with eight legs or a beetle, drawn at least
 *   `ANIMAL_MIN_PX` long. The state is told by the shape under it (not by hue): a dashed ring while
 *   it creeps (STALK), a burst on the strike, a ring with a dot in the jaws while it handles prey.
 *   An inactive hunter (SHELTER) is half-faded and a hiding one fades out.
 * - The bird is its shadow: the danger area with a rim (fades in during the 3 s warning) and a
 *   wing-shaped shadow that circles inside it.
 * - A kill leaves a small cross that fades out.
 */
import { Container, Graphics, Rectangle, Sprite, Texture, type Application } from 'pixi.js';
import { ANIMAL_SPAN_CM, animalBoost, type PredatorInfo } from './predator-size.ts';
import {
  AnimalInterpolator,
  Cue,
  KILL_MARK_CM,
  birdDraw,
  cueOf,
  frameTick,
  killDraw,
  newBirdDraw,
  newKillDraw,
  predatorsOn,
} from './predator-draw.ts';
import { predatorColors } from './predator-colors.ts';
import { BODY_PLANS, type BodyPlan } from './predator-shapes.ts';
import type { CanvasTheme } from './tokens.ts';
import { ANIMAL_ROWS, type SlotViews } from '@formicarium/protocol';

const TEX = 64;
const CUE_TEX = 96;
/** The cue canvas is this many times the hunter's span wide. */
const CUE_SPAN = 1.7;
const SHADOW_TEX = 256;
const WING_TEX = 64;
const KILL_TEX = 32;

interface Textures {
  bodies: Texture[];
  cues: Texture[];
  shadow: Texture;
  wing: Texture;
  kill: Texture;
}

export class PredatorView {
  /** Ground shadows: goes under the ants. */
  readonly under = new Container();
  /** Hunters, cues and the kill marker: goes over the ants. */
  readonly over = new Container();
  readonly drawn: PredatorInfo = { hunters: 0, shadow: false, kill: false };
  private readonly interp = new AnimalInterpolator();
  private readonly bird = newBirdDraw();
  private readonly kill = newKillDraw();
  private readonly bodies: Sprite[] = [];
  private readonly cues: Sprite[] = [];
  private readonly shadow = new Sprite();
  private readonly wing = new Sprite();
  private readonly mark = new Sprite();
  private tex: Textures;
  private retired: Texture[] = [];
  private shown = 0;

  constructor(
    private readonly app: Application,
    theme: CanvasTheme,
  ) {
    this.tex = makeTextures(app, theme);
    for (const s of [this.shadow, this.wing, this.mark]) {
      s.anchor.set(0.5);
      s.visible = false;
    }
    this.shadow.texture = this.tex.shadow;
    this.wing.texture = this.tex.wing;
    this.mark.texture = this.tex.kill;
    this.under.addChild(this.shadow, this.wing);
    this.over.addChild(this.mark);
    for (let i = 0; i < ANIMAL_ROWS; i++) {
      const cue = new Sprite();
      const body = new Sprite();
      for (const s of [cue, body]) {
        s.anchor.set(0.5);
        s.visible = false;
      }
      this.cues.push(cue);
      this.bodies.push(body);
      this.over.addChild(cue, body);
    }
  }

  /** A theme switch: the textures are redrawn; the old ones go after the next frame. */
  setTheme(theme: CanvasTheme): void {
    const old = this.tex;
    this.tex = makeTextures(this.app, theme);
    this.retired.push(...old.bodies, ...old.cues, old.shadow, old.wing, old.kill);
    this.shadow.texture = this.tex.shadow;
    this.wing.texture = this.tex.wing;
    this.mark.texture = this.tex.kill;
  }

  /** Place everything for this frame; `zoom` is px per cm. `layer` 0 only: the nest view has none. */
  update(
    latest: SlotViews | null,
    prev: SlotViews | null,
    alpha: number,
    zoom: number,
    layer: number,
    still: boolean,
  ): PredatorInfo {
    this.flushRetired();
    const d = this.drawn;
    const live = layer === 0 && predatorsOn(latest) ? latest : null;
    const n = live === null ? 0 : this.interp.update(live, prev, alpha, 0);
    const o = this.interp.out;
    for (let i = 0; i < n; i++) {
      const kind = o.kind[i] as number;
      const span = ANIMAL_SPAN_CM[kind] as number;
      const boost = animalBoost(kind, zoom);
      const body = this.bodies[i] as Sprite;
      body.texture = this.tex.bodies[kind - 1] as Texture;
      body.position.set(o.x[i] as number, o.y[i] as number);
      body.rotation = o.rot[i] as number;
      body.scale.set((span * boost) / TEX);
      body.alpha = o.fade[i] as number;
      body.visible = true;
      const cue = cueOf(o.state[i] as number);
      const c = this.cues[i] as Sprite;
      if (cue === Cue.NONE) c.visible = false;
      else {
        c.texture = this.tex.cues[cue - 1] as Texture;
        c.position.set(o.x[i] as number, o.y[i] as number);
        c.rotation = o.rot[i] as number;
        c.scale.set((span * boost * CUE_SPAN) / CUE_TEX);
        c.alpha = o.fade[i] as number;
        c.visible = true;
      }
    }
    for (let i = n; i < this.shown; i++) {
      (this.bodies[i] as Sprite).visible = false;
      (this.cues[i] as Sprite).visible = false;
    }
    this.shown = n;
    d.hunters = n;
    const tick = live === null ? 0 : frameTick(live, prev, alpha);
    birdDraw(live, tick, alpha, still, this.bird);
    const b = this.bird;
    this.shadow.visible = this.wing.visible = b.on;
    if (b.on) {
      this.shadow.position.set(b.x, b.y);
      this.shadow.scale.set((b.radiusCm * 2) / SHADOW_TEX);
      this.shadow.alpha = b.strength;
      this.wing.position.set(b.wingX, b.wingY);
      this.wing.rotation = b.wingRot;
      this.wing.scale.set(b.wingCm / WING_TEX);
      this.wing.alpha = b.strength;
    }
    d.shadow = b.on;
    killDraw(live, tick, this.kill);
    const k = this.kill;
    this.mark.visible = k.on;
    if (k.on) {
      this.mark.position.set(k.x, k.y);
      this.mark.scale.set(Math.max(KILL_MARK_CM, 14 / zoom) / KILL_TEX);
      this.mark.alpha = k.alpha;
    }
    d.kill = k.on;
    return d;
  }

  private flushRetired(): void {
    if (this.retired.length === 0) return;
    for (const t of this.retired) t.destroy(true);
    this.retired = [];
  }

  destroy(): void {
    this.flushRetired();
    const t = this.tex;
    for (const x of [...t.bodies, ...t.cues, t.shadow, t.wing, t.kill]) x.destroy(true);
    this.under.destroy({ children: true });
    this.over.destroy({ children: true });
  }
}

// ---------------------------------------------------------------------- textures

function bake(app: Application, g: Graphics, w: number, h: number, resolution = 2): Texture {
  const t = app.renderer.generateTexture({
    target: g,
    resolution,
    frame: new Rectangle(0, 0, w, h),
  });
  g.destroy();
  return t;
}

function makeTextures(app: Application, theme: CanvasTheme): Textures {
  const c = predatorColors(theme);
  const body = (plan: BodyPlan): Texture => {
    const g = new Graphics();
    drawBody(g, plan, c.halo, 5);
    drawBody(g, plan, c.body, 0);
    return bake(app, g, TEX, TEX);
  };
  return {
    bodies: BODY_PLANS.map(body),
    cues: [stalkCue(app, c.halo), strikeCue(app, c.halo), handleCue(app, c.halo)],
    shadow: shadowTexture(app, c.ink, c.rim),
    wing: wingTexture(app, c.ink),
    kill: killTexture(app, c.halo, c.body),
  };
}

const M = TEX / 2;

/** One hunter: legs and feelers as strokes, then the body parts as ellipses. */
function drawBody(g: Graphics, plan: BodyPlan, color: number, grow: number): void {
  for (const [x0, kx, ky, fx, fy] of plan.legs)
    for (const s of [-1, 1])
      g.moveTo(x0, M)
        .lineTo(kx, M + s * ky)
        .lineTo(fx, M + s * fy);
  g.stroke({ width: plan.legWidth + grow, color, cap: 'round', join: 'round' });
  for (const [x0, y0, x1, y1] of plan.feelers)
    for (const s of [-1, 1]) g.moveTo(x0, M + s * y0).lineTo(x1, M + s * y1);
  g.stroke({ width: 1.6 + grow, color, cap: 'round' });
  for (const [cx, rx, ry] of plan.blobs) g.ellipse(cx, M, rx + grow / 2, ry + grow / 2).fill(color);
}

function stalkCue(app: Application, color: number): Texture {
  const g = new Graphics();
  const c = CUE_TEX / 2;
  const seg = (Math.PI * 2) / 12;
  for (let k = 0; k < 12; k += 2)
    g.arc(c, c, c - 4, k * seg, (k + 1) * seg).stroke({ width: 3, color });
  return bake(app, g, CUE_TEX, CUE_TEX);
}

function strikeCue(app: Application, color: number): Texture {
  const g = new Graphics();
  const c = CUE_TEX / 2;
  const pts: number[] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    const r = k % 2 === 0 ? c - 2 : c * 0.55;
    pts.push(c + Math.cos(a) * r, c + Math.sin(a) * r);
  }
  g.poly(pts, true).fill({ color, alpha: 0.85 });
  return bake(app, g, CUE_TEX, CUE_TEX);
}

function handleCue(app: Application, color: number): Texture {
  const g = new Graphics();
  const c = CUE_TEX / 2;
  g.circle(c, c, c * 0.62).stroke({ width: 4, color });
  g.circle(c + c * 0.55, c, 6).fill(color); // the prey in the jaws, ahead of the head
  return bake(app, g, CUE_TEX, CUE_TEX);
}

/** The danger area: a soft ink disc inside a rim ring. */
function shadowTexture(app: Application, ink: number, rim: number): Texture {
  const g = new Graphics();
  const c = SHADOW_TEX / 2;
  const steps = 16;
  for (let k = steps; k >= 1; k--) {
    g.circle(c, c, (c - 8) * (0.6 + (0.4 * k) / steps)).fill({
      color: ink,
      alpha: 0.5 / steps + 0.01,
    });
  }
  g.circle(c, c, c - 4).stroke({ width: 3, color: rim, alpha: 0.9 });
  return bake(app, g, SHADOW_TEX, SHADOW_TEX, 1);
}

/** A bird seen from above (+x is its head): body and two swept wings. */
function wingTexture(app: Application, ink: number): Texture {
  const g = new Graphics();
  g.poly(
    [60, 32, 40, 28, 30, 4, 18, 2, 24, 26, 8, 30, 4, 32, 8, 34, 24, 38, 18, 62, 30, 60, 40, 36],
    true,
  ).fill({
    color: ink,
    alpha: 0.9,
  });
  return bake(app, g, WING_TEX, WING_TEX, 1);
}

function killTexture(app: Application, halo: number, body: number): Texture {
  const g = new Graphics();
  const a = 5;
  const b = KILL_TEX - 5;
  g.moveTo(a, a).lineTo(b, b).moveTo(b, a).lineTo(a, b);
  g.stroke({ width: 8, color: halo, cap: 'round' });
  g.moveTo(a, a).lineTo(b, b).moveTo(b, a).lineTo(a, b);
  g.stroke({ width: 4, color: body, cap: 'round' });
  return bake(app, g, KILL_TEX, KILL_TEX);
}
