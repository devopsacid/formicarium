import {
  Agg,
  FIELD_OP_DATA,
  Hdr,
  PHASE_COUNT,
  PROTOCOL_VERSION,
  PheromoneType,
  decodeCellInfo,
  decodeFieldMessage,
  decodeWorldObjects,
  encodeOccupancy,
  readOccupancy,
  readSoil,
  type FromWorker,
  type ToWorker,
} from '@formicarium/protocol';
import {
  SharedSnapshotReader,
  createSharedSnapshotBuffer,
  type SnapshotFrame,
} from '@formicarium/protocol/bridge';
import { describe, expect, it } from 'vitest';
import type { IntentPayload } from '@formicarium/protocol';
import { SimBackendReal } from './real-backend.ts';
import { runReplay } from './replay-run.ts';
import { SimHost } from './sim-host.ts';
import { STUB_WORLD_PU, StubBackend } from './stub-backend.ts';
import { createStubBackend } from './stub-factory.ts';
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
  it('reports whether the backend can save in ready', () => {
    const r = rig();
    initShared(r);
    expect(r.out[0]?.message).toMatchObject({ type: 'ready', canSave: true });
    const bare = rig(() => {
      const b = new StubBackend();
      (b as { saveState?: unknown }).saveState = undefined;
      return b;
    });
    initShared(bare);
    expect(bare.out[0]?.message).toMatchObject({ type: 'ready', canSave: false });
  });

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
      protocolVersion: 99 as 7,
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

  it('acks only an intent the backend accepted; a refused one gets bad_intent and no seq', () => {
    class Refusing extends StubBackend {
      override applyIntent(intent: Parameters<StubBackend['applyIntent']>[0]): boolean {
        return intent.kind === 'brush' ? false : super.applyIntent(intent);
      }
    }
    const r = rig(() => new Refusing());
    initShared(r);
    r.out.length = 0;
    r.host.handle({
      type: 'intent',
      intent: {
        kind: 'brush',
        pheromone: 2,
        colony: 1,
        layer: 0,
        strength: 100,
        radiusCells: 3,
        points: Int32Array.of(STUB_WORLD_PU / 2, STUB_WORLD_PU / 2),
      },
    });
    const m = r.out.map((o) => o.message);
    expect(m.some((x) => x.type === 'intentAck')).toBe(false);
    expect(m.filter((x) => x.type === 'error')).toEqual([
      expect.objectContaining({ code: 'bad_intent' }),
    ]);
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 3 } });
    expect(r.out.map((o) => o.message).find((x) => x.type === 'intentAck')).toMatchObject({
      seq: 1,
    });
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

describe('SimHost failure handling', () => {
  class Failing extends StubBackend {
    failAt = 5;
    override step(): void {
      if (this.nextTick >= this.failAt) throw new Error('boom');
      super.step();
    }
  }
  const errors = (r: Rig): FromWorker[] =>
    r.out.map((o) => o.message).filter((m) => m.type === 'error');

  it('halts on the first tick exception: one error, no more ticks, no more pacing', () => {
    const r = rig(() => new Failing());
    initShared(r);
    r.advance(2000);
    expect(r.host.halted).toBe(true);
    expect(errors(r)).toEqual([{ type: 'error', code: 'tick', message: 'boom' }]);
    const t = r.host.tick;
    r.advance(10_000);
    expect(r.host.tick).toBe(t);
    expect(errors(r)).toHaveLength(1);
    // further commands are ignored, and do not post new errors
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 10 } });
    r.host.handle({ type: 'step', ticks: 3 });
    expect(r.host.tick).toBe(t);
    expect(errors(r)).toHaveLength(1);
  });

  it('halts when a debug step throws, and still exports the log', () => {
    const r = rig(() => new Failing());
    initShared(r);
    r.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    r.host.handle({ type: 'step', ticks: 20 });
    expect(r.host.halted).toBe(true);
    expect(errors(r)).toHaveLength(1);
    r.host.handle({ type: 'exportLog' });
    expect(types(r)).toContain('log');
  });
});

describe('SimHost intent validation', () => {
  const brush = (patch: Record<string, unknown> = {}): IntentPayload =>
    ({
      kind: 'brush',
      pheromone: PheromoneType.FoodTrail,
      colony: 0,
      layer: 0,
      strength: 100,
      radiusCells: 3,
      points: Int32Array.of(STUB_WORLD_PU / 2, STUB_WORLD_PU / 2),
      ...patch,
    }) as IntentPayload;

  it('rejects a bad intent with one bad_intent error, no ack, no seq and no state change', () => {
    const r = rig();
    initShared(r);
    r.out.length = 0;
    for (const bad of [
      brush({ strength: 300 }),
      brush({ radiusCells: 17 }),
      brush({ points: new Int32Array(3) }),
      brush({ points: Int32Array.of(2 ** 31 - 1, 0) }),
      { kind: 'focus', layer: 0, cx0: 0, cy0: 0, cx1: 9999, cy1: 0 } as IntentPayload,
    ]) {
      r.host.handle({ type: 'intent', intent: bad });
    }
    const m = r.out.map((o) => o.message);
    expect(m.filter((x) => x.type === 'error')).toHaveLength(5);
    expect(m.every((x) => x.type !== 'error' || x.code === 'bad_intent')).toBe(true);
    expect(m.some((x) => x.type === 'intentAck')).toBe(false);
    r.host.handle({ type: 'intent', intent: { kind: 'speed', level: 3 } });
    const ack = r.out.map((o) => o.message).find((x) => x.type === 'intentAck');
    expect(ack).toMatchObject({ seq: 1 }); // the rejected intents consumed no sequence number
  });

  it('keeps the exported log replayable after a strength-300 brush was rejected', () => {
    const r = rig(() => new SimBackendReal());
    r.host.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 3,
      scenario: 'trail-toy',
      antCount: 60,
      data: new ArrayBuffer(0),
      capacity: 1024,
      bridge: 'copy',
    });
    const world = r.out.map((o) => o.message).find((m) => m.type === 'world');
    expect(world).toBeDefined();
    r.advance(500);
    const mid = { x: 300 * 256, y: 500 * 256 };
    r.host.handle({
      type: 'intent',
      intent: brush({ strength: 300, points: Int32Array.of(mid.x, mid.y, mid.x + 5000, mid.y) }),
    });
    r.host.handle({
      type: 'intent',
      intent: brush({ strength: 200, points: Int32Array.of(mid.x, mid.y, mid.x + 5000, mid.y) }),
    });
    r.advance(1500);
    expect(r.out.filter((o) => o.message.type === 'error')).toHaveLength(1);
    r.host.handle({ type: 'exportLog' });
    const log = r.out.map((o) => o.message).find((m) => m.type === 'log');
    expect(log?.type).toBe('log');
    const report = runReplay(new Uint8Array((log as { buffer: ArrayBuffer }).buffer), () => 0);
    expect(report.error).toBeUndefined();
    expect(report.ok).toBe(true);
  });
});

describe('SimHost inspect (ADR-008 i.5)', () => {
  const inspects = (r: Rig): Extract<FromWorker, { type: 'inspect' }>[] =>
    r.out.flatMap((o) => (o.message.type === 'inspect' ? [o.message] : []));

  it('answers at once, repeats at the status rate and stops on id 0', () => {
    const r = rig(createStubBackend);
    r.host.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 1,
      scenario: 'stub:v2',
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
    });
    r.host.handle({ type: 'inspect', id: 2 ** 18 + 1 });
    expect(inspects(r)).toHaveLength(1);
    expect(inspects(r)[0]).toMatchObject({ id: 2 ** 18 + 1, alive: true });
    r.advance(2000);
    expect(inspects(r).length).toBeGreaterThanOrEqual(6);
    r.host.handle({ type: 'inspect', id: 0 });
    const n = inspects(r).length;
    r.advance(2000);
    expect(inspects(r)).toHaveLength(n);
  });

  it('says "not alive" when the backend cannot inspect, and rejects a bad id without stopping', () => {
    const r = rig();
    initCopy(r);
    r.host.handle({ type: 'inspect', id: 5 });
    expect(inspects(r)[0]).toMatchObject({ alive: false });
    expect(Array.from(inspects(r)[0]?.words ?? [1]).every((w) => w === 0)).toBe(true);
    r.host.handle({ type: 'inspect', id: -3 });
    expect(r.out.at(-1)?.message).toMatchObject({ type: 'error', code: 'bad_intent' });
    expect(r.host.halted).toBe(false);
  });
});

describe('SimHost protocol 5 messages (soil, cellInfo, save, load)', () => {
  const initV4 = (r: Rig): void =>
    r.host.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 1,
      scenario: 'stub:v4',
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
    });
  const soils = (r: Rig): Extract<FromWorker, { type: 'soil' }>[] =>
    r.out.flatMap((o) => (o.message.type === 'soil' ? [o.message] : []));
  const cells = (r: Rig): Extract<FromWorker, { type: 'cellInfo' }>[] =>
    r.out.flatMap((o) => (o.message.type === 'cellInfo' ? [o.message] : []));

  it('streams soil only after soilSubscribe: full once, then a delta when the stub toggles', () => {
    const r = rig(createStubBackend);
    initV4(r);
    r.advance(1000);
    expect(soils(r)).toHaveLength(0);
    r.host.handle({ type: 'soilSubscribe', nest: 0 });
    expect(soils(r)).toHaveLength(1);
    const first = readSoil((soils(r)[0] as { buffer: ArrayBuffer }).buffer);
    expect([first.nest, first.chunkCount, first.roomCount]).toEqual([0, 4, 3]);
    r.advance(1500); // 15 ticks at 1x: no toggle yet
    expect(soils(r)).toHaveLength(1);
    for (let i = 0; i < 2 && soils(r).length < 2; i++) r.advance(20_000);
    const delta = readSoil((soils(r)[1] as { buffer: ArrayBuffer }).buffer);
    expect([delta.nest, delta.chunkCount]).toEqual([0, 1]);
    r.host.handle({ type: 'soilSubscribe', nest: 255 });
    const n = soils(r).length;
    r.advance(20_000);
    expect(soils(r)).toHaveLength(n);
  });

  it('answers inspectCell now and at the status rate, and stops on nest 255', () => {
    const r = rig(createStubBackend);
    initV4(r);
    r.host.handle({ type: 'inspectCell', nest: 0, x: 35, y: 38 });
    expect(cells(r)).toHaveLength(1);
    expect(decodeCellInfo((cells(r)[0] as { words: Int32Array }).words)).toMatchObject({
      material: 0,
      flooded: true,
      roomId: 3,
    });
    r.advance(1000);
    expect(cells(r).length).toBeGreaterThan(2);
    r.host.handle({ type: 'inspectCell', nest: 255, x: 0, y: 0 });
    const n = cells(r).length;
    r.advance(1000);
    expect(cells(r)).toHaveLength(n);
  });

  it('answers a cell of a backend without cell words as outside, and rejects bad arguments', () => {
    const r = rig();
    initCopy(r);
    r.host.handle({ type: 'inspectCell', nest: 0, x: 1, y: 1 });
    expect(decodeCellInfo((cells(r)[0] as { words: Int32Array }).words).material).toBe(8);
    r.host.handle({ type: 'inspectCell', nest: 16, x: 1, y: 1 });
    expect(r.out.at(-1)?.message).toMatchObject({ type: 'error', code: 'bad_intent' });
    r.host.handle({ type: 'inspectCell', nest: 0, x: 1.5, y: 1 });
    expect(r.out.at(-1)?.message).toMatchObject({ type: 'error', code: 'bad_intent' });
    r.host.handle({ type: 'soilSubscribe', nest: 99 });
    expect(r.out.at(-1)?.message).toMatchObject({ type: 'error', code: 'bad_intent' });
    r.host.handle({ type: 'soilSubscribe', nest: 0 }); // no soil in this backend: nothing sent
    expect(soils(r)).toHaveLength(0);
    expect(r.host.halted).toBe(false);
  });

  it('answers save with save_failed and a load with load_refused when the backend has no hooks', async () => {
    const noHooks = (): StubBackend => {
      const b = new StubBackend();
      Object.defineProperty(b, 'saveState', { value: undefined });
      Object.defineProperty(b, 'loadState', { value: undefined });
      return b;
    };
    const r = rig(noHooks);
    initCopy(r);
    r.host.handle({ type: 'save', requestId: 3 });
    expect(r.out.at(-1)?.message).toMatchObject({ type: 'error', code: 'save_failed' });
    // bytes that are not a save: refused as `magic`
    const r2 = rig(noHooks);
    r2.host.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 1,
      scenario: '',
      load: new ArrayBuffer(8),
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
    });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(r2.out[0]?.message).toMatchObject({
      type: 'error',
      code: 'load_refused',
      reason: 'magic',
    });
    expect(r2.out.some((o) => o.message.type === 'ready')).toBe(false);
  });
});

describe('SimHost occupancy (protocol 7)', () => {
  class OccStub extends StubBackend {
    calls: { nest: number; force: boolean }[] = [];
    readSoil(nest: number): ArrayBuffer | null {
      return nest === 0 ? new ArrayBuffer(0) : null;
    }
    readOccupancy(nest: number, force: boolean): ArrayBuffer | null {
      this.calls.push({ nest, force });
      return encodeOccupancy(nest, 2, 0, new Int32Array(24), 1);
    }
  }
  const occ = (r: Rig): Extract<FromWorker, { type: 'occupancy' }>[] =>
    r.out.flatMap((o) => (o.message.type === 'occupancy' ? [o.message] : []));

  it('posts on subscribe right after soil, then every second status round, and stops on unsubscribe', () => {
    const backend = new OccStub();
    const r = rig(() => backend);
    r.host.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 1,
      scenario: 'stub:100',
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
    });
    r.advance(1000);
    expect(occ(r)).toHaveLength(0);
    expect(backend.calls).toHaveLength(0);
    r.host.handle({ type: 'soilSubscribe', nest: 0 });
    expect(backend.calls).toEqual([{ nest: 0, force: true }]);
    expect(occ(r)).toHaveLength(1);
    expect(readOccupancy((occ(r)[0] as { buffer: ArrayBuffer }).buffer).nestRow).toBe(0);
    expect((r.out.at(-1) as { transfer?: Transferable[] }).transfer).toHaveLength(1);
    const statuses = (): number => r.out.filter((o) => o.message.type === 'status').length;
    const s0 = statuses();
    r.advance(4000);
    const rounds = statuses() - s0;
    expect(rounds).toBeGreaterThanOrEqual(8);
    expect(backend.calls.length - 1).toBe(Math.floor(rounds / 2));
    expect(backend.calls.slice(1).every((c) => c.nest === 0 && !c.force)).toBe(true);
    r.host.handle({ type: 'soilSubscribe', nest: 255 });
    const n = backend.calls.length;
    r.advance(2000);
    expect(backend.calls).toHaveLength(n);
  });
});
