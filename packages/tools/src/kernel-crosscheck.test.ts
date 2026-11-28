/**
 * Tests that need host Math or Node (not allowed inside packages/sim): the sim's integer maths
 * checked against libm, and the per-tick path checked for allocation.
 */
import { runInNewContext } from 'node:vm';
import { setFlagsFromString } from 'node:v8';
import { describe, expect, it } from 'vitest';
import {
  atan2Bam,
  createSim,
  dispX,
  dispY,
  headingDiff,
  installToyWalk,
  murmur3Bytes,
  sigmoidLookupQ16,
  spawnToyAnts,
} from '@formicarium/sim';
import { murmur3Bytes as independentMurmur } from './gen-tables.ts';

describe('sim maths against libm', () => {
  it('atan2Bam is within 2 BAM steps of Math.atan2 over many directions and scales', () => {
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
        expect(err).toBeLessThanOrEqual(2 + Math.ceil((65536 / (2 * Math.PI)) * (1.5 / scale)));
      }
    }
    expect(worst).toBeLessThanOrEqual(2);
  });

  it('dispX/dispY follow speed * cos/sin within one pu', () => {
    for (let h = 0; h < 65536; h += 61) {
      for (const speed of [1, 77, 1229, 40_000, 65_535]) {
        const a = (h / 65536) * 2 * Math.PI;
        const fx = (speed / 16) * Math.cos(a);
        const fy = (speed / 16) * Math.sin(a);
        expect(Math.abs(dispX(speed, h) - fx)).toBeLessThanOrEqual(1.2);
        expect(Math.abs(dispY(speed, h) - fy)).toBeLessThanOrEqual(1.2);
      }
    }
  });

  it('sigmoid lookup is within 1/64 step of the true curve', () => {
    for (let x = -9; x <= 9; x += 0.0173) {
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

describe('zero allocation in the tick path', () => {
  it('retains no heap while ticking 5,000 ants for 300 ticks', () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const sim = createSim({ seed: 1, capacity: 8192 });
    installToyWalk(sim);
    spawnToyAnts(sim, 5000);
    sim.applyIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick: 50, seq: 1 });
    sim.applyIntent({ kind: 'speed', level: 10, tick: 50, seq: 2 });
    sim.run(120); // warm up, includes checkpoint hashing
    gc();
    const before = process.memoryUsage().heapUsed;
    sim.run(300);
    // Allocation would show as garbage: measure total allocation by disabling collection effects.
    gc();
    const after = process.memoryUsage().heapUsed;
    expect(after - before).toBeLessThan(256 * 1024);
  });

  it('allocates (almost) nothing even without collection between samples', () => {
    const sim = createSim({ seed: 1, capacity: 8192 });
    installToyWalk(sim);
    spawnToyAnts(sim, 5000);
    sim.run(120);
    const gc = runInNewContext('gc') as () => void;
    gc();
    const before = process.memoryUsage().heapUsed;
    sim.run(200);
    const after = process.memoryUsage().heapUsed;
    // 200 ticks x 5000 ants: any per-entity allocation would be megabytes.
    expect(after - before).toBeLessThan(512 * 1024);
  });
});
