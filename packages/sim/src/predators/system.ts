/**
 * The predator systems (ADR-015 and its addendum, lane PRED-S): hunters (decision, movement,
 * strikes), the bird event, the kill budget, the place intent and the nest hold. One class owns
 * the state shared by the phases; each phase is a method registered by `install.ts`.
 *
 * Everything here is integer arithmetic or comparisons of integers; draws are counter-based
 * (ADR-002), keyed by the animal's or the victim's id, never by iteration order. Nothing is
 * allocated in a tick: the scan buffers are made once.
 */
import {
  AnimalKind,
  BirdState,
  DeathCause,
  PheromoneType,
  PlaceRefusal,
  PredatorState as PS,
} from '@formicarium/protocol';
import type { PlacePredatorIntent } from '@formicarium/protocol';
import { atan2Bam, dispX, dispY } from '../detmath/angle.ts';
import type { DeathSystem } from '../death.ts';
import type { FieldSet } from '../fields.ts';
import { rand, systemKey, SystemId } from '../rng.ts';
import { due, type TickContext } from '../scheduler.ts';
import type { Sim } from '../sim.ts';
import type { LayeredSpatialHash } from '../spatial-hash.ts';
import { Flag, Kind, idIndex, type AntStore } from '../store.ts';
import type { TerrainSim } from '../terrain/sim.ts';
import type { RuntimeAnt } from '../tuning.ts';
import type { ColonyBook } from '../colony.ts';
import { Census } from '../colony.ts';
import { MAX_ENTRANCES_PER_NEST, type WorldTables } from '../world.ts';
import { NO_ENTRANCE, type NestTable } from '../nest.ts';
import { PanicState } from './panic.ts';
import type { RuntimeKind, RuntimePredators } from './runtime.ts';
import { AnimalFlag, type AnimalStore } from './store.ts';
import { BirdWord, Counter, NO_VISIT, type PredatorWorld } from './world.ts';

const TICKS_PER_DAY = 7200;
const TICKS_PER_YEAR = TICKS_PER_DAY * 28;
/** Most landing cells the bird keeps (`landingTopCellsCount` is at most this). */
const TOP_CELLS_MAX = 256;
/** Field cells are 2 cm (`CELL_SHIFT` 9): the avoidance patch is a square of them. */
const FIELD_CELL_PU = 512;
const TERRAIN_CELL_PU = 512;

export interface PredatorSystemOptions {
  rt: RuntimePredators;
  sim: Sim;
  ants: AntStore;
  animals: AnimalStore;
  world: PredatorWorld;
  hash: LayeredSpatialHash;
  tables: WorldTables;
  fields: FieldSet;
  terrain: TerrainSim;
  death: DeathSystem;
  book: ColonyBook;
  nests: NestTable;
  panic: PanicState;
  ant: RuntimeAnt;
  colonyCount: number;
}

export class PredatorSystem {
  readonly #o: PredatorSystemOptions;
  readonly #rt: RuntimePredators;
  readonly #a: AnimalStore['cols'];
  readonly #c: AntStore['cols'];
  readonly #w: PredatorWorld;
  readonly #seed: number;
  readonly #kHunt = systemKey(SystemId.PREDATOR, 1);
  readonly #kSpawn = systemKey(SystemId.PREDATOR_SPAWN, 1);
  readonly #kBird = systemKey(SystemId.BIRD, 1);
  readonly #buf = new Int32Array(TOP_CELLS_MAX);
  readonly #pt = new Int32Array(2);
  /** Surface workers of the player colony per 16 cm environment cell (the bird's landing scan). */
  readonly #cellCount: Uint16Array;
  readonly #alarmField: Int32Array;
  readonly #noEntryField: Int32Array;
  readonly #foodField: number;
  /** Spawns queued this tick that are PLACED (the limit counts them before the commit). */
  #queuedPlaced = 0;
  readonly #ringX = new Int32Array(8);
  readonly #ringY = new Int32Array(8);

  constructor(o: PredatorSystemOptions) {
    this.#o = o;
    this.#rt = o.rt;
    this.#a = o.animals.cols;
    this.#c = o.ants.cols;
    this.#w = o.world;
    this.#seed = o.sim.world.seed;
    this.#cellCount = new Uint16Array(o.terrain.ew * o.terrain.planes.eh);
    const n = o.colonyCount;
    this.#alarmField = new Int32Array(n);
    this.#noEntryField = new Int32Array(n);
    for (let c = 0; c < n; c++) {
      this.#alarmField[c] = o.fields.fieldIndex(c, PheromoneType.Alarm);
      this.#noEntryField[c] = o.fields.fieldIndex(c, PheromoneType.NoEntry);
      o.panic.alarmField[c] = this.#alarmField[c] as number;
    }
    this.#foodField = o.fields.fieldIndex(0, PheromoneType.FoodTrail);
    const reach = 20 * 256 * 16; // the nest-hold ring: 20 cm, as a dispX "speed" argument
    for (let k = 0; k < 8; k++) {
      this.#ringX[k] = dispX(reach, k * 8192);
      this.#ringY[k] = dispY(reach, k * 8192);
    }
  }

  // ---------------------------------------------------------------- spawn

  /** The onSpawn hook of the animal store: `spawnArgs` = flags, state, timer. */
  onSpawn = (i: number, q: number): void => {
    const store = this.#o.animals;
    const a = this.#a;
    const args = store.spawnArgs;
    a.flags[i] = AnimalFlag.ALIVE | (args[q * 4] as number);
    a.state[i] = args[q * 4 + 1] as number;
    a.timer[i] = args[q * 4 + 2] as number;
    a.homeX[i] = a.posX[i] as number;
    a.homeY[i] = a.posY[i] as number;
    a.siteX[i] = a.posX[i] as number;
    a.siteY[i] = a.posY[i] as number;
    a.bornTick[i] = this.#o.sim.nextTick;
  };

  /** Queue one hunter (kind, point, heading, flags); false when the queue is full. */
  #queueHunter(p: RuntimeKind, x: number, y: number, heading: number, flags: number): boolean {
    const store = this.#o.animals;
    const q = store.spawn(p.kindId, x, y, 0, heading, 0, 0);
    if (q < 0) return false;
    store.spawnArgs[q * 4] = flags;
    store.spawnArgs[q * 4 + 1] = p.kindId === AnimalKind.WOLF_SPIDER ? PS.AMBUSH : PS.SEARCH;
    store.spawnArgs[q * 4 + 2] = p.kindId === AnimalKind.WOLF_SPIDER ? p.ambushTicks : 0;
    return true;
  }

  /** The initial population (ADR-015 section 4.4), queued at build and committed in tick 0. */
  spawnInitial(): void {
    const rt = this.#rt;
    let a = 0;
    const w = this.#w;
    for (const p of rt.kinds) {
      if (p.isBird) continue;
      for (let n = 0; n < p.count; n++, a++) {
        let done = false;
        for (let k = 0; k < rt.anchorAttempts && !done; k++) {
          const e = k * 64 + a;
          const x = Math.floor(
            (rand(this.#seed, this.#kSpawn, 0, e, 0) * rt.worldWidthPu) / 4_294_967_296,
          );
          const y = Math.floor(
            (rand(this.#seed, this.#kSpawn, 0, e, 1) * rt.worldHeightPu) / 4_294_967_296,
          );
          if (!this.#habitatOk(p, x, y) || this.#nearAnyEntrance(x, y, rt.entranceSafe2)) continue;
          const heading = rand(this.#seed, this.#kSpawn, 0, e, 2) >>> 16;
          done = this.#queueHunter(p, x, y, heading, 0);
        }
        if (!done)
          w.counters[Counter.SPAWN_SHORT] = (w.counters[Counter.SPAWN_SHORT] as number) + 1;
      }
    }
  }

  // ------------------------------------------------------------ geometry

  /** Walkable ground: a cell animals may enter and no standing water. */
  #walkable(x: number, y: number): boolean {
    const o = this.#o;
    if (x < 0 || y < 0 || x >= this.#rt.worldWidthPu || y >= this.#rt.worldHeightPu) return false;
    return !o.terrain.blockedAt(x, y) && o.terrain.waterDepthAt(x, y) === 0;
  }

  #nextTo(mask: Uint8Array, x: number, y: number): boolean {
    const t = this.#o.terrain;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const px = x + dx * TERRAIN_CELL_PU;
        const py = y + dy * TERRAIN_CELL_PU;
        if (px < 0 || py < 0 || px >= this.#rt.worldWidthPu || py >= this.#rt.worldHeightPu)
          continue;
        if (mask[t.featureAt(px, py)] === 1) return true;
      }
    return false;
  }

  /** A cell the kind may anchor on: walkable, on its habitat, or next to its anchor kinds. */
  #habitatOk(p: RuntimeKind, x: number, y: number): boolean {
    if (!this.#walkable(x, y)) return false;
    if (p.anchorNext !== null) return this.#nextTo(p.anchorNext, x, y);
    if (p.shelterNext !== null && this.#nextTo(p.shelterNext, x, y)) return true;
    return p.habitat[this.#o.terrain.featureAt(x, y)] === 1;
  }

  /** True when (x, y) is within sqrt(r2) pu of an entrance of `colony` (any colony when -1). */
  #nearAnyEntrance(x: number, y: number, r2: number, colony = -1): boolean {
    const t = this.#o.tables;
    for (let e = 0, n = t.entranceCount; e < n; e++) {
      if (colony >= 0 && t.entranceColony[e] !== colony) continue;
      const dx = x - (t.entranceX[e] as number);
      const dy = y - (t.entranceY[e] as number);
      if (dx * dx + dy * dy < r2) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- clock

  /** Daylight of the tick of the day (ADR-015 addendum A). */
  #isDay(tick: number): boolean {
    const t = tick % TICKS_PER_DAY;
    return t >= this.#rt.dayStartTick && t < this.#rt.dayEndTick;
  }

  #activeNow(p: RuntimeKind, placed: boolean, tick: number): boolean {
    if (placed) return true;
    if (this.#isDay(tick) === p.night) return false;
    const toy = tick % TICKS_PER_YEAR;
    return p.tempOk && toy >= p.seasonFromTick && toy < p.seasonToTick;
  }

  // ------------------------------------------------------------ the intent

  /** The `placePredator` handler (phase 1): validated by `validateIntent`, refusals counted. */
  applyPlace = (intent: PlacePredatorIntent): void => {
    const rt = this.#rt;
    const w = this.#w;
    const tick = this.#o.sim.nextTick;
    const p = rt.byKind[intent.animal];
    const refuse = (why: number): void => {
      w.counters[Counter.PLACE_REFUSED] = (w.counters[Counter.PLACE_REFUSED] as number) + 1;
      w.counters[Counter.REFUSED_WHY] = why;
    };
    if (p === undefined) return refuse(PlaceRefusal.GROUND);
    if (!this.#walkable(intent.x, intent.y)) return refuse(PlaceRefusal.GROUND);
    if (p.isBird) {
      if (!this.#isDay(tick)) return refuse(PlaceRefusal.NIGHT);
      if (w.bird[BirdWord.STATE] !== BirdState.NONE) return refuse(PlaceRefusal.BIRD_ACTIVE);
      if (tick < (w.counters[Counter.PLAYER_BIRD_READY] as number))
        return refuse(PlaceRefusal.BIRD_COOLDOWN);
      this.#startBird(p, intent.x, intent.y, true);
      w.counters[Counter.PLACED] = (w.counters[Counter.PLACED] as number) + 1;
      return;
    }
    if (this.#placedAlive() + this.#queuedPlaced >= rt.maxPlaced) return refuse(PlaceRefusal.LIMIT);
    const heading =
      rand(this.#seed, this.#kSpawn, tick, 0x10000 + (w.counters[Counter.PLACED] as number), 0) >>>
      16;
    if (!this.#queueHunter(p, intent.x, intent.y, heading, AnimalFlag.PLACED))
      return refuse(PlaceRefusal.LIMIT);
    this.#queuedPlaced++;
    w.counters[Counter.PLACED] = (w.counters[Counter.PLACED] as number) + 1;
  };

  #placedAlive(): number {
    const a = this.#a;
    let n = 0;
    for (let i = 0, h = this.#o.animals.hwm; i < h; i++) {
      const f = a.flags[i] as number;
      if (
        (f & AnimalFlag.PLACED) !== 0 &&
        (f & AnimalFlag.DYING) === 0 &&
        (f & AnimalFlag.ALIVE) !== 0
      )
        n++;
    }
    return n;
  }

  // ----------------------------------------------------------------- env

  /** Phase env: the day's bird visit is drawn at the day start, the bird's phases run. */
  env = (ctx: TickContext): void => {
    const rt = this.#rt;
    const bird = rt.bird;
    if (bird === null) return;
    const w = this.#w.bird;
    const tick = ctx.tick;
    if (tick % TICKS_PER_DAY === 0 && w[BirdWord.STATE] === BirdState.NONE)
      this.#drawVisit(bird, tick);
    if (w[BirdWord.STATE] === BirdState.NONE && w[BirdWord.NEXT_VISIT] === tick) {
      w[BirdWord.NEXT_VISIT] = NO_VISIT;
      this.#land(bird, tick);
    }
    const st = w[BirdWord.STATE] as number;
    if (st !== BirdState.NONE) {
      w[BirdWord.PHASE_TICKS] = (w[BirdWord.PHASE_TICKS] as number) - 1;
      if ((w[BirdWord.PHASE_TICKS] as number) <= 0) this.#nextBirdPhase(bird, tick);
    }
    const pn = this.#o.panic;
    const striking = w[BirdWord.STATE] === BirdState.STRIKING;
    pn.birdActive = striking ? 1 : 0;
    if (striking) {
      pn.birdX = w[BirdWord.X] as number;
      pn.birdY = w[BirdWord.Y] as number;
      pn.birdR2 = (w[BirdWord.RADIUS_PU] as number) * (w[BirdWord.RADIUS_PU] as number);
    }
  };

  /** One Q16 draw decides whether a visit happens today; the start is uniform inside daylight. */
  #drawVisit(bird: RuntimeKind, tick: number): void {
    const rt = this.#rt;
    const w = this.#w.bird;
    w[BirdWord.NEXT_VISIT] = NO_VISIT;
    const toy = tick % TICKS_PER_YEAR;
    if (toy < bird.seasonFromTick || toy >= bird.seasonToTick) return;
    if (rand(this.#seed, this.#kBird, tick, 0, 0) >>> 16 >= bird.visitsQ16) return;
    const length = 2 * bird.warningTicks + bird.visitTicks;
    const span = rt.dayEndTick - rt.dayStartTick - 600 - length;
    if (span <= 0) return;
    const u = rand(this.#seed, this.#kBird, tick, 0, 1);
    w[BirdWord.NEXT_VISIT] = tick + rt.dayStartTick + 300 + Math.floor((u * span) / 4_294_967_296);
  }

  /** The landing rule: the fullest open cells, away from the entrances, enough ants in the disc. */
  #land(bird: RuntimeKind, tick: number): void {
    const o = this.#o;
    const t = o.terrain;
    const counts = this.#cellCount;
    counts.fill(0);
    const c = this.#c;
    const ew = t.ew;
    for (let i = 0, n = o.ants.hwm; i < n; i++) {
      if (!this.#preyOk(i)) continue;
      if (c.colony[i] !== 0) continue;
      const e = ((c.posY[i] as number) >> 12) * ew + ((c.posX[i] as number) >> 12);
      {
        const n = counts[e] as number;
        if (n < 65_535) counts[e] = n + 1;
      }
    }
    const top = this.#buf;
    let nTop = 0;
    const cells = counts.length;
    // pick `topCells` fullest eligible cells: repeated max scan, ties to the lower index
    for (let pick = 0; pick < bird.topCells; pick++) {
      let best = -1;
      let bestN = 0;
      for (let e = 0; e < cells; e++) {
        const n = counts[e] as number;
        if (n <= bestN) continue;
        if (!this.#cellOk(bird, e, ew)) continue;
        best = e;
        bestN = n;
      }
      if (best < 0) break;
      top[nTop++] = best;
      counts[best] = 0;
    }
    if (nTop === 0) return;
    const e = top[
      Math.floor((rand(this.#seed, this.#kBird, tick, 0, 2) * nTop) / 4_294_967_296)
    ] as number;
    const x = (e % ew) * 4096 + 2048;
    const y = Math.floor(e / ew) * 4096 + 2048;
    // the visit is skipped when fewer than `minAnts` workers stand inside the disc
    if (this.#countInDisc(x, y, bird.radiusPu) < bird.minAnts) return;
    this.#startBird(bird, x, y, false);
  }

  #cellOk(bird: RuntimeKind, e: number, ew: number): boolean {
    const t = this.#o.terrain;
    const k = t.planes.dominant[e] as number;
    // WALL 14, WATER 16, TRUNK 18 (surfaces.json)
    if (k === 14 || k === 16 || k === 18) return false;
    if (bird.canopyMaxQ8 < 256 && (t.planes.canopyQ8[e] as number) >= bird.canopyMaxQ8)
      return false;
    const x = (e % ew) * 4096 + 2048;
    const y = Math.floor(e / ew) * 4096 + 2048;
    return !this.#nearAnyEntrance(x, y, bird.minEntrancePu * bird.minEntrancePu, -1);
  }

  #countInDisc(x: number, y: number, r: number): number {
    const c = this.#c;
    const r2 = r * r;
    let n = 0;
    for (let i = 0, h = this.#o.ants.hwm; i < h; i++) {
      if (!this.#preyOk(i)) continue;
      const dx = (c.posX[i] as number) - x;
      const dy = (c.posY[i] as number) - y;
      if (dx * dx + dy * dy <= r2) n++;
    }
    return n;
  }

  #startBird(bird: RuntimeKind, x: number, y: number, placed: boolean): void {
    const w = this.#w.bird;
    w[BirdWord.STATE] = BirdState.CIRCLING;
    w[BirdWord.KIND] = bird.kindId;
    w[BirdWord.X] = x;
    w[BirdWord.Y] = y;
    w[BirdWord.RADIUS_PU] = bird.radiusPu;
    w[BirdWord.PHASE_TICKS] = bird.warningTicks;
    w[BirdWord.STRIKE_TIMER] = 0;
    w[BirdWord.KILLS] = 0;
    w[BirdWord.EVENTS_CUM] = (w[BirdWord.EVENTS_CUM] as number) + 1;
    w[BirdWord.PLACED] = placed ? 1 : 0;
  }

  #nextBirdPhase(bird: RuntimeKind, tick: number): void {
    const w = this.#w.bird;
    const st = w[BirdWord.STATE];
    if (st === BirdState.CIRCLING) {
      w[BirdWord.STATE] = BirdState.STRIKING;
      w[BirdWord.PHASE_TICKS] = bird.visitTicks;
      w[BirdWord.STRIKE_TIMER] = 10;
    } else if (st === BirdState.STRIKING) {
      w[BirdWord.STATE] = BirdState.LEAVING;
      w[BirdWord.PHASE_TICKS] = bird.warningTicks;
    } else {
      w[BirdWord.STATE] = BirdState.NONE;
      w[BirdWord.PHASE_TICKS] = 0;
      if (w[BirdWord.PLACED] === 1)
        this.#w.counters[Counter.PLAYER_BIRD_READY] = tick + this.#rt.birdCooldownTicks;
    }
  }

  // ------------------------------------------------------------- sensing

  /** Nest hold (ADR-015 addendum C): alarm at 8 ring points 20 cm round an entrance. */
  sensing = (ctx: TickContext): void => {
    const o = this.#o;
    const hold = o.panic.nestHold;
    const nests = o.nests;
    const tick = ctx.tick;
    for (let r = 0; r < nests.count; r++) {
      hold[r] = 0;
      const colony = nests.colony[r] as number;
      const field = this.#alarmField[colony] as number;
      if (field < 0 || o.fields.fieldChunkCount(field) === 0) continue;
      const base = r * MAX_ENTRANCES_PER_NEST;
      for (let k = 0; k < MAX_ENTRANCES_PER_NEST && hold[r] === 0; k++) {
        const e = nests.entranceList[base + k] as number;
        if (e === NO_ENTRANCE) break;
        const ex = o.tables.entranceX[e] as number;
        const ey = o.tables.entranceY[e] as number;
        for (let m = 0; m < 8; m++) {
          if (
            o.fields.sample(
              field,
              ex + (this.#ringX[m] as number),
              ey + (this.#ringY[m] as number),
              tick,
            ) >= o.panic.detectUnits
          ) {
            hold[r] = 1;
            break;
          }
        }
      }
    }
  };

  // -------------------------------------------------------------- prey

  /** A living worker on the surface, not carried (ADR-015 addendum B). */
  #preyOk(i: number): boolean {
    const c = this.#c;
    return (
      c.kind[i] === Kind.WORKER &&
      c.layer[i] === 0 &&
      ((c.flags[i] as number) & (Flag.ALIVE | Flag.DYING | Flag.CARRIED)) === Flag.ALIVE
    );
  }

  /**
   * Nearest eligible prey within `p.detectPu` of the animal: slot in the return value (-1 = none),
   * squared distance in `#pt[1]`. A linear pass over the ant columns in ascending slot order (a tie
   * goes to the lower slot): the spatial hash is ordered lazily and nothing else asks it in a
   * colony without foragers' queries, so using it here cost +0.95 ms a tick at 20,000 ants.
   */
  #scan(p: RuntimeKind, x: number, y: number): number {
    const c = this.#c;
    // the columns and the prey test are read through locals: the same test as `#preyOk`, written in
    // line, ran four times faster at 45,000 slots (measured 2026-12-22, same result)
    const posX = c.posX;
    const posY = c.posY;
    const kind = c.kind;
    const layer = c.layer;
    const flags = c.flags;
    const d = p.detectPu;
    const x0 = x - d;
    const x1 = x + d;
    const y0 = y - d;
    const y1 = y + d;
    let best = -1;
    let bestD2 = d * d + 1;
    const safe2 = this.#rt.entranceSafe2;
    const mask = Flag.ALIVE | Flag.DYING | Flag.CARRIED;
    for (let i = 0, n = this.#o.ants.hwm; i < n; i++) {
      const px = posX[i] as number;
      if (px < x0 || px > x1) continue;
      const py = posY[i] as number;
      if (py < y0 || py > y1) continue;
      if (kind[i] !== Kind.WORKER || layer[i] !== 0 || ((flags[i] as number) & mask) !== Flag.ALIVE)
        continue;
      const dx = px - x;
      const dy = py - y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= bestD2) continue;
      if (this.#nearAnyEntrance(px, py, safe2, c.colony[i] as number)) continue;
      best = i;
      bestD2 = d2;
    }
    this.#pt[1] = bestD2;
    return best;
  }

  // ------------------------------------------------------------ decision

  /** Phase decision: activity, anchors, timers, target scans and the choice to strike. */
  decision = (ctx: TickContext): void => {
    const rt = this.#rt;
    const a = this.#a;
    const store = this.#o.animals;
    const tick = ctx.tick;
    const reset = tick % TICKS_PER_DAY === 0;
    const c = this.#c;
    for (let i = 0, hwm = store.hwm; i < hwm; i++) {
      const f = a.flags[i] as number;
      if ((f & AnimalFlag.ALIVE) === 0 || (f & AnimalFlag.DYING) !== 0) continue;
      const p = rt.byKind[a.kind[i] as number] as RuntimeKind;
      const placed = (f & AnimalFlag.PLACED) !== 0;
      if (reset) a.killsToday[i] = 0;
      if ((a.cooldown[i] as number) > 0) a.cooldown[i] = (a.cooldown[i] as number) - 1;
      let st = a.state[i] as number;
      if (st === PS.HIDE) {
        if (this.#expire(i)) store.kill(i);
        continue;
      }
      const sated = (a.killsToday[i] as number) >= p.maxKillsPerDay;
      if (placed && sated) {
        this.#hide(i);
        continue;
      }
      if (!this.#activeNow(p, placed, tick) || sated) {
        if (st !== PS.SHELTER) {
          a.state[i] = PS.SHELTER;
          a.target[i] = 0;
        }
        continue;
      }
      if (st === PS.SHELTER) {
        this.#reanchor(i, p, tick);
        st = p.kindId === AnimalKind.WOLF_SPIDER ? PS.AMBUSH : PS.SEARCH;
        a.state[i] = st;
        a.timer[i] = p.kindId === AnimalKind.WOLF_SPIDER ? p.ambushTicks : 0;
      }
      if (st === PS.HANDLE) {
        if (this.#expire(i)) this.#afterHandle(i, p);
        continue;
      }
      if (st === PS.AMBUSH) {
        if (this.#expire(i)) {
          this.#relocate(i, p, tick);
          a.state[i] = PS.SEARCH;
        }
      } else if (st === PS.AREA_SEARCH) {
        if (this.#expire(i)) a.state[i] = PS.SEARCH;
      } else if (st === PS.SEARCH && p.kindId === AnimalKind.WOLF_SPIDER) {
        const dx = (a.siteX[i] as number) - (a.posX[i] as number);
        const dy = (a.siteY[i] as number) - (a.posY[i] as number);
        if (dx * dx + dy * dy < 128 * 128) {
          a.state[i] = PS.AMBUSH;
          a.timer[i] = p.ambushTicks;
        }
      }
      st = a.state[i] as number;
      if (!due(i, tick, 1, rt.strikeCheckTicks)) continue;
      const x = a.posX[i] as number;
      const y = a.posY[i] as number;
      if (st === PS.STALK) {
        const id = a.target[i] as number;
        const t = id === 0 ? -1 : idIndex(id);
        if (t < 0 || !this.#o.ants.isAlive(id) || !this.#preyOk(t)) {
          this.#lose(i, p);
          continue;
        }
        const dx = (c.posX[t] as number) - x;
        const dy = (c.posY[t] as number) - y;
        const d2 = dx * dx + dy * dy;
        if (d2 > p.detectPu * p.detectPu) this.#lose(i, p);
        else if (d2 <= p.reachPu * p.reachPu && a.cooldown[i] === 0) a.state[i] = PS.STRIKE;
      } else if (st === PS.SEARCH || st === PS.AMBUSH || st === PS.AREA_SEARCH) {
        const t = this.#scan(p, x, y);
        if (t < 0) continue;
        a.target[i] = this.#o.ants.idOf(t);
        a.state[i] =
          (this.#pt[1] as number) <= p.reachPu * p.reachPu && a.cooldown[i] === 0
            ? PS.STRIKE
            : PS.STALK;
      }
    }
  };

  /** Count a timer down one tick; true when it ran out (a Uint16 never wraps below 0). */
  #expire(i: number): boolean {
    const t = this.#a.timer[i] as number;
    if (t <= 1) {
      this.#a.timer[i] = 0;
      return true;
    }
    this.#a.timer[i] = t - 1;
    return false;
  }

  #lose(i: number, p: RuntimeKind): void {
    const a = this.#a;
    a.target[i] = 0;
    if (p.kindId === AnimalKind.WOLF_SPIDER) {
      a.state[i] = PS.AMBUSH;
      a.timer[i] = p.ambushTicks;
    } else a.state[i] = PS.SEARCH;
  }

  #hide(i: number): void {
    const a = this.#a;
    a.state[i] = PS.HIDE;
    a.timer[i] = this.#rt.hideTicks;
    a.target[i] = 0;
  }

  #afterHandle(i: number, p: RuntimeKind): void {
    const a = this.#a;
    if (p.kindId === AnimalKind.WOLF_SPIDER) {
      a.state[i] = PS.AMBUSH;
      a.timer[i] = p.ambushTicks;
    } else if (p.kindId === AnimalKind.GROUND_BEETLE) {
      a.state[i] = PS.AREA_SEARCH;
      a.timer[i] = p.searchAfterKillTicks;
    } else a.state[i] = PS.SEARCH;
  }

  /** The wolf spider's relocation: a drawn distance and heading from where it sits. */
  #relocate(i: number, p: RuntimeKind, tick: number): void {
    const a = this.#a;
    const id = this.#o.animals.idOf(i);
    const dist =
      p.relocMinPu +
      Math.floor(
        (rand(this.#seed, this.#kHunt, tick, id, 0) * (p.relocMaxPu - p.relocMinPu + 1)) /
          4_294_967_296,
      );
    const h = rand(this.#seed, this.#kHunt, tick, id, 1) >>> 16;
    let x = (a.posX[i] as number) + ((dist * dispX(4096, h)) >> 8);
    let y = (a.posY[i] as number) + ((dist * dispY(4096, h)) >> 8);
    x = x < 0 ? 0 : x >= this.#rt.worldWidthPu ? this.#rt.worldWidthPu - 1 : x;
    y = y < 0 ? 0 : y >= this.#rt.worldHeightPu ? this.#rt.worldHeightPu - 1 : y;
    a.siteX[i] = x;
    a.siteY[i] = y;
  }

  // -------------------------------------------------------------- anchors

  /** A habitat cell inside `[cx +- r] x [cy +- r]` (the whole world when r < 0): attempts in draw order. */
  #cell(
    p: RuntimeKind,
    id: number,
    tick: number,
    cx: number,
    cy: number,
    r: number,
    trail: boolean,
    draw: number,
  ): boolean {
    const rt = this.#rt;
    for (let k = 0; k < rt.anchorAttempts; k++) {
      const u = rand(this.#seed, this.#kSpawn, tick, id, draw + 2 * k);
      const v = rand(this.#seed, this.#kSpawn, tick, id, draw + 2 * k + 1);
      let x: number;
      let y: number;
      if (r < 0) {
        x = Math.floor((u * rt.worldWidthPu) / 4_294_967_296);
        y = Math.floor((v * rt.worldHeightPu) / 4_294_967_296);
      } else {
        x = cx - r + Math.floor((u * (2 * r + 1)) / 4_294_967_296);
        y = cy - r + Math.floor((v * (2 * r + 1)) / 4_294_967_296);
      }
      if (!this.#habitatOk(p, x, y)) continue;
      if (this.#nearAnyEntrance(x, y, rt.entranceSafe2)) continue;
      if (trail && !this.#trailAt(x, y)) continue;
      this.#pt[0] = x;
      this.#pt[1] = y;
      return true;
    }
    return false;
  }

  /** Own-colony food trail at least `trailMinUnits` at one of 3 x 3 probes on a 20 cm grid. */
  #trailAt(x: number, y: number): boolean {
    const f = this.#foodField;
    if (f < 0 || this.#o.fields.fieldChunkCount(f) === 0) return false;
    const tick = this.#o.sim.nextTick;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (this.#o.fields.sample(f, x + dx * 5120, y + dy * 5120, tick) >= this.#rt.trailMinUnits)
          return true;
    return false;
  }

  /** The anchor of a waking hunter (ADR-015 addendum A, anchor). */
  #reanchor(i: number, p: RuntimeKind, tick: number): void {
    const a = this.#a;
    const rt = this.#rt;
    const id = this.#o.animals.idOf(i);
    let found = false;
    if (rand(this.#seed, this.#kSpawn, tick, id, 0) >>> 16 < rt.trailFractionQ16)
      found = this.#cell(
        p,
        id,
        tick,
        a.homeX[i] as number,
        a.homeY[i] as number,
        rt.trailSearchPu,
        true,
        1,
      );
    if (!found) found = this.#cell(p, id, tick, 0, 0, -1, false, 100);
    if (!found) return;
    a.homeX[i] = this.#pt[0] as number;
    a.homeY[i] = this.#pt[1] as number;
    a.siteX[i] = this.#pt[0] as number;
    a.siteY[i] = this.#pt[1] as number;
  }

  // ------------------------------------------------------------- movement

  /** Phase movement: every living animal steps one tick (animals never go far, ADR-015 section 1.4). */
  movement = (ctx: TickContext): void => {
    const a = this.#a;
    const rt = this.#rt;
    const t = this.#o.terrain;
    const tick = ctx.tick;
    const noise = this.#o.ant.searchTurnNoiseBam;
    for (let i = 0, hwm = this.#o.animals.hwm; i < hwm; i++) {
      const f = a.flags[i] as number;
      if ((f & AnimalFlag.ALIVE) === 0 || (f & AnimalFlag.DYING) !== 0) continue;
      const p = rt.byKind[a.kind[i] as number] as RuntimeKind;
      const st = a.state[i] as number;
      const x = a.posX[i] as number;
      const y = a.posY[i] as number;
      let h = a.heading[i] as number;
      let s = 0;
      if (st === PS.SEARCH || st === PS.AREA_SEARCH || st === PS.STALK || st === PS.SHELTER) {
        const id = this.#o.animals.idOf(i);
        const u = rand(this.#seed, this.#kHunt, tick, id, 2);
        const tri = (u & 0xffff) + (u >>> 16) - 65_535;
        if (st === PS.STALK) {
          const tid = a.target[i] as number;
          if (tid !== 0 && this.#o.ants.isAlive(tid)) {
            const tg = idIndex(tid);
            const dx = (this.#c.posX[tg] as number) - x;
            const dy = (this.#c.posY[tg] as number) - y;
            h = atan2Bam(dy, dx);
            s =
              p.kindId === AnimalKind.WOLF_SPIDER && dx * dx + dy * dy <= 4 * p.reachPu * p.reachPu
                ? p.sprintSpeed
                : p.walkSpeed;
          }
        } else if (st === PS.SHELTER) {
          const dx = (a.homeX[i] as number) - x;
          const dy = (a.homeY[i] as number) - y;
          if (dx * dx + dy * dy > 512 * 512) {
            h = atan2Bam(dy, dx);
            s = p.walkSpeed;
          }
        } else {
          s =
            p.kindId === AnimalKind.GROUND_BEETLE && (a.killsToday[i] as number) > 0
              ? p.walkSpeedFed
              : p.walkSpeed;
          if (p.kindId === AnimalKind.WOLF_SPIDER) {
            // relocating: head for the goal point
            h = atan2Bam((a.siteY[i] as number) - y, (a.siteX[i] as number) - x);
          } else {
            h += (tri * (st === PS.AREA_SEARCH ? 2 * noise : noise)) >> 16;
            const ax = st === PS.AREA_SEARCH ? (a.siteX[i] as number) : (a.homeX[i] as number);
            const ay = st === PS.AREA_SEARCH ? (a.siteY[i] as number) : (a.homeY[i] as number);
            const range = st === PS.AREA_SEARCH ? p.detectPu * 8 : p.homeRangePu;
            const dx = ax - x;
            const dy = ay - y;
            if (dx * dx + dy * dy > range * range) h = atan2Bam(dy, dx);
          }
        }
      }
      if (s === 0) {
        a.speed[i] = 0;
        a.heading[i] = h & 0xffff;
        continue;
      }
      let nx = x + dispX(s, h);
      let ny = y + dispY(s, h);
      const maxX = rt.worldWidthPu - 1;
      const maxY = rt.worldHeightPu - 1;
      if (nx < 0) {
        nx = 0;
        h = (32_768 - h) & 0xffff;
      } else if (nx > maxX) {
        nx = maxX;
        h = (32_768 - h) & 0xffff;
      }
      if (ny < 0) {
        ny = 0;
        h = (65_536 - h) & 0xffff;
      } else if (ny > maxY) {
        ny = maxY;
        h = (65_536 - h) & 0xffff;
      }
      if (t.blockedAt(nx, ny) || t.waterDepthAt(nx, ny) !== 0) {
        // blocked cell or water: stand and turn a quarter, the sign from a draw (ADR-015 section 2.4)
        const id = this.#o.animals.idOf(i);
        h = (h + (rand(this.#seed, this.#kHunt, tick, id, 3) & 1 ? 16_384 : -16_384)) & 0xffff;
        a.speed[i] = 0;
        a.heading[i] = h;
        continue;
      }
      a.speed[i] = s;
      a.heading[i] = h & 0xffff;
      a.posX[i] = nx;
      a.posY[i] = ny;
    }
  };

  // --------------------------------------------------------- interactions

  /** Phase interactions: strikes of the hunters in ascending slot, then the bird. */
  interactions = (ctx: TickContext): void => {
    const a = this.#a;
    const rt = this.#rt;
    const tick = ctx.tick;
    for (let i = 0, hwm = this.#o.animals.hwm; i < hwm; i++) {
      if ((a.flags[i] as number) & AnimalFlag.DYING) continue;
      if (a.state[i] !== PS.STRIKE || ((a.flags[i] as number) & AnimalFlag.ALIVE) === 0) continue;
      const p = rt.byKind[a.kind[i] as number] as RuntimeKind;
      const id = this.#o.animals.idOf(i);
      const tid = a.target[i] as number;
      if (tid === 0 || !this.#o.ants.isAlive(tid) || !this.#preyOk(idIndex(tid))) {
        this.#lose(i, p);
        continue;
      }
      const victim = idIndex(tid);
      const hit = rand(this.#seed, this.#kHunt, tick, id, 0) >>> 16 < p.strikeQ16;
      const placed = ((a.flags[i] as number) & AnimalFlag.PLACED) !== 0;
      if (this.#attempt(victim, placed, hit, tick)) {
        a.kills[i] = Math.min(65_535, (a.kills[i] as number) + 1);
        a.killsToday[i] = Math.min(255, (a.killsToday[i] as number) + 1);
        a.state[i] = PS.HANDLE;
        a.timer[i] = p.handleTicks;
        a.target[i] = 0;
        a.siteX[i] = this.#c.posX[victim] as number;
        a.siteY[i] = this.#c.posY[victim] as number;
        this.#w.counters[Counter.KILLS_HUNTER] =
          (this.#w.counters[Counter.KILLS_HUNTER] as number) + 1;
      } else {
        a.cooldown[i] = p.cooldownTicks;
        a.state[i] = PS.STALK;
      }
    }
    this.#birdStrikes(tick);
  };

  #birdStrikes(tick: number): void {
    const w = this.#w.bird;
    if (w[BirdWord.STATE] !== BirdState.STRIKING) return;
    w[BirdWord.STRIKE_TIMER] = (w[BirdWord.STRIKE_TIMER] as number) - 1;
    if ((w[BirdWord.STRIKE_TIMER] as number) > 0) return;
    w[BirdWord.STRIKE_TIMER] = 10;
    const bird = this.#rt.bird as RuntimeKind;
    const c = this.#c;
    const x = w[BirdWord.X] as number;
    const y = w[BirdWord.Y] as number;
    const r2 = bird.radiusPu * bird.radiusPu;
    const placed = w[BirdWord.PLACED] === 1;
    for (let i = 0, h = this.#o.ants.hwm; i < h; i++) {
      if ((w[BirdWord.KILLS] as number) >= bird.maxKillsPerVisit) return;
      if (!this.#preyOk(i)) continue;
      const dx = (c.posX[i] as number) - x;
      const dy = (c.posY[i] as number) - y;
      if (dx * dx + dy * dy > r2) continue;
      const id = this.#o.ants.idOf(i);
      if (
        this.#nearAnyEntrance(
          c.posX[i] as number,
          c.posY[i] as number,
          this.#rt.entranceSafe2,
          c.colony[i] as number,
        )
      )
        continue;
      const hit = rand(this.#seed, this.#kBird, tick, id, 0) >>> 16 < bird.killQ16;
      if (!hit) continue;
      if (this.#attempt(i, placed, true, tick)) {
        w[BirdWord.KILLS] = (w[BirdWord.KILLS] as number) + 1;
        this.#w.counters[Counter.KILLS_BIRD] = (this.#w.counters[Counter.KILLS_BIRD] as number) + 1;
      }
    }
  }

  /**
   * One strike or catch on `victim`: the safety rules, the budget, then the kill or the miss with
   * their alarm and avoidance (addendum B and C). True when the victim died.
   */
  #attempt(victim: number, placed: boolean, hit: boolean, tick: number): boolean {
    const rt = this.#rt;
    const w = this.#w;
    const c = this.#c;
    const colony = c.colony[victim] as number;
    const x = c.posX[victim] as number;
    const y = c.posY[victim] as number;
    let ok = hit;
    if (this.#nearAnyEntrance(x, y, rt.entranceSafe2, colony)) {
      w.counters[Counter.REFUSED_ENTRANCE] = (w.counters[Counter.REFUSED_ENTRANCE] as number) + 1;
      return false;
    }
    if ((w.workersAtAccrual[colony] as number) < rt.minWorkers) {
      // a colony below `predationMinWorkersCount`: the strike is made and misses, with its alarm
      if (ok) w.counters[Counter.REFUSED_SMALL] = (w.counters[Counter.REFUSED_SMALL] as number) + 1;
      ok = false;
    } else if ((w.budget[colony] as number) < (placed ? 1000 - 1000 * rt.overdrawCount : 1000)) {
      // PRED-S deviation (as-built addendum): a predator whose colony has no kill left to spend does
      // not strike at all, so there is no alarm and no avoidance patch. Counting it as a miss (the
      // ADR text) made every strike a miss once the budget was spent, and the alarm and no-entry
      // patches alone cut the median workers at game day 28 to 6 % of the flag-off run.
      w.counters[Counter.REFUSED_BUDGET] = (w.counters[Counter.REFUSED_BUDGET] as number) + 1;
      return false;
    }
    if (ok && this.#o.death.die(victim, DeathCause.PREDATION)) {
      this.#o.ants.kill(victim);
      w.budget[colony] = (w.budget[colony] as number) - 1000;
      w.counters[Counter.LAST_KILL_TICK] = tick;
      w.counters[Counter.LAST_KILL_X] = x;
      w.counters[Counter.LAST_KILL_Y] = y;
      this.#deposit(colony, x, y, rt.killAlarmUnits, tick);
      return true;
    }
    this.#deposit(colony, x, y, rt.missAlarmUnits, tick);
    return false;
  }

  /** Alarm at the site, and the avoidance patch in the colony's no-entry field (addendum C). */
  #deposit(colony: number, x: number, y: number, alarmUnits: number, tick: number): void {
    const o = this.#o;
    const rt = this.#rt;
    const f = o.fields;
    const alarm = this.#alarmField[colony] as number;
    if (alarm >= 0 && o.terrain.allowDeposit(x, y)) {
      f.depositAmount[0] = alarmUnits;
      f.queueDepositScratch(alarm, x, y, tick);
    }
    const ne = this.#noEntryField[colony] as number;
    if (ne < 0) return;
    const half = rt.patchHalf;
    for (let dy = -half; dy <= half; dy++)
      for (let dx = -half; dx <= half; dx++) {
        const px = x + dx * FIELD_CELL_PU;
        const py = y + dy * FIELD_CELL_PU;
        if (px < 0 || py < 0 || px >= rt.worldWidthPu || py >= rt.worldHeightPu) continue;
        const cur = f.sample(ne, px, py, tick);
        const room = rt.avoidMaxUnits - cur;
        const add = room < rt.avoidUnits ? room : rt.avoidUnits;
        if (add > 0 && o.terrain.allowDeposit(px, py)) {
          f.depositAmount[0] = add;
          f.queueDepositScratch(ne, px, py, tick);
        }
      }
  }

  // ------------------------------------------------------------ physiology

  /** Phase physiology: a placed hunter hides when its lifetime is over. */
  physiology = (ctx: TickContext): void => {
    const a = this.#a;
    const life = this.#rt.lifetimeTicks;
    for (let i = 0, hwm = this.#o.animals.hwm; i < hwm; i++) {
      const f = a.flags[i] as number;
      if (
        (f & (AnimalFlag.ALIVE | AnimalFlag.DYING | AnimalFlag.PLACED)) !==
        (AnimalFlag.ALIVE | AnimalFlag.PLACED)
      )
        continue;
      if (a.state[i] === PS.HIDE) continue;
      if ((ctx.tick - (a.bornTick[i] as number)) >>> 0 >= life) this.#hide(i);
    }
  };

  // ------------------------------------------------------------ population

  /** Phase population: the colony kill budget accrues 72 times a game day (addendum B). */
  population = (ctx: TickContext): void => {
    if (ctx.tick % 100 !== 0) return;
    const rt = this.#rt;
    const w = this.#w;
    const book = this.#o.book;
    for (let col = 0; col < this.#o.colonyCount; col++) {
      const workers = book.get(col, Census.WORKERS);
      w.workersAtAccrual[col] = workers;
      if (workers < rt.minWorkers) continue;
      const total = workers * rt.perWorkerMilli + (w.carry[col] as number);
      w.budget[col] = (w.budget[col] as number) + Math.floor(total / 72);
      w.carry[col] = total % 72;
      const cap = Math.floor((workers * rt.perWorkerMilli * rt.budgetCapQ8) / 256) + 1000;
      if ((w.budget[col] as number) > cap) w.budget[col] = cap;
    }
  };

  // --------------------------------------------------------------- commit

  commit = (ctx: TickContext): void => {
    this.#o.animals.commit(ctx.tick);
    this.#queuedPlaced = 0;
  };
}
