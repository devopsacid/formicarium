/** The one handler the small HUD controls share. */
export interface FocusHandlers {
  /** Give keyboard focus back to the view (not to BODY) after a control was used. */
  onReleaseFocus?(): void;
}

/**
 * After a pointer click hand focus to the view instead of leaving it on the button: Space then
 * pauses (a focused button would swallow it) and keyboard focus is not lost to BODY.
 */
export function releaseFocus(e: MouseEvent, handlers?: FocusHandlers): void {
  if (e.detail <= 0) return;
  if (handlers?.onReleaseFocus) handlers.onReleaseFocus();
  else (e.currentTarget as HTMLElement).blur();
}

/** Visible, enabled controls inside `root`, in DOM order (for a focus trap or arrow keys). */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [href]',
    ),
  ].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
}

/** Keep Tab inside `root` (modal dialogs). Returns true when it handled the key. */
export function trapTab(e: KeyboardEvent, root: HTMLElement, start?: HTMLElement | null): boolean {
  if (e.key !== 'Tab') return false;
  const items = focusableIn(root);
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === start)) {
    e.preventDefault();
    last?.focus();
    return true;
  }
  if (!e.shiftKey && active === last) {
    e.preventDefault();
    first?.focus();
    return true;
  }
  return false;
}
