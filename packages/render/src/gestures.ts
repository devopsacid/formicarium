/**
 * Pointer gesture state machine: raw pointer events in, camera and brush actions out. Pure, so
 * it is unit-tested without a DOM. The DOM binding lives in `controls.ts`.
 */
export type PrimaryTool = 'pan' | 'paint';

export type GestureAction =
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'zoom'; factor: number; x: number; y: number }
  | { kind: 'strokeStart'; x: number; y: number }
  | { kind: 'strokeMove'; x: number; y: number }
  | { kind: 'strokeEnd' }
  | { kind: 'hover'; x: number; y: number };

export interface PointerDown {
  id: number;
  type: 'mouse' | 'touch' | 'pen';
  button: number;
  x: number;
  y: number;
}

/** Wheel zoom: factor per CSS px of deltaY (about 1.16 per 100 px notch). */
export const WHEEL_ZOOM_RATE = 0.0015;
const LINE_PX = 16;
const PAGE_PX = 400;

type Mode = 'none' | 'pan' | 'stroke' | 'pending' | 'pinch' | 'dead';

/** A touch stroke starts once the finger has moved this far (px)... */
export const STROKE_SLOP_PX = 6;
/** ...or has stayed down this long (ms) with no second finger (the page calls `holdElapsed`). */
export const STROKE_HOLD_MS = 80;

export class Gestures {
  spaceHeld = false;
  /** True once space was used for a pan drag (so releasing it must not toggle pause). */
  consumedSpace = false;
  private mode: Mode = 'none';
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private primaryId = -1;
  private last = { x: 0, y: 0 };
  private start = { x: 0, y: 0 };

  constructor(public primary: PrimaryTool) {}

  down(e: PointerDown): GestureAction[] {
    this.pointers.set(e.id, { x: e.x, y: e.y });
    if (this.pointers.size >= 2 && e.type === 'touch') return this.enterPinch();
    if (this.mode !== 'none') return [];
    this.primaryId = e.id;
    this.last = { x: e.x, y: e.y };
    this.start = { x: e.x, y: e.y };
    const panButton = e.button === 1 || e.button === 2 || (e.button === 0 && this.spaceHeld);
    if (panButton || (e.button === 0 && this.primary === 'pan')) {
      this.mode = 'pan';
      return [];
    }
    if (e.button === 0) {
      if (e.type === 'touch') {
        // a pinch also starts with one finger: wait before leaving paint on the ground
        this.mode = 'pending';
        return [];
      }
      this.mode = 'stroke';
      return [{ kind: 'strokeStart', x: e.x, y: e.y }];
    }
    return [];
  }

  /** The hold time passed: a single waiting touch becomes a stroke. */
  holdElapsed(): GestureAction[] {
    if (this.mode !== 'pending') return [];
    this.mode = 'stroke';
    return [{ kind: 'strokeStart', x: this.start.x, y: this.start.y }];
  }

  move(e: { id: number; x: number; y: number }): GestureAction[] {
    const p = this.pointers.get(e.id);
    if (this.mode === 'pinch' && p) {
      const before = this.pinchGeometry();
      p.x = e.x;
      p.y = e.y;
      const after = this.pinchGeometry();
      if (!before || !after) return [];
      const out: GestureAction[] = [];
      const dx = after.mx - before.mx;
      const dy = after.my - before.my;
      if (dx !== 0 || dy !== 0) out.push({ kind: 'pan', dx, dy });
      if (before.d > 0 && after.d !== before.d) {
        out.push({ kind: 'zoom', factor: after.d / before.d, x: after.mx, y: after.my });
      }
      return out;
    }
    if (p) {
      p.x = e.x;
      p.y = e.y;
    }
    if (e.id !== this.primaryId) return this.mode === 'none' ? [{ kind: 'hover', ...at(e) }] : [];
    if (this.mode === 'pan') {
      const dx = e.x - this.last.x;
      const dy = e.y - this.last.y;
      this.last = { x: e.x, y: e.y };
      if (this.spaceHeld) this.consumedSpace = true;
      return dx === 0 && dy === 0 ? [] : [{ kind: 'pan', dx, dy }];
    }
    if (this.mode === 'pending') {
      if (Math.hypot(e.x - this.start.x, e.y - this.start.y) <= STROKE_SLOP_PX) return [];
      this.mode = 'stroke';
      this.last = { x: e.x, y: e.y };
      return [
        { kind: 'strokeStart', x: this.start.x, y: this.start.y },
        { kind: 'strokeMove', x: e.x, y: e.y },
      ];
    }
    if (this.mode === 'stroke') {
      this.last = { x: e.x, y: e.y };
      return [{ kind: 'strokeMove', x: e.x, y: e.y }];
    }
    if (this.mode === 'none') return [{ kind: 'hover', ...at(e) }];
    return [];
  }

  up(e: { id: number }): GestureAction[] {
    this.pointers.delete(e.id);
    const out: GestureAction[] = [];
    if (this.mode === 'pending' && e.id === this.primaryId) {
      // a tap: one dab where the finger touched
      out.push({ kind: 'strokeStart', x: this.start.x, y: this.start.y }, { kind: 'strokeEnd' });
    }
    if (this.mode === 'stroke' && e.id === this.primaryId) out.push({ kind: 'strokeEnd' });
    if (this.pointers.size === 0) {
      this.mode = 'none';
      this.primaryId = -1;
    } else if (this.mode === 'pinch' && this.pointers.size < 2) {
      this.mode = 'dead'; // the remaining finger must lift before anything resumes
    } else if (e.id === this.primaryId) {
      this.mode = 'dead';
    }
    return out;
  }

  /** Lost capture or blur: end whatever is open. */
  cancel(): GestureAction[] {
    const out: GestureAction[] = this.mode === 'stroke' ? [{ kind: 'strokeEnd' }] : [];
    this.pointers.clear();
    this.mode = 'none';
    this.primaryId = -1;
    return out;
  }

  /** `deltaMode`: 0 pixels, 1 lines, 2 pages. */
  wheel(deltaY: number, deltaMode: number, x: number, y: number): GestureAction[] {
    const px = deltaMode === 1 ? deltaY * LINE_PX : deltaMode === 2 ? deltaY * PAGE_PX : deltaY;
    if (px === 0) return [];
    return [{ kind: 'zoom', factor: Math.exp(-px * WHEEL_ZOOM_RATE), x, y }];
  }

  private enterPinch(): GestureAction[] {
    const out: GestureAction[] = this.mode === 'stroke' ? [{ kind: 'strokeEnd' }] : [];
    this.mode = 'pinch';
    return out;
  }

  private pinchGeometry(): { mx: number; my: number; d: number } | null {
    const pts = [...this.pointers.values()];
    const a = pts[0];
    const b = pts[1];
    if (!a || !b) return null;
    return {
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
      d: Math.hypot(a.x - b.x, a.y - b.y),
    };
  }
}

function at(e: { x: number; y: number }): { x: number; y: number } {
  return { x: e.x, y: e.y };
}
