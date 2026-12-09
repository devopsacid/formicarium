/**
 * Offline generator for the committed lookup tables (ADR-002 section 4).
 *
 * Everything is computed with BigInt fixed point (96 fractional bits), so the result does not
 * depend on any engine's Math.cos/atan/exp. Every value is checked to lie at least 2^-40 away
 * from a rounding boundary; since a host libm is accurate to about 2^-52, that proves any
 * engine would round to the same integer. The generator aborts otherwise.
 *
 * Run: `pnpm gen:tables` (writes packages/sim/src/generated/tables.ts) or
 * `pnpm gen:tables --check` (exits 1 if the committed file differs).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FRAC = 96n;
const ONE = 1n << FRAC;
const BOUNDARY_GUARD = ONE >> 40n; // 2^-40 in fixed point

/** pi to 40 decimals (error < 1e-40 < 2^-132). */
const PI_DIGITS = 31415926535897932384626433832795028841971n;
const PI = (PI_DIGITS * ONE) / 10n ** 40n;

const fmul = (a: bigint, b: bigint): bigint => (a * b) >> FRAC;
const fdiv = (a: bigint, b: bigint): bigint => (a << FRAC) / b;

/** floor(sqrt(n)) for n >= 0 by Newton iteration. */
function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}
const fsqrt = (a: bigint): bigint => isqrt(a << FRAC);

/** cos(x) for 0 <= x <= pi/2 (fixed point) by Taylor series. */
function cosTaylor(x: bigint): bigint {
  const x2 = fmul(x, x);
  let term = ONE;
  let sum = ONE;
  for (let n = 1n; term !== 0n; n++) {
    term = fmul(term, x2) / ((2n * n - 1n) * (2n * n));
    sum += n % 2n === 1n ? -term : term;
  }
  return sum;
}

/** atan(x) for 0 <= x <= 1 (fixed point) by five argument halvings and Taylor series. */
function atanFixed(x0: bigint): bigint {
  let x = x0;
  for (let h = 0; h < 5; h++) x = fdiv(x, ONE + fsqrt(ONE + fmul(x, x)));
  const x2 = fmul(x, x);
  let power = x;
  let sum = x;
  for (let n = 1n; power !== 0n; n++) {
    power = fmul(power, x2);
    const term = power / (2n * n + 1n);
    sum += n % 2n === 1n ? -term : term;
  }
  return sum << 5n;
}

/** e^t for t >= 0 (fixed point): Taylor series on t/1024, then ten squarings. */
function expPositive(t: bigint): bigint {
  const r = t >> 10n;
  let term = ONE;
  let sum = ONE;
  for (let n = 1n; term !== 0n; n++) {
    term = fmul(term, r) / n;
    sum += term;
  }
  for (let s = 0; s < 10; s++) sum = fmul(sum, sum);
  return sum;
}

/** Round a fixed-point value to the nearest integer; abort if it is too close to a .5 boundary. */
function roundChecked(value: bigint, label: string): number {
  const whole = value >> FRAC; // floor, also for negative values
  const frac = value - (whole << FRAC);
  const half = ONE >> 1n;
  const dist = frac > half ? frac - half : half - frac;
  if (dist < BOUNDARY_GUARD) throw new Error(`${label}: within 2^-40 of a rounding boundary`);
  return Number(frac >= half ? whole + 1n : whole);
}

export interface Tables {
  cosQ14: Int16Array;
  atanBam: Uint16Array;
  sigmoidQ16: Uint32Array;
  /** 65536 * (1 - exp(-z / 12)) by whole cm z = 0..200 (ADR-006 section 10.2, damping depth 12 cm). */
  depthCurveQ16: Uint32Array;
}

export function generateTables(): Tables {
  const cosQ14 = new Int16Array(4096);
  for (let i = 0; i < 4096; i++) {
    // Reduce to the first quadrant by exact index symmetry.
    let k = i;
    if (k > 2048) k = 4096 - k;
    let sign = 1n;
    if (k > 1024) {
      k = 2048 - k;
      sign = -1n;
    }
    const c = cosTaylor((PI * BigInt(k)) / 2048n);
    cosQ14[i] = roundChecked(sign * c * 16384n, `COS_Q14[${i}]`);
  }
  const atanBam = new Uint16Array(1025);
  for (let i = 0; i <= 1024; i++) {
    const a = atanFixed((BigInt(i) << FRAC) / 1024n);
    // turns = atan / (2 pi); BAM = 65536 * turns
    atanBam[i] = roundChecked(fdiv(a * 32768n, PI), `ATAN_BAM[${i}]`);
  }
  const sigmoidQ16 = new Uint32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const xAbs = (BigInt(Math.abs(i - 512)) << FRAC) / 64n;
    const e = expPositive(xAbs); // e^|x|
    // x >= 0: 1 / (1 + e^-x) = e / (e + 1); x < 0: 1 / (1 + e^|x|)
    const s = i >= 512 ? fdiv(e, e + ONE) : fdiv(ONE, ONE + e);
    sigmoidQ16[i] = roundChecked(s * 65536n, `SIGMOID_Q16[${i}]`);
  }
  // ADR-006 section 10.2 / design m2-nest-numbers 5.1: the daily damping depth is
  // `tuning.climate.dailyDampingDepthCm` = 12 (a test pins the data value to this constant)
  const depthCurveQ16 = new Uint32Array(201);
  for (let z = 0; z <= 200; z++) {
    const e = expPositive((BigInt(z) << FRAC) / 12n); // e^(z/12)
    depthCurveQ16[z] = roundChecked(fdiv(e - ONE, e) * 65536n, `DEPTH_CURVE_Q16[${z}]`);
  }
  return { cosQ14, atanBam, sigmoidQ16, depthCurveQ16 };
}

/** MurmurHash3_x86_32 over bytes (independent copy; packages/sim has its own, tests compare). */
export function murmur3Bytes(bytes: Uint8Array, seed: number): number {
  let h = seed | 0;
  const n = bytes.length;
  const blocks = n >> 2;
  const b = (i: number): number => bytes[i] ?? 0;
  for (let i = 0; i < blocks; i++) {
    const o = i << 2;
    let k = b(o) | (b(o + 1) << 8) | (b(o + 2) << 16) | (b(o + 3) << 24);
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  const tail = blocks << 2;
  let k1 = 0;
  const rem = n & 3;
  if (rem === 3) k1 ^= b(tail + 2) << 16;
  if (rem >= 2) k1 ^= b(tail + 1) << 8;
  if (rem >= 1) {
    k1 ^= b(tail);
    k1 = Math.imul(k1, 0xcc9e2d51);
    k1 = (k1 << 15) | (k1 >>> 17);
    k1 = Math.imul(k1, 0x1b873593);
    h ^= k1;
  }
  h ^= n;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

const hex32 = (v: number): string => `0x${v.toString(16).padStart(8, '0')}`;

function literal(values: ArrayLike<number>): string {
  const lines: string[] = [];
  for (let i = 0; i < values.length; i += 16) {
    lines.push(
      `  ${Array.from({ length: Math.min(16, values.length - i) }, (_, j) => values[i + j]).join(', ')},`,
    );
  }
  return lines.join('\n');
}

export function renderTablesModule(t: Tables): string {
  const hash = (a: Int16Array | Uint16Array | Uint32Array): string =>
    hex32(murmur3Bytes(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 0));
  return `// GENERATED by packages/tools/src/gen-tables.ts (pnpm gen:tables). Do not edit.
// ADR-002 section 4. Hashes are murmur3_32, seed 0, over the little-endian table bytes.

/** round(16384 * cos(2 pi i / 4096)); sin(i) = COS_Q14[(i - 1024) & 4095]. */
export const COS_Q14: Int16Array = new Int16Array([
${literal(t.cosQ14)}
]);

/** round(atan(i / 1024) * 65536 / (2 pi)), i = 0..1024 (first octant, 0..8192). */
export const ATAN_BAM: Uint16Array = new Uint16Array([
${literal(t.atanBam)}
]);

/** round(65536 / (1 + e^-x)), x = (i - 512) / 64. */
export const SIGMOID_Q16: Uint32Array = new Uint32Array([
${literal(t.sigmoidQ16)}
]);

/** round(65536 * (1 - e^(-z / 12))), z = 0..200 cm (daily damping depth 12 cm; ADR-006 section 10.2). */
export const DEPTH_CURVE_Q16: Uint32Array = new Uint32Array([
${literal(t.depthCurveQ16)}
]);

export const TABLE_HASHES = {
  cosQ14: ${hash(t.cosQ14)},
  atanBam: ${hash(t.atanBam)},
  sigmoidQ16: ${hash(t.sigmoidQ16)},
  depthCurveQ16: ${hash(t.depthCurveQ16)},
} as const;
`;
}

export const TABLES_PATH = fileURLToPath(
  new URL('../../sim/src/generated/tables.ts', import.meta.url),
);

export function main(args: readonly string[]): number {
  const text = renderTablesModule(generateTables());
  if (args.includes('--check')) {
    const current = readFileSync(TABLES_PATH, 'utf8');
    if (current !== text) {
      process.stderr.write('generated/tables.ts is stale: run pnpm gen:tables\n');
      return 1;
    }
    process.stdout.write('tables up to date\n');
    return 0;
  }
  writeFileSync(TABLES_PATH, text);
  process.stdout.write(`wrote ${TABLES_PATH}\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
