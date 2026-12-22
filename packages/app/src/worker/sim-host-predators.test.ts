/** The predators flag through the worker host and the client (ADR-015 section 6.4, protocol 9). */
import {
  PROTOCOL_VERSION,
  PU_PER_CM,
  readPredatorPanel,
  type FromWorker,
  type ToWorker,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { SimClient, type WorkerLike } from '../client/sim-client.ts';
import { createStubBackend } from './stub-factory.ts';
import { StubBackend } from './stub-backend.ts';
import { StubPredatorsBackend } from './stub-predators-backend.ts';
import { validateIntentPayload } from './intent-validate.ts';
import { SimHost } from './sim-host.ts';
import type { SimBackend } from './backend.ts';

const CAP = 512;

function loop(factory: () => SimBackend): {
  worker: WorkerLike;
  host: SimHost;
  sent: ToWorker[];
  advance(ms: number): void;
} {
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
    { post: (m: FromWorker) => worker.onmessage?.({ data: m }), now: () => clock.t },
    factory,
  );
  return {
    worker,
    host,
    sent,
    advance(ms) {
      for (let s = 0; s < ms; s += 8) {
        clock.t += 8;
        host.loop();
      }
    },
  };
}

describe('validateIntentPayload placePredator', () => {
  const world = { widthPu: 300 * PU_PER_CM, heightPu: 200 * PU_PER_CM };
  it('accepts a slice 1 kind inside the world', () => {
    for (const animal of [1, 2, 3, 4])
      expect(
        validateIntentPayload({ kind: 'placePredator', animal, x: 5, y: 9 }, world),
      ).toBeNull();
  });
  it('refuses an unknown kind, a fraction and a point outside the world', () => {
    const bad = (p: object): string | null =>
      validateIntentPayload({ kind: 'placePredator', animal: 1, x: 5, y: 9, ...p }, world);
    expect(bad({ animal: 0 })).not.toBeNull();
    expect(bad({ animal: 5 })).not.toBeNull();
    expect(bad({ animal: 1.5 })).not.toBeNull();
    expect(bad({ x: -1 })).not.toBeNull();
    expect(bad({ y: world.heightPu + 1 })).not.toBeNull();
    expect(bad({ x: 1.5 })).not.toBeNull();
  });
});

describe('stub:predators-paused', () => {
  it('starts paused at tick 0 and does not tick until resumed; stub:predators runs on its own', async () => {
    const mk = async (scenario: string) => {
      const l = loop(() => createStubBackend(scenario));
      const c = await SimClient.create({
        worker: l.worker,
        mode: 'copy',
        capacity: CAP,
        scenario,
        predators: true,
      });
      l.advance(2000);
      return { l, c };
    };
    const held = await mk('stub:predators-paused');
    expect(held.c.status?.tick ?? 0).toBe(0);
    held.c.setPaused(false);
    held.l.advance(2000);
    expect(held.c.status?.tick ?? 0).toBeGreaterThan(0);
    const free = await mk('stub:predators');
    expect(free.c.status?.tick ?? 0).toBeGreaterThan(0);
  });
});

describe('init.predators and ready.predators', () => {
  it('sends the flag to the backend and reports its answer in ready', async () => {
    const l = loop(() => new StubPredatorsBackend());
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: CAP,
      scenario: 'stub:predators',
      predators: true,
    });
    const init = l.sent.find((m) => m.type === 'init');
    expect(init).toMatchObject({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      predators: true,
    });
    expect(c.predators).toBe(true);
  });

  it('a client that does not ask gets a run without predators, and no flag in init', async () => {
    const l = loop(() => new StubPredatorsBackend());
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: CAP,
      scenario: 'stub:predators',
    });
    expect(l.sent.find((m) => m.type === 'init')).not.toHaveProperty('predators');
    expect(c.predators).toBe(false);
  });

  it('a backend without predators answers ready with predators false, whatever was asked', async () => {
    const l = loop(() => new StubBackend());
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: CAP,
      scenario: 'stub:100',
      predators: true,
    });
    expect(c.predators).toBe(false);
  });

  it('tolerates a ready without the word (an older worker): off', async () => {
    const clock = { t: 0 };
    const worker: WorkerLike = {
      onmessage: null,
      onerror: null,
      postMessage: (m) => host.handle(m),
      terminate: () => undefined,
    };
    const host = new SimHost(
      {
        post: (m) => {
          const copy = m.type === 'ready' ? { ...m } : m;
          if (copy.type === 'ready') delete (copy as { predators?: boolean }).predators;
          worker.onmessage?.({ data: copy });
        },
        now: () => clock.t,
      },
      () => new StubBackend(),
    );
    const c = await SimClient.create({ worker, mode: 'copy', capacity: CAP, scenario: 'stub:100' });
    expect(c.predators).toBe(false);
  });
});

describe('placePredator through the host (stub)', () => {
  it('is acked, and the drop shows in the next aggregates', async () => {
    const l = loop(() => new StubPredatorsBackend());
    const c = await SimClient.create({
      worker: l.worker,
      mode: 'copy',
      capacity: CAP,
      scenario: 'stub:predators',
      predators: true,
    });
    const acks: string[] = [];
    c.onIntentAck((_s, _t, kind) => acks.push(kind));
    let placed = -1;
    c.onAggregates((agg) => {
      placed = readPredatorPanel(agg).placedAlive;
    });
    c.send({ kind: 'placePredator', animal: 2, x: 100 * PU_PER_CM, y: 80 * PU_PER_CM });
    l.advance(1500);
    expect(acks).toContain('placePredator');
    expect(placed).toBe(1);
  });
});
