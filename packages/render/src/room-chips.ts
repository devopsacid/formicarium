/**
 * Layout of the room chips (docs/design/nest-detail-view.md 3.1): one chip per room of the viewed
 * nest, just above the room's top-left corner, at a constant size on screen. A chip is `full`
 * (glyph, name, count), `compact` (glyph and count) or `glyph` (the department square only). The
 * level follows the room's width on screen and the chip's measured width; chips never overlap
 * each other and hide under the page's insets. Pure: the DOM layer measures and draws.
 */
import { ZoneKind } from '@formicarium/protocol';
import { overlapsInsets, type Insets } from './insets.ts';

export type ChipLevel = 'full' | 'compact' | 'glyph';
const LEVELS: readonly ChipLevel[] = ['full', 'compact', 'glyph'];

/** A room of the viewed nest as the renderer sees it on screen (canvas CSS px). */
export interface RoomScreenRect {
  id: number;
  tag: number;
  flags: number;
  /** Air cells of the room: the order of placement is by size, largest first. */
  cells: number;
  /** Top-left corner of the room's box on screen. */
  x: number;
  y: number;
  /** Width and height of the box on screen. */
  w: number;
  h: number;
}

export interface PlacedChip {
  id: number;
  level: ChipLevel;
  /** Chip box on screen (canvas px). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** True when the chip had to move inside its room because there was no room above it. */
  inside: boolean;
}

export interface ChipLayoutOptions {
  canvas: { w: number; h: number };
  insets: Insets;
  /** Chip height in px (22 by the doc; scales with the UI scale). */
  chipH: number;
  /** Measured width of the chip of room `id` at `level` (px). */
  measure: (id: number, level: ChipLevel) => number;
  /** Gap kept between two chips and between a chip and its room (px). */
  gap?: number;
}

/** A room narrower than this on screen gets the glyph only (the doc's 24 px). */
export const GLYPH_ONLY_BELOW_PX = 24;
/** A full chip may be this much wider than its room. */
export const FULL_SLACK_PX = 8;

function overlap(
  a: { x: number; y: number; w: number; h: number },
  b: typeof a,
  gap: number,
): boolean {
  return (
    a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
  );
}

/** The widest level a room's width allows (before collisions). */
export function levelForRoom(roomWPx: number, fullW: number): ChipLevel {
  if (roomWPx < GLYPH_ONLY_BELOW_PX) return 'glyph';
  return fullW <= roomWPx + FULL_SLACK_PX ? 'full' : 'compact';
}

/**
 * Place the chips: rooms largest first, each at the widest level that fits its room, dropping a
 * level (then hiding) when it would overlap a chip that is already placed or sit under the insets.
 * A chip goes above its room; when that is off the canvas or under an inset it goes inside the
 * room's top-left corner instead. Returns the chips in placement order (a room that is not
 * visible at all gets none).
 */
export function layoutChips(rooms: readonly RoomScreenRect[], o: ChipLayoutOptions): PlacedChip[] {
  const gap = o.gap ?? 2;
  const order = [...rooms].sort((a, b) => b.cells - a.cells || a.id - b.id);
  const placed: PlacedChip[] = [];
  const minX = o.insets.left + gap;
  for (const r of order) {
    // a room entirely off the canvas has no chip
    if (r.x + r.w <= 0 || r.x >= o.canvas.w || r.y + r.h <= 0 || r.y >= o.canvas.h) continue;
    const start = levelForRoom(r.w, o.measure(r.id, 'full'));
    let done: PlacedChip | null = null;
    for (const level of LEVELS.slice(LEVELS.indexOf(start))) {
      const w = Math.ceil(o.measure(r.id, level));
      const maxX = o.canvas.w - o.insets.right - w - gap;
      const x = Math.round(Math.max(minX, Math.min(r.x, Math.max(minX, maxX))));
      for (const inside of [false, true]) {
        const y = Math.round(inside ? r.y + gap : r.y - o.chipH - gap);
        const box = { x, y, w, h: o.chipH };
        if (y < 0 || y + o.chipH > o.canvas.h) continue;
        if (overlapsInsets(box, o.canvas, o.insets)) continue;
        if (placed.some((p) => overlap(box, p, gap))) continue;
        done = { id: r.id, level, ...box, inside };
        break;
      }
      if (done !== null) break;
    }
    if (done !== null) placed.push(done);
  }
  return placed;
}

/** Rooms in the order `[` and `]` step through them: largest first (ties by id). */
export function roomStepOrder(rooms: readonly { id: number; cells: number }[]): number[] {
  return [...rooms].sort((a, b) => b.cells - a.cells || a.id - b.id).map((r) => r.id);
}

/**
 * The next (`dir` 1) or previous (-1) room id after `current`, wrapping; null without rooms. With
 * `usable`, rooms it refuses (a chip that is not on screen) are skipped; null when none is usable.
 */
export function stepRoom(
  order: readonly number[],
  current: number | null,
  dir: 1 | -1,
  usable: (id: number) => boolean = () => true,
): number | null {
  const n = order.length;
  if (n === 0) return null;
  const at = current === null ? -1 : order.indexOf(current);
  for (let i = 1; i <= n; i++) {
    const k = at < 0 ? (dir === 1 ? i - 1 : n - i) : (at + dir * i + n * n) % n;
    const id = order[k] as number;
    if (usable(id)) return id;
  }
  return null;
}

/** Glyph of a department (key of the DOM layer's symbol table); a general room has a dashed square. */
export type GlyphName =
  'general' | 'queen' | 'brood' | 'pupa' | 'store' | 'granary' | 'midden' | 'entry' | 'guard';

export function glyphOfTag(tag: number): GlyphName {
  switch (tag) {
    case ZoneKind.QUEEN:
      return 'queen';
    case ZoneKind.BROOD:
      return 'brood';
    case ZoneKind.PUPA:
      return 'pupa';
    case ZoneKind.STORE:
      return 'store';
    case ZoneKind.GRANARY:
      return 'granary';
    case ZoneKind.MIDDEN:
      return 'midden';
    case ZoneKind.ENTRY:
      return 'entry';
    case ZoneKind.GUARD:
      return 'guard';
    default:
      return 'general';
  }
}

/** Projected quad of a room's box in a slanted view: its screen bounding box and top-left corner. */
export function boxOfCorners(
  c: readonly { x: number; y: number }[],
): { x: number; y: number; w: number; h: number } | null {
  if (c.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of c) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
