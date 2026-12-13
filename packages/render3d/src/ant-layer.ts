/**
 * Ants of the 3D view (ADR-012 section 4.5): one instanced draw for the surface ants (a near mesh
 * or a mid billboard sharing one instance buffer of 16 bytes per ant), and one small draw for the
 * ants of a nest layer on their slice. The buffers grow with the snapshot capacity and are never
 * reallocated per frame.
 */
import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InterleavedBufferAttribute,
  InstancedInterleavedBuffer,
  Group,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import { CLASS_LENGTH_FACTOR } from '@formicarium/render/visual-style';
import { COLONY_STYLES } from '@formicarium/render/colony-palette';
import { COLORS, type CanvasTheme } from '@formicarium/render/tokens';
import { ANT_STRIDE, SLICE_ANT_STRIDE } from './ant-pack.ts';
import { buildAntBillboardData, buildAntMeshData, toGeometry } from './ant-geometry.ts';
import { hexVec3 } from './look.ts';
import { ANT_FS, ANT_VS, SLICE_ANT_FS, SLICE_ANT_VS } from './shaders.ts';
import type { AntBand } from './lod.ts';
import type { SharedUniforms } from './terrain-layer.ts';

function instanced(
  proto: BufferGeometry,
  buf: InstancedInterleavedBuffer,
): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.index = proto.index;
  g.setAttribute('position', proto.getAttribute('position'));
  g.setAttribute('normal', proto.getAttribute('normal'));
  g.setAttribute('aPart', proto.getAttribute('aPart'));
  g.setAttribute('iAnt', new InterleavedBufferAttribute(buf, 4, 0));
  g.instanceCount = 0;
  return g;
}

export class AntLayer {
  readonly group = new Group();
  /** Packed surface instances (`ANT_STRIDE` floats each). */
  inst = new Float32Array(0);
  /** Packed slice instances (`SLICE_ANT_STRIDE` floats each). */
  sliceInst = new Float32Array(0);
  private buf: InstancedInterleavedBuffer | null = null;
  private sliceBuf: InstancedInterleavedBuffer | null = null;
  private billboard: Mesh | null = null;
  private meshAnts: Mesh | null = null;
  private slice: Mesh | null = null;
  private readonly mat: ShaderMaterial;
  private readonly sliceMat: ShaderMaterial;
  private readonly protoBillboard = toGeometry(buildAntBillboardData());
  private readonly protoMesh = toGeometry(buildAntMeshData());
  private readonly protoSlice = toGeometry(buildAntBillboardData());
  band: AntBand = 'billboard';
  drawn = 0;

  constructor(shared: SharedUniforms) {
    const common = {
      uAntScale: { value: 1 },
      uClassLen: { value: Array.from(CLASS_LENGTH_FACTOR) },
      uClassCol: { value: Array.from({ length: 6 }, () => new Vector3()) },
      uColony: { value: Array.from({ length: 4 }, () => new Vector3()) },
      uWar: { value: 0 },
    };
    this.mat = new ShaderMaterial({
      vertexShader: ANT_VS,
      fragmentShader: ANT_FS,
      side: DoubleSide,
      uniforms: {
        ...(shared as unknown as Record<string, { value: unknown }>),
        ...common,
        uCrumb: { value: new Vector3() },
      },
    });
    this.sliceMat = new ShaderMaterial({
      vertexShader: SLICE_ANT_VS,
      fragmentShader: SLICE_ANT_FS,
      side: DoubleSide,
      transparent: true,
      uniforms: {
        ...common,
        uIsolate: { value: -1 },
        uAxis: { value: new Vector3(1, 0, 0) },
        uNormal: { value: new Vector3(0, 1, 0) },
      },
    });
    this.applyTheme('dark');
  }

  /** Work isolate (nest-detail-view 3.2): workers of other tasks draw at 28 %; null = none. */
  setIsolate(task: number | null): void {
    (this.sliceMat.uniforms['uIsolate'] as { value: number }).value = task ?? -1;
  }

  /** Room for `n` surface ants and `n` slice ants (grows only). */
  ensureCapacity(n: number): void {
    if (n <= this.inst.length / ANT_STRIDE) return;
    const cap = Math.max(n, 256);
    this.disposeBuffers();
    this.inst = new Float32Array(cap * ANT_STRIDE);
    this.buf = new InstancedInterleavedBuffer(this.inst, ANT_STRIDE, 1);
    this.buf.setUsage(DynamicDrawUsage);
    this.billboard = new Mesh(instanced(this.protoBillboard, this.buf), this.mat);
    this.meshAnts = new Mesh(instanced(this.protoMesh, this.buf), this.mat);
    for (const m of [this.billboard, this.meshAnts]) {
      m.frustumCulled = false;
      m.visible = false;
      this.group.add(m);
    }
    this.sliceInst = new Float32Array(Math.min(cap, 4096) * SLICE_ANT_STRIDE);
    this.sliceBuf = new InstancedInterleavedBuffer(this.sliceInst, SLICE_ANT_STRIDE, 1);
    this.sliceBuf.setUsage(DynamicDrawUsage);
    const g = new InstancedBufferGeometry();
    g.index = this.protoSlice.index;
    g.setAttribute('position', this.protoSlice.getAttribute('position'));
    g.setAttribute('iA', new InterleavedBufferAttribute(this.sliceBuf, 4, 0));
    g.setAttribute('iB', new InterleavedBufferAttribute(this.sliceBuf, 4, 4));
    g.instanceCount = 0;
    this.slice = new Mesh(g, this.sliceMat);
    this.slice.frustumCulled = false;
    this.slice.visible = false;
    this.group.add(this.slice);
  }

  /** Show `count` packed surface ants in `band`; the density band draws none. */
  showSurface(count: number, band: AntBand, antScale: number): void {
    this.band = band;
    this.drawn = band === 'density' ? 0 : count;
    (this.mat.uniforms['uAntScale'] as { value: number }).value = antScale;
    (this.sliceMat.uniforms['uAntScale'] as { value: number }).value = antScale;
    const buf = this.buf;
    if (buf === null || this.billboard === null || this.meshAnts === null) return;
    if (this.slice !== null) this.slice.visible = false;
    const n = band === 'density' ? 0 : count;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, n * ANT_STRIDE);
    buf.needsUpdate = true;
    this.billboard.visible = band === 'billboard' && n > 0;
    this.meshAnts.visible = band === 'mesh' && n > 0;
    (this.billboard.geometry as InstancedBufferGeometry).instanceCount = n;
    (this.meshAnts.geometry as InstancedBufferGeometry).instanceCount = n;
  }

  /** Show `count` packed slice ants; the surface draws are hidden. */
  showSlice(
    count: number,
    antScale: number,
    axis: { x: number; y: number },
    normal: { x: number; y: number },
  ): void {
    this.band = 'billboard';
    this.drawn = count;
    if (this.billboard !== null) this.billboard.visible = false;
    if (this.meshAnts !== null) this.meshAnts.visible = false;
    const s = this.slice;
    const buf = this.sliceBuf;
    if (s === null || buf === null) return;
    (this.sliceMat.uniforms['uAxis'] as { value: Vector3 }).value.set(axis.x, -axis.y, 0);
    (this.sliceMat.uniforms['uNormal'] as { value: Vector3 }).value.set(normal.x, -normal.y, 0);
    (this.sliceMat.uniforms['uAntScale'] as { value: number }).value = antScale;
    buf.clearUpdateRanges();
    buf.addUpdateRange(0, count * SLICE_ANT_STRIDE);
    buf.needsUpdate = true;
    s.visible = count > 0;
    (s.geometry as InstancedBufferGeometry).instanceCount = count;
  }

  /** Slice instance capacity. */
  get sliceCapacity(): number {
    return Math.floor(this.sliceInst.length / SLICE_ANT_STRIDE);
  }

  /** War tint: colonies 1..4 use the colony styles (0 = a normal scenario). */
  setWar(colonies: number): void {
    const w = colonies > 0 ? 1 : 0;
    (this.mat.uniforms['uWar'] as { value: number }).value = w;
    (this.sliceMat.uniforms['uWar'] as { value: number }).value = w;
  }

  applyTheme(theme: CanvasTheme): void {
    void theme;
    for (const m of [this.mat, this.sliceMat]) {
      const cls = m.uniforms['uClassCol']!.value as Vector3[];
      hexVec3(COLORS.ant, cls[0] as Vector3);
      hexVec3(COLORS.queenBody, cls[1] as Vector3);
      hexVec3(COLORS.egg, cls[2] as Vector3);
      hexVec3(COLORS.larva, cls[3] as Vector3);
      hexVec3(COLORS.pupa, cls[4] as Vector3);
      hexVec3(COLORS.corpseBody, cls[5] as Vector3);
      const col = m.uniforms['uColony']!.value as Vector3[];
      COLONY_STYLES.forEach((s, i) => hexVec3(s.tint, col[i] as Vector3));
    }
    hexVec3(COLORS.food, this.mat.uniforms['uCrumb']!.value as Vector3);
  }

  private disposeBuffers(): void {
    for (const m of [this.billboard, this.meshAnts, this.slice]) {
      if (m === null) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.billboard = this.meshAnts = this.slice = null;
    this.buf = this.sliceBuf = null;
  }

  dispose(): void {
    this.disposeBuffers();
    this.protoBillboard.dispose();
    this.protoMesh.dispose();
    this.protoSlice.dispose();
    this.mat.dispose();
    this.sliceMat.dispose();
  }
}
