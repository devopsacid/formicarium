/**
 * The client's copy of the newest `occupancy` message (ADR-014 section 3) for the nest being
 * viewed: one row of 24 words per room, kept as a copy so the message buffer can go. A row is only
 * trusted while its `CELLS` word agrees with the room table of the last `soil` message (the rooms
 * rebuild at topology commits, ADR-014 section 9). Also derives what the chips and the colony panel
 * show: ants per room, the workers by department, and the observed uses of a room that its tag does
 * not name (nest-detail-view 3.1). Pure; the page owns the instance.
 */
import { OccWord, ZoneKind, type OccupancyReader } from '@formicarium/protocol';
import type { GlyphName } from '@formicarium/render';

/** The part of a soil room that the store needs. */
export interface RoomLite {
  id: number;
  tag: number;
  cells: number;
}

/** A use that the chip shows must have held this long (about three occupancy rows at 4 Hz). */
export const OBSERVED_AFTER_MS = 750;
const BROOD_MIN = 5;
const BROOD_SHARE_PERCENT = 20;
const CORPSES_MIN = 3;

export type ObservedUse = 'brood' | 'midden' | 'queen';
const GLYPH_OF_USE: Record<ObservedUse, GlyphName> = {
  brood: 'brood',
  midden: 'midden',
  queen: 'queen',
};
const USES: readonly ObservedUse[] = ['brood', 'midden', 'queen'];

export interface WhereTotals {
  /** Workers in each tagged department (a `ZoneKind`), rooms of one tag summed. */
  byTag: Map<number, number>;
  /** Workers in air outside any room, not digging. */
  tunnels: number;
  /** Workers whose task is dig, in tunnels. */
  digging: number;
}

export const TASK_DIG = 5;
/** `setNest` value for "no nest is viewed": every occupancy message is ignored. */
export const OCC_NO_NEST = -2;

/** Workers of a row (words `TASK_FIRST..TASK_LAST`). */
function workersOf(row: Int32Array): number {
  let n = 0;
  for (let w = OccWord.TASK_FIRST; w <= OccWord.TASK_LAST; w++) n += row[w] as number;
  return n;
}

export class OccupancyStore {
  private rooms = new Map<number, RoomLite>();
  private rows = new Map<number, Int32Array>();
  private since = new Map<string, number>();
  private nest = -1;
  /** Bumped whenever the data changed (the page repaints on it). */
  version = 0;
  /** Sim tick of the newest message taken. */
  tick = -1;

  /** The nest row the page is viewing; rows of any other nest are ignored (-1 = any, `OCC_NO_NEST` = none). */
  setNest(row: number): void {
    if (row === this.nest) return;
    this.nest = row;
    this.clear();
  }

  /** The room table of the newest `soil` message. */
  setRooms(rooms: readonly RoomLite[]): void {
    this.rooms = new Map(rooms.map((r) => [r.id, r]));
    this.version++;
  }

  clear(): void {
    this.rows.clear();
    this.since.clear();
    this.tick = -1;
    this.version++;
  }

  apply(msg: OccupancyReader, nowMs: number, tick = -1): void {
    if (this.nest === OCC_NO_NEST || (this.nest !== -1 && msg.nestRow !== this.nest)) return;
    this.rows.clear();
    for (let i = 0; i < msg.rowCount; i++) {
      const row = msg.row(i);
      this.rows.set(i === 0 ? 0 : (row[OccWord.ROOM_ID] as number), Int32Array.from(row));
    }
    this.tick = tick;
    this.version++;
    this.trackUses(nowMs);
  }

  /** The row of a room (0 = tunnels), or null when there is none or it disagrees with the room table. */
  rowOf(roomId: number): Int32Array | null {
    const row = this.rows.get(roomId);
    if (row === undefined) return null;
    if (roomId === 0) return row;
    const room = this.rooms.get(roomId);
    return room !== undefined && room.cells === row[OccWord.CELLS] ? row : null;
  }

  /**
   * Workers in a room, or null while it is unknown. The chip's number: it agrees with the "Where
   * the workers are" list and the card's "Ants here" by task (the queen shows as the glyph and the card).
   */
  workersIn(roomId: number): number | null {
    const row = this.rowOf(roomId);
    return row === null ? null : workersOf(row);
  }

  /** Eggs, larvae and pupae of the whole nest layer (every row). */
  nestBrood(): number {
    let n = 0;
    for (const row of this.rows.values())
      n +=
        (row[OccWord.EGGS] as number) +
        (row[OccWord.LARVAE] as number) +
        (row[OccWord.PUPAE] as number);
    return n;
  }

  queensInNest(): number {
    let n = 0;
    for (const row of this.rows.values()) n += row[OccWord.QUEENS] as number;
    return n;
  }

  /** True when the queen is in a room tagged QUEEN. */
  queenIsHome(roomId: number): boolean {
    return ((this.rowOf(roomId)?.[OccWord.QUEENS] as number | undefined) ?? 0) > 0;
  }

  /** Workers by department, from the valid rows. */
  where(): WhereTotals {
    const byTag = new Map<number, number>();
    let tunnels = 0;
    let digging = 0;
    for (const [id, row] of this.rows) {
      if (id === 0) {
        digging = row[OccWord.TASK_FIRST + TASK_DIG] as number;
        tunnels = workersOf(row) - digging;
        continue;
      }
      const valid = this.rowOf(id);
      const room = this.rooms.get(id);
      if (valid === null || room === undefined) continue;
      byTag.set(room.tag, (byTag.get(room.tag) ?? 0) + workersOf(valid));
    }
    return { byTag, tunnels, digging };
  }

  /** Observed uses of a room that has held for `OBSERVED_AFTER_MS` (dashed glyph squares). */
  observedOf(roomId: number, nowMs: number): GlyphName[] {
    const out: GlyphName[] = [];
    for (const use of USES) {
      const at = this.since.get(`${roomId}:${use}`);
      if (at !== undefined && nowMs - at >= OBSERVED_AFTER_MS) out.push(GLYPH_OF_USE[use]);
    }
    return out;
  }

  private tagged(room: RoomLite, row: Int32Array, kind: number): boolean {
    return room.tag === kind || ((row[OccWord.TAG_MASK] as number) & (1 << kind)) !== 0;
  }

  /** Which uses hold in a room right now. */
  private usesOf(room: RoomLite, row: Int32Array, nestBrood: number): ObservedUse[] {
    const out: ObservedUse[] = [];
    const brood =
      (row[OccWord.EGGS] as number) +
      (row[OccWord.LARVAE] as number) +
      (row[OccWord.PUPAE] as number);
    if (
      brood >= BROOD_MIN &&
      brood * 100 >= nestBrood * BROOD_SHARE_PERCENT &&
      !this.tagged(room, row, ZoneKind.BROOD) &&
      !this.tagged(room, row, ZoneKind.PUPA)
    )
      out.push('brood');
    if ((row[OccWord.CORPSES] as number) >= CORPSES_MIN && !this.tagged(room, row, ZoneKind.MIDDEN))
      out.push('midden');
    if ((row[OccWord.QUEENS] as number) > 0 && !this.tagged(room, row, ZoneKind.QUEEN))
      out.push('queen');
    return out;
  }

  private trackUses(nowMs: number): void {
    const brood = this.nestBrood();
    const holding = new Set<string>();
    for (const [id, room] of this.rooms) {
      const row = this.rowOf(id);
      if (row === null) continue;
      for (const use of this.usesOf(room, row, brood)) holding.add(`${id}:${use}`);
    }
    for (const key of [...this.since.keys()]) if (!holding.has(key)) this.since.delete(key);
    for (const key of holding) if (!this.since.has(key)) this.since.set(key, nowMs);
  }
}
