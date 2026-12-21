/**
 * ADR-007 addendum 2026-12-13 (wire protocol vs save compatibility): a real protocol 6 save,
 * written by the da6b154 build (the one production runs), loads and continues on this protocol 7
 * build, and everything written afterwards carries protocol 7.
 */
import { readFileSync } from 'node:fs';
import {
  PROTOCOL_VERSION,
  SaveFormatError,
  SaveTag,
  decodeLogHeader,
  decodeSaveHeader,
  parseSaveBody,
} from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import { SimBackendReal } from './real-backend.ts';
import { packSave, unpackSave } from './save-host.ts';

vi.setConfig({ testTimeout: 120_000 });

const dir = new URL('../../../tools/fixtures/golden/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('m2-nest.fmsave.json', dir), 'utf8')) as {
  capacity: number;
  tick: number;
  hash: string;
  continueTicks: number;
  finalHash: string;
};
const p6 = new Uint8Array(readFileSync(new URL('m2-nest-p6.fmsave', dir)));
const hex = (a: number, b: number): string =>
  (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');

function patchProtocol(file: Uint8Array, protocol: number): Uint8Array {
  const copy = file.slice();
  const { header } = decodeSaveHeader(copy);
  expect(header.protocolVersion).toBe(6);
  // header offset of the protocol word is pinned by SaveHeaderOffset (u16 at 8)
  new DataView(copy.buffer).setUint16(8, protocol, true);
  return copy;
}

describe('protocol 6 saves on a protocol 9 build', () => {
  it('the fixture really is a protocol 6 file', () => {
    expect(PROTOCOL_VERSION).toBe(9);
    const { header } = decodeSaveHeader(p6);
    expect(header.protocolVersion).toBe(6);
  });

  it('loads, continues to the sidecar hash, and re-saves with protocol 9 in both headers', async () => {
    const { header, body } = await unpackSave(p6);
    expect(header.protocolVersion).toBe(6);
    const b = new SimBackendReal();
    b.init({
      seed: header.seed,
      scenario: header.id,
      antCount: header.antCount,
      data: new ArrayBuffer(0),
      capacity: header.capacity,
    });
    const r = b.loadState({ header, body });
    expect(hex(r.hashA, r.hashB)).toBe(meta.hash);
    // the embedded log header of the loaded run is protocol 9 once exported
    expect(decodeLogHeader(new Uint8Array(b.exportLog())).header.protocolVersion).toBe(9);
    const snap = b.saveState();
    const again = await packSave(snap);
    const reread = await unpackSave(again);
    expect(reread.header.protocolVersion).toBe(9);
    const logRecord = parseSaveBody(reread.body).find((x) => x.tag === SaveTag.LOG);
    expect(logRecord).toBeDefined();
    expect(
      decodeLogHeader((logRecord as { payload: Uint8Array }).payload).header.protocolVersion,
    ).toBe(9);
    for (let i = 0; i < meta.continueTicks; i++) b.step();
    const l = b.saveState();
    expect(hex(l.hashA, l.hashB)).toBe(meta.finalHash);
  });

  it('refuses protocol 5 and malformed protocol words with the existing message', async () => {
    for (const bad of [5, 0, 10, 65_535]) {
      const err = await unpackSave(patchProtocol(p6, bad)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SaveFormatError);
      expect((err as SaveFormatError).reason).toBe('version');
      expect((err as SaveFormatError).message).toBe('save refused: version');
    }
  });
});
