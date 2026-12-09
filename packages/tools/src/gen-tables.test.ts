import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COS_Q14, ATAN_BAM, SIGMOID_Q16, TABLE_HASHES } from '@formicarium/sim';
import { generateTables, murmur3Bytes, renderTablesModule } from './gen-tables.ts';

const committedPath = new URL('../../sim/src/generated/tables.ts', import.meta.url);

describe('gen-tables', () => {
  const tables = generateTables();

  it('has the sizes and types of ADR-002 section 4', () => {
    expect(tables.cosQ14).toHaveLength(4096);
    expect(tables.atanBam).toHaveLength(1025);
    expect(tables.sigmoidQ16).toHaveLength(1024);
    expect(tables.depthCurveQ16).toHaveLength(201);
  });

  it('depthCurveQ16 is 65536 * (1 - exp(-z / 12)) and agrees with the host libm within one unit', () => {
    const t = tables.depthCurveQ16;
    expect(t[0]).toBe(0);
    expect(t[1]).toBe(5240);
    expect(t[12]).toBe(41_427);
    for (let z = 0; z <= 200; z++)
      expect(Math.abs((t[z] ?? 0) - 65_536 * (1 - Math.exp(-z / 12)))).toBeLessThan(0.51);
  });

  it('matches exact anchor values', () => {
    expect(tables.cosQ14[0]).toBe(16384);
    expect(tables.cosQ14[1024]).toBe(0);
    expect(tables.cosQ14[2048]).toBe(-16384);
    expect(tables.cosQ14[3072]).toBe(0);
    expect(tables.cosQ14[512]).toBe(11585); // 16384 * sqrt(1/2) = 11585.2
    expect(tables.atanBam[0]).toBe(0);
    expect(tables.atanBam[1024]).toBe(8192); // atan(1) = pi/4 = 1/8 turn
    expect(tables.sigmoidQ16[512]).toBe(32768);
  });

  it('agrees with the host libm within one unit (independent sanity check)', () => {
    for (let i = 0; i < 4096; i++) {
      expect(
        Math.abs((tables.cosQ14[i] ?? 0) - 16384 * Math.cos((2 * Math.PI * i) / 4096)),
      ).toBeLessThan(0.51);
    }
    for (let i = 0; i <= 1024; i++) {
      const ref = (Math.atan(i / 1024) * 65536) / (2 * Math.PI);
      expect(Math.abs((tables.atanBam[i] ?? 0) - ref)).toBeLessThan(0.51);
    }
    for (let i = 0; i < 1024; i++) {
      const ref = 65536 / (1 + Math.exp(-(i - 512) / 64));
      expect(Math.abs((tables.sigmoidQ16[i] ?? 0) - ref)).toBeLessThan(0.51);
    }
  });

  it('is monotone where the function is (atan, sigmoid) and symmetric (cos)', () => {
    for (let i = 1; i <= 1024; i++)
      expect(tables.atanBam[i]).toBeGreaterThanOrEqual(tables.atanBam[i - 1] ?? 0);
    for (let i = 1; i < 1024; i++)
      expect(tables.sigmoidQ16[i]).toBeGreaterThanOrEqual(tables.sigmoidQ16[i - 1] ?? 0);
    for (let i = 0; i < 4096; i++) expect(tables.cosQ14[i]).toBe(tables.cosQ14[(4096 - i) & 4095]);
  });

  it('regenerating gives a byte-identical committed module', () => {
    expect(renderTablesModule(tables)).toBe(readFileSync(committedPath, 'utf8'));
  });

  it('committed tables equal the generated ones and carry independent murmur3 hashes', () => {
    expect([...COS_Q14]).toEqual([...tables.cosQ14]);
    expect([...ATAN_BAM]).toEqual([...tables.atanBam]);
    expect([...SIGMOID_Q16]).toEqual([...tables.sigmoidQ16]);
    expect(TABLE_HASHES.cosQ14).toBe(murmur3Bytes(new Uint8Array(tables.cosQ14.buffer), 0));
    expect(TABLE_HASHES.atanBam).toBe(murmur3Bytes(new Uint8Array(tables.atanBam.buffer), 0));
    expect(TABLE_HASHES.sigmoidQ16).toBe(murmur3Bytes(new Uint8Array(tables.sigmoidQ16.buffer), 0));
  });

  it('murmur3 matches the published MurmurHash3_x86_32 vectors', () => {
    const enc = new TextEncoder();
    expect(murmur3Bytes(new Uint8Array(0), 0)).toBe(0);
    expect(murmur3Bytes(new Uint8Array(0), 1)).toBe(0x514e28b7);
    expect(murmur3Bytes(enc.encode('test'), 0)).toBe(0xba6bd213);
    expect(murmur3Bytes(enc.encode('Hello, world!'), 0)).toBe(0xc0363e43);
    expect(
      murmur3Bytes(enc.encode('The quick brown fox jumps over the lazy dog'), 0x9747b28c),
    ).toBe(0x2fa826cd);
  });
});
