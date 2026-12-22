/**
 * The real backend with the predators flag (ADR-015 section 6.4 and 9, lane PRED-W): the flag
 * reaches the sim, `placePredator` is accepted only with it, animal rows are published, and the
 * flag rides in the save header and the log header. Flag off stays what it was.
 */
import {
  AnimalKind,
  PROTOCOL_VERSION,
  type FromWorker,
  AnimalRowFlag,
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
  SaveFormatError,
  WorldFlag,
  createSlotViews,
  readAnimalRow,
  slotByteLength,
  type SlotViews,
} from '@formicarium/protocol';
import { readFileSync } from 'node:fs';
import { dataHashFor, hex16, readInputLog } from '@formicarium/sim';
import { describe, expect, it, vi } from 'vitest';
import { SimBackendReal } from './real-backend.ts';
import { SimHost } from './sim-host.ts';
import { currentSaveBuild, packSave, unpackSave } from './save-host.ts';

vi.setConfig({ testTimeout: 120_000 });

const CAP = 2048;

function make(predators: boolean, scenario = 'env-garden', seed = 3): SimBackendReal {
  const b = new SimBackendReal();
  b.init({
    seed,
    scenario,
    ...(predators ? { predators: true } : {}),
    data: new ArrayBuffer(0),
    capacity: CAP,
  });
  return b;
}
const slotOf = (): SlotViews => createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
const run = (b: SimBackendReal, n: number): void => {
  for (let i = 0; i < n; i++) b.step();
};
const place = (b: SimBackendReal, seq: number): boolean => {
  const w = b.readWorldObjects();
  return b.applyIntent({
    kind: 'placePredator',
    animal: AnimalKind.WOLF_SPIDER,
    x: w.widthPu >> 1,
    y: w.heightPu >> 1,
    tick: b.nextTick,
    seq,
  });
};

describe('SimBackendReal predators', () => {
  it('reports the flag after init, and off when not asked', () => {
    expect(make(true).predators).toBe(true);
    expect(make(false).predators).toBe(false);
  });

  it('accepts placePredator only with the flag on', () => {
    expect(place(make(false), 1)).toBe(false);
    expect(place(make(true), 1)).toBe(true);
  });

  it('publishes the animal rows: a placed spider shows, a flag-off run has zero rows', () => {
    const on = make(true);
    place(on, 1);
    run(on, 5);
    const slot = slotOf();
    on.writeSnapshot(slot);
    const rows = Array.from({ length: ANIMAL_ROWS }, (_, i) => readAnimalRow(slot.animals, i));
    const placed = rows.filter((r) => (r.flags & AnimalRowFlag.PLACED) !== 0);
    expect(placed.length).toBe(1);
    expect(placed[0]?.flags).toBe(AnimalRowFlag.ALIVE | AnimalRowFlag.PLACED);
    expect(placed[0]?.kind).toBe(AnimalKind.WOLF_SPIDER);

    const off = make(false);
    run(off, 5);
    const s2 = slotOf();
    s2.animals.fill(7);
    off.writeSnapshot(s2);
    expect(s2.animals.subarray(0, ANIMAL_ROWS * ANIMAL_ROW_WORDS).every((v) => v === 0)).toBe(true);
  });

  it('puts the flag in the log header and the save header, and the data hash follows it', async () => {
    const on = make(true);
    run(on, 30);
    const log = readInputLog(new Uint8Array(on.exportLog()));
    expect(log.header.worldFlags).toBe(WorldFlag.PREDATORS);
    expect(log.header.dataHash).toBe(dataHashFor('env-garden', undefined, { predators: true }));
    const snap = on.saveState();
    expect(snap.worldFlags).toBe(WorldFlag.PREDATORS);
    const { header } = await unpackSave(await packSave(snap));
    expect(header.worldFlags).toBe(WorldFlag.PREDATORS);

    const off = make(false);
    run(off, 30);
    expect(readInputLog(new Uint8Array(off.exportLog())).header.worldFlags ?? 0).toBe(0);
    expect(readInputLog(new Uint8Array(off.exportLog())).header.dataHash).toBe(
      dataHashFor('env-garden'),
    );
    expect(off.saveState().worldFlags).toBe(0);
  });

  it('a saved predator run loads with predators on and continues to the same log', async () => {
    const whole = make(true);
    place(whole, 1);
    run(whole, 400);
    const first = make(true);
    place(first, 1);
    run(first, 170);
    const { header, body } = await unpackSave(await packSave(first.saveState()));
    const second = make(
      ((header.worldFlags ?? 0) & WorldFlag.PREDATORS) !== 0,
      header.id,
      header.seed,
    );
    expect(second.loadState({ header, body }).hashA).toBe(header.hashA);
    run(second, 400 - 170);
    expect(second.predators).toBe(true);
    expect(Buffer.from(second.exportLog()).equals(Buffer.from(whole.exportLog()))).toBe(true);
  });

  it('refuses a predator save loaded into a run without the flag', async () => {
    const a = make(true);
    run(a, 50);
    const { header, body } = await unpackSave(await packSave(a.saveState()));
    expect(() => make(false).loadState({ header, body })).toThrow(SaveFormatError);
  });
});

describe('SimHost with the real backend and predators', () => {
  type Out = { message: FromWorker }[];
  const hostFor = (list: Out): SimHost =>
    new SimHost(
      { post: (message) => list.push({ message }), now: () => 0 },
      () => new SimBackendReal(),
    );
  const init = (h: SimHost, extra: Record<string, unknown> = {}): void =>
    h.handle({
      type: 'init',
      protocolVersion: PROTOCOL_VERSION,
      seed: 3,
      scenario: 'env-garden',
      data: new ArrayBuffer(0),
      capacity: CAP,
      bridge: 'copy',
      ...extra,
    } as never);
  const ready = (o: Out): { predators?: boolean } | undefined =>
    o.find((x) => x.message.type === 'ready')?.message as { predators?: boolean } | undefined;

  it('ready.predators follows init.predators, and a bad placePredator without the flag is refused', () => {
    const on: Out = [];
    init(hostFor(on), { predators: true });
    expect(ready(on)?.predators).toBe(true);
    const off: Out = [];
    const h = hostFor(off);
    init(h);
    expect(ready(off)?.predators).toBe(false);
    h.handle({ type: 'intent', intent: { kind: 'placePredator', animal: 1, x: 100, y: 100 } });
    expect(off.some((x) => x.message.type === 'error')).toBe(true);
  });

  it('a predator save loads with predators on (ready and loaded), and the data hash matches', async () => {
    const a: Out = [];
    const host = hostFor(a);
    init(host, { predators: true });
    host.handle({ type: 'intent', intent: { kind: 'pause', paused: true } });
    host.handle({ type: 'step', ticks: 60 });
    host.handle({ type: 'save', requestId: 1 });
    await vi.waitFor(() => expect(a.some((o) => o.message.type === 'saved')).toBe(true));
    const saved = a.find((o) => o.message.type === 'saved')?.message as Extract<
      FromWorker,
      { type: 'saved' }
    >;
    const b: Out = [];
    // the page does not send the flag with a load: the header carries it
    init(hostFor(b), { load: saved.file });
    await vi.waitFor(() => expect(b.some((o) => o.message.type === 'loaded')).toBe(true));
    expect(b.find((o) => o.message.type === 'error')).toBeUndefined();
    expect(ready(b)?.predators).toBe(true);
  });
});

describe('the pre-predator save fixture (ADR-015 section 6.5)', () => {
  const dir = new URL('../../../tools/fixtures/saves/', import.meta.url);
  const meta = JSON.parse(
    readFileSync(new URL('env-garden-pre-predators.fmsave.json', dir), 'utf8'),
  ) as { continueTicks: number; finalHash: string; capacity: number };

  it('loads with predators off through the host path and continues to its pinned hash', async () => {
    const file = new Uint8Array(readFileSync(new URL('env-garden-pre-predators.fmsave', dir)));
    const { header, body } = await unpackSave(file, currentSaveBuild({ capacity: meta.capacity }));
    expect(header.worldFlags ?? 0).toBe(0);
    const b = new SimBackendReal();
    b.init({
      seed: header.seed,
      scenario: header.id,
      antCount: header.antCount,
      data: new ArrayBuffer(0),
      capacity: meta.capacity,
    });
    b.loadState({ header, body });
    expect(b.predators).toBe(false);
    run(b, meta.continueTicks);
    const snap = b.saveState();
    expect(hex16(snap.hashA, snap.hashB)).toBe(meta.finalHash);
  });
});
