import { describe, expect, it } from 'vitest';
import {
  ANTENNA_BAM,
  addHeading,
  atan2Bam,
  cosQ14At,
  dispX,
  dispY,
  headingDiff,
  sigmoidLookupQ16,
  sinQ14At,
} from './angle.ts';
import { ATAN_BAM, COS_Q14, SIGMOID_Q16, TABLE_HASHES } from '../generated/tables.ts';
import { murmur3Bytes } from '../murmur.ts';

describe('generated tables', () => {
  it('rehash to the committed hashes', () => {
    const h = (a: Int16Array | Uint16Array | Uint32Array) =>
      murmur3Bytes(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), 0);
    expect(h(COS_Q14)).toBe(TABLE_HASHES.cosQ14);
    expect(h(ATAN_BAM)).toBe(TABLE_HASHES.atanBam);
    expect(h(SIGMOID_Q16)).toBe(TABLE_HASHES.sigmoidQ16);
  });
});

describe('sin and cos', () => {
  it('cos and sin at the quadrant points', () => {
    expect(cosQ14At(0)).toBe(16384);
    expect(cosQ14At(1024)).toBe(0);
    expect(cosQ14At(2048)).toBe(-16384);
    expect(sinQ14At(0)).toBe(0);
    expect(sinQ14At(1024)).toBe(16384);
    expect(sinQ14At(2048)).toBe(0);
    expect(sinQ14At(3072)).toBe(-16384);
  });
  it('sin^2 + cos^2 stays within rounding of 2^28', () => {
    for (let i = 0; i < 4096; i += 7) {
      const c = cosQ14At(i);
      const s = sinQ14At(i);
      expect(Math.abs(c * c + s * s - 268_435_456)).toBeLessThan(40_000);
    }
  });
});

describe('displacement (ADR-002 section 1)', () => {
  it('3 cm/s worker: speed 1229 gives 77 pu per tick along an axis', () => {
    expect(dispX(1229, 0)).toBe(77);
    expect(dispY(1229, 0)).toBe(0);
    expect(dispX(1229, 16384)).toBe(0);
    expect(dispY(1229, 16384)).toBe(77);
  });
  it('rounds half up (towards plus infinity) for negative values', () => {
    expect(dispX(1229, 32768)).toBe(-77); // -76.8 rounds to -77
    expect(dispY(1229, 49152)).toBe(-77);
    expect(dispX(2, 32768)).toBe(0); // -0.5 rounds up to 0
    expect(dispX(2, 0)).toBe(1); // 0.5 rounds up to 1
  });
  it('stays inside int32 at max speed (16 cm/tick = 65536 units)', () => {
    expect(dispX(65535, 0)).toBe(4096);
    expect(dispX(65535, 32768)).toBe(-4096);
  });
});

describe('headings', () => {
  it('antenna offset is 30 degrees', () => {
    expect(ANTENNA_BAM).toBe(5461);
  });
  it('addHeading wraps modulo 65536', () => {
    expect(addHeading(65535, 1)).toBe(0);
    expect(addHeading(0, -1)).toBe(65535);
    expect(addHeading(100, -5461)).toBe(60175);
  });
  it('headingDiff is the shortest signed arc (ADR-004 formula)', () => {
    expect(headingDiff(0, 100)).toBe(100);
    expect(headingDiff(100, 0)).toBe(-100);
    expect(headingDiff(65535, 1)).toBe(2);
    expect(headingDiff(1, 65535)).toBe(-2);
    expect(headingDiff(0, 32768)).toBe(-32768);
  });
});

describe('atan2Bam', () => {
  it('returns the axis and diagonal headings', () => {
    expect(atan2Bam(0, 0)).toBe(0);
    expect(atan2Bam(0, 1)).toBe(0);
    expect(atan2Bam(1, 0)).toBe(16384);
    expect(atan2Bam(0, -1)).toBe(32768);
    expect(atan2Bam(-1, 0)).toBe(49152);
    expect(atan2Bam(1, 1)).toBe(8192);
    expect(atan2Bam(1, -1)).toBe(24576);
    expect(atan2Bam(-1, -1)).toBe(40960);
    expect(atan2Bam(-1, 1)).toBe(57344);
  });
  it('is scale invariant to within the table step', () => {
    const a = atan2Bam(3, 4);
    expect(atan2Bam(300, 400)).toBe(a);
    expect(atan2Bam(3000, 4000)).toBe(a);
  });
  it('inverts displacement to within a few steps', () => {
    for (let h = 0; h < 65536; h += 997) {
      const x = dispX(65535, h);
      const y = dispY(65535, h);
      expect(Math.abs(headingDiff(h, atan2Bam(y, x)))).toBeLessThan(40);
    }
  });
  it('handles large pu differences without overflow', () => {
    expect(atan2Bam(1_000_000_000, 1_000_000_000)).toBe(8192);
    expect(atan2Bam(-2_000_000_000, 0)).toBe(49152);
  });
});

describe('sigmoid lookup', () => {
  it('clamps and indexes x in [-8, 8)', () => {
    expect(sigmoidLookupQ16(0)).toBe(32768);
    expect(sigmoidLookupQ16(-100)).toBe(SIGMOID_Q16[0]);
    expect(sigmoidLookupQ16(100)).toBe(SIGMOID_Q16[1023]);
    expect(sigmoidLookupQ16(1)).toBe(SIGMOID_Q16[576]);
    expect(sigmoidLookupQ16(-1)).toBe(SIGMOID_Q16[448]);
  });
});
