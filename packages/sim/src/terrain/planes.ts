/**
 * The terrain planes (ADR-012 2.2): dense planes on the 2 cm terrain grid and on the 16 cm
 * environment grid, all allocated at load. Height and feature (the static planes), the derived
 * gradients and environment summaries, and the dynamic water plane (hashed and saved).
 */
import { MAX_TERRAIN_OBJECTS, OBJECT_WORDS } from './constants.ts';

export class TerrainPlanes {
  /** Terrain grid size in cells. */
  readonly tw: number;
  readonly th: number;
  /** Environment grid size in cells. */
  readonly ew: number;
  readonly eh: number;
  /** Ground height at the cell centre, hq (a quarter mm). Static. */
  readonly heightHq: Uint16Array;
  /** Feature kind id (surfaces.json). Static. */
  readonly feature: Uint8Array;
  /** Uphill grade per axis, `gradQ6` (rise over run x 64, clamped to +-127). Derived. */
  readonly gradX: Int8Array;
  readonly gradY: Int8Array;
  /** Mean `heightHq` of the environment cell. Derived. */
  readonly groundHq: Uint16Array;
  /** Most common feature kind of the environment cell (lowest id on a tie). Derived. */
  readonly dominant: Uint8Array;
  /** Shade cover of the kinds, mean over the cell, 0..255. Derived (M3.1). */
  readonly coverQ8: Uint8Array;
  /** Surface heat offset of the kinds in 1/8 C, mean over the cell. Derived (M3.1). */
  readonly heatQ8: Uint8Array;
  /** Canopy shade fraction at the cell centre, 0..255 (G2). Derived (M3.1). */
  readonly canopyQ8: Uint8Array;
  /** Water depth above `groundHq`, hq. Hashed and saved. */
  readonly waterHq: Uint16Array;
  /** Object list: `OBJECT_WORDS` words each (kind, x, y, x2, y2, radiusPu, heightHq, variant). */
  readonly objects: Int32Array;
  objectCount = 0;
  /** True when some feature kind in the world blocks movement. */
  hasBlocking = false;
  /** Digest of `heightHq` and `feature` (murmur3 lanes A and B). */
  digestA = 0;
  digestB = 0;

  constructor(tw: number, th: number) {
    this.tw = tw;
    this.th = th;
    this.ew = Math.ceil(tw / 8);
    this.eh = Math.ceil(th / 8);
    const n = tw * th;
    // one buffer for the two digested planes: height first, then feature at a 4-byte offset
    const heightBytes = (n * 2 + 3) & ~3;
    const buf = new ArrayBuffer(heightBytes + ((n + 3) & ~3));
    this.heightHq = new Uint16Array(buf, 0, n);
    this.feature = new Uint8Array(buf, heightBytes, n);
    this.gradX = new Int8Array(n);
    this.gradY = new Int8Array(n);
    const e = this.ew * this.eh;
    this.groundHq = new Uint16Array(e);
    this.dominant = new Uint8Array(e);
    this.coverQ8 = new Uint8Array(e);
    this.heatQ8 = new Uint8Array(e);
    this.canopyQ8 = new Uint8Array(e);
    this.waterHq = new Uint16Array(e);
    this.objects = new Int32Array(MAX_TERRAIN_OBJECTS * OBJECT_WORDS);
    this.#buf = buf;
    this.#heightBytes = heightBytes;
  }

  readonly #buf: ArrayBuffer;
  readonly #heightBytes: number;

  /** The buffer behind `heightHq` and `feature` and the byte offsets of the two planes. */
  digestSource(): {
    buffer: ArrayBuffer;
    featureOffset: number;
    heightBytes: number;
    featureBytes: number;
  } {
    return {
      buffer: this.#buf,
      featureOffset: this.#heightBytes,
      heightBytes: this.heightHq.length * 2,
      featureBytes: this.feature.length,
    };
  }
}
