/**
 * Markers drawn on the terrain (ADR-012 sections 4.4 and 4.8): food piles (a low dome for sugar, a
 * dead caterpillar on a diamond for prey, palette P2), nest entrances, brush stroke previews, the brush
 * cursor ring and the founding-site ring, and on a nest slice the blueprint rectangle and the
 * inspected-cell outline. Each kind is one instanced mesh that sits just above the ground (z comes
 * from the caller).
 */
import {
  AdditiveBlending,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RingGeometry,
} from 'three';
import { PU_PER_CM, type FoodPile, type WorldObjects } from '@formicarium/protocol';
import { COLORS } from '@formicarium/render/tokens';
import { StrokePreviews } from '@formicarium/render/stroke-preview';
import type { BlueprintPreview } from '@formicarium/render/soil-view';
import { buildMoundGeometry } from './art/mound-geometry.ts';
import {
  DOME_HEIGHT,
  PREY_HEIGHT,
  buildDome,
  buildPrey,
  paintPileGeometry,
  pileMarkerRadius,
} from './pile-geometry.ts';
import type { SliceFrame } from './picking.ts';
import { BAR_STRIDE, BLUEPRINT_KINDS, blueprintColor, fillBar, rectBars } from './slice-marks.ts';

const MAX_PREVIEW_DISCS = 4096;
/** A pile never draws smaller than this many px (the 2D marker's floor). */
const MIN_PILE_PX = 3;
/** Bars of the slice marks: 4 + 4 for the blueprint rectangle, 4 + 4 for the cell outline. */
const MARK_BARS = 16;
/** The entrance crater is drawn for a hole marker up to this radius (cm) and is flat from `MOUND_FLAT_CM`. */
const MOUND_MARKER_CM = 2.4;
const MOUND_FLAT_CM = 4;
const m4 = new Matrix4();
const col = new Color();
/** Scratch: eight outline bars, then the box of the translucent fill (read back by offset, so no float is passed boxed). */
const bars = new Float32Array(9 * BAR_STRIDE);
const FILL_BAR = 8;
/**
 * Rectangle scratch for `rectBars`: x0, y0, x1, y1, t, then the px-derived thicknesses of the
 * zoom last seen (3.5 px, 2 px, 1.8 px) as floats. A frame copies one of them into `t` with
 * `copyWithin`, so no double is loaded, held or boxed (V8's Maglev tier boxes every float read from
 * a typed array and every double local, 16 B each per frame; see the heap test in decor-layer.test.ts).
 */
const rectScratch = new Float32Array(8);
const T_CASING = 5;
const T_FILL = 6;
const T_CELL = 7;
/**
 * The zoom the thicknesses were made for, as 64-bit float slot 0 (slot 1 takes the zoom of the call).
 * They are compared as the four 32-bit halves, because comparing two doubles read from a typed array
 * boxes them in Maglev. Slot 0 starts as a NaN pattern that no zoom has, so the first call fills it.
 */
const pxKey = new Float64Array(2);
const pxKey32 = new Uint32Array(pxKey.buffer);
pxKey32[0] = 0xffffffff;
pxKey32[1] = 0xffffffff;
/** Linear rgb of the mark colours (the blueprint kinds, then black and white), so a frame sets none through `Color`. */
const MARK_BLACK = BLUEPRINT_KINDS.length;
const MARK_WHITE = MARK_BLACK + 1;
const markRgb = new Float32Array((BLUEPRINT_KINDS.length + 2) * 3);
BLUEPRINT_KINDS.forEach((k, i) => {
  col.setHex(blueprintColor(k));
  markRgb.set([col.r, col.g, col.b], i * 3);
});
col.setHex(0x000000);
markRgb.set([col.r, col.g, col.b], MARK_BLACK * 3);
col.setHex(0xffffff);
markRgb.set([col.r, col.g, col.b], MARK_WHITE * 3);

function flat(mesh: InstancedMesh, i: number, x: number, y: number, z: number, r: number): void {
  // scene space: y is mirrored
  m4.makeScale(r, r, 1);
  m4.setPosition(x, -y, z);
  mesh.setMatrixAt(i, m4);
}

export class DecorLayer {
  readonly group = new Group();
  private readonly sugarGeo = buildDome(COLORS.foodEdge, COLORS.food);
  private readonly preyGeo = buildPrey(COLORS.preyEdge, COLORS.prey);
  private readonly holeGeo = new CircleGeometry(1, 20);
  private readonly ringGeo = new RingGeometry(1, 1.5, 24);
  private readonly moundGeo = buildMoundGeometry();
  private mounds: InstancedMesh | null = null;
  /** Lit like the props (the terrain layer's lights), white: the instance colour is the soil. */
  private readonly matMound = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private moundHex = 0x8a6a48;
  private moundLift = 1;
  private sugar: InstancedMesh | null = null;
  private prey: InstancedMesh | null = null;
  private holes: InstancedMesh | null = null;
  private rings: InstancedMesh | null = null;
  private readonly previewDiscs: InstancedMesh;
  private readonly cursor: Mesh;
  private readonly site: Mesh;
  private readonly matBasic = new MeshBasicMaterial({
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  /** Piles carry their colours in the geometry (the rim is part of the shape): one draw call per kind. */
  private readonly matPile = new MeshBasicMaterial({
    vertexColors: true,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private readonly matHole = new MeshBasicMaterial({
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  private readonly matPreview = new MeshBasicMaterial({
    side: DoubleSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  private readonly matCursor = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.8,
    depthTest: false,
    side: DoubleSide,
  });
  private readonly markBars: InstancedMesh;
  private readonly markFill: InstancedMesh;
  private readonly matMarkFill = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.28,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
  });
  private readonly matMarkBars = new MeshBasicMaterial({
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
  });
  readonly previews: StrokePreviews;
  previewCount = 0;
  /**
   * The surface piles of the last `setWorld` for the terrain's ground shade: x, y, footprint radius
   * and height (cm, map space) per pile, `pileShadeCount` records (`TerrainLayer.setPileShade`).
   * The radius is the pile's real one, not the 3 px floor of the far view.
   */
  pileShade = new Float32Array(4 * 16);
  pileShadeCount = 0;

  constructor(reducedMotion: boolean) {
    this.previews = new StrokePreviews(() => reducedMotion);
    const disc = new CircleGeometry(1, 14);
    this.previewDiscs = new InstancedMesh(disc, this.matPreview, MAX_PREVIEW_DISCS);
    this.previewDiscs.instanceMatrix.setUsage(DynamicDrawUsage);
    this.previewDiscs.instanceColor = new InstancedBufferAttribute(
      new Float32Array(MAX_PREVIEW_DISCS * 3),
      3,
    );
    this.previewDiscs.count = 0;
    this.previewDiscs.frustumCulled = false;
    this.previewDiscs.renderOrder = 3;
    this.cursor = new Mesh(new RingGeometry(0.92, 1, 40), this.matCursor);
    this.cursor.visible = false;
    this.cursor.renderOrder = 5;
    this.site = new Mesh(new RingGeometry(0.8, 1, 32), this.matCursor.clone());
    this.site.visible = false;
    this.site.renderOrder = 5;
    const unit = new PlaneGeometry(1, 1);
    this.markBars = new InstancedMesh(unit, this.matMarkBars, MARK_BARS);
    this.markBars.instanceColor = new InstancedBufferAttribute(new Float32Array(MARK_BARS * 3), 3);
    this.markBars.instanceMatrix.setUsage(DynamicDrawUsage);
    this.markBars.count = 0;
    this.markBars.frustumCulled = false;
    this.markBars.renderOrder = 4;
    this.markFill = new InstancedMesh(unit, this.matMarkFill, 1);
    this.markFill.instanceColor = new InstancedBufferAttribute(new Float32Array(3), 3);
    this.markFill.instanceMatrix.setUsage(DynamicDrawUsage);
    this.markFill.count = 0;
    this.markFill.frustumCulled = false;
    this.markFill.renderOrder = 3;
    this.group.add(this.previewDiscs, this.cursor, this.site, this.markFill, this.markBars);
    this.applyTheme();
  }

  applyTheme(): void {
    this.matBasic.color.setHex(0xffffff);
    this.matHole.color.setHex(0xffffff);
    // the rim and fill colours of the piles follow the palette (rewritten in place)
    paintPileGeometry(this.sugarGeo, 'dome', COLORS.foodEdge, COLORS.food);
    paintPileGeometry(this.preyGeo, 'prey', COLORS.preyEdge, COLORS.prey);
  }

  /**
   * The soil of the entrance craters (the biome's subsoil in the theme) and how tall they stand
   * (`moundViewScale` of the biome, 1..3). Takes effect at the next `setWorld`.
   */
  setMoundLook(hex: number, lift: number): void {
    this.moundHex = hex;
    this.moundLift = lift;
  }

  /**
   * Rewrite the piles and entrances of the surface. The meshes and their geometry live as long as
   * the layer (only a larger world replaces a mesh): a `world` message arrives often, and
   * re-creating GPU buffers for each would churn, and would delete resources of a lost context.
   * `zAt` is the scene z of the terrain at a point (cm).
   */
  setWorld(
    world: WorldObjects,
    zAt: (x: number, y: number) => number,
    pxPerCm: number,
    pileShare: (p: FoodPile, i: number) => number,
  ): void {
    let nSugar = 0;
    let nPrey = 0;
    for (const p of world.piles) {
      if (p.layer !== 0 || p.amount <= 0) continue;
      if ((p.nutrient ?? 0) === 1) nPrey++;
      else nSugar++;
    }
    const ents = world.entrances.filter((e) => e.layer === 0);
    const sugar = (this.sugar = this.fit(this.sugar, this.sugarGeo, this.matPile, nSugar));
    const prey = (this.prey = this.fit(this.prey, this.preyGeo, this.matPile, nPrey));
    this.holes = this.fit(this.holes, this.holeGeo, this.matHole, ents.length);
    this.rings = this.fit(this.rings, this.ringGeo, this.matBasic, ents.length);
    const mounds = (this.mounds = this.fit(this.mounds, this.moundGeo, this.matMound, ents.length));
    const minR = MIN_PILE_PX / Math.max(pxPerCm, 1e-3);
    let si = 0;
    let pi = 0;
    if (this.pileShade.length < (nSugar + nPrey) * 4)
      this.pileShade = new Float32Array((nSugar + nPrey) * 8);
    this.pileShadeCount = 0;
    world.piles.forEach((p, i) => {
      if (p.layer !== 0 || p.amount <= 0) return;
      const x = p.x / PU_PER_CM;
      const y = p.y / PU_PER_CM;
      // the 2D marker: the real footprint scaled by the square root of the stock share
      const share = pileShare(p, i);
      const r = pileMarkerRadius(p.radiusPu, PU_PER_CM, share, minR);
      const real = pileMarkerRadius(p.radiusPu, PU_PER_CM, share, 0);
      const o = this.pileShadeCount++ * 4;
      this.pileShade[o] = x;
      this.pileShade[o + 1] = y;
      this.pileShade[o + 2] = real;
      this.pileShade[o + 3] = real * ((p.nutrient ?? 0) === 1 ? PREY_HEIGHT : DOME_HEIGHT);
      // sit on the highest ground under the footprint (the skirt hides the rest)
      const z = Math.max(zAt(x, y), zAt(x + r, y), zAt(x - r, y), zAt(x, y + r), zAt(x, y - r));
      m4.makeScale(r, r, r);
      m4.setPosition(x, -y, z + 0.05);
      if ((p.nutrient ?? 0) === 1) prey.setMatrixAt(pi++, m4);
      else sugar.setMatrixAt(si++, m4);
    });
    const er = Math.max(1.2, 7 / Math.max(pxPerCm, 1e-3));
    ents.forEach((e, i) => {
      const x = e.x / PU_PER_CM;
      const y = e.y / PU_PER_CM;
      const z = zAt(x, y);
      flat(this.holes as InstancedMesh, i, x, y, z + 0.16, er);
      flat(this.rings as InstancedMesh, i, x, y, z + 0.17, er);
      // the crater sits round the marker at its real size; far out, where the marker is held at
      // 7 px and outgrows it, the crater stays its size and flattens into an apron of spoil
      const mr = Math.min(er, MOUND_MARKER_CM);
      const squash = Math.min(
        1,
        Math.max(0.06, (MOUND_FLAT_CM - er) / (MOUND_FLAT_CM - MOUND_MARKER_CM)),
      );
      m4.makeScale(mr, mr, mr * 0.34 * this.moundLift * squash);
      m4.setPosition(x, -y, z + 0.02);
      mounds.setMatrixAt(i, m4);
      mounds.setColorAt(i, col.setHex(this.moundHex));
      (this.holes as InstancedMesh).setColorAt(i, col.setHex(COLORS.entranceHole));
      (this.rings as InstancedMesh).setColorAt(i, col.setHex(COLORS.entranceRing));
    });
    for (const m of [sugar, prey, this.holes, this.rings, mounds]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /** `current` with room for `count` instances and that `count` set; replaced only when too small. */
  private fit(
    current: InstancedMesh | null,
    geo: BufferGeometry,
    mat: MeshBasicMaterial | MeshLambertMaterial,
    count: number,
  ): InstancedMesh {
    let m = current;
    if (m === null || m.instanceMatrix.count < count) {
      if (m !== null) {
        this.group.remove(m);
        m.dispose();
      }
      m = new InstancedMesh(geo, mat, Math.max(count * 2, 8));
      m.frustumCulled = false;
      this.group.add(m);
    }
    m.count = count;
    return m;
  }

  /** Redraw the stroke previews as additive discs along each polyline. */
  drawPreviews(nowMs: number, zAt: (x: number, y: number) => number): void {
    this.previews.prune(nowMs);
    let n = 0;
    const mesh = this.previewDiscs;
    const colors = mesh.instanceColor as InstancedBufferAttribute;
    for (const p of this.previews.list) {
      const a = this.previews.alpha(p, nowMs);
      if (a <= 0) continue;
      col.setHex(p.color);
      const step = Math.max(p.radiusCm * 0.8, 0.5);
      const pts = p.pointsCm;
      for (let i = 0; i + 1 < pts.length && n < MAX_PREVIEW_DISCS; i += 2) {
        const x = pts[i] as number;
        const y = pts[i + 1] as number;
        let skip = false;
        if (i >= 2) {
          const px = pts[i - 2] as number;
          const py = pts[i - 1] as number;
          skip = Math.hypot(x - px, y - py) < step * 0.5 && i + 3 < pts.length;
        }
        if (skip) continue;
        flat(mesh, n, x, y, zAt(x, y) + 0.2, p.radiusCm);
        colors.setXYZ(n, col.r * a, col.g * a, col.b * a);
        n++;
      }
    }
    this.previewCount = n;
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    colors.needsUpdate = true;
  }

  /** Brush ring at a ground point (cm); null hides it. */
  setCursor(at: { x: number; y: number; z: number } | null, radiusCm: number): void {
    this.cursor.visible = at !== null && radiusCm > 0;
    if (at === null) return;
    this.cursor.position.set(at.x, -at.y, at.z + 0.3);
    this.cursor.scale.set(radiusCm, radiusCm, 1);
  }

  /**
   * The blueprint rectangle and the inspected cell on the slice of a nest (section cells); null
   * frame, or nothing to show, hides the marks. Nothing is allocated: the meshes, scratch vectors
   * and arrays are reused.
   */
  setSliceMarks(
    f: SliceFrame | null,
    bp: BlueprintPreview | null,
    cell: { x: number; y: number } | null,
    pxPerCm: number,
  ): void {
    if (f === null || (bp === null && cell === null)) {
      this.markBars.count = 0;
      this.markFill.count = 0;
      return;
    }
    pxKey[1] = pxPerCm;
    if (pxKey32[0] !== pxKey32[2] || pxKey32[1] !== pxKey32[3]) this.setPxWidths(pxPerCm);
    let n = 0;
    if (bp !== null) {
      const { x0, y0, x1, y1 } = bp.rect;
      const color = BLUEPRINT_KINDS.indexOf(bp.kind);
      this.markFill.count = 1;
      const fo = FILL_BAR * BAR_STRIDE;
      rectScratch[0] = x0;
      rectScratch[1] = y0;
      rectScratch[2] = x1;
      rectScratch[3] = y1;
      fillBar(rectScratch, bars, fo);
      this.placeBar(this.markFill, 0, f, FILL_BAR);
      this.setRgb(this.markFill, 0, color);
      (this.markFill.instanceColor as InstancedBufferAttribute).needsUpdate = true;
      this.markFill.instanceMatrix.needsUpdate = true;
      rectScratch.copyWithin(4, T_CASING, T_CASING + 1);
      rectBars(rectScratch, bars, 0);
      rectScratch.copyWithin(4, T_FILL, T_FILL + 1);
      rectBars(rectScratch, bars, 4 * BAR_STRIDE);
      for (let k = 0; k < 8; k++) this.markBar(n++, f, k, k < 4 ? MARK_BLACK : color);
    } else this.markFill.count = 0;
    if (cell !== null) {
      rectScratch[0] = cell.x;
      rectScratch[1] = cell.y;
      rectScratch[2] = cell.x + 1;
      rectScratch[3] = cell.y + 1;
      rectScratch.copyWithin(4, T_CASING, T_CASING + 1);
      rectBars(rectScratch, bars, 0);
      rectScratch.copyWithin(4, T_CELL, T_CELL + 1);
      rectBars(rectScratch, bars, 4 * BAR_STRIDE);
      for (let k = 0; k < 8; k++) this.markBar(n++, f, k, k < 4 ? MARK_BLACK : MARK_WHITE);
    }
    this.markBars.count = n;
    this.markBars.instanceMatrix.needsUpdate = true;
    (this.markBars.instanceColor as InstancedBufferAttribute).needsUpdate = true;
  }

  /** Recompute the cached mark thicknesses for a new zoom (rare: only when the zoom changes). */
  private setPxWidths(pxPerCm: number): void {
    const px = 1 / Math.max(pxPerCm, 1e-3);
    pxKey[0] = pxPerCm;
    rectScratch[T_CASING] = 3.5 * px;
    rectScratch[T_FILL] = 2 * px;
    rectScratch[T_CELL] = 1.8 * px;
  }

  private markBar(i: number, f: SliceFrame, k: number, color: number): void {
    this.placeBar(this.markBars, i, f, k);
    this.setRgb(this.markBars, i, color);
  }

  /** Instance colour `i` of `mesh` from the mark palette, written straight into the buffer. */
  private setRgb(mesh: InstancedMesh, i: number, color: number): void {
    const out = (mesh.instanceColor as InstancedBufferAttribute).array as Float32Array;
    out[i * 3] = markRgb[color * 3] as number;
    out[i * 3 + 1] = markRgb[color * 3 + 1] as number;
    out[i * 3 + 2] = markRgb[color * 3 + 2] as number;
  }

  /**
   * Instance `i` as the rectangle of scratch bar `k` (centre x, y, width, height in section cm), in
   * the plane of the slice. The matrix is written straight into the instance buffer: passing the
   * doubles through Vector3.set, Matrix4.makeBasis and setPosition boxes each one in every V8 tier
   * that does not inline those calls (about 1 KB per frame in some runs; see "allocates nothing per frame" in decor-layer.test.ts).
   */
  private placeBar(mesh: InstancedMesh, i: number, f: SliceFrame, k: number): void {
    const o = k * BAR_STRIDE;
    const cx = bars[o] as number;
    const cy = bars[o + 1] as number;
    const w = bars[o + 2] as number;
    const h = bars[o + 3] as number;
    // scene space mirrors y: along the axis is (dirX, -dirY, 0), down is -z, the normal is horizontal
    const e = mesh.instanceMatrix.array as Float32Array;
    const q = i * 16;
    e[q] = f.dirX * w;
    e[q + 1] = -f.dirY * w;
    e[q + 2] = 0;
    e[q + 3] = 0;
    e[q + 4] = 0;
    e[q + 5] = 0;
    e[q + 6] = -h;
    e[q + 7] = 0;
    e[q + 8] = -f.dirY;
    e[q + 9] = -f.dirX;
    e[q + 10] = 0;
    e[q + 11] = 0;
    e[q + 12] = f.ax + cx * f.dirX;
    e[q + 13] = -(f.ay + cx * f.dirY);
    e[q + 14] = f.groundZ - cy;
    e[q + 15] = 1;
  }

  setSite(at: { x: number; y: number; z: number } | null): void {
    this.site.visible = at !== null;
    if (at === null) return;
    this.site.position.set(at.x, -at.y, at.z + 0.3);
    this.site.scale.set(3, 3, 1);
  }

  dispose(): void {
    for (const m of [this.sugar, this.prey, this.holes, this.rings, this.mounds, this.previewDiscs])
      m?.dispose();
    this.markBars.dispose();
    this.markFill.dispose();
    this.markBars.geometry.dispose();
    this.sugarGeo.dispose();
    this.preyGeo.dispose();
    this.holeGeo.dispose();
    this.ringGeo.dispose();
    this.moundGeo.dispose();
    this.matMound.dispose();
    this.previewDiscs.geometry.dispose();
    this.cursor.geometry.dispose();
    this.site.geometry.dispose();
    for (const m of [
      this.matBasic,
      this.matPile,
      this.matHole,
      this.matPreview,
      this.matCursor,
      this.matMarkBars,
      this.matMarkFill,
    ])
      m.dispose();
  }
}
