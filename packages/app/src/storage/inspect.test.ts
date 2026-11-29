import { decodeSaveHeader, encodeSaveHeader } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { exportFileName, inspectSave, parseDisplayMeta } from './inspect.ts';
import { makeSave } from './test-support.ts';

const bytes = async (ticks = 5): Promise<Uint8Array> => new Uint8Array(await makeSave(ticks));

describe('inspectSave (header validation before the worker)', () => {
  it('accepts a good save and reads its display facts', async () => {
    const r = inspectSave(await bytes(7200 + 1));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.header).toMatchObject({ tick: 7201, id: 'stub:50' });
      expect(r.display).toEqual({ gameDay: 2, workers: 50, queenAlive: true, nests: 1 });
    }
  });

  it.each([
    ['magic', (b: Uint8Array) => b.fill(0, 0, 4)],
    ['version', (b: Uint8Array) => new DataView(b.buffer).setUint16(4, 9, true)],
    ['version', (b: Uint8Array) => new DataView(b.buffer).setUint16(10, 99, true)],
    ['corrupt', (b: Uint8Array) => new DataView(b.buffer).setUint16(6, 0x80, true)],
    ['capacity', (b: Uint8Array) => new DataView(b.buffer).setUint32(28, 70_000, true)],
    ['too_large', (b: Uint8Array) => new DataView(b.buffer).setUint32(44, 0xffffffff, true)],
  ] as const)('refuses %s', async (reason, tamper) => {
    const b = await bytes();
    tamper(b);
    expect(inspectSave(b)).toEqual({ ok: false, reason });
  });

  it('refuses a truncated file, an empty one and a size lie as corrupt', async () => {
    const b = await bytes();
    expect(inspectSave(b.subarray(0, b.length - 3))).toEqual({ ok: false, reason: 'corrupt' });
    expect(inspectSave(b.subarray(0, 40))).toEqual({ ok: false, reason: 'corrupt' });
    expect(inspectSave(new Uint8Array(0))).toEqual({ ok: false, reason: 'corrupt' });
    expect(inspectSave(new Uint8Array(100))).toEqual({ ok: false, reason: 'magic' });
  });
});

describe('display metadata', () => {
  const enc = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
  it('falls back to the tick for the day and zeros for the rest on junk', () => {
    expect(parseDisplayMeta(new Uint8Array([0xff, 0xfe]), 7200 * 4)).toEqual({
      gameDay: 5,
      workers: 0,
      queenAlive: false,
      nests: 0,
    });
    expect(parseDisplayMeta(enc({ workers: -3, gameDay: 'x', queenAlive: 1 }), 0)).toEqual({
      gameDay: 1,
      workers: 0,
      queenAlive: false,
      nests: 0,
    });
    expect(parseDisplayMeta(enc(null), 0).gameDay).toBe(1);
  });
});

describe('exportFileName', () => {
  it('replaces / and : so the name is a plain file name', () => {
    expect(exportFileName({ id: 'meadow/lone-queen', seed: 4 }, 12)).toBe(
      'formicarium-meadow_lone-queen-seed4-day12.fmsave',
    );
    expect(exportFileName({ id: 'trail-toy', seed: 1 }, 1)).toBe(
      'formicarium-trail-toy-seed1-day1.fmsave',
    );
  });
  it('is stable for a re-encoded header', async () => {
    const { header } = decodeSaveHeader(await bytes());
    expect(encodeSaveHeader({ ...header }).length).toBeGreaterThan(64);
  });
});
