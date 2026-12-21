import { describe, expect, it } from 'vitest';
import { LOG_MAGIC, LogKind } from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import { InputLogError, InputLogWriter, readInputLog } from './input-log.ts';

const header = {
  seed: 0xdeadbeef,
  dataHash: 0x12345678,
  capacity: 1024,
  antCount: 300,
  scenario: 'trail-toy',
};
// 32-byte prefix, 12 bytes fixed extension, 'trail-toy' padded to 12
const HEAD = 56;

/** Close a log at `endTick` with the checkpoints a run to that tick would have written. */
function closeAt(w: InputLogWriter, endTick: number): Uint8Array {
  for (let t = 99; t < endTick; t += 100) w.appendCheckpoint(t, 1, 2);
  return w.finishWithEnd(endTick, 1, 2);
}

const brush: Intent = {
  kind: 'brush', pheromone: 4, colony: 1, layer: 0, strength: 200, radiusCells: 3,
  points: new Int32Array([100, 200, -300, 400, 70000, 80000]), tick: 17, seq: 1,
}; // prettier-ignore

describe('InputLogWriter and readInputLog', () => {
  it('writes the FLG1 header at the specified offsets', () => {
    const bytes = new InputLogWriter({ ...header, startTick: 0 }).finish();
    expect(bytes.length).toBe(HEAD);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(dv.getUint32(0, true)).toBe(LOG_MAGIC);
    expect([bytes[0], bytes[1], bytes[2], bytes[3]]).toEqual([0x46, 0x4c, 0x47, 0x31]); // "FLG1"
    expect(dv.getUint16(4, true)).toBe(6); // log version
    expect(dv.getUint16(6, true)).toBe(9); // protocol version
    expect(dv.getUint32(8, true)).toBe(0xdeadbeef);
    expect(dv.getUint32(12, true)).toBe(0x12345678);
    expect(dv.getUint32(16, true)).toBe(0);
    expect(dv.getUint32(20, true)).toBe(0);
    expect(dv.getUint32(24, true)).toBe(0);
    expect(dv.getUint16(28, true)).toBe(3); // entity layout
    expect(dv.getUint16(30, true)).toBe(6); // snapshot layout
    expect(dv.getUint8(42)).toBe(0); // setup kind: named scenario
    expect(dv.getUint8(43)).toBe(0); // difficulty
    expect(dv.getUint32(32, true)).toBe(1024); // capacity
    expect(dv.getUint32(36, true)).toBe(300); // ant count
    expect(dv.getUint8(40)).toBe(9); // scenario length (u8 since log 6)
    expect(dv.getUint8(41)).toBe(0); // world flags
  });

  it('round-trips every record kind', () => {
    const w = new InputLogWriter(header);
    w.appendIntent(brush);
    w.appendIntent({ kind: 'speed', level: 10, tick: 17, seq: 2 });
    w.appendIntent({ kind: 'pause', paused: true, tick: 18, seq: 3 });
    w.appendIntent({
      kind: 'focus',
      layer: 1,
      cx0: -2,
      cy0: 3,
      cx1: 400,
      cy1: 500,
      tick: 20,
      seq: 4,
    });
    w.appendCheckpoint(99, 0xaaaaaaaa, 0xbbbbbbbb);
    w.appendEnd(150, 1, 0xffffffff);
    const log = readInputLog(w.finish());
    expect(log.header).toMatchObject({
      logVersion: 6, protocolVersion: 9, capacity: 1024, antCount: 300, scenario: 'trail-toy', seed: 0xdeadbeef, dataHash: 0x12345678, startTick: 0,
      startHashA: 0, startHashB: 0, entityLayoutVersion: 3, snapshotLayoutVersion: 6, setup: null, worldFlags: 0,
    }); // prettier-ignore
    expect(log.records).toHaveLength(6);
    const [r0, r1, r2, r3, r4, r5] = log.records;
    expect(r0).toMatchObject({
      kind: 'brush',
      pheromone: 4,
      colony: 1,
      layer: 0,
      strength: 200,
      radiusCells: 3,
      tick: 17,
      seq: 1,
    });
    expect([...(r0 as { points: Int32Array }).points]).toEqual([100, 200, -300, 400, 70000, 80000]);
    expect(r1).toEqual({ kind: 'speed', level: 10, tick: 17, seq: 2 });
    expect(r2).toEqual({ kind: 'pause', paused: true, tick: 18, seq: 3 });
    expect(r3).toEqual({
      kind: 'focus',
      layer: 1,
      cx0: -2,
      cy0: 3,
      cx1: 400,
      cy1: 500,
      tick: 20,
      seq: 4,
    });
    expect(r4).toEqual({
      kind: LogKind.Checkpoint,
      tick: 99,
      seq: 0,
      hashA: 0xaaaaaaaa,
      hashB: 0xbbbbbbbb,
    });
    expect(r5).toEqual({ kind: LogKind.End, tick: 150, seq: 0, hashA: 1, hashB: 0xffffffff });
  });

  it('keeps every record 4-byte aligned with the documented sizes', () => {
    const w = new InputLogWriter(header);
    w.appendIntent({ kind: 'speed', level: 3, tick: 1, seq: 1 });
    expect(w.finish().length).toBe(HEAD + 12 + 4);
    const w2 = new InputLogWriter(header);
    w2.appendIntent(brush); // 8 + (8 + 8 * 3)
    expect(w2.finish().length).toBe(HEAD + 12 + 8 + 24);
    const w3 = new InputLogWriter(header);
    w3.appendIntent({ kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 0, cy1: 0, tick: 0, seq: 1 });
    w3.appendCheckpoint(99, 1, 2);
    expect(w3.finish().length).toBe(HEAD + 12 + 12 + 12 + 8);
  });

  it('encodes the record header and kind bytes as in ADR-004', () => {
    const w = new InputLogWriter(header);
    w.appendIntent({ kind: 'speed', level: 3, tick: 0x01020304, seq: 0x0a0b0c0d });
    const b = w.finish();
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    expect(dv.getUint32(HEAD, true)).toBe(0x01020304);
    expect(dv.getUint32(HEAD + 4, true)).toBe(0x0a0b0c0d);
    expect(b[HEAD + 8]).toBe(LogKind.Speed);
    expect(b[HEAD + 9]).toBe(0);
    expect(dv.getUint16(HEAD + 10, true)).toBe(4);
    expect([b[HEAD + 12], b[HEAD + 13], b[HEAD + 14], b[HEAD + 15]]).toEqual([3, 0, 0, 0]);
  });

  it('grows beyond its initial buffer', () => {
    const w = new InputLogWriter(header);
    for (let i = 0; i < 5000; i++) w.appendIntent({ kind: 'speed', level: 1, tick: i, seq: i + 1 });
    const log = readInputLog(closeAt(w, 5000));
    expect(log.records).toHaveLength(5000 + 1 + 50);
    expect(log.records.filter((r) => r.kind === 'speed')[4999]).toMatchObject({
      tick: 4999,
      seq: 5000,
    });
  });

  it('supports a 256-point brush (maximum payload)', () => {
    const pts = new Int32Array(512);
    for (let i = 0; i < 512; i++) pts[i] = i * 3 - 100;
    const w = new InputLogWriter(header);
    w.appendIntent({ ...brush, points: pts });
    const [r] = readInputLog(closeAt(w, 100)).records;
    expect([...(r as { points: Int32Array }).points]).toEqual([...pts]);
  });

  it('reports malformed input with InputLogError', () => {
    const good = (() => {
      const w = new InputLogWriter(header);
      w.appendIntent(brush);
      w.appendCheckpoint(99, 1, 2);
      w.appendEnd(120, 3, 4);
      return w.finish();
    })();
    expect(() => readInputLog(good.subarray(0, 20))).toThrow(InputLogError);
    const badMagic = good.slice();
    badMagic[0] = 0x41;
    expect(() => readInputLog(badMagic)).toThrow(/magic/);
    const badVersion = good.slice();
    badVersion[4] = 9;
    expect(() => readInputLog(badVersion)).toThrow(/version/);
    const v1 = good.slice(0, 32); // a version 1 file: 32-byte header, version 1
    v1[4] = 1;
    expect(() => readInputLog(v1)).toThrow(/unsupported log version 1/);
    expect(() => readInputLog(good.subarray(0, good.length - 4))).toThrow(InputLogError); // truncated
    const badKind = good.slice();
    badKind[HEAD + 8] = 0x55;
    expect(() => readInputLog(badKind)).toThrow(/kind/);
    const badLen = good.slice();
    badLen[HEAD + 10] = 99; // brush payload size lies
    expect(() => readInputLog(badLen)).toThrow(InputLogError);
  });

  it('round-trips a composed setup in the header (bytes 42..43, id biome/start)', () => {
    const setup = { biome: 'garden', start: 'lasius_niger.colony10', difficulty: 2 } as const;
    const w = new InputLogWriter({ ...header, scenario: '', setup });
    w.appendEnd(10, 1, 2);
    const log = readInputLog(w.finish());
    expect(log.header.setup).toEqual(setup);
    expect(log.header.scenario).toBe('');
  });

  describe('protocol compatibility (ADR-007 addendum 2026-12-13)', () => {
    const withProtocol = (bytes: Uint8Array, protocol: number): Uint8Array => {
      const copy = bytes.slice();
      new DataView(copy.buffer).setUint16(6, protocol, true);
      return copy;
    };
    const protocolOf = (bytes: Uint8Array): number =>
      new DataView(bytes.buffer, bytes.byteOffset).getUint16(6, true);
    const closed = (): Uint8Array => closeAt(new InputLogWriter({ ...header, startTick: 0 }), 200);

    it('reads protocol 6, 7, 8 and 9 logs, refuses 5 and unknown values', () => {
      expect(readInputLog(withProtocol(closed(), 6)).header.protocolVersion).toBe(6);
      expect(readInputLog(withProtocol(closed(), 7)).header.protocolVersion).toBe(7);
      expect(readInputLog(withProtocol(closed(), 8)).header.protocolVersion).toBe(8);
      expect(readInputLog(withProtocol(closed(), 9)).header.protocolVersion).toBe(9);
      for (const bad of [0, 5, 10, 65_535])
        expect(() => readInputLog(withProtocol(closed(), bad))).toThrow(/unsupported protocol/);
    });

    it('resume stamps the current protocol and keeps every other byte', () => {
      const old = withProtocol(closed(), 6);
      const resumed = InputLogWriter.resume(old).finishWithEnd(200, 1, 2);
      expect(protocolOf(resumed)).toBe(9);
      expect(resumed.length).toBe(old.length);
      const a = old.slice();
      const b = resumed.slice();
      a[6] = b[6] = 0;
      expect([...b]).toEqual([...a]);
    });
  });
  describe('input log 6 and world flags (ADR-015 section 6.4)', () => {
    const closed = (init: object = {}): Uint8Array =>
      closeAt(new InputLogWriter({ ...header, startTick: 0, ...init }), 200);
    /** What a build before the predator bump wrote: log 5, protocol 8, snapshot layout 5. */
    const asV5 = (bytes: Uint8Array): Uint8Array => {
      const copy = bytes.slice();
      const v = new DataView(copy.buffer);
      v.setUint16(4, 5, true);
      v.setUint16(6, 8, true);
      v.setUint16(30, 5, true);
      return copy;
    };

    it('writes log version 6 with flags 0 by default', () => {
      const bytes = closed();
      const v = new DataView(bytes.buffer);
      expect(v.getUint16(4, true)).toBe(6);
      expect(v.getUint16(30, true)).toBe(6);
      expect(bytes[41]).toBe(0);
      expect(readInputLog(bytes).header.worldFlags).toBe(0);
    });

    it('writes and reads the predators flag', () => {
      const bytes = closed({ worldFlags: 1 });
      expect(bytes[41]).toBe(1);
      expect(readInputLog(bytes).header.worldFlags).toBe(1);
    });

    it('reads a log 5 file as flags 0, keeping its own version words', () => {
      const log = readInputLog(asV5(closed()));
      expect(log.header).toMatchObject({
        logVersion: 5,
        protocolVersion: 8,
        snapshotLayoutVersion: 5,
        worldFlags: 0,
        scenario: 'trail-toy',
      });
    });

    it('refuses log versions 4 and 7, snapshot layouts 4 and 7, and unknown flag bits', () => {
      for (const ver of [4, 7]) {
        const b = closed();
        new DataView(b.buffer).setUint16(4, ver, true);
        expect(() => readInputLog(b)).toThrow(/unsupported log version/);
        const l = closed();
        new DataView(l.buffer).setUint16(30, ver, true);
        expect(() => readInputLog(l)).toThrow(/snapshot layout/);
      }
      const f = closed();
      f[41] = 2;
      expect(() => readInputLog(f)).toThrow(/world flags/);
    });

    it('resume turns a log 5 into a log 6 with flags 0 and keeps the records', () => {
      const old = asV5(closed());
      const resumed = InputLogWriter.resume(old).finishWithEnd(200, 1, 2);
      const v = new DataView(resumed.buffer);
      expect([
        v.getUint16(4, true),
        v.getUint16(6, true),
        v.getUint16(30, true),
        resumed[41],
      ]).toEqual([6, 9, 6, 0]);
      expect(resumed.length).toBe(old.length);
      expect(readInputLog(resumed).records).toEqual(readInputLog(old).records);
    });

    it('resume keeps the world flags of a log 6', () => {
      const on = closed({ worldFlags: 1 });
      const resumed = InputLogWriter.resume(on).finishWithEnd(200, 1, 2);
      expect(readInputLog(resumed).header.worldFlags).toBe(1);
    });
  });
});
