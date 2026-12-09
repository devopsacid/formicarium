/**
 * The real backend's save and load (ADR-007, lane M2-S): `saveState` and `loadState` over the
 * sim's state sections, through the worker's own packing (`save-host.ts`). The strongest check is
 * the exported log: a run that was saved and loaded exports the same bytes as the uninterrupted run.
 */
import { PROTOCOL_VERSION, SaveFormatError, type FromWorker } from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import { SimBackendReal } from './real-backend.ts';
import { SimHost } from './sim-host.ts';
import { packSave, unpackSave } from './save-host.ts';
import type { SimBackend } from './backend.ts';

vi.setConfig({ testTimeout: 60_000 });

const CAP = 1024;

function make(scenario: string, seed: number, antCount?: number): SimBackendReal {
  const b = new SimBackendReal();
  b.init({
    seed,
    scenario,
    ...(antCount === undefined ? {} : { antCount }),
    data: new ArrayBuffer(0),
    capacity: CAP,
  });
  return b;
}

const run = (b: SimBackend, ticks: number): void => {
  for (let i = 0; i < ticks; i++) b.step();
};

const bytes = (b: ArrayBuffer): string => Buffer.from(b).toString('hex');

describe('SimBackendReal save and load', () => {
  for (const [scenario, ants] of [
    ['trail-toy', 150],
    ['m1-colony', undefined],
    ['m2-nest', undefined],
    ['war-duel', 40],
  ] as const) {
    it(`${scenario}: a saved and loaded run exports the log of the uninterrupted run`, async () => {
      const whole = make(scenario, 5, ants);
      run(whole, 520);
      const first = make(scenario, 5, ants);
      run(first, 237);
      const snap = first.saveState();
      expect(snap).toMatchObject({
        id: scenario,
        seed: 5,
        tick: 237,
        capacity: CAP,
        rebased: false,
      });
      const file = await packSave(snap);
      const { header, body } = await unpackSave(file);
      // the host builds the run from the header (scenario, seed, ants), then loads into it
      const second = make(header.id, header.seed, header.antCount);
      const result = second.loadState({ header, body });
      expect([result.hashA, result.hashB]).toEqual([header.hashA, header.hashB]);
      expect(result.rebased).toBe(false);
      expect(second.nextTick).toBe(237);
      run(second, 520 - 237);
      expect(bytes(second.exportLog())).toBe(bytes(whole.exportLog()));
    });
  }

  it('refuses a file of another data bundle and a hash that does not match', async () => {
    const a = make('trail-toy', 5, 100);
    run(a, 120);
    const { header, body } = await unpackSave(await packSave(a.saveState()));
    const b = make('trail-toy', 5, 100);
    expect(() =>
      b.loadState({ header: { ...header, dataHash: header.dataHash ^ 1 }, body }),
    ).toThrow(SaveFormatError);
    const c = make('trail-toy', 5, 100);
    expect(() => c.loadState({ header: { ...header, hashA: header.hashA ^ 1 }, body })).toThrow(
      /hash/,
    );
  });
});

describe('SimHost with the real backend saves for real', () => {
  const out: { message: FromWorker; transfer: Transferable[] | undefined }[] = [];
  const hostFor = (list: typeof out): SimHost =>
    new SimHost(
      { post: (message, transfer) => list.push({ message, transfer }), now: () => 0 },
      () => new SimBackendReal(),
    );
  const init = (h: SimHost, extra: Record<string, unknown> = {}): void =>
    h.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 4,
      scenario: 'trail-toy',
      antCount: 120,
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
      ...extra,
    } as never);

  it('ready says canSave: true, save answers saved with a file, and init.load restores it', async () => {
    const a: typeof out = [];
    const host = hostFor(a);
    init(host);
    expect(a[0]?.message).toMatchObject({ type: 'ready', canSave: true });
    host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    host.handle({ type: 'step', ticks: 140 });
    host.handle({ type: 'save', requestId: 7 });
    await vi.waitFor(() => expect(a.some((o) => o.message.type === 'saved')).toBe(true));
    const saved = a.find((o) => o.message.type === 'saved')?.message as Extract<
      FromWorker,
      { type: 'saved' }
    >;
    expect(saved.requestId).toBe(7);
    expect(saved.file.byteLength).toBeGreaterThan(100);

    const b: typeof out = [];
    const loaded = hostFor(b);
    init(loaded, { load: saved.file });
    await vi.waitFor(() => expect(b.some((o) => o.message.type === 'loaded')).toBe(true));
    const msg = b.find((o) => o.message.type === 'loaded')?.message as Extract<
      FromWorker,
      { type: 'loaded' }
    >;
    expect(msg.tick).toBe(saved.tick);
    expect(msg.rebased).toBe(false);
    expect(b.find((o) => o.message.type === 'error')).toBeUndefined();
  });
});
