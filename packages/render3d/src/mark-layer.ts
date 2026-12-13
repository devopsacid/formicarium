/**
 * Work marks of the 3D view (nest-detail-view 3.2): one instanced draw of screen-facing badges, a
 * dark plate with a light rim and the task's shape (drawn in the fragment shader, so there is no
 * texture). Two meshes share the instance layout: one on the nest slice, one on the terrain.
 * The buffer grows with the snapshot capacity and is never reallocated per frame.
 */
import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import {
  WORK_BADGE_PX,
  WORK_MARK_COLORS,
  WORK_MARK_PLATE,
  WORK_MARK_RIM,
} from '@formicarium/render/work-marks';
import { MARK_STRIDE } from './mark-pack.ts';
import { hexVec3 } from './look.ts';
import { MARK_FS, MARK_SLICE_VS, MARK_SURFACE_VS } from './shaders.ts';
import type { SharedUniforms } from './terrain-layer.ts';

function quad(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute(
    'position',
    new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

export class MarkLayer {
  readonly group = new Group();
  /** Packed marks (`MARK_STRIDE` floats each). */
  inst = new Float32Array(0);
  private buf: InstancedInterleavedBuffer | null = null;
  private slice: Mesh | null = null;
  private surface: Mesh | null = null;
  private readonly proto = quad();
  private readonly sliceMat: ShaderMaterial;
  private readonly surfaceMat: ShaderMaterial;
  private readonly viewport = new Vector2(1, 1);
  drawn = 0;

  constructor(shared: SharedUniforms) {
    const common = {
      uCol: { value: WORK_MARK_COLORS.map((c) => hexVec3(c, new Vector3())) },
      uPlate: { value: hexVec3(WORK_MARK_PLATE, new Vector3()) },
      uRim: { value: hexVec3(WORK_MARK_RIM, new Vector3()) },
      uViewport: { value: this.viewport },
      uBadgePx: { value: WORK_BADGE_PX },
      uLiftPx: { value: WORK_BADGE_PX },
    };
    const opts = {
      fragmentShader: MARK_FS,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: DoubleSide,
    } as const;
    this.sliceMat = new ShaderMaterial({
      ...opts,
      vertexShader: MARK_SLICE_VS,
      uniforms: { ...common, uNormal: { value: new Vector3(0, 1, 0) } },
    });
    this.surfaceMat = new ShaderMaterial({
      ...opts,
      vertexShader: MARK_SURFACE_VS,
      uniforms: { ...(shared as unknown as Record<string, { value: unknown }>), ...common },
    });
  }

  /** Room for `n` marks (grows only). */
  ensureCapacity(n: number): void {
    if (n <= this.inst.length / MARK_STRIDE) return;
    const cap = Math.max(n, 256);
    this.disposeBuffers();
    this.inst = new Float32Array(cap * MARK_STRIDE);
    this.buf = new InstancedInterleavedBuffer(this.inst, MARK_STRIDE, 1);
    this.buf.setUsage(DynamicDrawUsage);
    const make = (mat: ShaderMaterial): Mesh => {
      const g = new InstancedBufferGeometry();
      g.index = this.proto.index;
      g.setAttribute('position', this.proto.getAttribute('position'));
      g.setAttribute(
        'iM',
        new InterleavedBufferAttribute(this.buf as InstancedInterleavedBuffer, 4, 0),
      );
      g.instanceCount = 0;
      const m = new Mesh(g, mat);
      m.frustumCulled = false;
      m.visible = false;
      m.renderOrder = 10;
      this.group.add(m);
      return m;
    };
    this.slice = make(this.sliceMat);
    this.surface = make(this.surfaceMat);
  }

  get capacity(): number {
    return Math.floor(this.inst.length / MARK_STRIDE);
  }

  /** Canvas size in CSS px (the badge is sized and lifted in px) and the badge size. */
  setScreen(w: number, h: number, badgePx: number): void {
    this.viewport.set(w, h);
    for (const m of [this.sliceMat, this.surfaceMat]) {
      (m.uniforms['uBadgePx'] as { value: number }).value = badgePx;
      (m.uniforms['uLiftPx'] as { value: number }).value = badgePx;
    }
  }

  /** Show `count` packed marks on the slice (`normal` = the slice normal, scene space), the surface ones hidden. */
  showSlice(count: number, normal: { x: number; y: number }): void {
    (this.sliceMat.uniforms['uNormal'] as { value: Vector3 }).value.set(normal.x, -normal.y, 0);
    this.show(this.slice, count);
    if (this.surface !== null) this.surface.visible = false;
  }

  /** Show `count` packed marks on the terrain. */
  showSurface(count: number): void {
    this.show(this.surface, count);
    if (this.slice !== null) this.slice.visible = false;
  }

  hide(): void {
    this.drawn = 0;
    if (this.slice !== null) this.slice.visible = false;
    if (this.surface !== null) this.surface.visible = false;
  }

  private show(mesh: Mesh | null, count: number): void {
    this.drawn = count;
    const buf = this.buf;
    if (mesh === null || buf === null) return;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, count * MARK_STRIDE);
    buf.needsUpdate = true;
    mesh.visible = count > 0;
    (mesh.geometry as InstancedBufferGeometry).instanceCount = count;
  }

  private disposeBuffers(): void {
    for (const m of [this.slice, this.surface]) {
      if (m === null) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.slice = this.surface = null;
    this.buf = null;
  }

  dispose(): void {
    this.disposeBuffers();
    this.proto.dispose();
    this.sliceMat.dispose();
    this.surfaceMat.dispose();
  }
}
