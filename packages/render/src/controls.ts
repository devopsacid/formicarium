import { Gestures, STROKE_HOLD_MS, type GestureAction, type PrimaryTool } from './gestures.ts';
import { StrokeBuffer } from './stroke-buffer.ts';
import type { Renderer } from './renderer.ts';

export interface ControlsOptions {
  target: HTMLElement;
  renderer: Renderer;
  /**
   * What the primary pointer (left button, one finger) does: 'pan', 'brush', or 'select' (a drag
   * is reported to `onSelect` instead of painting or panning; the other buttons still pan).
   */
  getTool(): 'pan' | 'brush' | 'select';
  /** A drag of the 'select' tool: screen px in the view; a click is `start` then `end` at the same point. */
  onSelect?(phase: 'start' | 'move' | 'end', x: number, y: number): void;
  /** Brush cursor radius in cm (shown as a ring while the brush tool is active). */
  getBrushRadiusCm(): number;
  /** One call per animation frame while a stroke moves: quantised pu points, 1..256. */
  onStroke(points: Int32Array): void;
  /** Space pressed and released without a drag. */
  onSpaceTap(): void;
  /** A primary-pointer click or tap with the pan tool, screen px in the view (no drag). */
  onTap?(x: number, y: number): void;
}

/** Keyboard pan speed in screen px per second. */
export const KEY_PAN_PX_PER_S = 700;
/** Keyboard zoom: factor per second while + or - is held. */
export const KEY_ZOOM_PER_S = 2.2;

const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  a: [-1, 0],
  d: [1, 0],
  w: [0, -1],
  s: [0, 1],
};

function isInteractive(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return (
    !!el &&
    typeof el.closest === 'function' &&
    el.closest('button, a, select, textarea, input, [role="button"], [role="switch"]') !== null
  );
}

/**
 * DOM binding for camera and brush input: pointer events through `Gestures`, wheel zoom,
 * keyboard pan and zoom, space-drag. Call `frame(dtMs)` once per animation frame.
 */
export function attachControls(opts: ControlsOptions): {
  frame(dtMs: number): void;
  dispose(): void;
} {
  const { target, renderer } = opts;
  const gestures = new Gestures('pan');
  const stroke = new StrokeBuffer();
  const held = new Set<string>();
  target.style.touchAction = 'none';

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = target.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const syncTool = (): void => {
    gestures.primary = (opts.getTool() === 'pan' ? 'pan' : 'paint') satisfies PrimaryTool;
  };
  const showRing = (x: number, y: number): void => {
    renderer.setCursorRing(opts.getTool() === 'brush' ? opts.getBrushRadiusCm() : null, x, y);
  };

  let lastSelect: { x: number; y: number } | null = null;
  const run = (actions: GestureAction[]): void => {
    for (const a of actions) {
      switch (a.kind) {
        case 'pan':
          renderer.panByPx(a.dx, a.dy);
          break;
        case 'zoom':
          renderer.zoomAbout(a.factor, a.x, a.y);
          break;
        case 'strokeStart': {
          if (opts.getTool() === 'select') {
            lastSelect = { x: a.x, y: a.y };
            opts.onSelect?.('start', a.x, a.y);
            break;
          }
          const w = renderer.screenToWorld(a.x, a.y);
          stroke.begin(w.x, w.y);
          showRing(a.x, a.y);
          break;
        }
        case 'strokeMove': {
          if (opts.getTool() === 'select') {
            lastSelect = { x: a.x, y: a.y };
            opts.onSelect?.('move', a.x, a.y);
            break;
          }
          const w = renderer.screenToWorld(a.x, a.y);
          stroke.add(w.x, w.y);
          showRing(a.x, a.y);
          break;
        }
        case 'strokeEnd':
          if (opts.getTool() === 'select') {
            if (lastSelect !== null) opts.onSelect?.('end', lastSelect.x, lastSelect.y);
            lastSelect = null;
            break;
          }
          stroke.end();
          break;
        case 'hover':
          showRing(a.x, a.y);
          break;
      }
    }
  };

  /** The pointer that may still turn out to be a tap: it has not moved far. */
  let tap: { id: number; x: number; y: number } | null = null;
  const TAP_SLOP_PX = 8;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  const onDown = (e: PointerEvent): void => {
    syncTool();
    tap =
      e.isPrimary && e.button === 0 && opts.getTool() === 'pan'
        ? { id: e.pointerId, ...local(e) }
        : null;
    target.setPointerCapture(e.pointerId);
    const p = local(e);
    run(
      gestures.down({
        id: e.pointerId,
        type: e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse',
        button: e.button,
        x: p.x,
        y: p.y,
      }),
    );
    if (e.pointerType === 'touch' && e.isPrimary) {
      // a touch stroke starts after a short hold, so a pinch that begins with one finger paints nothing
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => run(gestures.holdElapsed()), STROKE_HOLD_MS);
    }
    e.preventDefault();
  };
  const onMove = (e: PointerEvent): void => {
    const p = local(e);
    if (tap !== null && Math.hypot(p.x - tap.x, p.y - tap.y) > TAP_SLOP_PX) tap = null;
    run(gestures.move({ id: e.pointerId, x: p.x, y: p.y }));
  };
  const onUp = (e: PointerEvent): void => {
    clearTimeout(holdTimer);
    const wasTap = tap !== null && tap.id === e.pointerId && !gestures.spaceHeld;
    const at = tap;
    tap = null;
    run(gestures.up({ id: e.pointerId }));
    if (wasTap && at !== null) opts.onTap?.(at.x, at.y);
    if (e.pointerType === 'touch') renderer.setCursorRing(null);
  };
  const onCancel = (): void => {
    clearTimeout(holdTimer);
    tap = null;
    run(gestures.cancel());
  };
  const onLeave = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') renderer.setCursorRing(null);
  };
  const onWheel = (e: WheelEvent): void => {
    const p = local(e);
    run(gestures.wheel(e.deltaY, e.deltaMode, p.x, p.y));
    e.preventDefault();
  };
  const onContext = (e: Event): void => e.preventDefault();

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ') {
      if (isInteractive(e.target)) return;
      gestures.spaceHeld = true;
      e.preventDefault();
      return;
    }
    if (isInteractive(e.target)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k in PAN_KEYS || k === '+' || k === '=' || k === '-') {
      held.add(k);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === ' ') {
      if (!gestures.spaceHeld) return;
      gestures.spaceHeld = false;
      const tap = !gestures.consumedSpace;
      gestures.consumedSpace = false;
      e.preventDefault();
      if (tap) opts.onSpaceTap();
      return;
    }
    held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  };
  const onBlur = (): void => {
    held.clear();
    gestures.spaceHeld = false;
    gestures.consumedSpace = false;
    run(gestures.cancel());
  };

  target.addEventListener('pointerdown', onDown);
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('pointerleave', onLeave);
  target.addEventListener('wheel', onWheel, { passive: false });
  target.addEventListener('contextmenu', onContext);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    frame(dtMs: number): void {
      const dt = Math.min(dtMs, 100) / 1000;
      let dx = 0;
      let dy = 0;
      for (const k of held) {
        const v = PAN_KEYS[k];
        if (v) {
          dx += v[0];
          dy += v[1];
        }
      }
      if (dx !== 0 || dy !== 0) {
        // Moving the view right means the content moves left.
        renderer.panByPx(-dx * KEY_PAN_PX_PER_S * dt, -dy * KEY_PAN_PX_PER_S * dt);
      }
      const zin = held.has('+') || held.has('=');
      const zout = held.has('-');
      if (zin !== zout) {
        const f = Math.pow(KEY_ZOOM_PER_S, zin ? dt : -dt);
        const c = renderer.viewCentre;
        renderer.zoomAbout(f, c.x, c.y);
      }
      const points = stroke.take();
      if (points !== null) opts.onStroke(points);
    },
    dispose(): void {
      clearTimeout(holdTimer);
      target.removeEventListener('pointerdown', onDown);
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onCancel);
      target.removeEventListener('pointerleave', onLeave);
      target.removeEventListener('wheel', onWheel);
      target.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    },
  };
}
