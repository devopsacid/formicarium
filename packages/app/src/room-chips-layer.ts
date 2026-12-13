/**
 * The room chips (docs/design/nest-detail-view.md 3.1, owner decision D1): one DOM layer over both
 * renderers, so the 2D and the 3D view name their rooms the same way. A chip is a focusable button
 * with the department square (colour and glyph), the name and, once the worker sends occupancy, a
 * count. The layout is `layoutChips` (pure, tested); this file measures, positions and draws.
 * Positions are set through the CSSOM (`style.transform`), which the CSP allows.
 */
import {
  glyphOfTag,
  layoutChips,
  roomStepOrder,
  stepRoom,
  type ChipLevel,
  type GlyphName,
  type PlacedChip,
  type RoomScreenRect,
} from '@formicarium/render';

/** 10 x 10 filled glyphs, one path each (even-odd), as drawn in the mockup. */
const GLYPHS: Readonly<Record<Exclude<GlyphName, 'general'>, string>> = {
  queen: 'M1 8.5h8V3.8L7 5.8 5 1.8 3 5.8 1 3.8z',
  brood:
    'M1.3 4a1.7 2.1 0 1 0 3.4 0 1.7 2.1 0 1 0-3.4 0zM5.3 4a1.7 2.1 0 1 0 3.4 0 1.7 2.1 0 1 0-3.4 0zM3.3 7.6a1.7 2.1 0 1 0 3.4 0 1.7 2.1 0 1 0-3.4 0z',
  pupa: 'M2.4 5a2.6 4 0 1 0 5.2 0 2.6 4 0 1 0-5.2 0zM2.4 4.5h5.2v1H2.4z',
  store: 'M5 1C5 1 8.2 5 8.2 6.8a3.2 3.2 0 0 1-6.4 0C1.8 5 5 1 5 1z',
  granary: 'M5 1.2C8.4 3 8.6 7 5 8.8 1.4 7 1.6 3 5 1.2z',
  midden: 'M1 8.5 3.5 5 5 6.5 7 3l2 5.5z',
  entry: 'M2 9V5a3 3 0 0 1 6 0v4H6.5V5a1.5 1.5 0 0 0-3 0v4z',
  guard: 'M5 1 9 2.5V5c0 2.2-1.7 3.4-4 4.5C2.7 8.4 1 7.2 1 5V2.5z',
};

/** How often the chips are checked against the HUD on top of them (ms). */
const OCCLUSION_MS = 250;
const SVG_NS = 'http://www.w3.org/2000/svg';

export interface Insetsish {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface RoomChipsOptions {
  /** Element that holds the layer (the canvas container). */
  parent: HTMLElement;
  /** Rooms of the viewed nest on screen (empty on the surface). */
  rects: () => RoomScreenRect[];
  /** Canvas size and the page insets, CSS px. */
  canvas: () => { w: number; h: number };
  insets: () => Insetsish;
  /** Department name of a zone tag, in the page language. */
  nameOf: (tag: number) => string;
  /** Aria label of the whole layer. */
  groupLabel: () => string;
  /** Ants in a room, once the worker sends occupancy (null: unknown, no count shown). */
  countOf?: (roomId: number) => number | null;
  /** Observed uses that the tag does not name (dashed glyph squares), per room. */
  observedOf?: (roomId: number) => readonly GlyphName[];
  /** Accessible name of a chip: the department name and, when known, the ants in the room. */
  labelOf?: (name: string, count: number | null) => string;
  /** Enter (or Space) on a focused chip: open that room. Chips never take the pointer. */
  onActivate?: (roomId: number) => void;
}

interface Chip {
  el: HTMLButtonElement;
  name: HTMLSpanElement;
  count: HTMLSpanElement;
  extra: HTMLSpanElement;
  tag: number;
  /** Text and level of the last paint, so a still frame writes nothing. */
  paint: string;
}

function glyphSquare(glyph: GlyphName, observed: boolean): HTMLSpanElement {
  const sq = document.createElement('span');
  sq.className = observed ? 'chip-sq chip-sq-observed' : 'chip-sq';
  sq.dataset['dept'] = glyph;
  if (glyph !== 'general') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', GLYPHS[glyph]);
    path.setAttribute('fill-rule', 'evenodd');
    svg.appendChild(path);
    sq.appendChild(svg);
  }
  return sq;
}

/**
 * True when something the HUD paints (a panel, a card, a button: an element with a fill or an
 * edge) is at a point of the viewport. The transparent layout boxes of the HUD do not count.
 */
function paintedHudAt(x: number, y: number): boolean {
  let e: Element | null = document.elementFromPoint(x, y);
  while (e !== null && e.id !== 'hud') {
    const cs = getComputedStyle(e);
    if (
      cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
      cs.backgroundImage !== 'none' ||
      (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0)
    )
      return e.closest('#hud') !== null;
    e = e.parentElement;
  }
  return false;
}

export class RoomChipsLayer {
  readonly root = document.createElement('div');
  private readonly chips = new Map<number, Chip>();
  private readonly widths = new Map<string, number>();
  private order: number[] = [];
  private chipH = 22;
  private shown = false;
  private occlusionAt = 0;

  constructor(private readonly o: RoomChipsOptions) {
    this.root.className = 'room-chips';
    this.root.setAttribute('role', 'group');
    this.root.hidden = true;
    o.parent.appendChild(this.root);
  }

  /** The room ids in `[` / `]` order (largest first). */
  get roomOrder(): readonly number[] {
    return this.order;
  }

  /** The room whose chip has the keyboard focus, or null. */
  get focusedRoom(): number | null {
    for (const [id, c] of this.chips) if (c.el === document.activeElement) return id;
    return null;
  }

  /**
   * Move the focus to the next or previous room chip that shows (`]` / `[`), skipping hidden ones;
   * false (and nothing happens) when none shows.
   */
  step(dir: 1 | -1): boolean {
    const shown = (id: number): boolean => {
      const el = this.chips.get(id)?.el;
      return el !== undefined && !el.hidden && el.style.visibility !== 'hidden';
    };
    const id = stepRoom(this.order, this.focusedRoom, dir, shown);
    const chip = id === null ? undefined : this.chips.get(id);
    if (chip === undefined) return false;
    chip.el.focus({ preventScroll: true });
    return true;
  }

  /** Re-lay the chips out for the renderer's current camera (call once per frame). */
  update(): void {
    const rects = this.o.rects();
    if (rects.length === 0) {
      this.hideAll();
      return;
    }
    if (!this.shown) {
      this.root.hidden = false;
      this.shown = true;
      this.root.setAttribute('aria-label', this.o.groupLabel());
    }
    this.sync(rects);
    const byId = new Map<number, RoomScreenRect>(rects.map((r) => [r.id, r]));
    const placed = layoutChips(rects, {
      canvas: this.o.canvas(),
      insets: this.o.insets(),
      chipH: this.chipH,
      measure: (id, level) => this.measure(id, level, byId.get(id)?.tag ?? 0),
    });
    const at = new Map<number, PlacedChip>(placed.map((p) => [p.id, p]));
    for (const [id, c] of this.chips) this.paintChip(c, at.get(id));
    this.hideOccluded(placed);
  }

  /**
   * A chip sits under the page's HUD (a story card, a panel, the zoom stack) when the element at
   * one of its corners belongs to the HUD: it is hidden then, instead of peeking out from under a
   * panel. Checked at most every 250 ms (the HUD moves rarely); the insets already keep chips out
   * of the bars and the dock.
   */
  private hideOccluded(placed: readonly PlacedChip[]): void {
    const now = performance.now();
    if (now - this.occlusionAt < OCCLUSION_MS) return;
    this.occlusionAt = now;
    for (const p of placed) {
      const c = this.chips.get(p.id);
      if (c === undefined) continue;
      const pts = [
        [p.x + 1, p.y + 1],
        [p.x + p.w - 1, p.y + 1],
        [p.x + 1, p.y + p.h - 1],
        [p.x + p.w - 1, p.y + p.h - 1],
      ] as const;
      const covered = pts.some(([x, y]) => paintedHudAt(x, y));
      const want = covered ? 'hidden' : '';
      if (c.el.style.visibility !== want) c.el.style.visibility = want;
    }
  }

  dispose(): void {
    this.root.remove();
    this.chips.clear();
  }

  private hideAll(): void {
    if (!this.shown) return;
    this.shown = false;
    this.root.hidden = true;
    for (const c of this.chips.values()) c.paint = '';
  }

  /** One button per room of the viewed nest; the ones of rooms that went away are removed. */
  private sync(rects: readonly RoomScreenRect[]): void {
    const live = new Set(rects.map((r) => r.id));
    for (const [id, c] of this.chips)
      if (!live.has(id)) {
        c.el.remove();
        this.chips.delete(id);
      }
    for (const r of rects) {
      let c = this.chips.get(r.id);
      if (c !== undefined && c.tag !== r.tag) {
        c.el.remove();
        this.chips.delete(r.id);
        c = undefined;
      }
      if (c !== undefined) continue;
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'room-chip';
      el.dataset['room'] = String(r.id);
      el.dataset['tag'] = String(r.tag);
      const extra = document.createElement('span');
      extra.className = 'chip-extra';
      const name = document.createElement('span');
      name.className = 'chip-name';
      const count = document.createElement('span');
      count.className = 'chip-count';
      el.append(glyphSquare(glyphOfTag(r.tag), false), extra, name, count);
      el.addEventListener('click', () => this.o.onActivate?.(r.id));
      this.root.appendChild(el);
      this.chips.set(r.id, { el, name, count, extra, tag: r.tag, paint: '' });
      this.widths.clear(); // a new chip: measure again
    }
    this.order = roomStepOrder(rects);
  }

  private textOf(id: number, tag: number): { name: string; count: number | null } {
    return { name: this.o.nameOf(tag), count: this.o.countOf?.(id) ?? null };
  }

  /** Natural width of a chip at a level (cached by text; measured in the DOM). */
  private measure(id: number, level: ChipLevel, tag: number): number {
    const c = this.chips.get(id);
    if (c === undefined) return 0;
    const t = this.textOf(id, tag);
    const observed = this.o.observedOf?.(id) ?? [];
    const key = `${level}|${t.name}|${t.count ?? ''}|${observed.length}`;
    const hit = this.widths.get(key);
    if (hit !== undefined) return hit;
    this.fillText(c, t.name, t.count, observed);
    c.el.dataset['level'] = level;
    c.el.hidden = false;
    c.el.style.transform = 'translate(-9999px, 0)';
    const w = c.el.offsetWidth;
    const h = c.el.offsetHeight;
    if (h > 0) this.chipH = h;
    c.paint = '';
    this.widths.set(key, w);
    return w;
  }

  private fillText(
    c: Chip,
    name: string,
    count: number | null,
    observed: readonly GlyphName[],
  ): void {
    if (c.name.textContent !== name) c.name.textContent = name;
    const countText = count === null ? '' : String(count);
    if (c.count.textContent !== countText) c.count.textContent = countText;
    c.count.hidden = count === null;
    if (c.extra.childElementCount !== observed.length) {
      c.extra.replaceChildren(...observed.map((g) => glyphSquare(g, true)));
    }
    const label = this.o.labelOf?.(name, count) ?? (count === null ? name : `${name}: ${count}`);
    if (c.el.getAttribute('aria-label') !== label) c.el.setAttribute('aria-label', label);
  }

  private paintChip(c: Chip, p: PlacedChip | undefined): void {
    if (p === undefined) {
      if (c.paint !== 'hidden') {
        c.el.hidden = true;
        c.paint = 'hidden';
      }
      return;
    }
    const id = Number(c.el.dataset['room']);
    const t = this.textOf(id, c.tag);
    const observed = this.o.observedOf?.(id) ?? [];
    const paint = `${p.level}|${p.x}|${p.y}|${t.name}|${t.count ?? ''}|${observed.length}`;
    if (paint === c.paint) return;
    c.paint = paint;
    this.fillText(c, t.name, t.count, observed);
    c.el.hidden = false;
    c.el.dataset['level'] = p.level;
    c.el.dataset['inside'] = p.inside ? 'true' : 'false';
    c.el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
}
