/**
 * The terrain of the 3D view (ADR-012 sections 4.2 to 4.4): one world height texture and one
 * feature texture, chunk tiles at four grid levels displaced in the vertex shader, the water
 * sheets, the pheromone overlay and density heat textures, and the props. The owner (`Renderer3D`)
 * feeds it planes, water and fields and asks it to choose tiles each frame.
 */
import {
  AmbientLight,
  Box3,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Frustum,
  Group,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  NearestFilter,
  RGBAFormat,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  Uint16BufferAttribute,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { TERRAIN_CHUNK_CELLS, type TerrainObject } from '@formicarium/protocol';
import type { CanvasTheme } from '@formicarium/render/tokens';
import {
  COVER_DENSITY,
  COVER_MAX,
  COVER_MESHES,
  buildCover,
  chipSoup,
  coverShown,
  sprigSoup,
  createCoverSet,
  fillCoverTints,
  type CoverSet,
} from './art/ground-cover.ts';
import { tableRing } from './art/block-colors.ts';
import { applyLook } from './art/look.ts';
import { ART_H, ART_W, bakeArtTexture } from './art/soil-texture.ts';
import { buildPropGeometry, createPropMaterial } from './art/prop-geometry.ts';
import { fillPropTints } from './art/prop-tints.ts';
import type { ShadeLookup } from './ant-pack.ts';
import { fillShadeMap, shadowDirection, stampPileShade } from './art/shade-map.ts';
import { SKIRT_CM, TABLE_SHADOW_CM } from './art/terrain-shader.ts';
import { sceneLight } from './art/lighting.ts';
import { TILE_VERTS, type QualityPreset } from './lod.ts';
import { HQ_CM } from './picking.ts';
import { MATRIX_FLOATS, PROP_MESHES, buildProps, countProps, type PropSet } from './props.ts';
import { TABLE_FS, TABLE_VS, TERRAIN_FS, TERRAIN_VS, WATER_FS, WATER_VS } from './shaders.ts';
import { buildTileGrid } from './tile-geometry.ts';
import { createTileSet, selectTiles, type TileSet } from './tiles.ts';
import {
  CELL_CM,
  ENV_CM,
  WATER_STRIDE,
  TerrainPlanes,
  buildWaterInstances,
} from './terrain-planes.ts';

/** Floats per pile of `setPileShade`: x, y, footprint radius, height (cm). */
export const PILE_SHADE_STRIDE = 4;

/** Uniforms shared with the ant and water shaders. */
export interface SharedUniforms {
  uHeight: { value: DataTexture | null };
  uWorld: { value: Vector2 };
  uTexel: { value: Vector2 };
  uCell: { value: number };
  uGain: { value: number };
  uSunDir: { value: Vector3 };
  /** The marks' tint at full ground shade (art/shade-map.ts `markShadeTint`). */
  uMarkShade: { value: Vector3 };
  uClip: { value: Vector4 };
  uClipOn: { value: number };
}

export function makeSharedUniforms(): SharedUniforms {
  return {
    uHeight: { value: null },
    uWorld: { value: new Vector2(1, 1) },
    uTexel: { value: new Vector2(1, 1) },
    uCell: { value: CELL_CM },
    uGain: { value: 3 },
    uSunDir: { value: new Vector3(-0.45, 0.4, 0.8).normalize() },
    uMarkShade: { value: new Vector3(1, 1, 1) },
    uClip: { value: new Vector4(0, 0, 0, 0) },
    uClipOn: { value: 0 },
  };
}

function rgbaTexture(w: number, h: number, data: Uint8Array, linear: boolean): DataTexture {
  const t = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  t.minFilter = t.magFilter = linear ? LinearFilter : NearestFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Tile geometry of one level: instanced over `iOff`. */
function tileGeometry(n: number, offsets: Float32Array): InstancedBufferGeometry {
  const grid = buildTileGrid(n);
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(grid.positions, 3));
  g.setIndex(new Uint16BufferAttribute(grid.indices, 1));
  const off = new InstancedBufferAttribute(offsets, 2);
  off.setUsage(DynamicDrawUsage);
  g.setAttribute('iOff', off);
  g.instanceCount = 0;
  return g;
}

export class TerrainLayer {
  readonly group = new Group();
  readonly shared: SharedUniforms;
  planes: TerrainPlanes | null = null;
  heightTex: DataTexture | null = null;
  private featureTex: DataTexture | null = null;
  private overlayTex: DataTexture | null = null;
  private densityTex: DataTexture | null = null;
  private shadeTex: DataTexture | null = null;
  /** The props' shade alone; the piles are stamped over a copy of it (`composeShade`). */
  private shadeBase = new Uint8Array(0);
  /** The shade bytes as `packAnts` reads them (the texture's own array, one byte per cell). */
  readonly antShade: ShadeLookup = { data: new Uint8Array(0), tw: 0, th: 0, cellCm: CELL_CM };
  private pileShade = new Float32Array(0);
  private pileShadeCount = 0;
  /** The baked soil cut and blotch noise (art/soil-texture.ts): one for the layer's life. */
  private readonly artTex: DataTexture;
  private tableMesh: Mesh | null = null;
  private tileMeshes: Mesh[] = [];
  private tileSet: TileSet = createTileSet(1, 1);
  private chunksX = 1;
  private chunksY = 1;
  private waterMesh: Mesh | null = null;
  private waterBuf: Float32Array | null = null;
  private waterAttr: InstancedBufferAttribute | null = null;
  private propMeshes: InstancedMesh[] = [];
  private propSet: PropSet | null = null;
  private objects: readonly TerrainObject[] = [];
  private readonly terrainMat: ShaderMaterial;
  private readonly waterMat: ShaderMaterial;
  private readonly tableMat: ShaderMaterial;
  private readonly propMats: MeshLambertMaterial[];
  private readonly ambient = new AmbientLight(0xffffff, 1.4);
  private readonly sun = new DirectionalLight(0xffffff, 1.6);
  private readonly frustum = new Frustum();
  private readonly pv = new Matrix4();
  private readonly box = new Box3();
  private readonly bmin = new Vector3();
  private readonly bmax = new Vector3();
  private zMax = 10;
  private theme: CanvasTheme = 'dark';
  private biome = 0;
  private preset: QualityPreset = 'medium';
  private propTints: Float32Array[] = [];
  /** Ground cover (art/ground-cover.ts): made on the first world that has terrain, then reused. */
  private cover: {
    set: CoverSet;
    tints: Float32Array[];
    meshes: InstancedMesh[];
    mats: MeshLambertMaterial[];
  } | null = null;
  private coverOn = true;
  private coverNear = false;
  private readonly propTintCounts: number[] = PROP_MESHES.map(() => 0);
  /** Triangles and draw calls the last frame asked for (tile levels, water, props). */
  tilesDrawn = 0;

  constructor(shared: SharedUniforms) {
    this.shared = shared;
    const palette = Array.from({ length: 19 }, () => new Vector3());
    this.artTex = rgbaTexture(ART_W, ART_H, bakeArtTexture(), true);
    this.artTex.wrapS = this.artTex.wrapT = RepeatWrapping;
    this.terrainMat = new ShaderMaterial({
      vertexShader: TERRAIN_VS,
      fragmentShader: TERRAIN_FS,
      side: DoubleSide,
      uniforms: {
        ...(shared as unknown as Record<string, { value: unknown }>),
        uChunk: { value: TERRAIN_CHUNK_CELLS * CELL_CM },
        uFeature: { value: null },
        uOverlay: { value: null },
        uDensity: { value: null },
        uShade: { value: null },
        uArt: { value: this.artTex },
        uShadeTint: { value: new Vector3(1, 1, 1) },
        uSoilTop: { value: new Vector3() },
        uSoilSub: { value: new Vector3() },
        uSkirt: { value: SKIRT_CM },
        uPalette: { value: palette },
        uGrain: { value: Array.from({ length: 19 }, () => new Vector2()) },
        uDetail: { value: 1 },
        uDetailFar: { value: 600 },
        uEdge: { value: new Vector3() },
        uSun: { value: new Vector3(0.6, 0.6, 0.6) },
        uAmbient: { value: new Vector3(0.55, 0.55, 0.55) },
        uFogColor: { value: new Vector3() },
        uFogDensity: { value: 0.00025 },
        uDensityOn: { value: 0 },
        uCells: { value: new Vector2(1, 1) },
      },
    });
    this.waterMat = new ShaderMaterial({
      vertexShader: WATER_VS,
      fragmentShader: WATER_FS,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        ...(shared as unknown as Record<string, { value: unknown }>),
        uEnvCm: { value: ENV_CM },
        uWaterTint: { value: new Vector3() },
        uWaterDeep: { value: new Vector3() },
        uWaterShore: { value: new Vector3() },
        uFogColor: { value: new Vector3() },
        uFogDensity: { value: 0.00025 },
      },
    });
    this.tableMat = new ShaderMaterial({
      vertexShader: TABLE_VS,
      fragmentShader: TABLE_FS,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uWorld: shared.uWorld,
        uClip: shared.uClip,
        uClipOn: shared.uClipOn,
        uShadow: { value: new Vector3() },
        uShadowCol: { value: new Vector3() },
      },
    });
    this.propMats = PROP_MESHES.map(createPropMaterial);
    this.group.add(this.ambient, this.sun);
    this.applyTheme('dark');
  }

  get overlayTexture(): DataTexture | null {
    return this.overlayTex;
  }
  get densityTexture(): DataTexture | null {
    return this.densityTex;
  }

  /** Install the world planes: textures, tiles and the overlay are (re)built. */
  setPlanes(planes: TerrainPlanes): void {
    this.disposeWorld();
    this.planes = planes;
    const { tw, th } = planes;
    const half = new Uint16Array(tw * th);
    planes.fillHalfHeights(half);
    const h = new DataTexture(half, tw, th, RedFormat, HalfFloatType);
    h.minFilter = h.magFilter = LinearFilter;
    h.wrapS = h.wrapT = ClampToEdgeWrapping;
    h.unpackAlignment = 1;
    h.generateMipmaps = false;
    h.needsUpdate = true;
    this.heightTex = h;
    const f = new DataTexture(planes.feature, tw, th, RedFormat, UnsignedByteType);
    f.minFilter = f.magFilter = NearestFilter;
    f.wrapS = f.wrapT = ClampToEdgeWrapping;
    f.unpackAlignment = 1;
    f.generateMipmaps = false;
    f.needsUpdate = true;
    this.featureTex = f;
    this.overlayTex = rgbaTexture(tw, th, new Uint8Array(tw * th * 4), true);
    const sh = new DataTexture(new Uint8Array(tw * th), tw, th, RedFormat, UnsignedByteType);
    sh.minFilter = sh.magFilter = LinearFilter;
    sh.wrapS = sh.wrapT = ClampToEdgeWrapping;
    sh.unpackAlignment = 1;
    sh.generateMipmaps = false;
    sh.needsUpdate = true;
    this.shadeTex = sh;
    this.shadeBase = new Uint8Array(tw * th);
    this.antShade.data = sh.image.data as Uint8Array;
    this.antShade.tw = tw;
    this.antShade.th = th;
    this.zMax = Math.max(1, (planes.maxHq - planes.minHq) * HQ_CM);
    this.shared.uHeight.value = h;
    this.shared.uWorld.value.set(planes.worldW, planes.worldH);
    this.shared.uTexel.value.set(1 / tw, 1 / th);
    const u = this.terrainMat.uniforms;
    (u['uFeature'] as { value: unknown }).value = f;
    (u['uOverlay'] as { value: unknown }).value = this.overlayTex;
    (u['uShade'] as { value: unknown }).value = sh;
    // the table under the block: a frame a shadow's reach wide round the world, at the block's foot
    const ring = tableRing(planes.worldW, planes.worldH, TABLE_SHADOW_CM * 1.6, -SKIRT_CM);
    const table = new BufferGeometry();
    table.setAttribute('position', new Float32BufferAttribute(ring.positions, 3));
    table.setIndex(ring.index);
    this.tableMesh = new Mesh(table, this.tableMat);
    this.tableMesh.frustumCulled = false;
    this.tableMesh.renderOrder = -1;
    this.group.add(this.tableMesh);
    (u['uCells'] as { value: Vector2 }).value.set(tw, th);
    // tiles: one per 64 x 64 cell chunk
    this.chunksX = Math.ceil(tw / TERRAIN_CHUNK_CELLS);
    this.chunksY = Math.ceil(th / TERRAIN_CHUNK_CELLS);
    this.tileSet = createTileSet(this.chunksX, this.chunksY);
    this.tileMeshes = TILE_VERTS.map((n, lv) => {
      const m = new Mesh(
        tileGeometry(n, this.tileSet.offsets[lv] as Float32Array),
        this.terrainMat,
      );
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    });
    // water
    const envs = planes.ew * planes.eh;
    this.waterBuf = new Float32Array(envs * WATER_STRIDE);
    const quad = new InstancedBufferGeometry();
    quad.setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.waterAttr = new InstancedBufferAttribute(this.waterBuf, WATER_STRIDE);
    this.waterAttr.setUsage(DynamicDrawUsage);
    quad.setAttribute('iWater', this.waterAttr);
    quad.instanceCount = 0;
    this.waterMesh = new Mesh(quad, this.waterMat);
    this.waterMesh.frustumCulled = false;
    this.waterMesh.renderOrder = 2;
    this.group.add(this.waterMesh);
    this.applyTheme(this.theme);
    this.rebuildProps();
    this.rebuildCover();
  }

  /** Whether the world gets ground cover (a flat test world has no feature plane to scatter on). */
  setCoverOn(on: boolean): void {
    this.coverOn = on;
  }

  /** Per frame: the cover is drawn only when the camera is close enough to see it (`coverShown`). */
  setCoverZoom(zoomPxPerCm: number): void {
    const near = coverShown(zoomPxPerCm);
    if (near === this.coverNear) return;
    this.coverNear = near;
    const c = this.cover;
    if (c === null) return;
    for (let k = 0; k < c.meshes.length; k++)
      (c.meshes[k] as InstancedMesh).visible = near && (c.set.counts[k] as number) > 0;
  }

  /** Scatter the ground cover again for the current planes, biome and preset. */
  private rebuildCover(): void {
    const planes = this.planes;
    const density = this.coverOn ? COVER_DENSITY[this.preset] : 0;
    if (planes === null || (this.cover === null && density <= 0)) return;
    if (this.cover === null) {
      const set = createCoverSet();
      const tints = COVER_MESHES.map(() => new Float32Array(COVER_MAX * 3));
      const mats = COVER_MESHES.map(() => createPropMaterial('cards'));
      const meshes = COVER_MESHES.map((kind, k) => {
        const soup = kind === 'sprig' ? sprigSoup() : chipSoup();
        const geo = new BufferGeometry();
        geo.setAttribute('position', new Float32BufferAttribute(soup.p, 3));
        geo.setAttribute('normal', new Float32BufferAttribute(soup.n, 3));
        geo.setAttribute('color', new Float32BufferAttribute(soup.c, 3));
        const mesh = new InstancedMesh(geo, mats[k] as MeshLambertMaterial, COVER_MAX);
        mesh.instanceMatrix = new InstancedBufferAttribute(set.matrices[k] as Float32Array, 16);
        mesh.instanceColor = new InstancedBufferAttribute(tints[k] as Float32Array, 3);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return mesh;
      });
      this.cover = { set, tints, meshes, mats };
    }
    const { set, meshes } = this.cover;
    buildCover(
      planes.feature,
      planes.tw,
      planes.th,
      CELL_CM,
      (tx, ty) => planes.zAt(tx, ty),
      this.biome,
      density,
      set,
    );
    meshes.forEach((mesh, k) => {
      const n = set.counts[k] as number;
      mesh.count = n;
      mesh.visible = n > 0 && this.coverNear;
      mesh.instanceMatrix.needsUpdate = true;
    });
    this.refreshCoverTints();
  }

  private refreshCoverTints(): void {
    const c = this.cover;
    if (c === null) return;
    fillCoverTints(c.set, this.theme, this.biome, c.tints);
    for (const m of c.meshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  /** Water sheets from a `water` message (`waterHq` as the wire carries it). */
  setWater(waterHq: Uint16Array): number {
    const planes = this.planes;
    if (
      planes === null ||
      this.waterBuf === null ||
      this.waterAttr === null ||
      this.waterMesh === null
    )
      return 0;
    const n = buildWaterInstances(planes, waterHq, this.waterBuf);
    this.waterAttr.clearUpdateRanges();
    this.waterAttr.addUpdateRange(0, n * WATER_STRIDE);
    this.waterAttr.needsUpdate = true;
    (this.waterMesh.geometry as InstancedBufferGeometry).instanceCount = n;
    return n;
  }

  setObjects(objects: readonly TerrainObject[]): void {
    this.objects = objects;
    this.rebuildProps();
  }

  private density = 0.5;
  setPropDensity(d: number): void {
    if (d === this.density) return;
    this.density = d;
    this.rebuildProps();
  }

  private rebuildProps(): void {
    for (const m of this.propMeshes) {
      this.group.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.propMeshes = [];
    this.propSet = null;
    const planes = this.planes;
    this.refreshShade();
    if (planes === null || this.objects.length === 0) return;
    const caps = countProps(this.objects, this.biome);
    const set: PropSet = {
      counts: PROP_MESHES.map(() => 0),
      matrices: caps.map((c) => new Float32Array(Math.max(c, 0) * MATRIX_FLOATS)),
    };
    const zAt = (x: number, y: number): number => {
      const tx = Math.min(planes.tw - 1, Math.max(0, Math.floor(x / CELL_CM)));
      const ty = Math.min(planes.th - 1, Math.max(0, Math.floor(y / CELL_CM)));
      return planes.zAt(tx, ty);
    };
    buildProps(this.objects, this.density, zAt, set, this.biome);
    this.propSet = set;
    this.propTints = caps.map((c) => new Float32Array(Math.max(c, 0) * 3));
    PROP_MESHES.forEach((kind, k) => {
      const count = set.counts[k] as number;
      if (count === 0) return;
      const mesh = new InstancedMesh(
        buildPropGeometry(kind),
        this.propMats[k] as MeshLambertMaterial,
        count,
      );
      (mesh.instanceMatrix.array as Float32Array).set(
        (set.matrices[k] as Float32Array).subarray(0, count * MATRIX_FLOATS),
      );
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor = new InstancedBufferAttribute(this.propTints[k] as Float32Array, 3);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.propMeshes.push(mesh);
    });
    this.refreshPropTints();
  }

  /** Rewrite the props' instance colours for the current theme and biome (art/prop-tints.ts). */
  private refreshPropTints(): void {
    if (this.propSet === null) return;
    fillPropTints(
      this.objects,
      this.density,
      this.theme,
      this.biome,
      this.propTints,
      this.propTintCounts,
    );
    for (const m of this.propMeshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  /** Restamp the props' ground shade for the current objects, density and sun (art/shade-map.ts). */
  private refreshShade(): void {
    const planes = this.planes;
    if (this.shadeTex === null || planes === null) return;
    fillShadeMap(
      this.objects,
      this.density,
      sceneLight(this.theme, this.biome, this.preset).sunDir,
      planes.tw,
      planes.th,
      CELL_CM,
      this.shadeBase,
      this.biome,
    );
    this.composeShade();
  }

  /** The shade texture: the props' shade (kept in `shadeBase`) with the food piles stamped over it. */
  private composeShade(): void {
    const t = this.shadeTex;
    const planes = this.planes;
    if (t === null || planes === null) return;
    const out = t.image.data as Uint8Array;
    out.set(this.shadeBase);
    const dir = shadowDirection(sceneLight(this.theme, this.biome, this.preset).sunDir);
    const p = this.pileShade;
    for (let i = 0; i < this.pileShadeCount; i++) {
      const o = i * PILE_SHADE_STRIDE;
      stampPileShade(
        out,
        planes.tw,
        planes.th,
        CELL_CM,
        dir,
        p[o] as number,
        p[o + 1] as number,
        p[o + 2] as number,
        p[o + 3] as number,
      );
    }
    t.needsUpdate = true;
  }

  /**
   * The food piles that throw a ground shade: `count` records of x, y, footprint radius and height
   * (cm, map space) in `piles`. A `world` message arrives often and mostly changes nothing here, so
   * the texture is restamped and uploaded only when a record differs from the last call.
   */
  setPileShade(piles: Float32Array, count: number): void {
    const n = count * PILE_SHADE_STRIDE;
    let same = count === this.pileShadeCount;
    for (let i = 0; same && i < n; i++) same = this.pileShade[i] === piles[i];
    if (same) return;
    if (this.pileShade.length < n) this.pileShade = new Float32Array(n * 2);
    this.pileShade.set(piles.subarray(0, n));
    this.pileShadeCount = count;
    this.composeShade();
  }

  /** Prop instances drawn (all kinds). */
  get propCount(): number {
    return this.propSet === null ? 0 : this.propSet.counts.reduce((a, b) => a + b, 0);
  }

  applyTheme(theme: CanvasTheme): void {
    this.theme = theme;
    this.applyArt();
  }

  /** Biome index (`BIOME_IDS`) whose palette and light the terrain uses. */
  setBiome(biome: number): void {
    if (biome === this.biome) return;
    this.biome = biome;
    // the meshes of some objects are the biome's (potted plants), and so is the sun's height
    this.rebuildProps();
    this.rebuildCover();
    this.applyArt();
  }

  /** Quality preset of the light and terrain detail. */
  setPreset(preset: QualityPreset): void {
    if (preset === this.preset) return;
    this.preset = preset;
    this.rebuildCover();
    this.applyArt();
  }

  private applyArt(): void {
    applyLook(
      {
        terrain: this.terrainMat.uniforms,
        water: this.waterMat.uniforms,
        table: this.tableMat.uniforms,
        sunDir: this.shared.uSunDir.value,
        markShade: this.shared.uMarkShade.value,
        ambient: this.ambient,
        sun: this.sun,
      },
      this.theme,
      this.biome,
      this.preset,
    );
    this.refreshPropTints();
    this.refreshCoverTints();
  }

  /** Fog thickness (per cm of view depth). */
  setFog(density: number): void {
    (this.terrainMat.uniforms['uFogDensity'] as { value: number }).value = density;
    (this.waterMat.uniforms['uFogDensity'] as { value: number }).value = density;
  }

  /** The heat texture of the far band: `rgba` is the `DensityGrid` buffer, cols x rows texels. */
  setDensity(cols: number, rows: number, rgba: Uint8Array): void {
    if (
      this.densityTex === null ||
      this.densityTex.image.width !== cols ||
      this.densityTex.image.height !== rows
    ) {
      this.densityTex?.dispose();
      this.densityTex = rgbaTexture(cols, rows, rgba, true);
      (this.terrainMat.uniforms['uDensity'] as { value: unknown }).value = this.densityTex;
    }
  }

  densityOn(on: boolean, upload: boolean): void {
    (this.terrainMat.uniforms['uDensityOn'] as { value: number }).value = on ? 1 : 0;
    if (on && upload && this.densityTex !== null) this.densityTex.needsUpdate = true;
  }

  /** Copy one overlay chunk (64 x 64 RGBA) into the world overlay texture, as row updates. */
  writeOverlayChunk(cx: number, cy: number, rgba: Uint8Array): void {
    const t = this.overlayTex;
    const planes = this.planes;
    if (t === null || planes === null) return;
    const data = t.image.data as Uint8Array;
    const x0 = cx * TERRAIN_CHUNK_CELLS;
    const y0 = cy * TERRAIN_CHUNK_CELLS;
    if (x0 >= planes.tw || y0 >= planes.th) return;
    const w = Math.min(TERRAIN_CHUNK_CELLS, planes.tw - x0);
    const h = Math.min(TERRAIN_CHUNK_CELLS, planes.th - y0);
    for (let y = 0; y < h; y++) {
      const dst = ((y0 + y) * planes.tw + x0) * 4;
      data.set(
        rgba.subarray(y * TERRAIN_CHUNK_CELLS * 4, y * TERRAIN_CHUNK_CELLS * 4 + w * 4),
        dst,
      );
      t.addUpdateRange(dst, w * 4);
    }
    t.needsUpdate = true;
  }

  setClip(plane: readonly [number, number, number, number] | null): void {
    const s = this.shared;
    if (plane === null) s.uClipOn.value = 0;
    else {
      s.uClip.value.set(plane[0], plane[1], plane[2], plane[3]);
      s.uClipOn.value = 1;
    }
  }

  /** Choose tiles for the camera. `projView` = projection x view. */
  updateTiles(
    projView: Matrix4,
    eye: { x: number; y: number; z: number },
    preset: QualityPreset,
  ): void {
    const planes = this.planes;
    if (planes === null) return;
    this.pv.copy(projView);
    this.frustum.setFromProjectionMatrix(this.pv);
    const { bmin, bmax, box, frustum, zMax } = this;
    const visible = (x0: number, y0: number, x1: number, y1: number): boolean => {
      bmin.set(x0, -Math.min(y1, planes.worldH), -SKIRT_CM - 1);
      bmax.set(Math.min(x1, planes.worldW), -y0, zMax + 4);
      box.set(bmin, bmax);
      return frustum.intersectsBox(box);
    };
    selectTiles(
      this.chunksX,
      this.chunksY,
      TERRAIN_CHUNK_CELLS * CELL_CM,
      eye,
      preset,
      visible,
      this.tileSet,
    );
    let n = 0;
    for (let lv = 0; lv < 4; lv++) {
      const c = this.tileSet.counts[lv] as number;
      const geo = (this.tileMeshes[lv] as Mesh).geometry as InstancedBufferGeometry;
      geo.instanceCount = c;
      const attr = geo.getAttribute('iOff') as InstancedBufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, c * 2);
      attr.needsUpdate = true;
      n += c;
    }
    this.tilesDrawn = n;
  }

  /** Tiles per grid level of the last frame. */
  get tileCounts(): number[] {
    return Array.from(this.tileSet.counts);
  }

  private disposeWorld(): void {
    for (const m of this.tileMeshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.tileMeshes = [];
    if (this.waterMesh !== null) {
      this.group.remove(this.waterMesh);
      this.waterMesh.geometry.dispose();
      this.waterMesh = null;
    }
    for (const m of this.propMeshes) {
      this.group.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.propMeshes = [];
    if (this.tableMesh !== null) {
      this.group.remove(this.tableMesh);
      this.tableMesh.geometry.dispose();
      this.tableMesh = null;
    }
    this.heightTex?.dispose();
    this.featureTex?.dispose();
    this.overlayTex?.dispose();
    this.shadeTex?.dispose();
    this.heightTex = this.featureTex = this.overlayTex = this.shadeTex = null;
  }

  dispose(): void {
    this.disposeWorld();
    this.densityTex?.dispose();
    this.artTex.dispose();
    this.terrainMat.dispose();
    this.waterMat.dispose();
    this.tableMat.dispose();
    if (this.cover !== null) {
      for (const m of this.cover.meshes) {
        this.group.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
      for (const m of this.cover.mats) m.dispose();
      this.cover = null;
    }
    for (const m of this.propMats) m.dispose();
  }
}

export type { BufferGeometry };
