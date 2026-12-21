/**
 * Predators of the 3D view (ADR-015 section 9, placeholder art). Created by `Renderer3D` on the
 * first frame whose snapshot has predators on, from a lazy chunk; with the flag off none of this
 * exists. One instanced draw per hunter kind (a low-poly spider or beetle standing on the height
 * field, lit like the props), one instanced draw per state cue (a flat dashed ring, burst or
 * ring-and-dot under the animal), the bird as a shadow decal that follows the terrain (the area,
 * with its rim, and a wing-shaped shadow that circles in it) and a kill-site cross. Everything is
 * preallocated for the 64 animal slots and written in place each frame.
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Uint16BufferAttribute,
} from 'three';
import { ANIMAL_ROWS, type SlotViews } from '@formicarium/protocol';
import { predatorColors } from '@formicarium/render/predator-colors';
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
} from '@formicarium/render/predator-draw';
import { ANIMAL_SPAN_CM, animalBoost, type PredatorInfo } from '@formicarium/render/predator-size';
import { COLORS, type CanvasTheme } from '@formicarium/render/tokens';
import { createPropMaterial } from './art/prop-geometry.ts';
import {
  SHADOW_ROWS,
  SHADOW_VERTS,
  crossFlat,
  handleCueFlat,
  hunterSoups,
  shadowIndex,
  shadowOffset,
  shadowRowOf,
  srgbToLinear,
  stalkCueFlat,
  strikeCueFlat,
  wingFlat,
  type Flat,
  type Soup,
} from './predator-geometry.ts';

/** Lift of the flat shapes above the terrain, cm (they lie on the 2 cm height cells). */
const CUE_LIFT_CM = 0.45;
const SHADOW_LIFT_CM = 0.5;
const WING_LIFT_CM = 0.7;
const KILL_LIFT_CM = 0.6;

type Rgb = [number, number, number];

function lin(hex: number, out: Rgb): Rgb {
  out[0] = srgbToLinear((hex >> 16) & 255);
  out[1] = srgbToLinear((hex >> 8) & 255);
  out[2] = srgbToLinear(hex & 255);
  return out;
}

function soupGeometry(s: Soup): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(s.p, 3));
  g.setAttribute('normal', new Float32BufferAttribute(s.n, 3));
  g.setAttribute('color', new Float32BufferAttribute(s.c, 3));
  return g;
}

function flatGeometry(f: Flat): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(f.p, 3));
  return g;
}

function flatMaterial(offset: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    side: DoubleSide,
    depthWrite: false,
    polygonOffset: offset !== 0,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset,
  });
}

function instanced(g: BufferGeometry, m: MeshBasicMaterial | MeshLambertMaterial): InstancedMesh {
  const mesh = new InstancedMesh(g, m, ANIMAL_ROWS);
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(ANIMAL_ROWS * 3), 3);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.count = 0;
  return mesh;
}

/** Column-major matrix of a flat instance: scale `s` about z, heading `a` (scene), at (x, y, z). */
function put(
  arr: Float32Array,
  o: number,
  a: number,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
): void {
  const c = Math.cos(a);
  const s = Math.sin(a);
  arr[o] = c * sx;
  arr[o + 1] = s * sx;
  arr[o + 2] = 0;
  arr[o + 3] = 0;
  arr[o + 4] = -s * sy;
  arr[o + 5] = c * sy;
  arr[o + 6] = 0;
  arr[o + 7] = 0;
  arr[o + 8] = 0;
  arr[o + 9] = 0;
  arr[o + 10] = sz;
  arr[o + 11] = 0;
  arr[o + 12] = x;
  arr[o + 13] = y;
  arr[o + 14] = z;
  arr[o + 15] = 1;
}

export class PredatorLayer {
  readonly group = new Group();
  readonly drawn: PredatorInfo = { hunters: 0, shadow: false, kill: false };
  private readonly interp = new AnimalInterpolator();
  private readonly bird = newBirdDraw();
  private readonly kill = newKillDraw();
  private readonly hunters: InstancedMesh[];
  private readonly cues: InstancedMesh[];
  private readonly shadow: Mesh;
  private readonly wing: Mesh;
  private readonly crossA: Mesh;
  private readonly crossB: Mesh;
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: (MeshBasicMaterial | MeshLambertMaterial)[] = [];
  private readonly huntMat = createPropMaterial('stone');
  private readonly cueMat = flatMaterial(0);
  private readonly shadowMat = flatMaterial(2);
  private readonly wingMat = flatMaterial(2);
  private readonly crossMatA = flatMaterial(2);
  private readonly crossMatB = flatMaterial(2);
  private readonly counts = new Int32Array(3);
  private readonly cueCounts = new Int32Array(3);
  private readonly body: Rgb = [0, 0, 0];
  private readonly halo: Rgb = [0, 0, 0];
  private readonly rim: Rgb = [0, 0, 0];
  private readonly ground: Rgb = [0, 0, 0];
  private shadowAt = { x: NaN, y: NaN, r: NaN };
  private readonly off = { x: 0, y: 0 };

  constructor(theme: CanvasTheme) {
    this.materials.push(
      this.huntMat,
      this.cueMat,
      this.shadowMat,
      this.wingMat,
      this.crossMatA,
      this.crossMatB,
    );
    this.hunters = hunterSoups().map((s) => {
      const g = soupGeometry(s);
      this.geometries.push(g);
      const m = instanced(g, this.huntMat);
      this.group.add(m);
      return m;
    });
    this.cues = [stalkCueFlat(), strikeCueFlat(), handleCueFlat()].map((f) => {
      const g = flatGeometry(f);
      this.geometries.push(g);
      const m = instanced(g, this.cueMat);
      this.group.add(m);
      return m;
    });
    const sg = new BufferGeometry();
    sg.setAttribute('position', new Float32BufferAttribute(new Float32Array(SHADOW_VERTS * 3), 3));
    sg.setAttribute('color', new Float32BufferAttribute(new Float32Array(SHADOW_VERTS * 4), 4));
    sg.setIndex(new Uint16BufferAttribute(shadowIndex(), 1));
    this.geometries.push(sg);
    this.shadowMat.vertexColors = true;
    this.shadowMat.transparent = true;
    this.shadow = new Mesh(sg, this.shadowMat);
    const wg = flatGeometry(wingFlat());
    const cg = flatGeometry(crossFlat());
    this.geometries.push(wg, cg);
    this.wingMat.transparent = true;
    this.crossMatA.transparent = true;
    this.crossMatB.transparent = true;
    this.wing = new Mesh(wg, this.wingMat);
    this.crossA = new Mesh(cg, this.crossMatA);
    this.crossB = new Mesh(cg, this.crossMatB);
    for (const m of [this.shadow, this.wing, this.crossA, this.crossB]) {
      m.frustumCulled = false;
      m.visible = false;
      this.group.add(m);
    }
    this.group.visible = false;
    this.applyTheme(theme);
  }

  /** A theme switch: the colours are rewritten in place. */
  applyTheme(theme: CanvasTheme): void {
    const c = predatorColors(theme);
    lin(c.body, this.body);
    lin(c.halo, this.halo);
    lin(c.rim, this.rim);
    lin(COLORS.ground, this.ground);
    this.cueMat.color.setHex(0xffffff);
    this.wingMat.color.setHex(c.ink);
    this.crossMatA.color.setHex(c.halo);
    this.crossMatB.color.setHex(c.body);
    this.shadowAt.r = NaN;
    const col = this.shadow.geometry.getAttribute('color') as Float32BufferAttribute;
    const ink = lin(c.ink, [0, 0, 0]);
    const rim = lin(c.rim, [0, 0, 0]);
    for (let v = 0; v < SHADOW_VERTS; v++) {
      const [, isRim, a] = SHADOW_ROWS[shadowRowOf(v)] as readonly [number, 0 | 1, number];
      const k = isRim === 1 ? rim : ink;
      col.setXYZW(v, k[0], k[1], k[2], a);
    }
    col.needsUpdate = true;
  }

  /**
   * Place everything for this frame. `zAt` is the scene z of the terrain (cm); `pxPerCm` the screen
   * scale at the target; `surface` is false in a nest view (nothing is drawn there).
   */
  update(
    latest: SlotViews | null,
    prev: SlotViews | null,
    alpha: number,
    zAt: (x: number, y: number) => number,
    pxPerCm: number,
    still: boolean,
    surface: boolean,
  ): PredatorInfo {
    const d = this.drawn;
    const live = surface && predatorsOn(latest) ? latest : null;
    const n = live === null ? 0 : this.interp.update(live, prev, alpha, 0);
    const o = this.interp.out;
    this.counts.fill(0);
    this.cueCounts.fill(0);
    const bodyLin = this.body;
    const haloLin = this.halo;
    const rimLin = this.rim;
    const gr = this.ground;
    for (let i = 0; i < n; i++) {
      const kind = o.kind[i] as number;
      const k = kind - 1;
      const x = o.x[i] as number;
      const y = o.y[i] as number;
      const z = zAt(x, y);
      const a = -(o.rot[i] as number);
      const s = (ANIMAL_SPAN_CM[kind] as number) * animalBoost(kind, pxPerCm);
      const cue = cueOf(o.state[i] as number);
      const fade = o.fade[i] as number;
      const mesh = this.hunters[k] as InstancedMesh;
      const at = this.counts[k] as number;
      this.counts[k] = at + 1;
      // a creeping hunter is low, a striking one stretches out
      const lunge = cue === Cue.STRIKE ? 1.2 : 1;
      const rise = cue === Cue.STALK ? 0.75 : cue === Cue.HANDLE ? 0.85 : 1;
      put(mesh.instanceMatrix.array as Float32Array, at * 16, a, s * lunge, s, s * rise, x, -y, z);
      const col = (mesh.instanceColor as InstancedBufferAttribute).array as Float32Array;
      const t = cue === Cue.STRIKE ? 0.5 : 0;
      for (let ch = 0; ch < 3; ch++) {
        const base =
          (bodyLin[ch] as number) + ((haloLin[ch] as number) - (bodyLin[ch] as number)) * t;
        col[at * 3 + ch] = (gr[ch] as number) + (base - (gr[ch] as number)) * fade;
      }
      if (cue !== Cue.NONE) {
        const ci = cue - 1;
        const cm = this.cues[ci] as InstancedMesh;
        const cat = this.cueCounts[ci] as number;
        this.cueCounts[ci] = cat + 1;
        put(cm.instanceMatrix.array as Float32Array, cat * 16, a, s, s, 1, x, -y, z + CUE_LIFT_CM);
        const cc = (cm.instanceColor as InstancedBufferAttribute).array as Float32Array;
        for (let ch = 0; ch < 3; ch++)
          cc[cat * 3 + ch] =
            (gr[ch] as number) + ((rimLin[ch] as number) - (gr[ch] as number)) * fade;
      }
    }
    for (let k = 0; k < 3; k++) {
      const m = this.hunters[k] as InstancedMesh;
      const c = this.counts[k] as number;
      m.count = c;
      m.visible = c > 0;
      if (c > 0) {
        m.instanceMatrix.needsUpdate = true;
        (m.instanceColor as InstancedBufferAttribute).needsUpdate = true;
      }
      const cm = this.cues[k] as InstancedMesh;
      const cc = this.cueCounts[k] as number;
      cm.count = cc;
      cm.visible = cc > 0;
      if (cc > 0) {
        cm.instanceMatrix.needsUpdate = true;
        (cm.instanceColor as InstancedBufferAttribute).needsUpdate = true;
      }
    }
    d.hunters = n;
    const tick = live === null ? 0 : frameTick(live, prev, alpha);
    birdDraw(live, tick, alpha, still, this.bird);
    const b = this.bird;
    this.shadow.visible = this.wing.visible = b.on;
    if (b.on) {
      this.placeShadow(b.x, b.y, b.radiusCm, zAt);
      this.shadowMat.opacity = b.strength;
      this.wing.position.set(b.wingX, -b.wingY, zAt(b.wingX, b.wingY) + WING_LIFT_CM);
      this.wing.rotation.z = -b.wingRot;
      this.wing.scale.set(b.wingCm, b.wingCm, 1);
      this.wingMat.opacity = b.strength * 0.9;
    }
    d.shadow = b.on;
    killDraw(live, tick, this.kill);
    const k = this.kill;
    this.crossA.visible = this.crossB.visible = k.on;
    if (k.on) {
      const size = Math.max(KILL_MARK_CM, 14 / Math.max(pxPerCm, 1e-3));
      const z = zAt(k.x, k.y) + KILL_LIFT_CM;
      this.crossA.position.set(k.x, -k.y, z);
      this.crossB.position.set(k.x, -k.y, z + 0.1);
      this.crossA.scale.set(size, size, 1);
      this.crossB.scale.set(size * 0.62, size * 0.62, 1);
      this.crossA.rotation.z = this.crossB.rotation.z = Math.PI / 4;
      this.crossMatA.opacity = this.crossMatB.opacity = k.alpha;
    }
    d.kill = k.on;
    this.group.visible = n > 0 || b.on || k.on;
    return d;
  }

  /** The area shadow follows the terrain: vertices are rewritten when the area moves or changes size. */
  private placeShadow(
    cx: number,
    cy: number,
    r: number,
    zAt: (x: number, y: number) => number,
  ): void {
    const at = this.shadowAt;
    if (at.x === cx && at.y === cy && at.r === r) return;
    at.x = cx;
    at.y = cy;
    at.r = r;
    const pos = this.shadow.geometry.getAttribute('position') as Float32BufferAttribute;
    const off = this.off;
    for (let v = 0; v < SHADOW_VERTS; v++) {
      shadowOffset(v, off);
      const x = cx + off.x * r;
      const y = cy + off.y * r;
      pos.setXYZ(v, x, -y, zAt(x, y) + SHADOW_LIFT_CM);
    }
    pos.needsUpdate = true;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const m of [...this.hunters, ...this.cues]) m.dispose();
    this.group.removeFromParent();
  }
}
