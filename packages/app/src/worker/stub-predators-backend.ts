import {
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  PU_PER_CM,
  PlaceRefusal,
  PredatorState,
  TICKS_PER_DAY,
  writeAnimalRow,
  writePredatorPanel,
  type AnimalRow,
  type Intent,
  type PredatorPanel,
  type SlotViews,
} from '@formicarium/protocol';
import type { SimInitOptions } from './backend.ts';
import { StubV2Backend } from './stub-v2-backend.ts';

/** The predator stub's scenario id (ADR-015 section 9, "stub plan"). Dev and e2e builds only. */
export const STUB_PREDATORS_SCENARIO = 'stub:predators';
/**
 * The same stub, but the run starts paused at tick 0 (like a loaded run). The e2e tests that name
 * a tick of the script (a bird phase, the first kill) use it: with the free-running stub the tick
 * at which the page is ready depends on how long the page took to load, so a loaded host passed
 * the asserted phase before the test looked.
 */
export const STUB_PREDATORS_PAUSED_SCENARIO = 'stub:predators-paused';

/** Hunter phase length: SEARCH, STALK, HANDLE, SHELTER, 200 ticks each. */
export const STUB_PHASE_TICKS = 200;
const CYCLE_TICKS = 4 * STUB_PHASE_TICKS;
/** Bird event: every 300 ticks, CIRCLING 50, STRIKING 50, LEAVING 50. */
export const STUB_BIRD_PERIOD = 300;
const BIRD_PHASE = 50;
/** A bird visit takes a worker at these ticks into the event (inside STRIKING). */
const BIRD_KILL_AT = [60, 90] as const;
/** A dropped hunter lives 3,600 ticks (D 6.2), then hides for 5 s. */
export const STUB_PLACED_LIFETIME = 3600;
export const STUB_HIDE_TICKS = 50;
/** Dropped walking predators at once (addendum F `maxAliveCount`). */
export const STUB_PLACED_MAX = 3;
const BIRD_RADIUS_CM = 40;
/** Daylight of the biomes (`light.nightFraction` 0.49): tick of day 1764 .. 5436. */
const DAY_START = 1764;
const DAY_END = TICKS_PER_DAY - DAY_START;

// 64-step circle, integer after rounding, so every engine agrees.
const STEPS = 64;
const COS = Int16Array.from({ length: STEPS }, (_, i) =>
  Math.round(Math.cos((i * 2 * Math.PI) / STEPS) * 256),
);
const cos = (i: number): number => COS[i & (STEPS - 1)] as number;
const sin = (i: number): number => COS[(i + STEPS - STEPS / 4) & (STEPS - 1)] as number;

interface Placed {
  animal: number;
  x: number;
  y: number;
  gen: number;
  bornTick: number;
  alive: boolean;
}
interface PlacedBird {
  x: number;
  y: number;
  startTick: number;
}

/**
 * The `stub:predators` backend: the living-colony fixture world plus two wolf spiders on circles
 * (cycling SEARCH, STALK, HANDLE, SHELTER), a ground beetle on a line and a bird event every 300
 * ticks, so the UI and the renderers can be built before the sim writes the animal block. A drop
 * (`placePredator`) adds a PLACED row, up to 3, then counts a refusal. Everything is a function of
 * the tick and the drops, so a stub run is reproducible. It has no sim semantics.
 */
export class StubPredatorsBackend extends StubV2Backend {
  /** The run's flag (ADR-015 section 6.4): the client sends it in `init`. */
  predators = false;
  private worldW = 0;
  private worldH = 0;
  private placed: Placed[] = [];
  private placedBird: PlacedBird | null = null;
  private drops: Intent[] = [];
  private refusedCum = 0;
  private refusedWhy: number = PlaceRefusal.NONE;
  private placeGen = 0;

  /** The run starts paused (`stub:predators-paused`). */
  readonly startsPaused: boolean;

  constructor(startsPaused = false) {
    super(4);
    this.startsPaused = startsPaused;
  }

  override init(options: SimInitOptions): void {
    super.init(options);
    this.nextTick = 0; // the fixture colony starts at its own tick; the predator script starts at 0
    this.predators = options.predators === true;
    const w = this.readWorldObjects();
    this.worldW = w.widthPu;
    this.worldH = w.heightPu;
    this.placed = [];
    this.placedBird = null;
    this.drops = [];
    this.refusedCum = 0;
    this.refusedWhy = PlaceRefusal.NONE;
    this.placeGen = 0;
  }

  override applyIntent(intent: Intent): boolean {
    if (intent.kind === 'placePredator') {
      if (!this.predators || intent.tick < this.nextTick) return false;
      this.drops.push(intent);
    }
    return super.applyIntent(intent);
  }

  override step(): void {
    const tick = this.nextTick;
    if (this.drops.length > 0) {
      const due = this.drops.filter((d) => d.tick === tick).sort((a, b) => a.seq - b.seq);
      this.drops = this.drops.filter((d) => d.tick > tick);
      for (const d of due) if (d.kind === 'placePredator') this.drop(d.animal, d.x, d.y, tick);
    }
    super.step();
  }

  private refuse(why: number): void {
    this.refusedCum++;
    this.refusedWhy = why;
  }

  private drop(animal: number, x: number, y: number, tick: number): void {
    if (animal === AnimalKind.BIRD) {
      const tod = tick % TICKS_PER_DAY;
      if (tod < DAY_START || tod >= DAY_END) return this.refuse(PlaceRefusal.NIGHT);
      if (this.birdPhase(tick).state !== BirdState.NONE)
        return this.refuse(PlaceRefusal.BIRD_ACTIVE);
      this.placedBird = { x, y, startTick: tick };
      return;
    }
    this.expire(tick);
    if (this.placed.filter((p) => p.alive).length >= STUB_PLACED_MAX)
      return this.refuse(PlaceRefusal.LIMIT);
    const free = this.placed.findIndex((p) => !p.alive);
    const row: Placed = {
      animal,
      x,
      y,
      gen: 2 + this.placeGen++,
      bornTick: tick,
      alive: true,
    };
    if (free >= 0) this.placed[free] = row;
    else this.placed.push(row);
  }

  /** Drop the placed rows whose lifetime and hide fade have ended. */
  private expire(tick: number): void {
    for (const p of this.placed)
      if (p.alive && tick - p.bornTick >= STUB_PLACED_LIFETIME + STUB_HIDE_TICKS) p.alive = false;
  }

  /** Bird event at `tick`: the placed visit if any, else the wild one. */
  private birdPhase(tick: number): {
    state: number;
    phaseTicks: number;
    start: number;
    x: number;
    y: number;
  } {
    const pb = this.placedBird;
    if (pb !== null) {
      const r = tick - pb.startTick;
      if (r < 3 * BIRD_PHASE) return { ...this.phaseOf(r), start: pb.startTick, x: pb.x, y: pb.y };
      this.placedBird = null;
    }
    const start = tick - (tick % STUB_BIRD_PERIOD);
    return {
      ...this.phaseOf(tick - start),
      start,
      x: Math.round(this.worldW * 0.62),
      y: Math.round(this.worldH * 0.4),
    };
  }

  private phaseOf(r: number): { state: number; phaseTicks: number } {
    if (r < BIRD_PHASE) return { state: BirdState.CIRCLING, phaseTicks: BIRD_PHASE - r };
    if (r < 2 * BIRD_PHASE) return { state: BirdState.STRIKING, phaseTicks: 2 * BIRD_PHASE - r };
    if (r < 3 * BIRD_PHASE) return { state: BirdState.LEAVING, phaseTicks: 3 * BIRD_PHASE - r };
    return { state: BirdState.NONE, phaseTicks: 0 };
  }

  /** Wild bird kills up to `tick`, and the tick of the latest one (-1 = none). */
  private wildBirdKills(tick: number): { count: number; last: number } {
    const events = Math.floor(tick / STUB_BIRD_PERIOD);
    const r = tick % STUB_BIRD_PERIOD;
    let count = events * BIRD_KILL_AT.length;
    let last = events > 0 ? (events - 1) * STUB_BIRD_PERIOD + (BIRD_KILL_AT.at(-1) as number) : -1;
    for (const at of BIRD_KILL_AT)
      if (r >= at) {
        count++;
        last = events * STUB_BIRD_PERIOD + at;
      }
    return { count, last };
  }

  /** Hunter `k` is `k * 100` ticks into its cycle at tick 0, so the two spiders differ. */
  private hunterKills(k: number, tick: number): number {
    const t = tick + k * 100;
    return Math.floor(t / CYCLE_TICKS) + (t % CYCLE_TICKS >= 2 * STUB_PHASE_TICKS ? 1 : 0);
  }

  private spiderRow(k: 0 | 1, tick: number): AnimalRow {
    const t = tick + k * 100;
    const phase = Math.floor((t % CYCLE_TICKS) / STUB_PHASE_TICKS);
    const state = [
      PredatorState.SEARCH,
      PredatorState.STALK,
      PredatorState.HANDLE,
      PredatorState.SHELTER,
    ][phase] as number;
    const left = STUB_PHASE_TICKS - (t % STUB_PHASE_TICKS);
    // a circle of 14 cm radius, one turn per 640 ticks
    const a = Math.floor(t / 10);
    const cx = Math.round(this.worldW * (k === 0 ? 0.3 : 0.7));
    const cy = Math.round(this.worldH * (k === 0 ? 0.35 : 0.65));
    const rad = 14 * PU_PER_CM;
    return {
      posX: cx + ((rad * cos(a)) >> 8),
      posY: cy + ((rad * sin(a)) >> 8),
      heading: ((a + STEPS / 4) * (65536 / STEPS)) & 0xffff,
      gen: 1,
      kind: AnimalKind.WOLF_SPIDER,
      state,
      layer: 0,
      flags: AnimalRowFlag.ALIVE,
      kills: this.hunterKills(k, tick),
      timer: state === PredatorState.HANDLE || state === PredatorState.SHELTER ? left : 0,
    };
  }

  private beetleRow(tick: number): AnimalRow {
    // back and forth along a 40 cm line, 1 cm per 10 ticks
    const span = 40;
    const u = Math.floor(tick / 10) % (2 * span);
    const along = u < span ? u : 2 * span - u;
    return {
      posX: Math.round(this.worldW * 0.15) + along * PU_PER_CM,
      posY: Math.round(this.worldH * 0.8),
      heading: u < span ? 0 : 0x8000,
      gen: 1,
      kind: AnimalKind.GROUND_BEETLE,
      state: PredatorState.SEARCH,
      layer: 0,
      flags: AnimalRowFlag.ALIVE,
      kills: 0,
      timer: 0,
    };
  }

  private placedRow(p: Placed, tick: number): AnimalRow {
    const age = tick - p.bornTick;
    const hiding = age >= STUB_PLACED_LIFETIME;
    const a = Math.floor(age / 8) + p.gen * 7;
    const rad = 6 * PU_PER_CM;
    return {
      posX: p.x + (((hiding ? 0 : rad) * cos(a)) >> 8),
      posY: p.y + (((hiding ? 0 : rad) * sin(a)) >> 8),
      heading: ((a + STEPS / 4) * (65536 / STEPS)) & 0xffff,
      gen: p.gen,
      kind: p.animal,
      state: hiding ? PredatorState.HIDE : PredatorState.SEARCH,
      layer: 0,
      flags: AnimalRowFlag.ALIVE | AnimalRowFlag.PLACED,
      kills: 0,
      timer: hiding ? STUB_PLACED_LIFETIME + STUB_HIDE_TICKS - age : 0,
    };
  }

  override writeSnapshot(out: SlotViews): void {
    super.writeSnapshot(out);
    out.animals.fill(0);
    if (!this.predators) return;
    const tick = this.nextTick;
    this.expire(tick);
    writeAnimalRow(out.animals, 0, this.spiderRow(0, tick));
    writeAnimalRow(out.animals, 1, this.spiderRow(1, tick));
    writeAnimalRow(out.animals, 2, this.beetleRow(tick));
    this.placed.forEach((p, i) => {
      if (p.alive) writeAnimalRow(out.animals, 3 + i, this.placedRow(p, tick));
    });
  }

  override writeAggregates(out: Int32Array): void {
    super.writeAggregates(out);
    const empty: PredatorPanel = {
      enabled: false,
      colonySmall: false,
      hwm: 0,
      huntersAlive: 0,
      placedAlive: 0,
      killsHunterCum: 0,
      killsBirdCum: 0,
      birdState: 0,
      birdKind: 0,
      birdX: 0,
      birdY: 0,
      birdRadiusPu: 0,
      birdPhaseTicks: 0,
      birdEventsCum: 0,
      placeRefusedCum: 0,
      lastKillTick: -1,
      lastKillX: 0,
      lastKillY: 0,
      placeRefusedWhy: 0,
    };
    if (!this.predators) {
      writePredatorPanel(out, { ...empty, lastKillTick: 0 });
      return;
    }
    const tick = this.nextTick;
    this.expire(tick);
    const bird = this.birdPhase(tick);
    const wild = this.wildBirdKills(tick);
    const hunterKills = this.hunterKills(0, tick) + this.hunterKills(1, tick);
    const placedAlive = this.placed.filter((p) => p.alive).length;
    // the last kill: the bird's, or a spider's HANDLE start, whichever is newer
    let lastKillTick = wild.last;
    let lastKillX = Math.round(this.worldW * 0.62) + 3 * PU_PER_CM;
    let lastKillY = Math.round(this.worldH * 0.4) - 2 * PU_PER_CM;
    for (const k of [0, 1] as const) {
      const t = tick + k * 100;
      const cycleStart = t - (t % CYCLE_TICKS);
      const handleAt = cycleStart + 2 * STUB_PHASE_TICKS - k * 100;
      const at = handleAt <= tick ? handleAt : handleAt - CYCLE_TICKS;
      if (at >= 0 && at > lastKillTick) {
        const row = this.spiderRow(k, at);
        lastKillTick = at;
        lastKillX = row.posX;
        lastKillY = row.posY;
      }
    }
    writePredatorPanel(out, {
      enabled: true,
      colonySmall: false,
      hwm: 3 + this.placed.length,
      huntersAlive: 3 + placedAlive,
      placedAlive,
      killsHunterCum: hunterKills,
      killsBirdCum: wild.count,
      birdState: bird.state,
      birdKind: AnimalKind.BIRD,
      birdX: bird.x,
      birdY: bird.y,
      birdRadiusPu: BIRD_RADIUS_CM * PU_PER_CM,
      birdPhaseTicks: bird.phaseTicks,
      birdEventsCum: Math.floor(tick / STUB_BIRD_PERIOD) + 1,
      placeRefusedCum: this.refusedCum,
      lastKillTick,
      lastKillX,
      lastKillY,
      placeRefusedWhy: this.refusedWhy,
    });
  }
}
