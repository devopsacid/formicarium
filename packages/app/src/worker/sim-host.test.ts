import {
  Agg,
  FIELD_OP_DATA,
  Hdr,
  PHASE_COUNT,
  PROTOCOL_VERSION,
  PheromoneType,
  decodeFieldMessage,
  decodeWorldObjects,
  type FromWorker,
  type ToWorker,
} from '@formicarium/protocol';
import {
  SharedSnapshotReader,
  createSharedSnapshotBuffer,
  type SnapshotFrame,
} from '@formicarium/protocol/bridge';
import { describe, expect, it } from 'vitest';
import { SimHost } from './sim-host.ts';
import { STUB_WORLD_PU, StubBackend } from './stub-backend.ts';
import type { SimBackendFactory } from './backend.ts';

const CAP = 256;

interface Rig {
  host: SimHost;
  out: { message: FromWorker; transfer: Transferable[] | undefined }[];
  clock: { t: number };
  advance(ms: number): void;
}

function rig(factory: SimBackendFactory = () => new StubBackend(), clock = { t: 0 }): Rig {
  const out: Rig['out'] = [];
  const host = new SimHost(
    { post: (message, transfer) => out.push({ message, transfer }), now: () => clock.t },
    factory,
  );
  return {
    host,
    out,
    clock,
    advance(ms: number) {
      for (let spent = 0; spent < ms; spent += 8) {
        clock.t += 8;
        host.loop();
      }
    },
  };
}

function initShared(r: Rig): SharedArrayBuffer {
  const sab = createSharedSnapshotBuffer(CAP);
  r.host.handle({
    type: 'init',
    protocolVersion: PROTOCOL_VERSION,
    seed: 1,
    scenario: 'stub:100',
    data: new ArrayBuffer(0),
    capacity: CAP,
    bridge: 'shared',
    sab,
  });
  return sab;
}

function initCopy(r: Rig): void {
  r.host.handle({
    type: 'init',
    protocolVersion: PROTOCOL_VERSION,
    seed: 1,
    scenario: 'stub:100',
    data: new ArrayBuffer(0),
    capacity: CAP,
    bridge: 'copy',
  });
}

const types = (r: Rig): string[] => r.out.map((o) => o.message.type);

describe('SimHost', () => {
  it('answers init with ready and publishes tick 0', () => {
    const r = rig();
    const sab = initShared(r);
    expect(r.out[0]?.message).toMatchObject({ type: 'ready', bridge: 'shared', capacity: CAP });
    const reader = new SharedSnapshotReader(sab);
    const f = reader.acquire() as SnapshotFrame;
    expect(f.latest.header[Hdr.TICK]).toBe(0);
    expect(f.latest.header[Hdr.LIVE_COUNT]).toBe(100);
    reader.release();
  });

  it('rejects a protocol version mismatch', () => {
    const r = rig();
    r.host.handle({
      type: 'init',
      protocolVersion: 99 as 2,
      seed: 1,
      scenario: 'x',
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
    });
    expect(r.out[0]?.message).toMatchObject({ type: 'error', code: 'protocol_version' });
  });

  it('paces ticks with the wall clock at each speed and stops on pause', () => {
    const r = rig();
    initShared(r);
    r.advance(10_000);
    expect(Math.abs(r.host.tick - 100)).toBeLessThanOrEqual(2);
    const t1 = r.host.tick;
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 3 } });
    r.advance(10_000);
    expect(Math.abs(r.host.tick - t1 - 300)).toBeLessThanOrEqual(3);
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    const t2 = r.host.tick;
    r.advance(5000);
    expect(r.host.tick).toBe(t2);
    r.host.handle({ type: 'step', ticks: 5 });
    expect(r.host.tick).toBe(t2 + 5);
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: false } });
    r.advance(1000);
    expect(r.host.tick).toBeGreaterThan(t2 + 5);
  });

  it('stamps intents with the next tick and a run-wide seq, and acks them', () => {
    const r = rig();
    initShared(r);
    r.advance(1000);
    const tick = r.host.tick;
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 10 } });
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    const acks = r.out.map((o) => o.message).filter((m) => m.type === 'intentAck');
    expect(acks).toEqual([
      { type: 'intentAck', seq: 1, tick, kind: 'speed' },
      { type: 'intentAck', seq: 2, tick, kind: 'pause' },
    ]);
  });

  it('drops a focus equal to the current one before stamping', () => {
    const r = rig();
    initShared(r);
    const focus = { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 3, cy1: 3 } as const;
    r.host.handle({ type: 'intent', intent: focus });
    r.host.handle({ type: 'intent', intent: focus });
    r.host.handle({ type: 'intent', intent: { ...focus, cx1: 4 } });
    expect(types(r).filter((t) => t === 'intentAck')).toHaveLength(2);
  });

  it('rejects an unknown speed level without stamping', () => {
    const r = rig();
    initShared(r);
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 7 as 1 } });
    expect(r.out.at(-1)?.message).toMatchObject({ type: 'error', code: 'bad_intent' });
  });

  it('writes bridge aggregates, speed and paused flag into the snapshot', () => {
    const r = rig();
    const sab = initShared(r);
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 3 } });
    r.advance(2000);
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    const reader = new SharedSnapshotReader(sab);
    const f = reader.acquire() as SnapshotFrame;
    expect(f.latest.header[Hdr.SPEED]).toBe(3);
    expect((f.latest.header[Hdr.FLAGS] as number) & 2).toBe(2);
    expect(f.latest.aggregates[Agg.INTENTS_APPLIED]).toBe(2);
    expect(f.latest.aggregates[Agg.ANTS_ALIVE]).toBe(100);
    reader.release();
  });

  it('sends status at about 4 Hz', () => {
    const r = rig();
    initShared(r);
    r.out.length = 0;
    r.advance(4000);
    const n = types(r).filter((t) => t === 'status').length;
    expect(n).toBeGreaterThanOrEqual(14);
    expect(n).toBeLessThanOrEqual(18);
  });

  it('copy mode: transfers snapshots, skips and counts publishes when buffers are not returned', () => {
    const r = rig();
    initCopy(r);
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 10 } });
    r.advance(3000);
    const snaps = r.out.filter((o) => o.message.type === 'snapshot');
    expect(snaps).toHaveLength(4); // pool of 4, nothing returned
    expect(snaps[0]?.transfer).toHaveLength(1);
    // return one buffer: publishing resumes
    const first = snaps[0]?.message as Extract<FromWorker, { type: 'snapshot' }>;
    r.host.handle({ type: 'returnBuffer', buffer: first.buffer });
    r.advance(500);
    expect(r.out.filter((o) => o.message.type === 'snapshot')).toHaveLength(5);
  });

  it('copy mode: a publish skipped while paused is retried once a buffer comes back', () => {
    const r = rig();
    initCopy(r);
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    for (let i = 0; i < 6; i++) r.host.handle({ type: 'step', ticks: 1 });
    const snaps = (): Extract<FromWorker, { type: 'snapshot' }>[] =>
      r.out.filter((o) => o.message.type === 'snapshot').map((o) => o.message as never);
    expect(snaps()).toHaveLength(4); // pool of 4, the later publishes were skipped
    expect(snaps().at(-1)?.tick).toBeLessThan(r.host.tick);
    r.host.handle({ type: 'returnBuffer', buffer: (snaps()[0] as { buffer: ArrayBuffer }).buffer });
    r.advance(40); // paused, no ticks due: the pending publish goes out
    expect(snaps()).toHaveLength(5);
    expect(snaps().at(-1)?.tick).toBe(r.host.tick);
    r.advance(200);
    expect(snaps()).toHaveLength(5); // and only once
  });

  it('does not spiral when ticks are slower than real time', () => {
    const clock = { t: 0 };
    class Slow extends StubBackend {
      override step(): void {
        super.step();
        clock.t += 60; // each tick costs 60 ms of wall time
      }
    }
    const r = rig(() => new Slow(), clock);
    initShared(r);
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 10 } });
    const startWall = clock.t;
    let loops = 0;
    while (clock.t - startWall < 5000) {
      clock.t += 8;
      r.host.loop();
      loops++;
    }
    // Each loop iteration is bounded by the batch budget, so wall time keeps advancing and
    // the host keeps answering (status messages) instead of running an unbounded catch-up.
    expect(loops).toBeGreaterThan(20);
    const lag = r.out
      .map((o) => o.message)
      .filter((m): m is Extract<FromWorker, { type: 'status' }> => m.type === 'status')
      .map((m) => m.lagTicks);
    expect(Math.max(...lag)).toBeLessThanOrEqual(20);
  });

  it('exports a log through the backend', () => {
    const r = rig();
    initShared(r);
    r.host.handle({ type: 'exportLog' } satisfies ToWorker);
    expect(r.out.at(-1)?.message.type).toBe('log');
  });

  it('posts the world right after ready and again when piles change', () => {
    const r = rig();
    initCopy(r);
    expect(types(r).slice(0, 2)).toEqual(['ready', 'world']);
    const first = r.out.find((o) => o.message.type === 'world');
    expect(decodeWorldObjects((first?.message as { buffer: ArrayBuffer }).buffer).widthPu).toBe(
      STUB_WORLD_PU,
    );
    const n = types(r).filter((x) => x === 'world').length;
    r.advance(2000);
    expect(types(r).filter((x) => x === 'world').length).toBeGreaterThan(n);
  });

  it('streams field chunks for the requested overlay after a brush intent', () => {
    const r = rig();
    initCopy(r);
    r.host.handle({ type: 'overlay', colony: 0, types: [PheromoneType.FoodTrail] });
    r.host.handle({
      type: 'intent',
      intent: {
        kind: 'brush',
        pheromone: PheromoneType.FoodTrail,
        colony: 0,
        layer: 0,
        strength: 200,
        radiusCells: 3,
        points: Int32Array.of(25600, 25600, 51200, 25600),
      },
    });
    r.advance(600);
    const msg = r.out.find((o) => o.message.type === 'fields');
    expect(msg).toBeDefined();
    const entries = decodeFieldMessage((msg?.message as { buffer: ArrayBuffer }).buffer);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]?.op).toBe(FIELD_OP_DATA);
    expect(msg?.transfer).toHaveLength(1);
  });

  it('sends no fields without an overlay request', () => {
    const r = rig();
    initCopy(r);
    r.advance(1000);
    expect(types(r)).not.toContain('fields');
  });

  it('hands the scenario and ant count to the backend factory', () => {
    const seen: { scenario?: string; antCount?: number | undefined }[] = [];
    const r = rig((scenario) => {
      const b = new StubBackend();
      const init = b.init.bind(b);
      b.init = (o): void => {
        seen.push({ scenario, antCount: o.antCount });
        init(o);
      };
      return b;
    });
    r.host.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 5,
      scenario: 'stub:10',
      antCount: 77,
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
    });
    expect(seen).toEqual([{ scenario: 'stub:10', antCount: 77 }]);
  });

  it('copies the backend phase times into aggregate words 205 to 216', () => {
    const r = rig(() => {
      class Timed extends StubBackend {
        phaseMicros(): Float64Array {
          return Float64Array.from({ length: PHASE_COUNT }, (_, i) => i * 10 + 0.4);
        }
      }
      return new Timed();
    });
    const sab = initShared(r);
    const reader = new SharedSnapshotReader(sab);
    const f = reader.acquire() as SnapshotFrame;
    const a = f.latest.aggregates;
    for (let p = 0; p < PHASE_COUNT; p++) expect(a[Agg.PHASE_US_FIRST + p]).toBe(p * 10);
    expect(Agg.PHASE_US_LAST - Agg.PHASE_US_FIRST + 1).toBe(PHASE_COUNT);
    reader.release();
  });

  it('answers a replay message with a replayResult and needs no init', () => {
    const r = rig();
    r.host.handle({ type: 'replay', log: new ArrayBuffer(64) });
    const m = r.out.find((o) => o.message.type === 'replayResult')?.message as {
      result: { ok: boolean; error?: string };
    };
    expect(m.result.ok).toBe(false);
    expect(m.result.error).toMatch(/magic/);
  });
});
