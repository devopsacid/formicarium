import {
  ENTITY_LAYOUT_VERSION,
  INPUT_LOG_VERSION,
  MAX_SAVE_BODY_BYTES,
  PROTOCOL_VERSION,
  SNAPSHOT_LAYOUT_VERSION,
  SaveFlag,
  SaveFormatError,
  decodeSaveHeader,
  encodeSaveHeader,
  murmur3Bytes,
  type FromWorker,
  type LoadRefusal,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import type { SaveSnapshot } from './backend.ts';
import {
  currentSaveBuild,
  deflateBytes,
  packSave,
  saveScenarioId,
  unpackSave,
} from './save-host.ts';
import { SimHost } from './sim-host.ts';
import { StubBackend } from './stub-backend.ts';

const CAP = 256;

function stubRun(ticks: number, scenario = 'stub:100', seed = 7): StubBackend {
  const b = new StubBackend();
  b.init({ seed, scenario, data: new ArrayBuffer(0), capacity: CAP });
  for (let i = 0; i < ticks; i++) b.step();
  return b;
}

async function refusalOf(p: Promise<unknown>): Promise<LoadRefusal> {
  try {
    await p;
  } catch (error) {
    if (error instanceof SaveFormatError) return error.reason;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('packSave and unpackSave', () => {
  it('round-trips a compressed save and keeps the header facts', async () => {
    const snap = stubRun(40).saveState();
    const file = await packSave(snap);
    const { header } = decodeSaveHeader(file);
    expect(header.flags & SaveFlag.COMPRESSED).toBe(SaveFlag.COMPRESSED);
    expect(header.storedBytes).toBeLessThan(header.bodyBytes);
    expect(header).toMatchObject({ tick: 40, seed: 7, capacity: CAP, id: 'stub:100' });
    const out = await unpackSave(file, currentSaveBuild({ capacity: CAP }));
    expect(out.body).toEqual(snap.body);
  });

  it('stores the body uncompressed when asked (hosts without CompressionStream)', async () => {
    const snap = stubRun(5).saveState();
    const file = await packSave(snap, { compress: false });
    const { header } = decodeSaveHeader(file);
    expect(header.flags & SaveFlag.COMPRESSED).toBe(0);
    expect(header.storedBytes).toBe(header.bodyBytes);
    expect((await unpackSave(file)).body).toEqual(snap.body);
  });

  it('refuses a flipped body byte as checksum, a truncated file as corrupt', async () => {
    const file = await packSave(stubRun(5).saveState(), { compress: false });
    const flipped = file.slice();
    flipped[flipped.length - 20] = (flipped[flipped.length - 20] as number) ^ 0xff;
    expect(await refusalOf(unpackSave(flipped))).toBe('checksum');
    expect(await refusalOf(unpackSave(file.subarray(0, file.length - 9)))).toBe('corrupt');
    expect(await refusalOf(unpackSave(file.subarray(0, 30)))).toBe('corrupt');
  });

  it('refuses another magic, another build version and a different capacity', async () => {
    const file = await packSave(stubRun(5).saveState());
    const bad = file.slice();
    bad[0] = 0;
    expect(await refusalOf(unpackSave(bad))).toBe('magic');
    expect(
      await refusalOf(
        unpackSave(file, { ...currentSaveBuild(), protocolVersion: PROTOCOL_VERSION + 1 }),
      ),
    ).toBe('version');
    expect(await refusalOf(unpackSave(file, currentSaveBuild({ capacity: CAP * 2 })))).toBe(
      'capacity',
    );
  });

  it('refuses a body whose declared size is over the cap, without inflating', async () => {
    const snap = stubRun(5).saveState();
    const file = await packSave(snap);
    const { header, length } = decodeSaveHeader(file);
    const lying = encodeSaveHeader({
      ...header,
      bodyBytes: MAX_SAVE_BODY_BYTES + 1,
    });
    const forged = new Uint8Array(lying.length + (file.length - length));
    forged.set(lying);
    forged.set(file.subarray(length), lying.length);
    expect(await refusalOf(unpackSave(forged))).toBe('too_large');
  });

  it('aborts a zip bomb that inflates past its declared size', async () => {
    const big = new Uint8Array(8 * 1024 * 1024); // 8 MiB of zeros deflates to a few KiB
    const stored = await deflateBytes(big);
    expect(stored.length).toBeLessThan(64 * 1024);
    const snap = stubRun(1).saveState();
    const small: SaveSnapshot = { ...snap, body: new Uint8Array(1024) };
    const file = await packSave(small);
    const { header, length } = decodeSaveHeader(file);
    const head = encodeSaveHeader({
      ...header,
      bodyBytes: 1024,
      storedBytes: stored.length,
    });
    const forged = new Uint8Array(head.length + stored.length);
    forged.set(head);
    forged.set(stored, head.length);
    expect(length).toBeGreaterThan(0);
    expect(await refusalOf(unpackSave(forged))).toBe('corrupt');
  });

  it('refuses garbage where a deflate stream should be', async () => {
    const snap = stubRun(1).saveState();
    const file = await packSave(snap);
    const { header, length } = decodeSaveHeader(file);
    const junk = new Uint8Array(header.storedBytes).fill(0xab);
    const forged = new Uint8Array(length + junk.length);
    forged.set(file.subarray(0, length));
    forged.set(junk, length);
    const r = await refusalOf(unpackSave(forged));
    expect(['corrupt', 'checksum']).toContain(r);
  });

  it('reads the scenario id from a header and tolerates junk', async () => {
    const file = await packSave(stubRun(1, 'stub:v3').saveState());
    expect(saveScenarioId(file.slice().buffer as ArrayBuffer)).toBe('stub:v3');
    expect(saveScenarioId(new ArrayBuffer(3))).toBeNull();
  });

  it('checksum is murmur3 of the uncompressed body', async () => {
    const snap = stubRun(3).saveState();
    const { header } = decodeSaveHeader(await packSave(snap));
    expect(header.bodyChecksum).toBe(murmur3Bytes(snap.body, 0));
    expect([
      header.protocolVersion,
      header.entityLayoutVersion,
      header.inputLogVersion,
      header.snapshotLayoutVersion,
    ]).toEqual([
      PROTOCOL_VERSION,
      ENTITY_LAYOUT_VERSION,
      INPUT_LOG_VERSION,
      SNAPSHOT_LAYOUT_VERSION,
    ]);
  });
});

interface Rig {
  host: SimHost;
  out: { message: FromWorker; transfer: Transferable[] | undefined }[];
}

function rig(): Rig {
  const out: Rig['out'] = [];
  const host = new SimHost(
    { post: (message, transfer) => out.push({ message, transfer }), now: () => 0 },
    () => new StubBackend(),
  );
  return { host, out };
}

function init(r: Rig, extra: { scenario: string; load?: ArrayBuffer; capacity?: number }): void {
  r.host.handle({
    type: 'init',
    protocolVersion: PROTOCOL_VERSION,
    seed: 7,
    scenario: extra.scenario,
    ...(extra.load === undefined ? {} : { load: extra.load }),
    data: new ArrayBuffer(0),
    capacity: extra.capacity ?? CAP,
    bridge: 'copy',
  });
}

const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!cond()) throw new Error('timed out');
};

describe('SimHost save and load', () => {
  it('answers save with a transferred file at the tick boundary', async () => {
    const r = rig();
    init(r, { scenario: 'stub:100' });
    r.host.handle({ type: 'step', ticks: 0 });
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    r.host.handle({ type: 'step', ticks: 12 });
    r.host.handle({ type: 'save', requestId: 9 });
    await until(() => r.out.some((o) => o.message.type === 'saved'));
    const saved = r.out.find((o) => o.message.type === 'saved');
    const msg = saved?.message as Extract<FromWorker, { type: 'saved' }>;
    expect(msg).toMatchObject({ requestId: 9, tick: 12 });
    expect(saved?.transfer).toEqual([msg.file]);
    expect(decodeSaveHeader(new Uint8Array(msg.file)).header.tick).toBe(12);
  });

  it('loads a save into a fresh host: same tick, paused, `loaded` after `ready`, same future', async () => {
    const a = rig();
    init(a, { scenario: 'stub:100' });
    a.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    a.host.handle({ type: 'step', ticks: 30 });
    a.host.handle({ type: 'save', requestId: 1 });
    await until(() => a.out.some((o) => o.message.type === 'saved'));
    const file = (
      a.out.find((o) => o.message.type === 'saved')?.message as {
        file: ArrayBuffer;
      }
    ).file;
    a.host.handle({ type: 'step', ticks: 20 });
    a.host.handle({ type: 'save', requestId: 2 });
    await until(() => a.out.filter((o) => o.message.type === 'saved').length === 2);
    const straight = (
      a.out.filter((o) => o.message.type === 'saved')[1]?.message as {
        file: ArrayBuffer;
      }
    ).file;

    const b = rig();
    init(b, { scenario: '', load: file });
    await until(() => b.out.some((o) => o.message.type === 'loaded'));
    const kinds = b.out.map((o) => o.message.type);
    expect(kinds.indexOf('ready')).toBeLessThan(kinds.indexOf('loaded'));
    expect(b.out.find((o) => o.message.type === 'loaded')?.message).toMatchObject({
      tick: 30,
      rebased: false,
    });
    expect(b.host.tick).toBe(30);
    b.host.handle({ type: 'step', ticks: 20 });
    b.host.handle({ type: 'save', requestId: 3 });
    await until(() => b.out.some((o) => o.message.type === 'saved'));
    const resumed = (
      b.out.find((o) => o.message.type === 'saved')?.message as {
        file: ArrayBuffer;
      }
    ).file;
    const hs = decodeSaveHeader(new Uint8Array(straight)).header;
    const hr = decodeSaveHeader(new Uint8Array(resumed)).header;
    expect([hr.tick, hr.hashA, hr.hashB]).toEqual([hs.tick, hs.hashA, hs.hashB]);
  });

  it('refuses a damaged file with the reason and no ready', async () => {
    const a = rig();
    init(a, { scenario: 'stub:100' });
    a.host.handle({ type: 'save', requestId: 1 });
    await until(() => a.out.some((o) => o.message.type === 'saved'));
    const file = new Uint8Array(
      (a.out.find((o) => o.message.type === 'saved')?.message as { file: ArrayBuffer }).file,
    ).slice();
    file[file.length - 1] = (file[file.length - 1] as number) ^ 0x55;
    const b = rig();
    init(b, { scenario: '', load: file.buffer as ArrayBuffer });
    await until(() => b.out.length > 0);
    expect(b.out[0]?.message).toMatchObject({ type: 'error', code: 'load_refused' });
    expect(b.out.some((o) => o.message.type === 'ready')).toBe(false);
  });

  it('refuses a file for another capacity', async () => {
    const a = rig();
    init(a, { scenario: 'stub:100' });
    a.host.handle({ type: 'save', requestId: 1 });
    await until(() => a.out.some((o) => o.message.type === 'saved'));
    const file = (a.out.find((o) => o.message.type === 'saved')?.message as { file: ArrayBuffer })
      .file;
    const b = rig();
    init(b, { scenario: '', load: file, capacity: CAP * 2 });
    await until(() => b.out.length > 0);
    expect(b.out[0]?.message).toMatchObject({ code: 'load_refused', reason: 'capacity' });
  });

  it('refuses a valid file as version when the backend cannot load yet', async () => {
    const a = rig();
    init(a, { scenario: 'stub:100' });
    a.host.handle({ type: 'save', requestId: 1 });
    await until(() => a.out.some((o) => o.message.type === 'saved'));
    const file = (a.out.find((o) => o.message.type === 'saved')?.message as { file: ArrayBuffer })
      .file;
    const out: Rig['out'] = [];
    const host = new SimHost(
      { post: (message, transfer) => out.push({ message, transfer }), now: () => 0 },
      () => {
        const b = new StubBackend();
        Object.defineProperty(b, 'loadState', { value: undefined });
        return b;
      },
    );
    init({ host, out }, { scenario: '', load: file });
    await until(() => out.length > 0);
    expect(out[0]?.message).toMatchObject({ code: 'load_refused', reason: 'version' });
  });
});
