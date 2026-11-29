/**
 * Pure logic of the blueprint tool (ADR-006 section 7.5): a drag becomes a clamped half-open
 * rectangle, the rectangle is split into pieces of at most 64 x 64 cells, and each piece becomes
 * one `blueprint` intent. No DOM, no renderer: the page feeds it cells and reads intents.
 */
import {
  BLUEPRINT_MAX_SIDE,
  BLUEPRINT_MAX_Y,
  BLUEPRINT_MIN_Y,
  BlueprintOp,
  SOIL_HEADROOM_CELLS,
  blueprintBoundsError,
  type BlueprintIntent,
} from '@formicarium/protocol';

export type BlueprintMode = 'dig' | 'room' | 'seal' | 'cancel';
export const BLUEPRINT_MODES: readonly BlueprintMode[] = ['dig', 'room', 'seal', 'cancel'];

export interface Cell {
  x: number;
  y: number;
}
/** Half-open rectangle of cells, section frame (`y` from -32). */
export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Section size in cells (width, depth); rows run from -32 to depth - 1. */
export interface Section {
  w: number;
  d: number;
}

/** A rectangle to commit: what the preview shows and the intents are made of. */
export interface BlueprintDraft {
  mode: BlueprintMode;
  rect: CellRect;
  /** Zone kind 0..15 for `dig` and `room` (0 = general). */
  tag: number;
}

export const rectWidth = (r: CellRect): number => r.x1 - r.x0;
export const rectHeight = (r: CellRect): number => r.y1 - r.y0;

/** The rectangle spanned by two corner cells (both included), clamped to the section; null if empty. */
export function normalizeDrag(a: Cell, b: Cell, section: Section): CellRect | null {
  const minY = -SOIL_HEADROOM_CELLS;
  const x0 = Math.max(0, Math.min(a.x, b.x));
  const x1 = Math.min(section.w, Math.max(a.x, b.x) + 1);
  const y0 = Math.max(minY, Math.min(a.y, b.y));
  const y1 = Math.min(section.d, Math.max(a.y, b.y) + 1);
  return x0 < x1 && y0 < y1 ? { x0, y0, x1, y1 } : null;
}

/** Pieces of at most 64 x 64 cells covering `r`, row by row. */
export function splitRect(r: CellRect): CellRect[] {
  const out: CellRect[] = [];
  for (let y = r.y0; y < r.y1; y += BLUEPRINT_MAX_SIDE) {
    for (let x = r.x0; x < r.x1; x += BLUEPRINT_MAX_SIDE) {
      out.push({
        x0: x,
        y0: y,
        x1: Math.min(x + BLUEPRINT_MAX_SIDE, r.x1),
        y1: Math.min(y + BLUEPRINT_MAX_SIDE, r.y1),
      });
    }
  }
  return out;
}

export function opOf(mode: BlueprintMode): BlueprintOp {
  switch (mode) {
    case 'dig':
      return BlueprintOp.MARK_DIG;
    case 'room':
      return BlueprintOp.TAG_ROOM;
    case 'seal':
      return BlueprintOp.SEAL;
    default:
      return BlueprintOp.UNMARK;
  }
}

/**
 * The intents of a draft for nest row `nest`: one per piece for `dig` and `cancel`, a single one
 * for `room` and `seal` (their rectangle is the clicked cell, whose x0, y0 the sim reads). Empty
 * when a piece would fail the protocol's generic bounds.
 */
export function blueprintIntents(draft: BlueprintDraft, nest: number): BlueprintIntent[] {
  const pieces =
    draft.mode === 'dig' || draft.mode === 'cancel'
      ? splitRect(draft.rect)
      : [{ x0: draft.rect.x0, y0: draft.rect.y0, x1: draft.rect.x0 + 1, y1: draft.rect.y0 + 1 }];
  const op = opOf(draft.mode);
  const tag = draft.mode === 'dig' || draft.mode === 'room' ? draft.tag : 0;
  const intents: BlueprintIntent[] = pieces.map((p) => ({
    kind: 'blueprint',
    nest,
    op,
    tag,
    ...p,
  }));
  return intents.every((i) => blueprintBoundsError(i) === null) ? intents : [];
}

/** True when the rectangle lies inside the protocol's generic bounds in y (a section is at most 200 deep). */
export function withinProtocolRows(r: CellRect): boolean {
  return r.y0 >= BLUEPRINT_MIN_Y && r.y1 <= BLUEPRINT_MAX_Y;
}

/**
 * The entrance cell a seal click means: the air cell of row 0 nearest to the click's column
 * within `reach` cells, or null. `isAir` reads the soil.
 */
export function findEntranceCell(
  click: Cell,
  isAir: (x: number, y: number) => boolean,
  section: Section,
  reach = 3,
): Cell | null {
  for (let d = 0; d <= reach; d++) {
    for (const x of d === 0 ? [click.x] : [click.x - d, click.x + d]) {
      if (x >= 0 && x < section.w && isAir(x, 0)) return { x, y: 0 };
    }
  }
  return null;
}

/** A pending blueprint drag: corner cells while the pointer is down. */
export interface BlueprintDrag {
  a: Cell;
  b: Cell;
}
