/**
 * Nests (ADR-008 section b): one flat rectangular chamber per colony on its own layer
 * (`layer = 2 + nestIndex`), in the side-view frame of the future cross-section (pu, origin at
 * the chamber's top-left, y down). Up to 8 non-overlapping rectangular zones; a precomputed grid
 * over 1 cm cells makes a zone lookup one array read. One portal on the top edge links the
 * chamber to the surface entrance, and ants cross it by a deterministic teleport that resets the
 * home vector (relative to the entrance on the surface, to the portal in the nest).
 *
 * The table is part of the state hash (section NESTS). The zone grid is derived and not hashed.
 */
import { ZoneKind } from '@formicarium/protocol';
import type { StateHasher } from './hash.ts';
import type { HashLayerDef } from './spatial-hash.ts';
import type { HashSection } from './sim.ts';
import { HashTag } from './sim.ts';
import type { AntColumns } from './store.ts';
import { amount64Words, MAX_COLONIES, type WorldTables } from './world.ts';

export const MAX_NESTS = MAX_COLONIES;
export const NEST_ZONES = 8;
/** Layer 0 is the surface, 1 is reserved for indoor, nests start here. */
export const FIRST_NEST_LAYER = 2;
/** Words one nest writes into the NESTS hash section. */
export const NEST_HASH_WORDS = 8 + NEST_ZONES * 5 + 2 + 4;

/** Heading (binary angle) pointing down in the side view. */
export const HEADING_DOWN = 16_384;
/** The zone grid has 1 cm cells (`1 << ZONE_CELL_SHIFT` pu). */
export const ZONE_CELL_SHIFT = 8;

const ZONE_KINDS: ReadonlySet<number> = new Set([
  ZoneKind.QUEEN,
  ZoneKind.BROOD,
  ZoneKind.STORE,
  ZoneKind.ENTRY,
  ZoneKind.PUPA,
  ZoneKind.GUARD,
]);

export interface NestZoneDef {
  /** `ZoneKind` (not MIDDEN, which is a surface point). */
  kind: number;
  /** Half-open rectangle `[x0, x1) x [y0, y1)` in chamber pu. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Geometry of one nest, in pu. */
export interface NestDef {
  colony: number;
  /** Index into the world's entrances. */
  entrance: number;
  widthPu: number;
  heightPu: number;
  /** Portal x on the top edge of the chamber (`portalY` is 0). */
  portalXPu: number;
  /** Midden offset from the entrance, surface pu. */
  middenOffsetXPu: number;
  middenOffsetYPu: number;
  zones: readonly NestZoneDef[];
}

/** Columns that a crossing writes. */
export type CrossColumns = Pick<
  AntColumns,
  'layer' | 'posX' | 'posY' | 'heading' | 'homeX' | 'homeY'
>;

export class NestTable {
  count = 0;
  readonly layer = new Uint8Array(MAX_NESTS);
  readonly colony = new Uint8Array(MAX_NESTS);
  /** Index into the world's entrances. */
  readonly entrance = new Uint8Array(MAX_NESTS);
  readonly widthPu = new Int32Array(MAX_NESTS);
  readonly heightPu = new Int32Array(MAX_NESTS);
  readonly portalX = new Int32Array(MAX_NESTS);
  /** Always 0 (the top edge); kept as a column so the hash covers it. */
  readonly portalY = new Int32Array(MAX_NESTS);
  /** Midden point on the surface, pu. */
  readonly middenX = new Int32Array(MAX_NESTS);
  readonly middenY = new Int32Array(MAX_NESTS);
  readonly zoneCount = new Uint8Array(MAX_NESTS);
  /** Zone `z` of nest `n` is at index `n * NEST_ZONES + z`. */
  readonly zoneKind = new Uint8Array(MAX_NESTS * NEST_ZONES);
  readonly zoneX0 = new Int32Array(MAX_NESTS * NEST_ZONES);
  readonly zoneY0 = new Int32Array(MAX_NESTS * NEST_ZONES);
  readonly zoneX1 = new Int32Array(MAX_NESTS * NEST_ZONES);
  readonly zoneY1 = new Int32Array(MAX_NESTS * NEST_ZONES);
  /** Nest food stores in ng (Amount64). */
  readonly storeSugar = new Float64Array(MAX_NESTS);
  readonly storePrey = new Float64Array(MAX_NESTS);

  readonly #world: WorldTables;
  /** Per nest: zone kind of each 1 cm cell (derived from the zones, not hashed). */
  readonly #grid: Uint8Array[] = [];
  readonly #gridW = new Int32Array(MAX_NESTS);

  constructor(world: WorldTables) {
    this.#world = world;
  }

  /** Add a nest; returns its index. Throws on bad geometry (validate scenarios at load). */
  add(def: NestDef): number {
    const n = this.count;
    if (n >= MAX_NESTS) throw new Error(`at most ${MAX_NESTS} nests`);
    const w = this.#world;
    if (
      !Number.isInteger(def.widthPu) ||
      !Number.isInteger(def.heightPu) ||
      def.widthPu < 1 ||
      def.heightPu < 1
    )
      throw new Error('chamber size must be positive integers (pu)');
    if (!Number.isInteger(def.portalXPu) || def.portalXPu < 0 || def.portalXPu >= def.widthPu)
      throw new Error('portal must lie on the top edge of the chamber');
    if (!Number.isInteger(def.entrance) || def.entrance < 0 || def.entrance >= w.entranceCount)
      throw new Error(`entrance ${def.entrance} does not exist`);
    if (def.zones.length > NEST_ZONES) throw new Error(`at most ${NEST_ZONES} zones per nest`);
    for (let a = 0; a < def.zones.length; a++) {
      const z = def.zones[a] as NestZoneDef;
      if (!ZONE_KINDS.has(z.kind)) throw new Error(`zone kind ${z.kind} is not a chamber zone`);
      if (z.x0 >= z.x1 || z.y0 >= z.y1) throw new Error('zone rectangle is empty');
      if (z.x0 < 0 || z.y0 < 0 || z.x1 > def.widthPu || z.y1 > def.heightPu)
        throw new Error('zone must lie inside the chamber');
      for (let b = 0; b < a; b++) {
        const o = def.zones[b] as NestZoneDef;
        if (z.x0 < o.x1 && o.x0 < z.x1 && z.y0 < o.y1 && o.y0 < z.y1)
          throw new Error(`zones ${b} and ${a} overlap`);
      }
    }
    this.layer[n] = FIRST_NEST_LAYER + n;
    this.colony[n] = def.colony;
    this.entrance[n] = def.entrance;
    this.widthPu[n] = def.widthPu;
    this.heightPu[n] = def.heightPu;
    this.portalX[n] = def.portalXPu;
    this.portalY[n] = 0;
    this.middenX[n] = (w.entranceX[def.entrance] as number) + def.middenOffsetXPu;
    this.middenY[n] = (w.entranceY[def.entrance] as number) + def.middenOffsetYPu;
    this.zoneCount[n] = def.zones.length;
    for (let z = 0; z < def.zones.length; z++) {
      const zd = def.zones[z] as NestZoneDef;
      const at = n * NEST_ZONES + z;
      this.zoneKind[at] = zd.kind;
      this.zoneX0[at] = zd.x0;
      this.zoneY0[at] = zd.y0;
      this.zoneX1[at] = zd.x1;
      this.zoneY1[at] = zd.y1;
    }
    this.#buildGrid(n);
    this.count = n + 1;
    return n;
  }

  /** Nest index of a layer id, or -1 (the surface, indoor and unused layers). */
  nestOfLayer(layer: number): number {
    const n = layer - FIRST_NEST_LAYER;
    return n >= 0 && n < this.count ? n : -1;
  }

  /** Nest index of a colony (the first one), or -1. */
  nestOfColony(colony: number): number {
    for (let n = 0; n < this.count; n++) if (this.colony[n] === colony) return n;
    return -1;
  }

  /** Bucket grids to give `LayeredSpatialHash`: the surface, then one chamber per nest. */
  hashLayers(surfaceWidthPu: number, surfaceHeightPu: number): HashLayerDef[] {
    const out: HashLayerDef[] = [{ layer: 0, widthPu: surfaceWidthPu, heightPu: surfaceHeightPu }];
    for (let n = 0; n < this.count; n++)
      out.push({
        layer: this.layer[n] as number,
        widthPu: this.widthPu[n] as number,
        heightPu: this.heightPu[n] as number,
      });
    return out;
  }

  /**
   * Zone kind at a chamber point: 0 (`GENERAL`) in no zone, -1 outside the chamber. One grid
   * read. Zones are rasterised on a 1 cm grid by the cell centre, so a zone edge snaps to whole
   * centimetres (scenario data is in cm). ADR-008 says 4 cm buckets; the shipped zones are 2 cm
   * aligned, so the grid is finer.
   */
  zoneAt(nest: number, xPu: number, yPu: number): number {
    if (
      xPu < 0 ||
      yPu < 0 ||
      xPu >= (this.widthPu[nest] as number) ||
      yPu >= (this.heightPu[nest] as number)
    )
      return -1;
    const gw = this.#gridW[nest] as number;
    return (this.#grid[nest] as Uint8Array)[
      (yPu >> ZONE_CELL_SHIFT) * gw + (xPu >> ZONE_CELL_SHIFT)
    ] as number;
  }

  /** Index (0..7) of the first zone of `kind` in a nest, or -1. */
  zoneIndexOfKind(nest: number, kind: number): number {
    const base = nest * NEST_ZONES;
    for (let z = 0, zc = this.zoneCount[nest] as number; z < zc; z++)
      if (this.zoneKind[base + z] === kind) return z;
    return -1;
  }

  /** M1 treats PUPA as BROOD and GUARD as ENTRY (ADR-008 section b.1). */
  zoneKindM1(kind: number): number {
    return kind === ZoneKind.PUPA
      ? ZoneKind.BROOD
      : kind === ZoneKind.GUARD
        ? ZoneKind.ENTRY
        : kind;
  }

  /** Centre of the first zone of `kind` into `out[0..1]`; false when the nest has none. */
  zoneCentre(nest: number, kind: number, out: Int32Array): boolean {
    const z = this.zoneIndexOfKind(nest, kind);
    if (z < 0) return false;
    const at = nest * NEST_ZONES + z;
    out[0] = ((this.zoneX0[at] as number) + (this.zoneX1[at] as number)) >> 1;
    out[1] = ((this.zoneY0[at] as number) + (this.zoneY1[at] as number)) >> 1;
    return true;
  }

  /**
   * A point inside the first zone of `kind`, chosen by a 32-bit word (low half scales x, high
   * half y), into `out[0..1]`; false when the nest has no such zone.
   */
  pointInZone(nest: number, kind: number, word: number, out: Int32Array): boolean {
    const z = this.zoneIndexOfKind(nest, kind);
    if (z < 0) return false;
    const at = nest * NEST_ZONES + z;
    const x0 = this.zoneX0[at] as number;
    const y0 = this.zoneY0[at] as number;
    out[0] = x0 + Math.floor(((word & 0xffff) * ((this.zoneX1[at] as number) - x0)) / 65_536);
    out[1] = y0 + Math.floor(((word >>> 16) * ((this.zoneY1[at] as number) - y0)) / 65_536);
    return true;
  }

  /** `pointInZone` of the word `hi << 16 | lo` (halves are small integers, so no heap number). */
  pointInZoneHalves(nest: number, kind: number, lo: number, hi: number, out: Int32Array): boolean {
    const z = this.zoneIndexOfKind(nest, kind);
    if (z < 0) return false;
    const at = nest * NEST_ZONES + z;
    const x0 = this.zoneX0[at] as number;
    const y0 = this.zoneY0[at] as number;
    out[0] = x0 + Math.floor((lo * ((this.zoneX1[at] as number) - x0)) / 65_536);
    out[1] = y0 + Math.floor((hi * ((this.zoneY1[at] as number) - y0)) / 65_536);
    return true;
  }

  /** `pointInChamber` of the word `hi << 16 | lo`. */
  pointInChamberHalves(nest: number, lo: number, hi: number, out: Int32Array): void {
    out[0] = Math.floor((lo * (this.widthPu[nest] as number)) / 65_536);
    out[1] = Math.floor((hi * (this.heightPu[nest] as number)) / 65_536);
  }

  /** A point anywhere in the chamber chosen by a 32-bit word (low half scales x, high half y). */
  pointInChamber(nest: number, word: number, out: Int32Array): void {
    out[0] = Math.floor(((word & 0xffff) * (this.widthPu[nest] as number)) / 65_536);
    out[1] = Math.floor(((word >>> 16) * (this.heightPu[nest] as number)) / 65_536);
  }

  /** True when a surface position is within `radiusPu` of the nest's entrance. */
  nearEntrance(nest: number, xPu: number, yPu: number, radiusPu: number): boolean {
    const e = this.entrance[nest] as number;
    const dx = xPu - (this.#world.entranceX[e] as number);
    const dy = yPu - (this.#world.entranceY[e] as number);
    return dx * dx + dy * dy <= radiusPu * radiusPu;
  }

  /** True when a chamber position is within `radiusPu` of the portal. */
  nearPortal(nest: number, xPu: number, yPu: number, radiusPu: number): boolean {
    const dx = xPu - (this.portalX[nest] as number);
    const dy = yPu - (this.portalY[nest] as number);
    return dx * dx + dy * dy <= radiusPu * radiusPu;
  }

  /**
   * Surface -> nest. The ant lands `radiusPu` below the portal (kept inside a short chamber),
   * facing down, with its home vector reset to `portal - position`. Task, carried load and
   * everything else are the caller's business. No randomness.
   */
  crossToNest(nest: number, c: CrossColumns, i: number, radiusPu: number): void {
    const px = this.portalX[nest] as number;
    const py = this.portalY[nest] as number;
    const h = this.heightPu[nest] as number;
    const y = py + radiusPu < h ? py + radiusPu : h - 1;
    c.layer[i] = this.layer[nest] as number;
    c.posX[i] = px;
    c.posY[i] = y;
    c.heading[i] = HEADING_DOWN;
    c.homeX[i] = 0;
    c.homeY[i] = py - y;
  }

  /** Nest -> surface: onto the entrance point, home vector zero, heading kept. */
  crossToSurface(nest: number, c: CrossColumns, i: number): void {
    const e = this.entrance[nest] as number;
    c.layer[i] = 0;
    c.posX[i] = this.#world.entranceX[e] as number;
    c.posY[i] = this.#world.entranceY[e] as number;
    c.homeX[i] = 0;
    c.homeY[i] = 0;
  }

  /**
   * Chamber walls: clamp `p = [x, y, heading]` into the chamber and reflect the heading, as the
   * world edge does on the surface (ADR-008 section b.2).
   */
  clampToChamber(nest: number, p: Int32Array): void {
    const maxX = (this.widthPu[nest] as number) - 1;
    const maxY = (this.heightPu[nest] as number) - 1;
    let x = p[0] as number;
    let y = p[1] as number;
    let h = p[2] as number;
    if (x < 0) {
      x = 0;
      h = (32_768 - h) & 0xffff;
    } else if (x > maxX) {
      x = maxX;
      h = (32_768 - h) & 0xffff;
    }
    if (y < 0) {
      y = 0;
      h = (65_536 - h) & 0xffff;
    } else if (y > maxY) {
      y = maxY;
      h = (65_536 - h) & 0xffff;
    }
    p[0] = x;
    p[1] = y;
    p[2] = h;
  }

  #buildGrid(n: number): void {
    const gw = ((this.widthPu[n] as number) + (1 << ZONE_CELL_SHIFT) - 1) >> ZONE_CELL_SHIFT;
    const gh = ((this.heightPu[n] as number) + (1 << ZONE_CELL_SHIFT) - 1) >> ZONE_CELL_SHIFT;
    const grid = new Uint8Array(gw * gh);
    const half = 1 << (ZONE_CELL_SHIFT - 1);
    const base = n * NEST_ZONES;
    for (let by = 0; by < gh; by++) {
      const y = Math.min((by << ZONE_CELL_SHIFT) + half, (this.heightPu[n] as number) - 1);
      for (let bx = 0; bx < gw; bx++) {
        const x = Math.min((bx << ZONE_CELL_SHIFT) + half, (this.widthPu[n] as number) - 1);
        let kind = 0;
        for (let z = 0, zc = this.zoneCount[n] as number; z < zc; z++) {
          const at = base + z;
          if (
            x >= (this.zoneX0[at] as number) &&
            x < (this.zoneX1[at] as number) &&
            y >= (this.zoneY0[at] as number) &&
            y < (this.zoneY1[at] as number)
          ) {
            kind = this.zoneKind[at] as number;
            break;
          }
        }
        grid[by * gw + bx] = kind;
      }
    }
    this.#grid[n] = grid;
    this.#gridW[n] = gw;
  }
}

/** Hash section NESTS (tag 6): static geometry, zones, midden and the two stores per nest. */
export function nestsSection(t: NestTable): HashSection {
  return {
    tag: HashTag.NESTS,
    wordCount: () => 1 + t.count * NEST_HASH_WORDS,
    write(h: StateHasher) {
      h.word(t.count);
      for (let n = 0; n < t.count; n++) {
        h.word(t.layer[n] as number);
        h.word(t.colony[n] as number);
        h.word(t.entrance[n] as number);
        h.word(t.portalX[n] as number);
        h.word(t.portalY[n] as number);
        h.word(t.widthPu[n] as number);
        h.word(t.heightPu[n] as number);
        h.word(t.zoneCount[n] as number);
        for (let z = 0; z < NEST_ZONES; z++) {
          const at = n * NEST_ZONES + z;
          h.word(t.zoneKind[at] as number);
          h.word(t.zoneX0[at] as number);
          h.word(t.zoneY0[at] as number);
          h.word(t.zoneX1[at] as number);
          h.word(t.zoneY1[at] as number);
        }
        h.word(t.middenX[n] as number);
        h.word(t.middenY[n] as number);
        amount64Words(h, t.storeSugar[n] as number);
        amount64Words(h, t.storePrey[n] as number);
      }
    },
  };
}
