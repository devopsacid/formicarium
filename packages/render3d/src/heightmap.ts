/** Deterministic value-noise height map for the spike (stand-in for the ADR-012 terrain planes). */
function hash2(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** `n` x `n` heights in cm (row-major, y rows), 0..maxCm. */
export function makeHeights(n: number, maxCm: number, seed: number): Float32Array {
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n;
      const v = y / n;
      const h =
        0.6 * valueNoise(u * 4, v * 4, seed) +
        0.3 * valueNoise(u * 12, v * 12, seed + 1) +
        0.1 * valueNoise(u * 40, v * 40, seed + 2);
      out[y * n + x] = h * maxCm;
    }
  }
  return out;
}

/** An `n` x `n` R8 overlay of soft pheromone-like blobs. */
export function makeOverlay(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = valueNoise((x / n) * 9, (y / n) * 9, seed);
      out[y * n + x] = v > 0.62 ? Math.min(255, Math.round((v - 0.62) * 255 * 3.2)) : 0;
    }
  }
  return out;
}
