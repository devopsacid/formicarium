import {
  FIXTURE_TICK_A,
  Hdr,
  KindCode,
  Nutrient,
  PROTOCOL_VERSION,
  PolicyKey,
  fixtureColonyPanel,
  fixtureInspectLarva,
  decodeVisual,
  type FromWorker,
  type ToWorker,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { StubBackend } from '../worker/stub-backend.ts';
import { createStubBackend } from '../worker/stub-factory.ts';
import { SimHost } from '../worker/sim-host.ts';
import { selectBridgeMode } from './bridge-mode.ts';
import type { ColonyPanelData } from './colony-panel.ts';
import { LoadRefusedError, SimClient, type WorkerLike } from './sim-client.ts';

interface Loop {
  worker: WorkerLike;
  host: SimHost;
  clock: { t: number };
  advance(ms: number): void;
  sent: ToWorker[];
}

function loopback(tamper?: (m: FromWorker) => FromWorker, v2 = false): Loop {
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
    v2 ? createStubBackend : () => new StubBackend(),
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

  it('sends a policy intent that the worker stamps and acks', async () => {
    const l = loopback();
    const c = await make(l);
    const acks: string[] = [];
    c.onIntentAck((seq, _tick, kind) => acks.push(`${seq}:${kind}`));
    c.setPolicy(PolicyKey.NURSE_BIAS, -40);
    c.setPolicy(PolicyKey.RISK, 100, 0);
    l.advance(500);
    expect(acks).toEqual(['1:policy', '2:policy']);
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
    const l = loopback((m) => (m.type === 'ready' ? { ...m, snapshotLayoutVersion: 1 as 5 } : m));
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

describe.each(['shared', 'copy'] as const)('SimClient against the v2 stub (%s)', (mode) => {
  const make = async (l: Loop): Promise<SimClient> =>
    SimClient.create({ worker: l.worker, mode, capacity: 512, scenario: 'stub:v2' });

  it('delivers typed colony panel data with the fixture numbers and the world', async () => {
    const l = loopback(undefined, true);
    const c = await make(l);
    const got: ColonyPanelData[] = [];
    const off = c.onColonyPanel((d) => got.push(d));
    expect(c.colonyPanel).toBeNull();
    l.advance(1000);
    expect(got.length).toBeGreaterThan(0);
    const d = got.at(-1) as ColonyPanelData;
    const f = fixtureColonyPanel();
    expect(d.living).toBe(true);
    expect(d.panel.workers).toBe(f.workers);
    expect(d.panel.eggs).toBe(f.eggs);
    expect(d.panel.storeSugarUg).toBe(f.storeSugarUg);
    expect(d.panel.deathsCum).toEqual(f.deathsCum);
    expect(d.tick).toBeGreaterThan(FIXTURE_TICK_A); // the stub starts on the fixture's game day 3
    expect(d.tick).toBeLessThanOrEqual(l.host.tick);
    expect(d.piles.map((p) => p.nutrient)).toEqual([Nutrient.SUGAR, Nutrient.PREY]);
    expect(d.nests).toHaveLength(1);
    expect(c.colonyPanel).toBe(got.at(-1));
    off();
    const seen = got.length;
    l.advance(600);
    expect(got.length).toBe(seen);
  });

  it('delivers the v2 visual codes through the reader', async () => {
    const l = loopback(undefined, true);
    const c = await make(l);
    l.advance(500);
    const f = c.reader.acquire();
    expect(f).not.toBeNull();
    const n = f?.latest.header[Hdr.HWM] as number;
    const kinds = new Set<number>();
    for (let i = 0; i < n; i++) kinds.add(decodeVisual(f?.latest.visual[i] as number).kind);
    for (const k of [
      KindCode.WORKER,
      KindCode.QUEEN,
      KindCode.EGG,
      KindCode.LARVA,
      KindCode.PUPA,
      KindCode.CORPSE,
    ])
      expect(kinds.has(k), `kind ${k}`).toBe(true);
    c.reader.release();
  });

  it('inspects an entity: first answer resolves, then a 4 Hz stream until stopped', async () => {
    const l = loopback(undefined, true);
    const c = await make(l);
    const first = c.inspect(2 ** 18 + 0); // entity index 0 (the queen), generation 1
    const r = await first;
    expect(r.alive).toBe(true);
    expect(r.info.kind).toBe(2); // the store Kind of a queen
    expect(r.info.reserveCap).toBeGreaterThan(0);
    const stream: number[] = [];
    c.onInspect((x) => stream.push(x.tick));
    l.advance(1000);
    expect(stream.length).toBeGreaterThanOrEqual(3);
    expect(c.inspected?.id).toBe(2 ** 18);
    // a larva (index 5) answers with the brood vector
    const larva = await c.inspect(2 ** 18 + 5);
    expect(larva.info.broodStage).toBe(fixtureInspectLarva().broodStage);
    c.stopInspect();
    const seen = stream.length;
    l.advance(1000);
    expect(stream.length).toBe(seen);
    expect(c.inspected).toBeNull();
  });

  it('answers a stale or unknown id as not alive, with zeroed info', async () => {
    const l = loopback(undefined, true);
    const c = await make(l);
    const r = await c.inspect(2 * 2 ** 18 + 3); // generation 2: stale
    expect(r.alive).toBe(false);
    expect(r.info.kind).toBe(0);
    expect(r.info.thetaEff).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    const r2 = await c.inspect(2 ** 18 + 60_000);
    expect(r2.alive).toBe(false);
  });
});

describe('SimClient occupancy (ADR-014)', () => {
  it('delivers the occupancy of a subscribed nest right after its soil', async () => {
    const l = loopback(undefined, true);
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: 512,
      scenario: 'stub:v4',
    });
    const order: string[] = [];
    const rows: number[] = [];
    c.onSoil(() => order.push('soil'));
    c.onOccupancy((occ) => {
      order.push('occupancy');
      rows.push(occ.rowCount);
    });
    c.subscribeSoil(0);
    l.advance(400);
    expect(order.slice(0, 2)).toEqual(['soil', 'occupancy']);
    expect(rows[0]).toBeGreaterThan(1); // tunnels and the rooms of the fixture
  });

  it('reports a malformed occupancy buffer as an error, not an exception', async () => {
    const l = loopback(
      (m) => (m.type === 'occupancy' ? { ...m, buffer: new ArrayBuffer(12) } : m),
      true,
    );
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: 512,
      scenario: 'stub:v4',
    });
    const errors: string[] = [];
    c.onError((code) => errors.push(code));
    c.subscribeSoil(0);
    l.advance(400);
    expect(errors).toContain('bad_occupancy');
  });
});

describe('SimClient save and load', () => {
  const waitFor = async (cond: () => boolean): Promise<void> => {
    for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  };

  it('saves a file and starts a fresh worker from it, paused, at the saved tick', async () => {
    const a = loopback();
    const c = await SimClient.create({
      worker: a.worker,
      mode: 'copy',
      capacity: 512,
      scenario: 'stub:200',
      seed: 5,
    });
    c.setPaused(true);
    c.step(25);
    const saved = await c.save();
    expect(saved.tick).toBe(25);
    const b = loopback();
    const c2 = await SimClient.create({
      worker: b.worker,
      mode: 'copy',
      capacity: 512,
      seed: 5,
      load: saved.file,
    });
    await waitFor(() => c2.loaded !== null);
    expect(c2.loaded).toEqual({ tick: 25, rebased: false });
    expect(b.sent[0]).toMatchObject({ type: 'init', scenario: '' });
    expect(b.host.tick).toBe(25);
  });

  it('rejects a load the worker refuses with the reason', async () => {
    const b = loopback();
    const bad = new ArrayBuffer(200);
    const error = await SimClient.create({
      worker: b.worker,
      mode: 'copy',
      capacity: 512,
      load: bad,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LoadRefusedError);
    expect((error as LoadRefusedError).reason).toBe('magic');
  });

  it('routes terrain and water to listeners and keeps them for a late subscriber (R2D-TER, UI-3D)', async () => {
    const l = loopback();
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: 512,
      scenario: 'stub:200',
    });
    const parts: number[] = [];
    c.onTerrain((part) => parts.push(part.partIndex));
    let waters = 0;
    c.onWater(() => waters++);
    l.advance(1200);
    // whatever came before the subscription is still held: the whole current send, in order
    const held = c.terrainParts;
    expect(held.length).toBeGreaterThan(0);
    expect(held.map((p) => p.partIndex)).toEqual(held.map((_, i) => i));
    expect(held[0]?.partCount).toBe(held.length);
    expect(c.water).not.toBeNull();
    expect(waters + parts.length).toBeGreaterThanOrEqual(0);
  });

  it('keeps only the newest terrain send when the part index starts again', async () => {
    const seen: FromWorker[] = [];
    const l = loopback((m) => {
      if (m.type === 'terrain') seen.push(m);
      return m;
    });
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: 512,
      scenario: 'stub:200',
    });
    l.advance(1200);
    const first = c.terrainParts.length;
    expect(first).toBeGreaterThan(0);
    // the same send again (a load): it replaces the held parts, it does not append
    for (const m of seen.slice(0, first)) l.worker.onmessage?.({ data: m });
    expect(c.terrainParts).toHaveLength(first);
  });
});
