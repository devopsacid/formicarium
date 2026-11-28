/**
 * Tests that need host Math or Node (not allowed inside packages/sim): the sim's integer maths
 * checked against libm, and the per-tick path checked for allocation.
 */
import { getHeapStatistics } from 'node:v8';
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

/** Cost of one `getHeapStatistics()` call on the heap it measures (it allocates its result). */
const SAMPLER_BYTES = 600;

describe('zero allocation in the tick path', () => {
  function allocatedPerTick(
    setup: (sim: ReturnType<typeof createSim>) => void,
    ticks: number,
  ): number {
    const sim = createSim({ seed: 1, capacity: 8192 });
    installToyWalk(sim);
    setup(sim);
    spawnToyAnts(sim, 5000);
    let last = 0;
    let excess = 0;
    let sampling = false;
    sim.register('publish', {
      id: SystemId.SPAWN,
      run: () => {
        const used = getHeapStatistics().used_heap_size;
        if (sampling) excess += Math.max(0, used - last - SAMPLER_BYTES);
        last = used;
      },
    });
    sim.run(150); // warm-up: JIT, first checkpoint hash
    sampling = true;
    sim.run(ticks);
    return excess / ticks;
  }
  const farSetup = (sim: ReturnType<typeof createSim>) => {
    sim.applyIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick: 50, seq: 1 });
    sim.applyIntent({ kind: 'speed', level: 10, tick: 50, seq: 2 });
  };

  it('allocates (almost) nothing per tick for 5,000 ants, at 1x and at 10x', () => {
    // 500 rather than 200: this probe reads the whole-process heap and jitters when the
    // other test files run in parallel workers (209 seen); the mutation test below needs > 10,000.
    expect(allocatedPerTick(() => {}, 300)).toBeLessThan(500);
    expect(allocatedPerTick(farSetup, 300)).toBeLessThan(500);
  });

  it('the probe does see per-entity allocation (mutation check)', () => {
    let sink: number[] = [];
    const leaky = (sim: ReturnType<typeof createSim>) =>
      sim.register('sensing', {
        id: SystemId.SENSING,
        run: (_c, w) => {
          for (let i = 0; i < w.ants.hwm; i++) sink = [i, i]; // escapes: cannot be optimised away
        },
      });
    expect(allocatedPerTick(leaky, 50)).toBeGreaterThan(10_000);
    expect(sink).toHaveLength(2);
  });
});
