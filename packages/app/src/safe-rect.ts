/**
 * The safe rectangle for anything that floats over the world (hint bubbles, coach marks, toasts;
 * ux-mobile 3.1): clear of the top strip, the dock, the keyboard, the safe areas and an open side
 * sheet, with an 8 px margin. Pure, so it is unit-tested without a DOM.
 */
export interface SafeInputs {
  /** Viewport size, CSS px. */
  width: number;
  height: number;
  /** Bottom of the top strip (0 where there is none, band L). */
  topH: number;
  /** Height of the dock. */
  dockH: number;
  /** Height the on-screen keyboard covers. */
  kbInset: number;
  /** Safe-area insets (`env(safe-area-inset-*)`). */
  sat: number;
  sab: number;
  sal: number;
  sar: number;
  /** Width taken by an open side sheet on the left or right (band L). */
  sheetLeft: number;
  sheetRight: number;
}

/** Distances from each edge of the viewport to the safe rectangle. */
export interface SafeInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const SAFE_MARGIN_PX = 8;

export function safeInsets(i: SafeInputs): SafeInsets {
  const m = SAFE_MARGIN_PX;
  return {
    top: Math.max(i.topH, i.sat) + m,
    // the dock already pads itself with the bottom safe area; the keyboard covers the dock
    bottom: Math.max(i.dockH, i.kbInset, i.sab) + m,
    left: Math.max(i.sal, i.sheetLeft) + m,
    right: Math.max(i.sar, i.sheetRight) + m,
  };
}

/** The safe rectangle in viewport px (never negative in size). */
export function safeRectOf(i: SafeInputs): { x: number; y: number; w: number; h: number } {
  const s = safeInsets(i);
  return {
    x: s.left,
    y: s.top,
    w: Math.max(0, i.width - s.left - s.right),
    h: Math.max(0, i.height - s.top - s.bottom),
  };
}

/** Read the live inputs from the page (the custom properties main.ts and tokens.css maintain). */
export function readSafeInputs(): SafeInputs {
  const cs = getComputedStyle(document.documentElement);
  const n = (name: string): number => parseFloat(cs.getPropertyValue(name)) || 0;
  const side = (selector: string): { left: number; right: number } => {
    const el = document.querySelector<HTMLElement>(selector);
    if (el === null) return { left: 0, right: 0 };
    const b = el.getBoundingClientRect();
    if (b.width === 0 || b.width >= window.innerWidth * 0.9) return { left: 0, right: 0 };
    return b.left + b.width / 2 < window.innerWidth / 2
      ? { left: b.right, right: 0 }
      : { left: 0, right: window.innerWidth - b.left };
  };
  const sheet =
    document.documentElement.dataset['band'] === 'L'
      ? side('.sheet, .hud-right > [data-open="true"]')
      : { left: 0, right: 0 };
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    topH: n('--top-h'),
    dockH: n('--dock-h'),
    kbInset: n('--kb-inset'),
    sat: n('--sat'),
    sab: n('--sab'),
    sal: n('--sal'),
    sar: n('--sar'),
    sheetLeft: sheet.left,
    sheetRight: sheet.right,
  };
}

/** The safe rectangle now (hint placement reads this; CSS reads `--safe-*`). */
export function safeRect(): { x: number; y: number; w: number; h: number } {
  return safeRectOf(readSafeInputs());
}
