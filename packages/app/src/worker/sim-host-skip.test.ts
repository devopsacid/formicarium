/** "Skip to next event" in the worker host (protocol 8): slicing, stops, cancel, determinism. */
import {
  Agg,
  ColonyFlag,
  FoundingState,
  PROTOCOL_VERSION,
  SkipEvent,
  type FromWorker,
  type IntentPayload,
} from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { SimBackend } from './backend.ts';
import { SimBackendReal } from './real-backend.ts';
import { SimHost } from './sim-host.ts';
import { StubBackend } from './stub-backend.ts';

vi.setConfig({ testTimeout: 120_000 });

/** A stub whose aggregates carry a living colony that digs in at tick 300 and seals at 900. */
class EventBackend extends StubBackend {
  override writeAggregates(out: Int32Array): void {
    super.writeAggregates(out);
    out[Agg.COLONY_FLAGS] = ColonyFlag.LIVING_MODEL | ColonyFlag.QUEEN_ALIVE;
    const t = this.nextTick;
    out[Agg.FOUNDING_STATE] =
      t >= 900 ? FoundingState.SEALED : t >= 300 ? FoundingState.DIGGING : FoundingState.WALKING;
    out[Agg.WAR_PLAYER_COLONY] = 255;
  }
}

interface Rig {
  host: SimHost;
  out: FromWorker[];
  clock: { t: number };
  backends: SimBackend[];
  ends(): Extract<FromWorker, { type: 'skipEnd' }>[];
}

/** `tickMs` is the wall time one `now()` call costs (0 = a frozen clock). */
function rig(factory: () => SimBackend, tickMs = 0): Rig {
  const out: FromWorker[] = [];
  const clock = { t: 0 };
  const backends: SimBackend[] = [];
  const host = new SimHost(
    {
      post: (m) => out.push(m),
      now: () => {
        clock.t += tickMs;
        return clock.t;
      },
    },
    () => {
      const b = factory();
      backends.push(b);
      return b;
    },
  );
  return {
    host,
    out,
    clock,
    backends,
    ends: () =>
      out.filter((m): m is Extract<FromWorker, { type: 'skipEnd' }> => m.type === 'skipEnd'),
  };
}

const CAPACITY = 256;
function init(r: Rig, scenario: string, capacity = CAPACITY, antCount?: number): void {
  r.host.handle({
    type: 'init',
    protocolVersion: PROTOCOL_VERSION,
    seed: 1,
    scenario,
    ...(antCount === undefined ? {} : { antCount }),
    data: new ArrayBuffer(0),
    capacity,
    bridge: 'copy',
  });
}
const intent = (r: Rig, payload: IntentPayload): void =>
  r.host.handle({ type: 'intent', intent: payload });
const skipping = (r: Rig): boolean | undefined => {
  const s = [...r.out].reverse().find((m) => m.type === 'status');
  return s?.type === 'status' ? s.skipping : undefined;
};

describe('SimHost skip', () => {
  it('runs unthrottled to the next event, stops there and says which', () => {
    const r = rig(() => new EventBackend());
    init(r, 'stub:50');
    r.host.handle({ type: 'skip', on: true });
    expect(skipping(r)).toBe(true);
    r.host.loop();
    const ends = r.ends();
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ event: SkipEvent.DUG_IN });
    // checked every few ticks, so it stops within one check of the change
    expect(r.host.tick).toBeGreaterThanOrEqual(300);
    expect(r.host.tick).toBeLessThan(310);
    expect(skipping(r)).toBeUndefined();
    // a second skip carries on to the next event
    r.host.handle({ type: 'skip', on: true });
    r.host.loop();
    expect(r.ends()[1]).toMatchObject({ event: SkipEvent.SEALED });
  });

  it('works in time slices: one loop pass does not run the whole skip, and a pause cancels', () => {
    const r = rig(() => new EventBackend(), 0.5);
    init(r, 'stub:50');
    intent(r, { kind: 'speed', level: 3 });
    r.host.handle({ type: 'skip', on: true });
    r.host.loop();
    const after = r.host.tick;
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(300); // the slice ended on the budget, the worker could answer
    expect(r.ends()).toHaveLength(0);
    intent(r, { kind: 'pause', paused: true });
    expect(r.ends()).toEqual([
      { type: 'skipEnd', tick: after, event: SkipEvent.CANCELLED, detail: 0 },
    ]);
    r.host.loop();
    expect(r.host.tick).toBe(after); // paused
  });

  it('a skip request can be cancelled by the client message, and the speed returns', () => {
    const r = rig(() => new EventBackend(), 0.5);
    init(r, 'stub:50');
    intent(r, { kind: 'speed', level: 10 });
    r.host.handle({ type: 'skip', on: true });
    r.host.loop();
    r.host.handle({ type: 'skip', on: false });
    expect(r.ends()[0]).toMatchObject({ event: SkipEvent.CANCELLED });
    const status = [...r.out].reverse().find((m) => m.type === 'status');
    expect(status).toMatchObject({ speed: 10, paused: false });
    expect(status).not.toHaveProperty('skipping');
    const t = r.host.tick;
    r.clock.t += 100; // ten ticks at 1x, 100 ticks' worth at 10x within one gap, capped
    r.host.loop();
    expect(r.host.tick).toBeGreaterThan(t); // the normal pacer runs again
  });

  it('stays paused after the skip when it started paused', () => {
    const r = rig(() => new EventBackend());
    init(r, 'stub:50');
    intent(r, { kind: 'pause', paused: true });
    r.host.handle({ type: 'skip', on: true });
    r.host.loop();
    expect(r.ends()[0]).toMatchObject({ event: SkipEvent.DUG_IN });
    const t = r.host.tick;
    r.clock.t += 1000;
    r.host.loop();
    expect(r.host.tick).toBe(t);
    expect([...r.out].reverse().find((m) => m.type === 'status')).toMatchObject({ paused: true });
  });

  it('ignores a second start, and a debug step while skipping', () => {
    const r = rig(() => new EventBackend(), 0.5);
    init(r, 'stub:50');
    r.host.handle({ type: 'skip', on: true });
    r.host.handle({ type: 'skip', on: true });
    r.host.handle({ type: 'step', ticks: 50 });
    expect(r.host.tick).toBe(0);
    expect(r.ends()).toHaveLength(0);
  });

  it('answers skip off with nothing when no skip runs', () => {
    const r = rig(() => new EventBackend());
    init(r, 'stub:50');
    r.host.handle({ type: 'skip', on: false });
    expect(r.ends()).toHaveLength(0);
  });

  it('refuses a skip before init', () => {
    const r = rig(() => new EventBackend());
    r.host.handle({ type: 'skip', on: true });
    expect(r.ends()[0]).toMatchObject({ event: SkipEvent.UNAVAILABLE });
  });

  it('stops with an error and no skip state when a tick throws', () => {
    const r = rig(() => {
      const b = new EventBackend();
      const step = b.step.bind(b);
      b.step = () => {
        if (b.nextTick === 20) throw new Error('boom');
        step();
      };
      return b;
    });
    init(r, 'stub:50');
    r.host.handle({ type: 'skip', on: true });
    r.host.loop();
    expect(r.host.halted).toBe(true);
    expect(r.ends()[0]).toMatchObject({ event: SkipEvent.UNAVAILABLE });
  });
});

describe('SimHost skip on the real founding sim', () => {
  const SITE: IntentPayload = { kind: 'nestSite', colony: 0, x: 140 * 256, y: 300 * 256 };

  /** Paused, 20 ticks in, the player picks a site (tick 20, seq 2). */
  function founding(): Rig {
    const r = rig(() => new SimBackendReal());
    init(r, 'm2-founding', 8192, 0);
    intent(r, { kind: 'pause', paused: true });
    r.host.handle({ type: 'step', ticks: 20 });
    return r;
  }

  it('refuses while the queen waits for a site', () => {
    const r = founding();
    r.host.handle({ type: 'skip', on: true });
    expect(r.ends()[0]).toMatchObject({ event: SkipEvent.NEEDS_SITE, tick: 20 });
    expect(r.host.tick).toBe(20);
    expect(skipping(r)).toBeUndefined();
  });

  it('N ticks by skip equal N ticks by stepping: same state hash and same input log', () => {
    const a = founding();
    intent(a, SITE);
    a.host.handle({ type: 'skip', on: true });
    a.host.loop();
    const end = a.ends()[0];
    expect(end).toMatchObject({ event: SkipEvent.DUG_IN });
    const n = a.host.tick;
    expect(n).toBeGreaterThan(100);

    const b = founding();
    intent(b, SITE);
    while (b.host.tick < n) b.host.handle({ type: 'step', ticks: Math.min(100, n - b.host.tick) });
    expect(b.host.tick).toBe(n);

    const snap = (r: Rig): { hashA: number; hashB: number } => {
      const s = (r.backends[0] as SimBackendReal).saveState();
      return { hashA: s.hashA, hashB: s.hashB };
    };
    expect(snap(a)).toEqual(snap(b));
    const log = (r: Rig): Uint8Array =>
      new Uint8Array((r.backends[0] as SimBackendReal).exportLog());
    expect(log(a)).toEqual(log(b));
  });
});
