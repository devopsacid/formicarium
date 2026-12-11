/** Host wiring of the terrain stream (ADR-012 section 5): ready flag, order, cadence, resend after load. */
import {
  PROTOCOL_VERSION,
  readTerrain,
  readWater,
  terrainChunkGrid,
  terrainMessageBytes,
  waterMessageBytes,
  type FromWorker,
} from '@formicarium/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { SimBackendFactory } from './backend.ts';
import { SimBackendReal } from './real-backend.ts';
import { SimHost } from './sim-host.ts';
import { STUB_WORLD_PU, StubBackend } from './stub-backend.ts';

vi.setConfig({ testTimeout: 60_000 });

type Out = { message: FromWorker; transfer: Transferable[] | undefined }[];

function rig(factory: SimBackendFactory): { host: SimHost; out: Out; advance(ms: number): void } {
  const out: Out = [];
  const clock = { t: 0 };
  const host = new SimHost(
    { post: (message, transfer) => out.push({ message, transfer }), now: () => clock.t },
    factory,
  );
  return {
    host,
    out,
    advance(ms: number) {
      for (let spent = 0; spent < ms; spent += 8) {
        clock.t += 8;
        host.loop();
      }
    },
  };
}

const init = (h: SimHost, scenario: string, extra: Record<string, unknown> = {}): void =>
  h.handle({
    type: 'init',
    protocolVersion: PROTOCOL_VERSION,
    seed: 3,
    scenario,
    antCount: 40,
    data: new ArrayBuffer(0),
    capacity: 512,
    bridge: 'copy',
    ...extra,
  } as never);

const kinds = (o: Out): string[] => o.map((x) => x.message.type);
const ofType = <T extends FromWorker['type']>(o: Out, t: T): Extract<FromWorker, { type: T }>[] =>
  o.flatMap((x) => (x.message.type === t ? [x.message as Extract<FromWorker, { type: T }>] : []));

describe('terrain stream in the host (stub backend)', () => {
  it('says terrain in ready, sends terrain after world, then the first water', () => {
    const r = rig(() => new StubBackend());
    init(r.host, 'stub:100');
    expect(ofType(r.out, 'ready')[0]).toMatchObject({ terrain: true });
    const k = kinds(r.out);
    expect(k.indexOf('world')).toBeGreaterThan(k.indexOf('ready'));
    expect(k.indexOf('terrain')).toBeGreaterThan(k.indexOf('world'));
    expect(k.indexOf('water')).toBeGreaterThan(k.indexOf('terrain'));
    const t = readTerrain(ofType(r.out, 'terrain')[0]!.buffer);
    expect(t.tw).toBe(STUB_WORLD_PU / 512);
    const grid = terrainChunkGrid(t.tw, t.th);
    expect(ofType(r.out, 'terrain')).toHaveLength(Math.ceil((grid.chunksX * grid.chunksY) / 64));
    const w = ofType(r.out, 'water')[0]!;
    expect(w.buffer.byteLength).toBe(waterMessageBytes(t.ew, t.eh));
  });

  it('sends water only when it changed, at most 2 Hz, and terrain once', () => {
    const r = rig(() => new StubBackend());
    init(r.host, 'stub:100');
    r.advance(10_000); // 100 ticks: one tide step at 10 s
    const waters = ofType(r.out, 'water');
    expect(waters.length).toBeGreaterThanOrEqual(2); // first + the change
    expect(waters.length).toBeLessThanOrEqual(1 + 10_000 / 500);
    expect(ofType(r.out, 'terrain')).toHaveLength(1);
    const n = waters.length;
    r.advance(5_000); // still inside the same tide step: nothing new
    expect(ofType(r.out, 'water')).toHaveLength(n);
    const last = readWater(ofType(r.out, 'water').at(-1)!.buffer);
    expect(last.wetCellCount).toBeGreaterThan(0);
  });

  it('a backend without terrain sends no terrain and no flag', () => {
    const b = new StubBackend();
    (b as { readTerrain?: unknown }).readTerrain = undefined;
    const r = rig(() => b);
    init(r.host, 'stub:100');
    r.advance(2000);
    expect(ofType(r.out, 'ready')[0]!.terrain).toBeUndefined();
    expect(kinds(r.out)).not.toContain('terrain');
    expect(kinds(r.out)).not.toContain('water');
  });
});

describe('terrain stream in the host (real backend)', () => {
  it('toy scenarios have no terrain', () => {
    const r = rig(() => new SimBackendReal());
    init(r.host, 'trail-toy');
    r.advance(1000);
    expect(ofType(r.out, 'ready')[0]!.terrain).toBeUndefined();
    expect(kinds(r.out)).not.toContain('terrain');
  });

  it('env-garden streams terrain and water, with the sizes of the ADR, and resends after a load', async () => {
    const a = rig(() => new SimBackendReal());
    init(a.host, 'env-garden');
    expect(ofType(a.out, 'ready')[0]).toMatchObject({ terrain: true });
    const parts = ofType(a.out, 'terrain');
    const head = readTerrain(parts[0]!.buffer);
    const grid = terrainChunkGrid(head.tw, head.th);
    const chunks = grid.chunksX * grid.chunksY;
    const lastRd = readTerrain(parts.at(-1)!.buffer);
    const bytes = parts.reduce((s, p) => s + p.buffer.byteLength, 0);
    // all chunks, objects once, one 64-byte header per part
    expect(bytes).toBe(terrainMessageBytes(chunks, lastRd.objectCount) + (parts.length - 1) * 64);
    for (const p of parts) expect(readTerrain(p.buffer).chunkCount).toBeLessThanOrEqual(64);
    const water = ofType(a.out, 'water');
    expect(water).toHaveLength(1);
    expect(water[0]!.buffer.byteLength).toBe(waterMessageBytes(head.ew, head.eh));
    expect([head.tw, head.th, parts.length, bytes]).toEqual([300, 300, 1, 308_456]);

    a.host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    a.host.handle({ type: 'step', ticks: 20 });
    a.host.handle({ type: 'save', requestId: 1 });
    await vi.waitFor(() => expect(kinds(a.out)).toContain('saved'));
    const saved = ofType(a.out, 'saved')[0]!;

    const b = rig(() => new SimBackendReal());
    init(b.host, 'env-garden', { load: saved.file });
    await vi.waitFor(() => expect(kinds(b.out)).toContain('loaded'));
    expect(ofType(b.out, 'error')).toHaveLength(0);
    const k = kinds(b.out);
    const loadedAt = k.indexOf('loaded');
    // the terrain follows `loaded` (once, not before it as well), then the water
    expect(k.slice(0, loadedAt)).not.toContain('terrain');
    expect(k.slice(loadedAt + 1)).toContain('terrain');
    expect(k.lastIndexOf('water')).toBeGreaterThan(k.indexOf('terrain'));
    const again = ofType(b.out, 'terrain');
    expect(again.map((p) => new Uint8Array(p.buffer))).toEqual(
      parts.map((p) => new Uint8Array(p.buffer)),
    );
  });
});
