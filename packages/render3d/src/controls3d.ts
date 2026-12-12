/**
 * DOM binding of the 3D camera and brush input (ADR-012 section 4.7). Left drag (or one finger)
 * pans or uses the tool, right drag orbits, the wheel zooms about the cursor; Q and E rotate, R
 * (up) and F (down) tilt, Home resets; two fingers pinch, twist and tilt through `Gestures` in 3D mode.
 * Strokes use `renderer.screenToWorld`, so a stroke writes the same quantised intent as in 2D.
 */
import { Gestures, STROKE_HOLD_MS, type GestureAction } from '@formicarium/render/gestures';
import { StrokeBuffer } from '@formicarium/render/stroke-buffer';
import type { Renderer3D } from './renderer3d.ts';

export interface Controls3DOptions {
  target: HTMLElement;
  renderer: Renderer3D;
  /** 'select' reports drags to `onSelect` instead of painting or panning. */
  getTool(): 'pan' | 'brush' | 'select';
  onSelect?(phase: 'start' | 'move' | 'end', x: number, y: number): void;
  getBrushRadiusCm(): number;
  /** One call per animation frame while a stroke moves: quantised pu points, 1..256. */
  onStroke(points: Int32Array): void;
  onSpaceTap(): void;
  /** A click or tap with the pan tool, screen px in the view (no drag). */
  onTap?(x: number, y: number): void;
}

export const KEY_PAN_PX_PER_S = 700;
export const KEY_ZOOM_PER_S = 2.2;
/** Keyboard rotate (rad per second) and tilt (px-equivalent per second). */
export const KEY_ROTATE_RAD_PER_S = 1.4;
export const KEY_TILT_PX_PER_S = 160;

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
const CAMERA_KEYS = new Set(['q', 'e', 'r', 'f', '+', '=', '-']);

function isInteractive(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return (
    !!el &&
    typeof el.closest === 'function' &&
    el.closest('button, a, select, textarea, input, [role="button"], [role="switch"]') !== null
  );
}

export function attachControls3D(opts: Controls3DOptions): {
  frame(dtMs: number): void;
  dispose(): void;
} {
  const { target, renderer } = opts;
  const gestures = new Gestures('pan');
  gestures.threeD = true;
  const stroke = new StrokeBuffer();
  const held = new Set<string>();
  target.style.touchAction = 'none';

  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = target.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const showRing = (x: number, y: number): void =>
    renderer.setCursorRing(opts.getTool() === 'brush' ? opts.getBrushRadiusCm() : null, x, y);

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
        case 'rotate':
          // the map follows the fingers: a clockwise twist turns the content clockwise, so the camera counter-clockwise
          renderer.rotateBy(-a.radians);
          break;
        case 'tilt':
          renderer.tiltBy(a.dy);
          break;
        case 'strokeStart':
        case 'strokeMove': {
          if (opts.getTool() === 'select') {
            lastSelect = { x: a.x, y: a.y };
            opts.onSelect?.(a.kind === 'strokeStart' ? 'start' : 'move', a.x, a.y);
            break;
          }
          const w = renderer.screenToWorld(a.x, a.y);
          if (a.kind === 'strokeStart') stroke.begin(w.x, w.y);
          else stroke.add(w.x, w.y);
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

  let tap: { id: number; x: number; y: number } | null = null;
  const TAP_SLOP_PX = 8;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** Right-button drag: orbit, outside `Gestures`. */
  let orbiting: { id: number; x: number; y: number } | null = null;

  const onDown = (e: PointerEvent): void => {
    gestures.primary = opts.getTool() === 'pan' ? 'pan' : 'paint';
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // a synthetic or already lifted pointer has nothing to capture
    }
    const p = local(e);
    if (e.pointerType === 'mouse' && e.button === 2) {
      orbiting = { id: e.pointerId, x: p.x, y: p.y };
      e.preventDefault();
      return;
    }
    tap =
      e.isPrimary && e.button === 0 && opts.getTool() === 'pan' ? { id: e.pointerId, ...p } : null;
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
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => run(gestures.holdElapsed()), STROKE_HOLD_MS);
    }
    e.preventDefault();
  };
  const onMove = (e: PointerEvent): void => {
    const p = local(e);
    if (orbiting !== null && orbiting.id === e.pointerId) {
      renderer.orbitByPx(p.x - orbiting.x, p.y - orbiting.y);
      orbiting = { id: e.pointerId, x: p.x, y: p.y };
      return;
    }
    if (tap !== null && Math.hypot(p.x - tap.x, p.y - tap.y) > TAP_SLOP_PX) tap = null;
    run(gestures.move({ id: e.pointerId, x: p.x, y: p.y }));
  };
  const onUp = (e: PointerEvent): void => {
    clearTimeout(holdTimer);
    if (orbiting !== null && orbiting.id === e.pointerId) {
      orbiting = null;
      return;
    }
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
    orbiting = null;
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
    if (e.key === 'Home') {
      renderer.resetView();
      e.preventDefault();
      return;
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k in PAN_KEYS || CAMERA_KEYS.has(k)) {
      held.add(k);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === ' ') {
      if (!gestures.spaceHeld) return;
      gestures.spaceHeld = false;
      const wasTap = !gestures.consumedSpace;
      gestures.consumedSpace = false;
      e.preventDefault();
      if (wasTap) opts.onSpaceTap();
      return;
    }
    held.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  };
  const onBlur = (): void => {
    held.clear();
    gestures.spaceHeld = false;
    gestures.consumedSpace = false;
    orbiting = null;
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
      if (dx !== 0 || dy !== 0)
        renderer.panByPx(-dx * KEY_PAN_PX_PER_S * dt, -dy * KEY_PAN_PX_PER_S * dt);
      const zin = held.has('+') || held.has('=');
      const zout = held.has('-');
      if (zin !== zout) {
        const c = renderer.viewCentre;
        renderer.zoomAbout(Math.pow(KEY_ZOOM_PER_S, zin ? dt : -dt), c.x, c.y);
      }
      const rot = (held.has('e') ? 1 : 0) - (held.has('q') ? 1 : 0);
      if (rot !== 0) renderer.rotateBy(rot * KEY_ROTATE_RAD_PER_S * dt);
      // R raises the pitch toward the top-down view, F lowers it toward the horizon
      const tilt = (held.has('r') ? 1 : 0) - (held.has('f') ? 1 : 0);
      if (tilt !== 0) renderer.tiltBy(-tilt * KEY_TILT_PX_PER_S * dt);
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
