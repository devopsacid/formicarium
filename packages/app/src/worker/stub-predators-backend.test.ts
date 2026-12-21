import {
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  PU_PER_CM,
  PlaceRefusal,
  PredatorState,
  createSlotViews,
  readAnimalRow,
  readPredatorPanel,
  slotByteLength,
  type Intent,
  type SlotViews,
} from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import { createStubBackend } from './stub-factory.ts';
import { StubPredatorsBackend } from './stub-predators-backend.ts';

const CAP = 256;
function make(predators = true): { b: StubPredatorsBackend; slot: SlotViews; agg: Int32Array } {
  const b = new StubPredatorsBackend();
  b.init({
    seed: 1,
    scenario: 'stub:predators',
    data: new ArrayBuffer(0),
    capacity: CAP,
    predators,
  });
  const slot = createSlotViews(new ArrayBuffer(slotByteLength(CAP)), 0, CAP);
  return { b, slot, agg: new Int32Array(768) };
}
function runTo(b: StubPredatorsBackend, tick: number): void {
  while (b.nextTick < tick) b.step();
}
function place(b: StubPredatorsBackend, animal: number, xCm: number, yCm: number): void {
  const intent: Intent = {
    kind: 'placePredator',
    animal,
    x: xCm * PU_PER_CM,
    y: yCm * PU_PER_CM,
    tick: b.nextTick,
    seq: 1,
  };
  expect(b.applyIntent(intent)).toBe(true);
  b.step();
}
function rows(b: StubPredatorsBackend, slot: SlotViews, agg: Int32Array) {
  b.writeSnapshot(slot);
  b.writeAggregates(agg);
  const panel = readPredatorPanel(agg);
  return {
    panel,
    rows: Array.from({ length: panel.hwm }, (_, i) => readAnimalRow(slot.animals, i)),
  };
}

describe('stub:predators backend (ADR-015 section 9, stub plan)', () => {
  it('is made by the stub factory and reports the run flag', () => {
    const b = createStubBackend('stub:predators');
    expect(b).toBeInstanceOf(StubPredatorsBackend);
    b.init({
      seed: 1,
      scenario: 'stub:predators',
      data: new ArrayBuffer(0),
      capacity: CAP,
      predators: true,
    });
    expect(b.predators).toBe(true);
    const off = new StubPredatorsBackend();
    off.init({ seed: 1, scenario: 'stub:predators', data: new ArrayBuffer(0), capacity: CAP });
    expect(off.predators).toBe(false);
  });

  it('shows two wolf spiders and a beetle, all inside the world and alive', () => {
    const { b, slot, agg } = make();
    runTo(b, 10);
    const { panel, rows: r } = rows(b, slot, agg);
    expect(panel.enabled).toBe(true);
    expect(panel.hwm).toBe(3);
    expect(r.map((x) => x.kind)).toEqual([
      AnimalKind.WOLF_SPIDER,
      AnimalKind.WOLF_SPIDER,
      AnimalKind.GROUND_BEETLE,
    ]);
    const w = b.readWorldObjects();
    for (const row of r) {
      expect(row.flags & AnimalRowFlag.ALIVE).toBe(AnimalRowFlag.ALIVE);
      expect(row.flags & AnimalRowFlag.PLACED).toBe(0);
      expect(row.posX).toBeGreaterThan(0);
      expect(row.posX).toBeLessThan(w.widthPu);
      expect(row.posY).toBeGreaterThan(0);
      expect(row.posY).toBeLessThan(w.heightPu);
    }
    expect(panel.huntersAlive).toBe(3);
  });

  it('cycles the spiders SEARCH, STALK, HANDLE, SHELTER every 200 ticks and keeps gen', () => {
    const { b, slot, agg } = make();
    const seen: number[] = [];
    for (const t of [0, 200, 400, 600, 800]) {
      runTo(b, t);
      const { rows: r } = rows(b, slot, agg);
      seen.push((r[0] as { state: number }).state);
      expect((r[0] as { gen: number }).gen).toBe(1);
    }
    expect(seen).toEqual([
      PredatorState.SEARCH,
      PredatorState.STALK,
      PredatorState.HANDLE,
      PredatorState.SHELTER,
      PredatorState.SEARCH,
    ]);
  });

  it('moves the spiders (they are not static)', () => {
    const { b, slot, agg } = make();
    const a = rows(b, slot, agg).rows[0] as { posX: number; posY: number };
    const a0 = { x: a.posX, y: a.posY };
    runTo(b, 100);
    const c = rows(b, slot, agg).rows[0] as { posX: number; posY: number };
    expect(Math.hypot(c.posX - a0.x, c.posY - a0.y)).toBeGreaterThan(5 * PU_PER_CM);
  });

  it('runs a bird event every 300 ticks: CIRCLING 50, STRIKING 50, LEAVING 50, then none', () => {
    const { b, slot, agg } = make();
    const state = (t: number): number => {
      runTo(b, t);
      return rows(b, slot, agg).panel.birdState;
    };
    expect(state(10)).toBe(BirdState.CIRCLING);
    expect(state(60)).toBe(BirdState.STRIKING);
    expect(state(110)).toBe(BirdState.LEAVING);
    expect(state(160)).toBe(BirdState.NONE);
    expect(state(310)).toBe(BirdState.CIRCLING);
    const { panel } = rows(b, slot, agg);
    expect(panel.birdRadiusPu).toBe(40 * PU_PER_CM);
    expect(panel.birdKind).toBe(AnimalKind.BIRD);
  });

  it('raises the bird kill count during a visit and sets the last kill site', () => {
    const { b, slot, agg } = make();
    runTo(b, 40);
    expect(rows(b, slot, agg).panel.killsBirdCum).toBe(0);
    expect(rows(b, slot, agg).panel.lastKillTick).toBe(-1);
    runTo(b, 120);
    const { panel } = rows(b, slot, agg);
    expect(panel.killsBirdCum).toBeGreaterThan(0);
    expect(panel.lastKillTick).toBeGreaterThan(50);
    expect(panel.lastKillTick).toBeLessThanOrEqual(120);
    expect(panel.lastKillX).toBeGreaterThan(0);
  });

  it('adds a PLACED row at the drop point, up to 3, then refuses with LIMIT', () => {
    const { b, slot, agg } = make();
    runTo(b, 1764 + 10); // daylight
    for (let i = 0; i < 3; i++) place(b, AnimalKind.JUMPING_SPIDER, 100 + i * 10, 80);
    const first3 = rows(b, slot, agg);
    let panel = first3.panel;
    const r = first3.rows;
    expect(panel.placedAlive).toBe(3);
    expect(r.filter((x) => (x.flags & AnimalRowFlag.PLACED) !== 0)).toHaveLength(3);
    const first = r.find((x) => (x.flags & AnimalRowFlag.PLACED) !== 0);
    expect(first?.kind).toBe(AnimalKind.JUMPING_SPIDER);
    // it walks a 6 cm circle round the drop point
    expect(
      Math.hypot((first?.posX ?? 0) - 100 * PU_PER_CM, (first?.posY ?? 0) - 80 * PU_PER_CM),
    ).toBeLessThanOrEqual(6 * PU_PER_CM + 2);
    expect(panel.placeRefusedCum).toBe(0);
    place(b, AnimalKind.GROUND_BEETLE, 130, 80);
    panel = rows(b, slot, agg).panel;
    expect(panel.placedAlive).toBe(3);
    expect(panel.placeRefusedCum).toBe(1);
    expect(panel.placeRefusedWhy).toBe(PlaceRefusal.LIMIT);
  });

  it('refuses a bird at night and while a bird is here, and accepts one otherwise', () => {
    const { b, slot, agg } = make();
    runTo(b, 20); // tick of day 20 = night
    place(b, AnimalKind.BIRD, 100, 80);
    let { panel } = rows(b, slot, agg);
    expect(panel.placeRefusedWhy).toBe(PlaceRefusal.NIGHT);
    expect(panel.placeRefusedCum).toBe(1);
    // bird of the wild event is CIRCLING at tick 20: refused either way, day or not
    runTo(b, 1764 + 300 * 3 + 200); // daytime, between natural events
    expect(rows(b, slot, agg).panel.birdState).toBe(BirdState.NONE);
    place(b, AnimalKind.BIRD, 100, 80);
    ({ panel } = rows(b, slot, agg));
    expect(panel.birdState).toBe(BirdState.CIRCLING);
    expect(panel.birdX).toBe(100 * PU_PER_CM);
    expect(panel.placeRefusedCum).toBe(1);
    place(b, AnimalKind.BIRD, 100, 80);
    ({ panel } = rows(b, slot, agg));
    expect(panel.placeRefusedCum).toBe(2);
    expect(panel.placeRefusedWhy).toBe(PlaceRefusal.BIRD_ACTIVE);
  });

  it('hides a placed predator after 3,600 ticks and frees its row', () => {
    const { b, slot, agg } = make();
    runTo(b, 1764 + 10);
    place(b, AnimalKind.WOLF_SPIDER, 100, 80);
    const start = b.nextTick;
    runTo(b, start + 3600 + 10);
    let r = rows(b, slot, agg).rows;
    expect(r.find((x) => (x.flags & AnimalRowFlag.PLACED) !== 0)?.state).toBe(PredatorState.HIDE);
    runTo(b, start + 3600 + 60);
    const out = rows(b, slot, agg);
    r = out.rows;
    expect(
      r.filter(
        (x) => (x.flags & AnimalRowFlag.ALIVE) !== 0 && (x.flags & AnimalRowFlag.PLACED) !== 0,
      ),
    ).toHaveLength(0);
    expect(out.panel.placedAlive).toBe(0);
  });

  it('with the flag off writes no animals and an all-zero panel, and refuses the intent', () => {
    const { b, slot, agg } = make(false);
    runTo(b, 100);
    const { panel } = rows(b, slot, agg);
    expect(panel.enabled).toBe(false);
    expect(panel.hwm).toBe(0);
    expect(panel.birdState).toBe(BirdState.NONE);
    const intent: Intent = {
      kind: 'placePredator',
      animal: 1,
      x: 10,
      y: 10,
      tick: b.nextTick,
      seq: 1,
    };
    expect(b.applyIntent(intent)).toBe(false);
  });
});
