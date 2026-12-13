/**
 * Tests that need host Math or Node (not allowed inside packages/sim): the sim's integer maths
 * checked against libm, and the per-tick path checked for allocation.
 */
import { getHeapSpaceStatistics } from 'node:v8';
import { describe, expect, it } from 'vitest';
import {
  atan2Bam,
  createSim,
  dispX,
  dispY,
  headingDiff,
  murmur3Bytes,
  sigmoidLookupQ16,
  SystemId,
} from '@formicarium/sim';
// test fixture, deliberately not exported from the sim index
import { installToyWalk, spawnToyAnts } from '../../sim/src/toy-walk.ts';
import { murmur3Bytes as independentMurmur } from './gen-tables.ts';

describe('sim maths against libm', () => {
  it('atan2Bam is within 6 BAM steps (table slope step 1/1024) of Math.atan2 over many directions and scales', () => {
    let worst = 0;
    for (let k = 0; k < 20_000; k++) {
      const a = (k / 20_000) * 2 * Math.PI;
      for (const scale of [3, 100, 25_600, 1_000_000]) {
        const dx = Math.round(Math.cos(a) * scale);
        const dy = Math.round(Math.sin(a) * scale);
        if (dx === 0 && dy === 0) continue;
        const ref =
          Math.round(
            ((Math.atan2(dy, dx) + 2 * Math.PI) % (2 * Math.PI)) * (65536 / (2 * Math.PI)),
          ) & 0xffff;
        const err = Math.abs(headingDiff(ref, atan2Bam(dy, dx)));
        if (scale >= 25_600) worst = Math.max(worst, err);
        // small vectors lose precision to integer rounding of the inputs; bound by 1/scale rad
        expect(err).toBeLessThanOrEqual(6 + Math.ceil((65536 / (2 * Math.PI)) * (1.5 / scale)));
      }
    }
    expect(worst).toBeLessThanOrEqual(6);
  });

  it('dispX/dispY follow speed * cos/sin within rounding plus the 1/4096-turn heading step', () => {
    for (let h = 0; h < 65536; h += 61) {
      for (const speed of [1, 77, 1229, 40_000, 65_535]) {
        const a = (h / 65536) * 2 * Math.PI;
        const fx = (speed / 16) * Math.cos(a);
        const fy = (speed / 16) * Math.sin(a);
        const tol = 1.2 + (speed / 16) * 0.0016;
        expect(Math.abs(dispX(speed, h) - fx)).toBeLessThanOrEqual(tol);
        expect(Math.abs(dispY(speed, h) - fy)).toBeLessThanOrEqual(tol);
      }
    }
  });

  it('sigmoid lookup is within 1/64 step of the true curve', () => {
    for (let x = -7.9; x <= 7.9; x += 0.0173) {
      const ref = 65536 / (1 + Math.exp(-x));
      const lo = 65536 / (1 + Math.exp(-(x - 1 / 64)));
      const hi = 65536 / (1 + Math.exp(-(x + 1 / 64)));
      const got = sigmoidLookupQ16(x);
      expect(got).toBeGreaterThanOrEqual(Math.min(lo, ref) - 1);
      expect(got).toBeLessThanOrEqual(Math.max(hi, ref) + 1);
    }
  });

  it('the sim murmur3 equals an independent implementation on random byte strings', () => {
    let s = 1;
    for (let len = 0; len < 80; len++) {
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++)
        bytes[i] = (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 24;
      for (const seed of [0, 1, 0x9747b28c, 0xffffffff]) {
        expect(murmur3Bytes(bytes, seed)).toBe(independentMurmur(bytes, seed));
      }
    }
  });
});

/** The spaces V8 writes compiled code, code-pointer objects and bytecode metadata into. */
const JIT_SPACE = /^(code|trusted|shared_trusted)(_large_object)?_space$/;
/** `JIT_SPACE` bytes read by the last `youngOldBytes()` call. */
let jitBytes = 0;

/**
 * Bytes in the two spaces the tick path allocates its objects in. `used_heap_size` also counts
 * code_space and trusted_space, which grow by tens to hundreds of KB on the tick where V8 installs
 * freshly compiled code: JIT output, not a tick-path allocation (ADR-003 addendum 11; the same
 * approach as zero-alloc.test.ts).
 */
function youngOldBytes(): number {
  let n = 0;
  let jit = 0;
  for (const s of getHeapSpaceStatistics()) {
    if (s.space_name === 'new_space' || s.space_name === 'old_space') n += s.space_used_size;
    else if (JIT_SPACE.test(s.space_name)) jit += s.space_used_size;
  }
  jitBytes = jit;
  return n;
}

/** What one `youngOldBytes()` call allocates itself, measured on the running heap (median). */
function samplerCost(): number {
  const d: number[] = [];
  let prev = youngOldBytes();
  for (let i = 0; i < 301; i++) {
    const v = youngOldBytes();
    d.push(Math.max(0, v - prev));
    prev = v;
  }
  d.sort((a, b) => a - b);
  return d[d.length >> 1] as number;
}

describe('zero allocation in the tick path', () => {
  /**
   * Mean extra new+old space bytes per kept tick. A tick in which the code/trusted spaces changed
   * size (V8 installed or discarded compiled code) is left out and counted; fewer than two thirds
   * of the ticks kept is an error that says so, rather than a flaky number.
   */
  function allocatedPerTick(
    setup: (sim: ReturnType<typeof createSim>) => void,
    ticks: number,
  ): { mean: number; detail: string } {
    const sim = createSim({ seed: 1, capacity: 8192 });
    installToyWalk(sim);
    setup(sim);
    spawnToyAnts(sim, 5000);
    const cost = samplerCost();
    let last = 0;
    let lastJit = 0;
    let excess = 0;
    let kept = 0;
    let jitTicks = 0;
    let sampling = false;
    sim.register('publish', {
      id: SystemId.SPAWN,
      run: () => {
        const used = youngOldBytes();
        if (sampling) {
          if (jitBytes === lastJit) {
            excess += Math.max(0, used - last - cost);
            kept++;
          } else jitTicks++;
        }
        last = used;
        lastJit = jitBytes;
      },
    });
    sim.run(150); // warm-up: JIT, first checkpoint hash
    sampling = true;
    sim.run(ticks);
    const detail = `${kept} of ${ticks} ticks kept, ${jitTicks} left out (code space changed), sampler ${cost} B`;
    if (kept * 3 < ticks * 2) throw new Error(`probe not eligible: ${detail}`);
    return { mean: excess / kept, detail };
  }
  const farSetup = (sim: ReturnType<typeof createSim>) => {
    sim.applyIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick: 50, seq: 1 });
    sim.applyIntent({ kind: 'speed', level: 10, tick: 50, seq: 2 });
  };

  it('allocates (almost) nothing per tick for 5,000 ants, at 1x and at 10x', () => {
    // 500 rather than 200: this probe reads the whole-process heap and jitters when the
    // other test files run in parallel workers (209 seen); the mutation test below needs > 10,000.
    const near = allocatedPerTick(() => {}, 300);
    expect(near.mean, `1x: ${near.detail}`).toBeLessThan(500);
    const far = allocatedPerTick(farSetup, 300);
    expect(far.mean, `10x: ${far.detail}`).toBeLessThan(500);
  });

  it('the probe does see per-entity allocation (mutation check: one 32-byte object per 10 ants)', () => {
    let sink: object[] = [];
    const leaky = (sim: ReturnType<typeof createSim>) =>
      sim.register('sensing', {
        id: SystemId.SENSING,
        run: (_c, w) => {
          sink = [];
          for (let i = 0; i < w.ants.hwm; i += 10) sink.push({ i, a: i, b: i, c: i }); // 32 bytes
        },
      });
    const r = allocatedPerTick(leaky, 300);
    expect(r.mean, r.detail).toBeGreaterThan(5000);
    expect(sink.length).toBeGreaterThan(0);
  });
});
