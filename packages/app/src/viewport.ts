/** Height (px) the on-screen keyboard covers: what the layout viewport has over the visual one. */
export function keyboardInset(innerHeight: number, vvHeight: number, vvOffsetTop: number): number {
  const covered = innerHeight - vvHeight - vvOffsetTop;
  // under 80 px it is a browser bar sliding in or out, not a keyboard
  return covered >= 80 ? Math.round(covered) : 0;
}

/**
 * Publish `--kb-inset` (px) as the keyboard opens and closes, and bring a focused field of a sheet
 * or dialog into view. Chrome with `interactive-widget=resizes-content` shrinks the layout
 * viewport itself, so the inset stays 0 there; iOS only moves the visual viewport.
 */
export function watchKeyboard(publish: (px: number) => void): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => undefined;
  const sync = (): void => {
    publish(keyboardInset(window.innerHeight, vv.height, vv.offsetTop));
    const el = document.activeElement;
    if (
      el instanceof HTMLElement &&
      el.matches('input, select, textarea') &&
      el.closest('.modal, .sheet') !== null
    ) {
      el.scrollIntoView({ block: 'nearest' });
    }
  };
  vv.addEventListener('resize', sync, { passive: true });
  vv.addEventListener('scroll', sync, { passive: true });
  sync();
  return () => {
    vv.removeEventListener('resize', sync);
    vv.removeEventListener('scroll', sync);
  };
}
