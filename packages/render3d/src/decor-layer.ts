/**
 * Flat markers drawn on the terrain (ADR-012 sections 4.4 and 4.8): food piles, nest entrances,
 * brush stroke previews, the brush cursor ring and the founding-site ring. Each kind is one
 * instanced mesh of discs or rings that sits just above the ground (z comes from the caller).
 */
import {
  AdditiveBlending,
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
  RingGeometry,
} from 'three';
import { PU_PER_CM, type FoodPile, type WorldObjects } from '@formicarium/protocol';
import { COLORS } from '@formicarium/render/tokens';
import { StrokePreviews } from '@formicarium/render/stroke-preview';

const MAX_PREVIEW_DISCS = 4096;
const m4 = new Matrix4();
const col = new Color();

function flat(mesh: InstancedMesh, i: number, x: number, y: number, z: number, r: number): void {
  // scene space: y is mirrored
  m4.makeScale(r, r, 1);
  m4.setPosition(x, -y, z);
  mesh.setMatrixAt(i, m4);
}

export class DecorLayer {
  readonly group = new Group();
  private readonly pileGeo = new CircleGeometry(1, 24);
  private readonly holeGeo = new CircleGeometry(1, 20);
  private readonly ringGeo = new RingGeometry(1, 1.5, 24);
  private piles: InstancedMesh | null = null;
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
  readonly previews: StrokePreviews;
  previewCount = 0;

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
    this.group.add(this.previewDiscs, this.cursor, this.site);
    this.applyTheme();
  }

  applyTheme(): void {
    this.matBasic.color.setHex(0xffffff);
    this.matHole.color.setHex(0xffffff);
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
    pileFill: (p: FoodPile, i: number) => number,
  ): void {
    const piles = world.piles.filter((p) => p.layer === 0);
    const ents = world.entrances.filter((e) => e.layer === 0);
    this.piles = this.fit(this.piles, this.pileGeo, this.matBasic, piles.length);
    this.holes = this.fit(this.holes, this.holeGeo, this.matHole, ents.length);
    this.rings = this.fit(this.rings, this.ringGeo, this.matBasic, ents.length);
    const minR = 3 / Math.max(pxPerCm, 1e-3);
    piles.forEach((p, i) => {
      const x = p.x / PU_PER_CM;
      const y = p.y / PU_PER_CM;
      const r = Math.max((p.radiusPu / PU_PER_CM) * (0.35 + 0.65 * pileFill(p, i)), minR);
      flat(this.piles as InstancedMesh, i, x, y, zAt(x, y) + 0.12, r);
      col.setHex((p.nutrient ?? 0) === 1 ? COLORS.prey : COLORS.food);
      (this.piles as InstancedMesh).setColorAt(i, col);
    });
    const er = Math.max(1.2, 7 / Math.max(pxPerCm, 1e-3));
    ents.forEach((e, i) => {
      const x = e.x / PU_PER_CM;
      const y = e.y / PU_PER_CM;
      const z = zAt(x, y);
      flat(this.holes as InstancedMesh, i, x, y, z + 0.16, er);
      flat(this.rings as InstancedMesh, i, x, y, z + 0.17, er);
      (this.holes as InstancedMesh).setColorAt(i, col.setHex(COLORS.entranceHole));
      (this.rings as InstancedMesh).setColorAt(i, col.setHex(COLORS.entranceRing));
    });
    for (const m of [this.piles, this.holes, this.rings]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /** `current` with room for `count` instances and that `count` set; replaced only when too small. */
  private fit(
    current: InstancedMesh | null,
    geo: CircleGeometry | RingGeometry,
    mat: MeshBasicMaterial,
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

  setSite(at: { x: number; y: number; z: number } | null): void {
    this.site.visible = at !== null;
    if (at === null) return;
    this.site.position.set(at.x, -at.y, at.z + 0.3);
    this.site.scale.set(3, 3, 1);
  }

  dispose(): void {
    for (const m of [this.piles, this.holes, this.rings, this.previewDiscs]) m?.dispose();
    this.pileGeo.dispose();
    this.holeGeo.dispose();
    this.ringGeo.dispose();
    this.previewDiscs.geometry.dispose();
    this.cursor.geometry.dispose();
    this.site.geometry.dispose();
    for (const m of [this.matBasic, this.matHole, this.matPreview, this.matCursor]) m.dispose();
  }
}
