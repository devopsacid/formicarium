import { describe, expect, it } from 'vitest';
import {
  FIELD_CHUNK_BYTES,
  FIELD_OP_DATA,
  FIELD_OP_REMOVED,
  decodeFieldMessage,
  encodeFieldMessage,
  fieldMessageByteLength,
  type FieldChunkEntry,
} from './fields.ts';
import {
  LOG_HEADER_BYTES,
  LOG_RECORD_HEADER_BYTES,
  LogRecordOffset,
  decodeLogHeaderV2,
  encodeLogHeaderV2,
  logHeaderV2Bytes,
  LOG_MAGIC,
  LogHeaderOffset,
  alignRecord,
  brushPayloadBytes,
  recordByteLength,
} from './input-log.ts';
import { isSpeedLevel } from './time.ts';

describe('field message', () => {
  it('round-trips data and removed entries with 44-bit keys', () => {
    const data = new Uint8Array(FIELD_CHUNK_BYTES).map((_, i) => i & 255);
    const key = 2 ** 44 - 12345;
    const entries: FieldChunkEntry[] = [
      { key, op: FIELD_OP_DATA, data },
      { key: 7, op: FIELD_OP_REMOVED },
    ];
    const buf = encodeFieldMessage(entries);
    expect(buf.byteLength).toBe(fieldMessageByteLength(entries));
    expect(buf.byteLength).toBe(4 + 12 + 4096 + 12);
    const out = decodeFieldMessage(buf);
    expect(out).toHaveLength(2);
    expect(out[0]?.key).toBe(key);
    expect(out[0]?.data).toEqual(data);
    expect(out[1]).toEqual({ key: 7, op: FIELD_OP_REMOVED });
  });

  it('rejects wrong data length', () => {
    expect(() =>
      encodeFieldMessage([{ key: 1, op: FIELD_OP_DATA, data: new Uint8Array(3) }]),
    ).toThrow();
  });
});

describe('input log constants', () => {
  it('has the FLG1 magic and 32-byte header', () => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, LOG_MAGIC, true);
    expect(String.fromCharCode(...b)).toBe('FLG1');
    expect(LOG_HEADER_BYTES).toBe(32);
    expect(LogHeaderOffset.SNAPSHOT_LAYOUT_VERSION + 2).toBe(LOG_HEADER_BYTES);
  });
  it('aligns records to 4 bytes', () => {
    expect(alignRecord(0)).toBe(0);
    expect(alignRecord(1)).toBe(4);
    expect(alignRecord(8)).toBe(8);
    expect(LOG_RECORD_HEADER_BYTES).toBe(12);
    expect(LogRecordOffset.PAYLOAD_BYTES + 2).toBe(LOG_RECORD_HEADER_BYTES);
    expect(recordByteLength(4)).toBe(16);
    expect(recordByteLength(5)).toBe(20);
    expect(recordByteLength(brushPayloadBytes(2))).toBe(12 + 8 + 16);
  });
  it('validates speed levels', () => {
    expect(isSpeedLevel(3)).toBe(true);
    expect(isSpeedLevel(2)).toBe(false);
  });
});

describe('log header v2', () => {
  const h = {
    protocolVersion: 2,
    seed: 0xdeadbeef,
    dataHash: 7,
    startTick: 0,
    startHashA: 0,
    startHashB: 0,
    entityLayoutVersion: 1,
    snapshotLayoutVersion: 1,
    capacity: 32768,
    scenario: 'stub:5000',
  };
  it('keeps the v1 prefix and appends capacity and scenario', () => {
    const bytes = encodeLogHeaderV2(h);
    expect(bytes.length).toBe(logHeaderV2Bytes(9));
    expect(bytes.length).toBe(52);
    expect(bytes.length % 4).toBe(0);
    const v = new DataView(bytes.buffer);
    expect(v.getUint32(0, true)).toBe(LOG_MAGIC);
    expect(v.getUint16(4, true)).toBe(2);
    expect(v.getUint32(8, true)).toBe(0xdeadbeef);
    expect(v.getUint32(32, true)).toBe(32768);
  });
  it('round-trips', () => {
    const { header, length } = decodeLogHeaderV2(encodeLogHeaderV2(h));
    expect(length).toBe(52);
    expect(header).toEqual({ ...h, logVersion: 2 });
  });
  it('rejects v1 files and non-ASCII scenarios', () => {
    const v1 = new Uint8Array(40);
    new DataView(v1.buffer).setUint32(0, LOG_MAGIC, true);
    new DataView(v1.buffer).setUint16(4, 1, true);
    expect(() => decodeLogHeaderV2(v1)).toThrow();
    expect(() => encodeLogHeaderV2({ ...h, scenario: 'gärten' })).toThrow();
  });
});
