import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
  COPY_POOL_SIZE,
  CopySnapshotReader,
  CopySnapshotWriter,
  SharedSnapshotReader,
  SharedSnapshotWriter,
  createSharedSnapshotBuffer,
  type SnapshotFrame,
  type SnapshotReader,
  type SnapshotWriter,
} from './snapshot-bridge.ts';
import { SLOT_COUNT, type SlotViews } from './snapshot-layout.ts';

const C = 16;

/** Node here has no TypeScript support: transpile the writer worker and its imports to a temp dir. */
function buildWorkerDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fm-bridge-'));
  for (const name of ['snapshot-stress-writer', 'snapshot-bridge', 'snapshot-layout', 'versions']) {
    const source = readFileSync(new URL(`./${name}.ts`, import.meta.url), 'utf8');
    const out = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext },
    }).outputText;
    writeFileSync(join(dir, `${name}.mjs`), out.replace(/(from\s+'\.\/[^']+)\.ts'/g, "$1.mjs'"));
  }
  return dir;
}

function publish(w: SnapshotWriter, tick: number): boolean {
  const v = w.begin();
  if (!v) return false;
  v.header[0] = tick;
  v.posX.fill(tick);
  w.commit();
  return true;
}

function sharedPair(): { w: SharedSnapshotWriter; r: SharedSnapshotReader } {
  const sab = createSharedSnapshotBuffer(C);
  const w = new SharedSnapshotWriter(sab, C);
  return { w, r: new SharedSnapshotReader(sab) };
}

function copyPair(): {
  w: CopySnapshotWriter;
  r: CopySnapshotReader;
  returned: ArrayBuffer[];
  inFlight: { tick: number; buffer: ArrayBuffer }[];
} {
  const returned: ArrayBuffer[] = [];
  const inFlight: { tick: number; buffer: ArrayBuffer }[] = [];
  const w = new CopySnapshotWriter(C, (tick, buffer) => inFlight.push({ tick, buffer }));
  const r = new CopySnapshotReader(C, (b) => returned.push(b));
  return { w, r, returned, inFlight };
}

describe('shared snapshot protocol', () => {
  it('reports nothing before the first publish and rejects a bad buffer', () => {
    const { r } = sharedPair();
    expect(r.acquire()).toBeNull();
    expect(() => new SharedSnapshotReader(new SharedArrayBuffer(4096))).toThrow();
  });

  it('gives latest and previous, then consecutive pairs', () => {
    const { w, r } = sharedPair();
    publish(w, 1);
    let f = r.acquire() as SnapshotFrame;
    expect(f.latest.header[0]).toBe(1);
    expect(f.prev).toBeNull();
    r.release();
    publish(w, 2);
    publish(w, 3);
    f = r.acquire() as SnapshotFrame;
    expect([f.prev?.header[0], f.latest.header[0]]).toEqual([2, 3]);
    expect(f.seq).toBe(3);
    r.release();
  });

  it('never overwrites the held pair, however much the writer publishes', () => {
    const { w, r } = sharedPair();
    publish(w, 1);
    publish(w, 2);
    const f = r.acquire() as SnapshotFrame;
    const heldTicks = [f.prev?.header[0], f.latest.header[0]];
    for (let t = 3; t < 200; t++) publish(w, t);
    expect([f.prev?.header[0], f.latest.header[0]]).toEqual(heldTicks);
    expect(new Set(f.latest.posX)).toEqual(new Set([2]));
    expect(new Set((f.prev as SlotViews).posX)).toEqual(new Set([1]));
    r.release();
    const g = r.acquire() as SnapshotFrame;
    expect([g.prev?.header[0], g.latest.header[0]]).toEqual([198, 199]);
    r.release();
  });

  it('refuses a second acquire while holding', () => {
    const { w, r } = sharedPair();
    publish(w, 1);
    r.acquire();
    expect(() => r.acquire()).toThrow();
    r.release();
  });

  it('never needs more than the five slots', () => {
    const { w, r } = sharedPair();
    for (let t = 1; t <= 50; t++) {
      publish(w, t);
      if (t % 3 === 0) {
        r.acquire();
        publish(w, t + 1000); // writer continues while held
        publish(w, t + 2000);
        r.release();
      }
    }
    expect(SLOT_COUNT).toBe(5);
  });

  it('stress: reader in the main thread never sees a torn or non-consecutive pair', async () => {
    const capacity = 512;
    const publishes = 60_000;
    const sab = createSharedSnapshotBuffer(capacity);
    const dir = buildWorkerDir();
    const worker = new Worker(join(dir, 'snapshot-stress-writer.mjs'), {
      workerData: { sab, capacity, publishes },
    });
    await new Promise<void>((resolve, reject) => {
      worker.once('message', () => resolve());
      worker.once('error', reject);
    });
    const reader = new SharedSnapshotReader(sab);
    let done = false;
    worker.on('message', (m) => {
      if (m === 'done') done = true;
    });
    worker.postMessage('go');

    let reads = 0;
    let newPairs = 0;
    let lastSeq = 0;
    const errors: string[] = [];
    const check = (v: SlotViews, tick: number, where: string): void => {
      if (v.header[0] !== tick || v.aggregates[0] !== tick) errors.push(`${where} header ${tick}`);
      for (let i = 0; i < capacity; i += 7) {
        if (v.posX[i] !== tick || v.posY[i] !== (tick ^ i) || v.heading[i] !== (tick & 0xffff)) {
          errors.push(`${where} torn at ${i} tick ${tick}`);
          return;
        }
      }
    };
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline && errors.length === 0) {
      const f = reader.acquire();
      if (f) {
        reads++;
        const tick = f.latest.header[0] as number;
        check(f.latest, tick, 'latest');
        if (f.prev) {
          check(f.prev, tick - 1, 'prev'); // writer publishes consecutive ticks
          if (f.prev.header[0] !== tick - 1) errors.push(`non-consecutive ${tick}`);
        } else if (tick > 1) errors.push(`missing prev at ${tick}`);
        // dwell while holding so the writer has to route around us
        for (let spin = 0; spin < 200; spin++) Math.imul(spin, 3);
        // re-check after dwelling: the held slots must be unchanged
        check(f.latest, tick, 'latest-after');
        if (f.prev) check(f.prev, tick - 1, 'prev-after');
        if (f.seq !== lastSeq) newPairs++;
        if (f.seq < lastSeq && lastSeq - f.seq < 1000) errors.push('seq went backwards');
        lastSeq = f.seq;
        reader.release();
        if (done && tick === publishes) break;
      }
      // let the worker's message event through
      if (reads % 2000 === 0) await new Promise((r) => setImmediate(r));
    }
    await worker.terminate();
    rmSync(dir, { recursive: true, force: true });
    expect(errors).toEqual([]);
    expect(reads).toBeGreaterThan(1000);
    expect(newPairs).toBeGreaterThan(100);
  }, 40_000);
});

describe('copy snapshot protocol', () => {
  it('transfers snapshots and keeps the newest two', () => {
    const { w, r, returned, inFlight } = copyPair();
    expect(r.acquire()).toBeNull();
    for (let t = 1; t <= 3; t++) {
      publish(w, t);
      const m = inFlight.shift();
      expect(m?.tick).toBe(t);
      r.push((m as { buffer: ArrayBuffer }).buffer);
    }
    const f = r.acquire() as SnapshotFrame;
    expect([f.prev?.header[0], f.latest.header[0]]).toEqual([2, 3]);
    expect(f.seq).toBe(3);
    r.release();
    expect(returned).toHaveLength(1); // buffer of tick 1 went back
  });

  it('skips and counts publishes when the pool is empty, and recovers on return', () => {
    const { w, inFlight } = copyPair();
    for (let t = 1; t <= COPY_POOL_SIZE; t++) expect(publish(w, t)).toBe(true);
    expect(w.available).toBe(0);
    expect(publish(w, 99)).toBe(false);
    expect(publish(w, 100)).toBe(false);
    expect(w.skipped).toBe(2);
    w.returnBuffer((inFlight.shift() as { buffer: ArrayBuffer }).buffer);
    expect(publish(w, 101)).toBe(true);
    expect(inFlight.at(-1)?.tick).toBe(101);
  });

  it('wiring: returned buffers feed the writer pool', () => {
    const inFlight: { tick: number; buffer: ArrayBuffer }[] = [];
    const w = new CopySnapshotWriter(C, (tick, buffer) => inFlight.push({ tick, buffer }));
    const r = new CopySnapshotReader(C, (b) => w.returnBuffer(b));
    for (let t = 1; t <= 100; t++) {
      publish(w, t);
      for (const m of inFlight.splice(0)) r.push(m.buffer);
    }
    expect(w.skipped).toBe(0);
    const f = r.acquire() as SnapshotFrame;
    expect([f.prev?.header[0], f.latest.header[0]]).toEqual([99, 100]);
    r.release();
  });
});

describe('one reader interface', () => {
  it('both readers expose the same frame shape', () => {
    const a: SnapshotReader = sharedPair().r;
    const b: SnapshotReader = copyPair().r;
    expect(a.capacity).toBe(b.capacity);
    expect([a.mode, b.mode]).toEqual(['shared', 'copy']);
  });
});
