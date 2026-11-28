import { Hdr, PROTOCOL_VERSION, type FromWorker, type ToWorker } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { StubBackend } from '../worker/stub-backend.ts';
import { SimHost } from '../worker/sim-host.ts';
import { selectBridgeMode } from './bridge-mode.ts';
import { SimClient, type WorkerLike } from './sim-client.ts';

interface Loop {
  worker: WorkerLike;
  host: SimHost;
  clock: { t: number };
  advance(ms: number): void;
  sent: ToWorker[];
}

function loopback(tamper?: (m: FromWorker) => FromWorker): Loop {
  const clock = { t: 0 };
  const sent: ToWorker[] = [];
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => {
      sent.push(m);
      host.handle(m);
    },
    terminate: () => undefined,
  };
  const host = new SimHost(
    {
      post: (m) => worker.onmessage?.({ data: tamper ? tamper(m) : m }),
      now: () => clock.t,
    },
    () => new StubBackend(),
  );
  return {
    worker,
    host,
    clock,
    sent,
    advance(ms) {
      for (let s = 0; s < ms; s += 8) {
        clock.t += 8;
        host.loop();
      }
    },
  };
}

describe('selectBridgeMode', () => {
  const base = { crossOriginIsolated: true, hasSharedArrayBuffer: true, search: '' };
  it('uses shared only when isolated and available', () => {
    expect(selectBridgeMode(base)).toBe('shared');
    expect(selectBridgeMode({ ...base, crossOriginIsolated: false })).toBe('copy');
    expect(selectBridgeMode({ ...base, hasSharedArrayBuffer: false })).toBe('copy');
  });
  it('?bridge=copy forces copy', () => {
    expect(selectBridgeMode({ ...base, search: '?bridge=copy' })).toBe('copy');
    expect(selectBridgeMode({ ...base, search: '?dots=10&bridge=copy' })).toBe('copy');
    expect(selectBridgeMode({ ...base, search: '?bridge=shared' })).toBe('shared');
  });
});

describe.each(['shared', 'copy'] as const)('SimClient (%s)', (mode) => {
  const make = async (l: Loop): Promise<SimClient> =>
    SimClient.create({ worker: l.worker, mode, capacity: 512, scenario: 'stub:200' });

  it('initialises and exposes frames through one reader', async () => {
    const l = loopback();
    const c = await make(l);
    expect(c.mode).toBe(mode);
    l.advance(1000);
    const f = c.reader.acquire();
    expect(f).not.toBeNull();
    expect(f?.latest.header[Hdr.LIVE_COUNT]).toBe(200);
    expect(f?.latest.header[Hdr.TICK]).toBe(l.host.tick);
    expect(f?.prev).not.toBeNull();
    c.reader.release();
  });

  it('delivers status, aggregates and acks to subscribers', async () => {
    const l = loopback();
    const c = await make(l);
    const statuses: number[] = [];
    const aggs: number[] = [];
    const acks: string[] = [];
    c.onStatus((s) => statuses.push(s.tick));
    c.onAggregates((a) => aggs.push(a[0] as number));
    c.onIntentAck((seq, _tick, kind) => acks.push(`${seq}:${kind}`));
    c.setSpeed(3);
    c.setPaused(true);
    l.advance(1000);
    expect(statuses.length).toBeGreaterThan(0);
    expect(aggs.every((n) => n === 200)).toBe(true);
    expect(acks).toEqual(['1:speed', '2:pause']);
    expect(c.status?.paused).toBe(true);
    expect(c.status?.speed).toBe(3);
  });

  it('delivers the world right after ready and fields on request', async () => {
    const l = loopback();
    const c = await make(l);
    const w = await c.whenWorld();
    expect(w.widthPu).toBeGreaterThan(0);
    expect(c.world).toBe(w);
    const got: number[] = [];
    c.onFields((_tick, entries) => got.push(entries.length));
    c.setOverlay(0, [0]);
    c.send({
      kind: 'brush',
      pheromone: 0,
      colony: 0,
      layer: 0,
      strength: 255,
      radiusCells: 2,
      points: Int32Array.of(25600, 25600),
    });
    l.advance(1000);
    expect(got.length).toBeGreaterThan(0);
  });

  it('unsubscribes', async () => {
    const l = loopback();
    const c = await make(l);
    let n = 0;
    const off = c.onStatus(() => n++);
    l.advance(600);
    off();
    const seen = n;
    l.advance(1000);
    expect(n).toBe(seen);
  });

  it('exports the log and surfaces worker errors', async () => {
    const l = loopback();
    const c = await make(l);
    const errors: string[] = [];
    c.onError((code) => errors.push(code));
    const log = await c.exportLog();
    expect(log.byteLength).toBe(0);
    c.send({ kind: 'speed', level: 5 as 1 });
    expect(errors).toEqual(['bad_intent']);
  });
});

describe('SimClient handshake', () => {
  it('fails on a version mismatch at ready', async () => {
    const l = loopback((m) => (m.type === 'ready' ? { ...m, snapshotLayoutVersion: 2 as 1 } : m));
    await expect(
      SimClient.create({ worker: l.worker, mode: 'copy', capacity: 64 }),
    ).rejects.toThrow(/version/);
  });

  it('sends the sab only in shared mode', async () => {
    const a = loopback();
    await SimClient.create({ worker: a.worker, mode: 'shared', capacity: 64 });
    expect(a.sent[0]).toMatchObject({
      type: 'init',
      bridge: 'shared',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect('sab' in (a.sent[0] as object)).toBe(true);
    const b = loopback();
    await SimClient.create({ worker: b.worker, mode: 'copy', capacity: 64 });
    expect('sab' in (b.sent[0] as object)).toBe(false);
  });
});
